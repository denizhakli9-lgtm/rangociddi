#!/usr/bin/env python3
"""Seslendirme çekimlerini (take) üretir — Chatterbox Multilingual (Resemble AI, MIT), language_id="tr".

Her replik için farklı tohum/ayar ile birkaç çekim üretir; hangisinin kullanılacağına
`kalite.py` (ASR + ölçüm + puan) karar verir.

Çalıştırma (venv-cb, bkz. NOTLAR.md):
    python uret.py --cikti $TTS/takes                      # metinler.json'daki tüm "cekimler"
    python uret.py --cikti $TTS/takes --id anlatici_01 --tohum 1 2 3 --exaggeration 0.6 --cfg 0.5 --etiket deneme

Çıktı: <cikti>/<id>/<id>__<etiket>__t<tohum>.wav (24 kHz, mono) + aynı adla .json (ayarlar) + .ve.npy
(Chatterbox'ın konuşmacı kodlayıcısından gömme vektörü; `kalite.py` ses kimliği tutarlılığını bununla ölçer).
"""
from __future__ import annotations

import argparse
import json
import os
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch

BURASI = Path(__file__).resolve().parent
IS_PARCACIGI = int(os.environ.get("TTS_THREADS", "3"))


def girdi_hazirla(metin: str) -> str:
    """Modele verilen metin. Yazım aynı kalır; yalnızca Python'un `İ`.lower() → `i̇` (i + U+0307)
    üretmesini önlemek için büyük İ küçültülür (paket metni kendisi küçük harfe çevirip NFKD uygular)."""
    return metin.replace("İ", "i")


def kosullari_kur(model, ses_cfg: dict, exaggeration: float):
    """Referanstan koşulları hazırlar. İsteğe bağlı `prozodi_dosya`: T3 (ezgi/tempo) istemi ayrı,
    S3Gen (tını) istemi `dosya`dan alınır."""
    from chatterbox.mtl_tts import Conditionals

    ref = ses_cfg["referans"]
    tini = str((BURASI / ref["dosya"]).resolve())
    model.prepare_conditionals(tini, exaggeration=exaggeration)
    if ref.get("prozodi_dosya"):
        gen = model.conds.gen
        model.prepare_conditionals(str((BURASI / ref["prozodi_dosya"]).resolve()), exaggeration=exaggeration)
        model.conds = Conditionals(model.conds.t3, gen)


def sentezle(model, girdi: str, ayar: dict, hizlar: list[float]) -> tuple[dict[float, np.ndarray], int, np.ndarray]:
    """`ChatterboxMultilingualTTS.generate` ile aynı adımlar; tek fark: aynı konuşma belirteçlerinden/mel'den
    birden çok "kod çözücü hızı" üretilebilir. hız = 1.0 → paketin kendi çıktısıyla aynıdır.
    hız > 1: mel-spektrogram zaman ekseninde doğrusal sıkıştırılıp HiFT ses üretecine verilir
    (S3Gen'in türediği CosyVoice'un `speed` parametresinin yaptığı şey; perde korunur, faz-vokoder izi olmaz)."""
    import torch.nn.functional as F
    from chatterbox.models.s3tokenizer import drop_invalid_tokens
    from chatterbox.mtl_tts import punc_norm

    metin = punc_norm(girdi)
    tt = model.tokenizer.text_to_tokens(metin, language_id="tr").to(model.device)
    tt = torch.cat([tt, tt], dim=0)  # CFG için iki dizi
    tt = F.pad(tt, (1, 0), value=model.t3.hp.start_text_token)
    tt = F.pad(tt, (0, 1), value=model.t3.hp.stop_text_token)
    out = {}
    with torch.inference_mode():
        st = model.t3.inference(
            t3_cond=model.conds.t3, text_tokens=tt, max_new_tokens=1000,
            temperature=ayar["temperature"], cfg_weight=ayar["cfg_weight"],
            repetition_penalty=ayar["repetition_penalty"], min_p=0.05, top_p=1.0,
        )
        st = drop_invalid_tokens(st[0]).to(model.device)
        mel = model.s3gen.flow_inference(st, ref_dict=model.conds.gen, finalize=True).to(dtype=model.s3gen.dtype)
        for hiz in hizlar:
            m = mel if abs(hiz - 1.0) < 1e-6 else F.interpolate(mel, size=int(round(mel.shape[-1] / hiz)), mode="linear")
            wav, _ = model.s3gen.hift_inference(m, None)
            wav = wav.clone()
            wav[:, : len(model.s3gen.trim_fade)] *= model.s3gen.trim_fade
            w = wav.squeeze(0).detach().cpu().numpy()
            out[hiz] = np.asarray(model.watermarker.apply_watermark(w, sample_rate=model.sr), dtype=np.float32)
    return out, int(st.shape[-1]), mel.squeeze(0).cpu().numpy().astype(np.float16)


def yeniden_seslendir(model, cekim: Path, hizlar: list[float]) -> None:
    """Kayıtlı mel'den (T3'ü yeniden çalıştırmadan) aynı çekimi başka kod çözücü hız(lar)ında üretir.
    İSTEĞE BAĞLI araç: teslim edilen klipler kod çözücü hızı 1.0 ile üretilmiştir (hızlandırma yalnız rubberband ≤ ×1,18)."""
    import librosa
    import torch.nn.functional as F

    mel = torch.from_numpy(np.load(cekim.with_suffix(".mel.npy")).astype(np.float32)).unsqueeze(0).to(model.device)
    meta = json.loads(cekim.with_suffix(".json").read_text(encoding="utf-8"))
    parca = cekim.stem.split("__")
    for hiz in hizlar:
        with torch.inference_mode():
            m = F.interpolate(mel, size=int(round(mel.shape[-1] / hiz)), mode="linear")
            wav, _ = model.s3gen.hift_inference(m.to(dtype=model.s3gen.dtype), None)
            wav = wav.clone()
            wav[:, : len(model.s3gen.trim_fade)] *= model.s3gen.trim_fade
        x = np.asarray(model.watermarker.apply_watermark(wav.squeeze(0).cpu().numpy(), sample_rate=model.sr), dtype=np.float32)
        hedef = cekim.with_name(f"{parca[0]}__{parca[1]}h{int(round(hiz * 100))}__{parca[2]}.wav")
        sf.write(hedef, x, model.sr, subtype="PCM_24")
        ve = model.ve.embeds_from_wavs([librosa.resample(x, orig_sr=model.sr, target_sr=16000)], sample_rate=16000)
        np.save(hedef.with_suffix(".ve.npy"), np.asarray(ve).mean(axis=0))
        meta2 = {**meta, "etiket": hedef.name.split("__")[1], "kod_cozucu_hizi": hiz, "sure": round(len(x) / model.sr, 3)}
        hedef.with_suffix(".json").write_text(json.dumps(meta2, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"{hedef.name}: {meta2['sure']:.2f} s", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cikti", required=False)
    ap.add_argument("--yeniden-seslendir", nargs="*", help="çekim .wav yolları: kayıtlı mel'den --hiz ile yeniden seslendir")
    ap.add_argument("--metinler", default=str(BURASI / "metinler.json"))
    ap.add_argument("--id", nargs="*", help="yalnız bu replikler")
    ap.add_argument("--tohum", nargs="*", type=int, help="tohumlar (verilmezse metinler.json'daki cekimler)")
    ap.add_argument("--exaggeration", type=float)
    ap.add_argument("--cfg", type=float)
    ap.add_argument("--temperature", type=float)
    ap.add_argument("--rep", type=float, help="repetition_penalty (paket varsayılanı 2.0)")
    ap.add_argument("--hiz", nargs="*", type=float, help="kod çözücü hız(lar)ı; verilmezse çekim tanımındaki ya da 1.0")
    ap.add_argument("--etiket", default=None)
    ap.add_argument("--referans", default=None, help="deneme: sesin referans dosyasını geçersiz kıl")
    ap.add_argument("--prozodi", default=None, help="deneme: T3 istemi için ayrı referans")
    args = ap.parse_args()

    torch.set_num_threads(IS_PARCACIGI)
    cfg = json.loads(Path(args.metinler).read_text(encoding="utf-8"))
    if not args.cikti and not args.yeniden_seslendir:
        ap.error("--cikti gerekli")
    out = Path(args.cikti) if args.cikti else None

    from chatterbox.mtl_tts import ChatterboxMultilingualTTS

    t0 = time.time()
    model = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
    print(f"model yüklendi: {time.time() - t0:.0f} s", flush=True)

    if args.yeniden_seslendir:
        for yol in args.yeniden_seslendir:
            yeniden_seslendir(model, Path(yol), args.hiz or [1.06])
        return
    replikler = [r for r in cfg["replikler"] if not args.id or r["id"] in args.id]
    # ses bazında grupla ki referans koşulları bir kez hazırlansın
    for ses in dict.fromkeys(r["ses"] for r in replikler):
        ses_cfg = json.loads(json.dumps(cfg["sesler"][ses]))
        if args.referans:
            ses_cfg["referans"]["dosya"] = args.referans
        if args.prozodi:
            ses_cfg["referans"]["prozodi_dosya"] = args.prozodi
        for r in (r for r in replikler if r["ses"] == ses):
            cekimler = r.get("cekimler") or ses_cfg.get("cekimler") or []
            if args.etiket or not cekimler:  # deneme: ayarlar komut satırından
                cekimler = [{"etiket": args.etiket or "cli", "tohumlar": args.tohum or [1]}]
            elif args.tohum:  # tanımlı çekimler, yalnız tohum listesi komut satırından
                cekimler = [{**c, "tohumlar": args.tohum} for c in cekimler]
            for c in cekimler:
                ayar = {
                    "exaggeration": args.exaggeration if args.exaggeration is not None else c.get("exaggeration", 0.5),
                    "cfg_weight": args.cfg if args.cfg is not None else c.get("cfg_weight", 0.5),
                    "temperature": args.temperature if args.temperature is not None else c.get("temperature", 0.8),
                    "repetition_penalty": args.rep if args.rep is not None else c.get("repetition_penalty", 2.0),
                }
                hizlar = args.hiz or c.get("hizlar") or [1.0]
                etiket = args.etiket or c.get("etiket", "a")
                kosullari_kur(model, ses_cfg, ayar["exaggeration"])
                for tohum in c["tohumlar"]:
                    def ad(hiz: float) -> Path:
                        ek = "" if abs(hiz - 1.0) < 1e-6 else f"h{int(round(hiz * 100))}"
                        return out / r["id"] / f"{r['id']}__{etiket}{ek}__t{tohum}.wav"

                    if all(ad(h).exists() for h in hizlar):
                        print("var:", ad(hizlar[0]).name, flush=True)
                        continue
                    ad(1.0).parent.mkdir(parents=True, exist_ok=True)
                    girdi = girdi_hazirla(r.get("girdi_metni", r["metin"]))
                    torch.manual_seed(tohum)
                    np.random.seed(tohum)
                    t1 = time.time()
                    wavlar, n_belirtec, mel = sentezle(model, girdi, ayar, hizlar)
                    # mel saklanır: aynı çekim sonradan T3'ü yeniden çalıştırmadan başka kod çözücü hızında seslendirilebilir
                    np.save(ad(1.0).with_suffix(".mel.npy"), mel)
                    sure_hesap = time.time() - t1
                    import librosa

                    for hiz, x in wavlar.items():
                        hedef = ad(hiz)
                        sf.write(hedef, x, model.sr, subtype="PCM_24")
                        # konuşmacı gömmesi (kimlik tutarlılığı ölçümü için)
                        x16 = librosa.resample(x, orig_sr=model.sr, target_sr=16000)
                        ve = model.ve.embeds_from_wavs([x16], sample_rate=16000)
                        np.save(hedef.with_suffix(".ve.npy"), np.asarray(ve).mean(axis=0))
                        meta = {
                            "id": r["id"], "ses": ses, "metin": r["metin"], "girdi_metni": girdi,
                            "etiket": hedef.name.split("__")[1], "tohum": tohum, **ayar, "kod_cozucu_hizi": hiz,
                            "referans": ses_cfg["referans"].get("dosya"),
                            "prozodi_referansi": ses_cfg["referans"].get("prozodi_dosya"),
                            "konusma_belirteci": n_belirtec, "sure": round(len(x) / model.sr, 3),
                            "hesap_suresi": round(sure_hesap, 1),
                        }
                        hedef.with_suffix(".json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
                        print(f"{hedef.name}: {meta['sure']:.2f} s ses, {sure_hesap:.0f} s hesap", flush=True)


if __name__ == "__main__":
    main()
