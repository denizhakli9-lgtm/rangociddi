#!/usr/bin/env python3
"""Bark adayından Chatterbox referanslarını hazırlar (venv-qa).

Her ses için iki dosya yazar:
  referans/<ses>_tini.wav     S3Gen (tını) istemi: doğal hız, uzun duraklar kısaltılmış
  referans/<ses>_prozodi.wav  T3 (ezgi/tempo) istemi: duraklar sıkı + perdeyi koruyan hızlandırma
                              → klonlanan okuma daha tempolu olur (reklam süresine sığması için)

İsteğe bağlı WORLD kaydırması (--f0-oran, --formant-oran) aynı sentetik sesten farklı bir tını türetir.

    python referans_hazirla.py --ses anlatici --aday $TTS/ref/aday/anlatici__tr_speaker_4__t11.wav --tempo 1.25
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

import numpy as np

import olcum

BURASI = Path(__file__).resolve().parent


def world_kaydir(x: np.ndarray, sr: int, f0_oran: float, formant_oran: float, f0_daralt: float = 1.0) -> np.ndarray:
    """WORLD ile perde (F0) ve formant (spektral zarfın frekans ekseni) kaydırma.

    `f0_daralt` < 1 ise ezgi medyan çevresinde log-ölçekte daraltılır (daha düz, "ifadesiz" okuma)."""
    import pyworld as pw

    x = np.ascontiguousarray(x, dtype=np.float64)
    f0, t = pw.harvest(x, sr, f0_floor=60.0, f0_ceil=500.0, frame_period=5.0)
    sp = pw.cheaptrick(x, f0, t, sr)
    ap = pw.d4c(x, f0, t, sr)
    if abs(formant_oran - 1.0) > 1e-3:
        n = sp.shape[1]
        kaynak = np.arange(n) / formant_oran  # çıkış k. kutusu ← giriş k/oran
        sp2 = np.empty_like(sp)
        ap2 = np.empty_like(ap)
        idx = np.arange(n)
        for i in range(sp.shape[0]):
            sp2[i] = np.exp(np.interp(kaynak, idx, np.log(sp[i] + 1e-16)))
            ap2[i] = np.interp(kaynak, idx, ap[i])
        sp, ap = sp2, np.clip(ap2, 1e-6, 1.0)
    f0y = f0 * f0_oran
    if abs(f0_daralt - 1.0) > 1e-3 and (f0 > 0).sum() > 5:
        med = np.median(f0y[f0y > 0])
        f0y = np.where(f0y > 0, med * (np.maximum(f0y, 1e-6) / med) ** f0_daralt, 0.0)
    y = pw.synthesize(f0y, sp, ap, sr, frame_period=5.0)
    return y[: len(x)]


def duraklari_sinirla(x: np.ndarray, sr: int, en_fazla: float) -> np.ndarray:
    """İç sessizlikleri `en_fazla` saniyeye indirir (sondan başa, indeksler kaymasın)."""
    toplam = len(x) / sr
    for t0, t1 in reversed(olcum.sessizlikler(x, sr, en_kisa=en_fazla + 0.02)):
        if t0 <= 0.001 or t1 >= toplam - 0.012:
            continue
        x = olcum.aralik_ayarla(x, sr, t0, t1, en_fazla)
    return x


def tepe_normalle(x: np.ndarray, tepe_dbfs: float = -3.0) -> np.ndarray:
    return x * (10 ** (tepe_dbfs / 20) / max(np.max(np.abs(x)), 1e-9))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ses", required=True)
    ap.add_argument("--aday", required=True)
    ap.add_argument("--tempo", type=float, default=1.25, help="prozodi isteminin hızlandırma katsayısı")
    ap.add_argument("--durak", type=float, default=0.12, help="prozodi isteminde en uzun durak (s)")
    ap.add_argument("--durak-tini", type=float, default=0.30)
    ap.add_argument("--f0-oran", type=float, default=1.0)
    ap.add_argument("--formant-oran", type=float, default=1.0)
    ap.add_argument("--f0-daralt", type=float, default=1.0, help="<1: ezgiyi medyan çevresinde daralt")
    ap.add_argument("--cikti", default=str(BURASI / "referans"))
    ap.add_argument("--gecici", default=os.environ.get("TTS_TMP", "/tmp"))
    args = ap.parse_args()

    out = Path(args.cikti)
    out.mkdir(parents=True, exist_ok=True)
    x, sr = olcum.oku(args.aday)
    x = olcum.yuksek_geciren(x, sr, 60.0)
    if abs(args.f0_oran - 1.0) > 1e-3 or abs(args.formant_oran - 1.0) > 1e-3 or abs(args.f0_daralt - 1.0) > 1e-3:
        x = world_kaydir(x, sr, args.f0_oran, args.formant_oran, args.f0_daralt)
    x = olcum.kirp(x, sr)

    tini = tepe_normalle(olcum.kirp(duraklari_sinirla(x, sr, args.durak_tini), sr))
    proz = duraklari_sinirla(x, sr, args.durak)
    proz = olcum.tempo_uygula(proz, sr, args.tempo, Path(args.gecici))
    proz = tepe_normalle(olcum.kirp(proz, sr))

    rapor = {"aday": Path(args.aday).name, "tempo": args.tempo, "durak": args.durak, "durak_tini": args.durak_tini,
             "f0_oran": args.f0_oran, "formant_oran": args.formant_oran, "f0_daralt": args.f0_daralt}
    for ad, y in (("tini", tini), ("prozodi", proz)):
        yol = out / f"{args.ses}_{ad}.wav"
        olcum.yaz(yol, y, sr, subtype="PCM_16")
        rapor[ad] = {"dosya": yol.name, "sure": round(len(y) / sr, 2), **olcum.f0_olc(y, sr), **olcum.seviye_olc(y, sr)}
    (out / f"{args.ses}_referans.json").write_text(json.dumps(rapor, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(rapor, ensure_ascii=False))


if __name__ == "__main__":
    main()
