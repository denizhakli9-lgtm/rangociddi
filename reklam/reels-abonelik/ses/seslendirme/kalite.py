#!/usr/bin/env python3
"""Kalite güvencesi, çekim seçimi, süreye sığdırma ve kelime hizalama (venv-qa).

Alt komutlar
  cekimler  Tüm çekimleri ölçer + ASR'den geçirir, puanlar →  <cekimler>/qa.json
  sec       Replik başına en iyi çekimi seçer, kurgular (kırpma, durak, tempo, seviye),
            ses/cikti/vo/<id>.wav + <id>_dogal.wav + vo.json yazar
  hizala    TEK BAŞINA çalışır: ses/cikti/vo/ içine bırakılan herhangi bir <id>.wav için
            (ör. insan seslendirmesi) süre/ölçüm + Whisper kelime zamanlarını yeniden çıkarır, vo.json'u günceller

ASR: faster-whisper large-v3 (CPU, int8), language="tr", word_timestamps=True, ipucu/prompt YOK.
Puanlama `puanla()` içinde belgelidir.
"""
from __future__ import annotations

import argparse
import difflib
import hashlib
import json
import os
import sys
from pathlib import Path

import numpy as np

import olcum

BURASI = Path(__file__).resolve().parent
VO_VARSAYILAN = BURASI.parent / "cikti" / "vo"
SR_CIKTI = 48000
IS_PARCACIGI = int(os.environ.get("TTS_THREADS", "3"))
VARSAYILAN_DURAK = {"cumle": 0.26, "virgul": 0.16, "diger": 0.10}
F0_YAYILIM_BANDI = {"anlatici": (4.5, 9.5), "egitmen": (4.0, 12.0), "fatura": (2.0, 6.5)}

_whisper = None


# ------------------------------------------------------------------------------ ASR
def whisper():
    global _whisper
    if _whisper is None:
        from faster_whisper import WhisperModel

        _whisper = WhisperModel(
            "Systran/faster-whisper-large-v3", device="cpu", compute_type="int8", cpu_threads=IS_PARCACIGI, num_workers=1
        )
    return _whisper


def asr(yol: Path, onbellek: bool = True) -> dict:
    """Whisper dökümü + kelime zamanları. Sonuç <dosya>.asr.json içine önbelleklenir."""
    st = yol.stat()
    anahtar = f"{st.st_size}:{int(st.st_mtime)}"
    cache = yol.with_suffix(".asr.json")
    if onbellek and cache.exists():
        d = json.loads(cache.read_text(encoding="utf-8"))
        if d.get("anahtar") == anahtar:
            return d
    segs, _info = whisper().transcribe(
        str(yol), language="tr", word_timestamps=True, beam_size=5, temperature=0.0,
        condition_on_previous_text=False, vad_filter=False,
    )
    segs = list(segs)
    kelimeler = [
        {"w": w.word.strip(), "t0": float(w.start), "t1": float(w.end), "p": float(w.probability)}
        for s in segs for w in (s.words or [])
    ]
    d = {
        "anahtar": anahtar,
        "metin": " ".join(s.text.strip() for s in segs).strip(),
        "avg_logprob": float(np.mean([s.avg_logprob for s in segs])) if segs else -9.0,
        "kelimeler": kelimeler,
    }
    if onbellek:
        cache.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
    return d


# ------------------------------------------------------------------------- hizalama
def kelimeleri_esle(metin: str, asr_kelimeler: list[dict]) -> list[dict]:
    """ASR kelimelerini senaryo kelimelerine eşler (yazım senaryodan, zaman ASR'den)."""
    goster = metin.split()
    norm_s = [olcum.normallestir(w) for w in goster]
    a = []
    for w in asr_kelimeler:
        parcalar = olcum.normallestir(w["w"]).split()
        if not parcalar:
            continue
        top = sum(len(p) for p in parcalar)
        t = w["t0"]
        for p in parcalar:
            d = (w["t1"] - w["t0"]) * len(p) / top
            a.append({"n": p, "t0": t, "t1": t + d, "p": w.get("p", 1.0), "bolundu": len(parcalar) > 1})
            t += d
    out: list[dict | None] = [None] * len(goster)
    sm = difflib.SequenceMatcher(a=norm_s, b=[k["n"] for k in a], autojunk=False)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                out[i1 + k] = {"w": goster[i1 + k], "t0": a[j1 + k]["t0"], "t1": a[j1 + k]["t1"], "p": a[j1 + k]["p"]}
                if a[j1 + k]["bolundu"]:  # ASR'nin tek belirteci ("%10") iki senaryo kelimesine bölündü: iç sınır tahminidir
                    out[i1 + k]["tahmini"] = True
        elif tag == "replace":
            t0, t1 = a[j1]["t0"], a[j2 - 1]["t1"]
            top = sum(max(1, len(norm_s[i])) for i in range(i1, i2))
            t = t0
            for i in range(i1, i2):
                d = (t1 - t0) * max(1, len(norm_s[i])) / top
                out[i] = {"w": goster[i], "t0": t, "t1": t + d, "p": 0.0, "tahmini": True}
                t += d
            if i2 - i1 == 1:  # tek senaryo kelimesi ↔ ASR'nin böldüğü parçalar ("Rango" + "'ya"): dış sınırlar kesindir
                out[i1].pop("tahmini", None)
                out[i1]["p"] = float(min(k["p"] for k in a[j1:j2]))
    # ASR'de hiç karşılığı olmayan senaryo kelimeleri: komşular arasına orantılı yerleştir
    i = 0
    while i < len(out):
        if out[i] is None:
            j = i
            while j < len(out) and out[j] is None:
                j += 1
            sol = out[i - 1]["t1"] if i > 0 else (a[0]["t0"] if a else 0.0)
            sag = out[j]["t0"] if j < len(out) else (a[-1]["t1"] if a else sol)
            top = sum(max(1, len(norm_s[k])) for k in range(i, j))
            t = sol
            for k in range(i, j):
                d = (sag - sol) * max(1, len(norm_s[k])) / top
                out[k] = {"w": goster[k], "t0": t, "t1": t + d, "p": 0.0, "tahmini": True}
                t += d
            i = j
        else:
            i += 1
    return out  # type: ignore[return-value]


def sinirlari_duzelt(kelimeler: list[dict], x: np.ndarray, sr: int) -> list[dict]:
    """Whisper kelime sınırlarını enerjiyle akla uygun hale getirir.

    - ilk kelimenin başı / son kelimenin sonu → enerjiye göre konuşmanın başı/sonu
    - bir kelime sınırına denk gelen duraklar (≥ 90 ms sessizlik): önceki kelimenin sonu durağın başına,
      sonraki kelimenin başı durağın sonuna çekilir
    - sıra ve en kısa süre (50 ms) güvenceye alınır
    """
    if not kelimeler:
        return []
    w = [dict(k) for k in kelimeler]
    bas, son = olcum.konusma_sinirlari(x, sr)
    if abs(w[0]["t0"] - bas) < 0.45:
        w[0]["t0"] = bas
    if abs(w[-1]["t1"] - son) < 0.60:
        w[-1]["t1"] = son
    for s0, s1 in olcum.sessizlikler(x, sr, en_kisa=0.09):
        if s0 <= bas + 0.02 or s1 >= son - 0.02:
            continue
        # uzun bir sessizlik (≥ 150 ms) kelime ortasında olamaz: daha uzaktaki sınıra da oturtulur
        sinir = 0.50 if (s1 - s0) >= 0.15 else 0.15
        adaylar = []
        for i in range(len(w) - 1):
            lo, hi = sorted((w[i]["t1"], w[i + 1]["t0"]))
            uzak = max(0.0, max(lo, s0) - min(hi, s1))
            orta = abs(0.5 * (lo + hi) - 0.5 * (s0 + s1))
            noktalama = w[i]["w"].rstrip("”\"’'")[-1:] in ".,?!;:"
            if uzak <= sinir and orta <= max(0.30, s1 - s0) + (sinir - 0.15):
                # önce sessizlikle çakışan sınır; değilse noktalamalı sınır; sonra en yakını
                adaylar.append((0 if uzak == 0.0 else 1, 0 if noktalama else 1, uzak, orta, i))
        if not adaylar:
            continue
        bi = min(adaylar)[-1]
        eski = (w[bi]["t1"], w[bi + 1]["t0"])
        w[bi]["t1"], w[bi + 1]["t0"] = s0, s1
        if w[bi]["t1"] - w[bi]["t0"] < 0.05 or w[bi + 1]["t1"] - w[bi + 1]["t0"] < 0.05:
            w[bi]["t1"], w[bi + 1]["t0"] = eski  # geri al: kelimeyi yutacak bir kaydırma olmaz
    # Whisper kısa işlev kelimelerini bazen birkaç on ms'ye sıkıştırır (hece başına < 70 ms): bitişik, daha uzun
    # komşudan süre aktarılır (hece başına 85 ms'ye kadar). Bu kelimeler "approx" olarak işaretlenir.
    hb = lambda k: max(1, olcum.hece_say(k["w"]))
    for _ in range(2):
        for i, k in enumerate(w):
            eksik = 0.085 * hb(k) - (k["t1"] - k["t0"])
            if (k["t1"] - k["t0"]) / hb(k) >= 0.07 or eksik <= 0:
                continue
            komsu = []
            if i > 0 and abs(w[i - 1]["t1"] - k["t0"]) < 0.02:
                komsu.append(((w[i - 1]["t1"] - w[i - 1]["t0"]) / hb(w[i - 1]), i - 1))
            if i < len(w) - 1 and abs(w[i + 1]["t0"] - k["t1"]) < 0.02:
                komsu.append(((w[i + 1]["t1"] - w[i + 1]["t0"]) / hb(w[i + 1]), i + 1))
            for _oran, j in sorted(komsu, reverse=True):
                fazla = (w[j]["t1"] - w[j]["t0"]) - 0.085 * hb(w[j])
                al = min(eksik, max(0.0, fazla))
                if al <= 0.005:
                    continue
                if j < i:
                    w[j]["t1"] -= al; k["t0"] -= al
                else:
                    w[j]["t0"] += al; k["t1"] += al
                k["tahmini"] = True
                eksik -= al
                if eksik <= 0.005:
                    break
    toplam = len(x) / sr
    for i, k in enumerate(w):
        k["t0"] = float(min(max(k["t0"], w[i - 1]["t1"] if i else 0.0), toplam))
        k["t1"] = float(min(max(k["t1"], k["t0"] + 0.05), toplam))
    return w


def araliklar(kelimeler: list[dict]) -> list[dict]:
    """Kelimeler arası boşluklar ve noktalama türü."""
    out = []
    for i in range(len(kelimeler) - 1):
        son = kelimeler[i]["w"].rstrip("”\"’'")[-1:]
        tur = "cumle" if son in ".?!" else "virgul" if son in ",;:" else "diger"
        out.append({"i": i, "t0": kelimeler[i]["t1"], "t1": kelimeler[i + 1]["t0"], "tur": tur,
                    "sonra": olcum.normallestir(kelimeler[i]["w"])})
    return out


# --------------------------------------------------------------------------- kurgu
def ozel_durak(rep: dict, aralik: dict) -> tuple[float, float] | None:
    """Replikte belirli bir kelimeden sonra istenen durak aralığı (en_az, en_fazla)."""
    es = rep.get("es")
    if es and aralik["sonra"] == olcum.normallestir(es["sonra"]):
        return es["en_az"], es["en_fazla"]
    return None


def dogal_kurgu(x: np.ndarray, sr: int, kelimeler: list[dict], rep: dict, ozel_carpan: float = 1.0) -> np.ndarray:
    """Doğal hız sürümü: baş/son kırpma + durakları sınırla (+ özel durak). Konuşmanın kendisine dokunmaz."""
    durak = {**VARSAYILAN_DURAK, **rep.get("duraklar", {})}
    for g in reversed(araliklar(kelimeler)):
        mevcut = g["t1"] - g["t0"]
        oz = ozel_durak(rep, g)
        if oz:
            hedef = 0.5 * (oz[0] + oz[1]) * ozel_carpan
            if g["t1"] - g["t0"] < 0.03:  # hiç durak yoksa sınır çevresinde en sessiz noktayı ara
                g = {**g, "t0": max(0.0, g["t0"] - 0.05), "t1": g["t1"] + 0.05}
                hedef += g["t1"] - g["t0"]
            x = olcum.aralik_ayarla(x, sr, g["t0"], g["t1"], hedef)
        elif mevcut > durak[g["tur"]] + 0.01:
            x = olcum.aralik_ayarla(x, sr, g["t0"], g["t1"], durak[g["tur"]])
    return olcum.kirp(x, sr)


def ustalastir(x: np.ndarray, sr: int, hedef_lufs: float, tepe_siniri: float = -3.0) -> tuple[np.ndarray, float]:
    """Hafif mastering: (yüksek geçiren önceden uygulanmıştır) → hedef LUFS; tepe ≤ −3 dBFS. Sıkıştırma/EQ/limiter yok."""
    kazanc = hedef_lufs - olcum.lufs(x, sr)
    tepe = olcum.db(np.max(np.abs(x))) + kazanc
    if tepe > tepe_siniri:
        kazanc -= tepe - tepe_siniri
    return x * 10 ** (kazanc / 20), float(kazanc)


def ortak_lufs(klipler: list[np.ndarray], sr: int, cfg: dict) -> float:
    """Tüm kliplerin tepe sınırını aşmadan ulaşabildiği ortak yükseklik (en çok hedef_lufs): seviyeler tutarlı kalsın."""
    u = cfg.get("ustalastirma", {})
    hedef, tepe_siniri = u.get("hedef_lufs", -20.0), u.get("tepe_ust_siniri_dbfs", -3.0)
    for x in klipler:
        hedef = min(hedef, olcum.lufs(x, sr) + tepe_siniri - olcum.db(np.max(np.abs(x))))
    return float(np.floor(hedef * 10) / 10)


def hedef_sure(rep: dict) -> float:
    return float(rep["hedef_sure"]["en_fazla"]) - 0.02


# ---------------------------------------------------------------------- çekim analizi
def kuyruk_bul(x: np.ndarray, sr: int, son_bas: float, son_bit: float) -> float | None:
    """Chatterbox'ın tipik kusuru: son kelimeden sonra nefes/geveleme/gürültü kuyruğu.
    Son kelimenin (Whisper'a göre) bitişi çevresinde başlayan ilk ≥ 80 ms'lik sessizliği bulur; klip orada kesilir.
    Bitişten sonraki 0,35 s içinde böyle bir sessizlik yoksa (fazlalık ses kelimeye yapışık) None döner → çekim elenir."""
    e, adim = olcum.cerceve_db(x, sr)
    esik = max(float(np.percentile(e, 95)) - 32.0, -60.0)
    sessiz = e < esik
    n = max(1, int(round(0.08 / adim)))
    i0 = int(max(son_bit - 0.20, son_bas + 0.6 * (son_bit - son_bas)) / adim)
    for i in range(max(0, i0), len(e) - n):
        if sessiz[i : i + n].all():
            t = i * adim
            return float(t) if t <= son_bit + 0.35 else None
    return float(len(x) / sr) if len(x) / sr <= son_bit + 0.35 else None


def kuyruk_kes(x: np.ndarray, sr: int, t: float | None) -> np.ndarray:
    if t is None:
        return x
    y = x[: min(len(x), int(round((t + 0.045) * sr)))].copy()
    return olcum.fade_uygula(y, sr, 0.0, 0.035)


def cekim_analiz(yol: Path, rep: dict, cfg: dict) -> dict:
    meta = json.loads(yol.with_suffix(".json").read_text(encoding="utf-8")) if yol.with_suffix(".json").exists() else {}
    x, sr = olcum.oku(yol)
    a = asr(yol)
    eslesme = olcum.ayni_metin(a["metin"], rep["metin"])
    m, adim = olcum.konusma_maskesi(x, sr)
    son_kelime = a["kelimeler"][-1]["t1"] if a["kelimeler"] else 0.0
    ilk_kelime = a["kelimeler"][0]["t0"] if a["kelimeler"] else 0.0
    kuyruk = float(m[int((son_kelime + 0.25) / adim):].sum() * adim)  # son kelimeden sonra hâlâ ses var mı
    bas = float(m[: max(0, int((ilk_kelime - 0.25) / adim))].sum() * adim)
    kesik_son = bool(m[-3:].any())
    kesim = kuyruk_bul(x, sr, a["kelimeler"][-1]["t0"], son_kelime) if a["kelimeler"] else None
    x = kuyruk_kes(x, sr, kesim)
    kel = sinirlari_duzelt(kelimeleri_esle(rep["metin"], a["kelimeler"]), x, sr) if a["kelimeler"] else []
    x48 = olcum.yuksek_geciren(olcum.oku(yol, SR_CIKTI)[0], SR_CIKTI, cfg.get("ustalastirma", {}).get("yuksek_gecirgen_hz", 70))
    x48 = kuyruk_kes(x48, SR_CIKTI, kesim)
    sonuc = {
        "dosya": yol.name, "etiket": meta.get("etiket"), "tohum": meta.get("tohum"),
        "ayar": {k: meta.get(k) for k in ("exaggeration", "cfg_weight", "temperature", "repetition_penalty", "kod_cozucu_hizi")},
        "ham_sure": round(len(x) / sr, 3), "asr_metin": a["metin"], "asr_eslesme": bool(eslesme),
        "avg_logprob": round(a["avg_logprob"], 3),
        "kelime_olasiligi_en_dusuk": round(min((k["p"] for k in a["kelimeler"]), default=0.0), 3),
        "belirsiz_kelimeler": [k["w"] for n, k in enumerate(a["kelimeler"])
                               if n > 0 and k["p"] < 0.75 and not olcum.normallestir(k["w"]).startswith("rango")],
        "kuyruk_sesi": round(kuyruk, 3), "kuyruk_kesim": None if kesim is None else round(kesim, 3),
        "bas_sesi": round(bas, 3), "kesik_son": kesik_son,
    }
    if not eslesme or not kel:
        sonuc.update({"puan": -1000.0, "gerekce": "ASR dökümü senaryoyla aynı değil"})
        return sonuc
    dogal = dogal_kurgu(x48, SR_CIKTI, kel, rep)
    sure = len(dogal) / SR_CIKTI
    ic = [g for g in araliklar(kel)]
    en_uzun = max((g["t1"] - g["t0"] for g in ic), default=0.0)
    en_uzun_diger = max((g["t1"] - g["t0"] for g in ic if g["tur"] == "diger"), default=0.0)
    ozel = [round(g["t1"] - g["t0"], 3) for g in ic if ozel_durak(rep, g)]
    cumle_arasi = [round(g["t1"] - g["t0"], 3) for g in ic if g["tur"] == "cumle"]
    f0 = olcum.f0_olc(dogal, SR_CIKTI)
    sev = olcum.seviye_olc(dogal, SR_CIKTI)
    # son hecelerde ezgi: son sesli %25'in medyanı / tüm klibin medyanı
    egri, _ = olcum.f0_egrisi(x, sr)
    v = egri[egri > 0]
    son_oran = float(np.median(v[-max(3, len(v) // 4):]) / np.median(v)) if len(v) > 12 else 1.0
    sonuc.update({
        "dogal_sure": round(sure, 3), "gereken_tempo": round(sure / hedef_sure(rep), 3),
        "hece_hizi_dogal": round(olcum.hece_say(rep["metin"]) / sure, 2),
        "en_uzun_ic_sessizlik": round(en_uzun, 3), "en_uzun_cumle_ici_sessizlik": round(en_uzun_diger, 3),
        "ozel_durak_ham": ozel, "cumle_arasi_ham": cumle_arasi, "son_f0_orani": round(son_oran, 3), **f0, **sev,
    })
    sonuc["puan"], sonuc["gerekce"] = puanla(sonuc, rep)
    return sonuc


def puanla(s: dict, rep: dict) -> tuple[float, str]:
    """Belgeli puan (yüksek = iyi). Öncelik sırası:
    1) ASR dökümü senaryoyla birebir değilse çekim elenir (−1000).
    2) Kusurlar: son kelimeden sonraki nefes/geveleme kuyruğu, kelimeyle arasında ≥ 80 ms sessizlik varsa KESİLİR (−3);
       kelimeye yapışıksa çekim elenir (−300); baştaki fazlalık ses −300; kesik son −150; cümle ortasında ≥ 0,30 s takılma −40.
    3) Tempo ("doğal hızı hedefe en yakın çekim"): g = doğal süre / hedef. g < 1 → −100·(1−g); 1 < g ≤ 1,18 → −100·(g−1);
       g > 1,18 → −18 − 400·(g−1,18). (anlatici_05: hedef aralığın üst ucu; doğal süre aralığın altındaysa −20/s, 9,0 s altı ek −30/s.)
    4) Prozodi: F0 yayılımı (p10–p90, yarım ton) sese özgü bandın dışındaysa −4/yarım ton (tekdüze ya da aşırı oynak okuma);
       eğitmenin sorusu yükselerek bitiyorsa +8, faturanın cümlesi düşerek bitiyorsa +4.
    5) Temizlik: ASR güveni (avg_logprob·40, en düşük kelime olasılığı ·10) + SNR tahmini (40 dB üstü doygun, ·0,3).
       ASR'nin < 0,75 olasılık verdiği her kelime −3 (ilk kelime ve marka adı hariç: ASR bunlarda doğal olarak kararsız;
       6 kelimeden kısa repliklerde uygulanmaz: çok kısa kliplerde ASR güveni zaten düşüktür).
       Özel durak istenen yerde çekimde DOĞAL bir durak varsa (≥ 80 ms) +12: konuşmacının gerçekten durduğu çekim,
       kesintisiz konuşmaya sonradan sessizlik eklenen çekime tercih edilir (yönetmen notu: «yoksa»dan sonra bilinçli es).
    """
    p, g = 0.0, []
    if s["kuyruk_kesim"] is None:
        p -= 300; g.append("kuyruk sesi kelimeye yapışık (kesilemedi)")
    elif s["kuyruk_sesi"] > 0.12:
        p -= 3; g.append(f"kuyruk {s['kuyruk_sesi']:.2f}s kesildi")
    if s["bas_sesi"] > 0.12:
        p -= 300; g.append(f"baş sesi {s['bas_sesi']:.2f}s")
    if s["kesik_son"] and s["kuyruk_kesim"] is not None and s["kuyruk_kesim"] >= s["ham_sure"] - 0.02:
        p -= 150; g.append("kesik son")
    if s["en_uzun_cumle_ici_sessizlik"] >= 0.30:
        p -= 40; g.append(f"cümle içi takılma {s['en_uzun_cumle_ici_sessizlik']:.2f}s")
    t = s["gereken_tempo"]
    if t > 1.18:
        p -= 18 + 400 * (t - 1.18)
    elif t > 1.0:
        p -= 100 * (t - 1.0)
    elif not rep["hedef_sure"].get("en_az"):
        p -= 100 * (1.0 - t)  # hedeften kısa: sıkıştırma gerekmez ama okuma hedeflenenden hızlıdır
    en_az = rep["hedef_sure"].get("en_az")
    if en_az and s["dogal_sure"] < en_az:  # hedef aralığın altı: aceleci okuma (yavaşlatma yapılmadığı için düzeltilemez)
        p -= 20 * (en_az - s["dogal_sure"]) + 30 * max(0.0, en_az - 0.3 - s["dogal_sure"])
        g.append(f"aralığın altında ({s['dogal_sure']:.2f}s)")
    g.append(f"tempo×{t:.3f}")
    lo, hi = F0_YAYILIM_BANDI.get(rep["ses"], (3.0, 10.0))
    y = s.get("f0_yayilim_yt") or 0.0
    if y < lo:
        p -= 4 * (lo - y); g.append(f"tekdüze ({y:.1f} yt)")
    elif y > hi:
        p -= 4 * (y - hi); g.append(f"aşırı oynak ({y:.1f} yt)")
    if rep["ses"] == "egitmen" and s["son_f0_orani"] >= 1.06:
        p += 8; g.append("soru yükseliyor")
    if rep["ses"] == "fatura" and s["son_f0_orani"] <= 0.97:
        p += 4; g.append("düşerek bitiyor")
    p += 40 * s["avg_logprob"] + 10 * s["kelime_olasiligi_en_dusuk"] + 0.3 * min(s["snr_tahmini_db"], 40.0)
    if s.get("belirsiz_kelimeler") and len(rep["metin"].split()) >= 6:
        p -= 3 * len(s["belirsiz_kelimeler"]); g.append("belirsiz: " + ", ".join(s["belirsiz_kelimeler"]))
    if s["ozel_durak_ham"] and max(s["ozel_durak_ham"]) >= 0.08:
        p += 12; g.append("özel durak doğal")
    return round(p, 2), "; ".join(g)


def cmd_cekimler(args) -> dict:
    cfg = json.loads(Path(args.metinler).read_text(encoding="utf-8"))
    kok = Path(args.cekimler)
    qa = {}
    for rep in cfg["replikler"]:
        if args.id and rep["id"] not in args.id:
            continue
        liste = [cekim_analiz(p, rep, cfg) for p in sorted((kok / rep["id"]).glob(f"{rep['id']}__*.wav"))]
        liste.sort(key=lambda s: -s["puan"])
        qa[rep["id"]] = liste
        for s in liste:
            print(f"{s['dosya']:44s} puan={s['puan']:8.1f} eşleşme={'evet' if s['asr_eslesme'] else 'HAYIR':5s} "
                  f"doğal={s.get('dogal_sure', 0):5.2f}s tempo×{s.get('gereken_tempo', 0):.2f} "
                  f"f0={s.get('f0_median')} yt={s.get('f0_yayilim_yt')} | {s.get('gerekce', '')}"
                  + ("" if s["asr_eslesme"] else f" | ASR: {s['asr_metin']}"), flush=True)
    hedef = kok / "qa.json"
    eski = json.loads(hedef.read_text(encoding="utf-8")) if hedef.exists() else {}
    eski.update(qa)
    hedef.write_text(json.dumps(eski, ensure_ascii=False, indent=1), encoding="utf-8")
    return eski


# ----------------------------------------------------------------------------- seçim
def etiket_sec(cfg: dict, qa: dict, ses: str, zorla: str | None) -> str | None:
    """Aynı sesin tüm replikleri AYNI ayar etiketiyle (aynı referans + ayar) seçilir: ses kimliği tek kişi kalsın.
    Tüm repliklerde geçerli (puan > −100) çekimi olan etiketler arasından toplam puanı en yüksek olan."""
    idler = [r["id"] for r in cfg["replikler"] if r["ses"] == ses and r["id"] in qa]
    if zorla:
        return zorla
    toplamlar = {}
    for et in {s["etiket"] for i in idler for s in qa[i]}:
        en_iyiler = [max((s["puan"] for s in qa[i] if s["etiket"] == et), default=-1e9) for i in idler]
        if min(en_iyiler) > -100:
            toplamlar[et] = sum(en_iyiler)
    return max(toplamlar, key=toplamlar.get) if toplamlar else None


def sigdir(dogal: np.ndarray, rep: dict, cfg: dict, gecici: Path, vo_dir: Path) -> tuple[np.ndarray, float, list[dict], dict]:
    """Doğal sürümü hedef süreye sığdırır (rubberband, en çok `sikistirma_ust_siniri`), özel durakları doğrular."""
    sr = SR_CIKTI
    ust = float(cfg.get("sikistirma_ust_siniri", 1.18))
    hedef = hedef_sure(rep)
    tempo = min(ust, max(1.0, len(dogal) / sr / hedef))
    for _ in range(4):
        y = olcum.kirp(olcum.tempo_uygula(dogal, sr, tempo, gecici), sr) if tempo > 1.0005 else dogal.copy()
        a, kel = _asr_dizi(y, rep, gecici)
        degisti = False
        for g in reversed(araliklar(kel)):
            oz = ozel_durak(rep, g)
            if oz and not (oz[0] + 0.01 <= g["t1"] - g["t0"] <= oz[1] - 0.01):
                y = olcum.aralik_ayarla(y, sr, g["t0"], g["t1"], 0.5 * (oz[0] + oz[1]))
                degisti = True
        if degisti:
            a, kel = _asr_dizi(y, rep, gecici)
        sure = len(y) / sr
        if sure <= rep["hedef_sure"]["en_fazla"] + 0.002 or tempo >= ust - 1e-6:
            break
        tempo = min(ust, tempo * sure / hedef)
    return y, tempo, kel, a


def _asr_dizi(y: np.ndarray, rep: dict, gecici: Path) -> tuple[dict, list[dict]]:
    gecici.mkdir(parents=True, exist_ok=True)
    yol = gecici / f"_asr_{rep['id']}.wav"
    olcum.yaz(yol, y, SR_CIKTI)
    a = asr(yol, onbellek=False)
    yol.unlink(missing_ok=True)
    return a, sinirlari_duzelt(kelimeleri_esle(rep["metin"], a["kelimeler"]), y, SR_CIKTI)


def klip_kaydi(rep: dict, y: np.ndarray, kel: list[dict], a: dict, dosya: str, **ek) -> dict:
    sr = SR_CIKTI
    sure = len(y) / sr
    bas, son = olcum.konusma_sinirlari(y, sr)
    ic = [(s0, s1) for s0, s1 in olcum.sessizlikler(y, sr) if s0 > bas and s1 < son]
    f0 = olcum.f0_olc(y, sr)
    kayit = {
        "id": rep["id"], "text": rep["metin"], "voice": rep["ses"], "file": dosya,
        "duration": round(sure, 3), **ek,
        "syllables": olcum.hece_say(rep["metin"]), "syllables_per_s": round(olcum.hece_say(rep["metin"]) / sure, 2),
        "f0_median": f0["f0_median"], "f0_p10": f0["f0_p10"], "f0_p90": f0["f0_p90"], "f0_spread_semitones": f0["f0_yayilim_yt"],
        "levels": olcum.seviye_olc(y, sr),
        "longest_internal_silence": round(max((s1 - s0 for s0, s1 in ic), default=0.0), 3),
        "internal_silences": [[round(s0, 3), round(s1, 3)] for s0, s1 in ic],
        "asr_text": a["metin"], "asr_match": olcum.ayni_metin(a["metin"], rep["metin"]),
        "asr_avg_logprob": round(a["avg_logprob"], 3),
        "words": [{"w": k["w"], "t0": round(k["t0"], 3), "t1": round(k["t1"], 3),
                   **({"approx": True} if k.get("tahmini") else {})} for k in kel],
    }
    # akla yatkınlık: hece başına süre 45 ms'den kısa ya da 450 ms'den uzun olan kelimeler işaretlenir
    kayit["word_timing_warnings"] = [
        k["w"] for k in kel
        if not (0.045 * max(1, olcum.hece_say(k["w"])) <= k["t1"] - k["t0"] <= 0.45 * max(1, olcum.hece_say(k["w"])) + 0.15)
    ]
    if rep.get("es"):
        kayit["pause_after_" + olcum.normallestir(rep["es"]["sonra"])] = next(
            (round(g["t1"] - g["t0"], 3) for g in araliklar(kel) if ozel_durak(rep, g)), None)
    return kayit


def sha1(yol: Path) -> str:
    return hashlib.sha1(yol.read_bytes()).hexdigest()


def cmd_sec(args) -> None:
    cfg = json.loads(Path(args.metinler).read_text(encoding="utf-8"))
    kok, vo_dir, gecici = Path(args.cekimler), Path(args.cikti), Path(args.gecici)
    vo_dir.mkdir(parents=True, exist_ok=True)
    qa = json.loads((kok / "qa.json").read_text(encoding="utf-8"))
    zorla = dict(z.split("=") for z in (args.etiket or []))
    zorla_cekim = dict(z.split("=") for z in (getattr(args, "cekim", None) or []))
    vo = _vo_oku(vo_dir, cfg)
    secilen_ve, isler = {}, []
    for ses in cfg["sesler"]:
        et = etiket_sec(cfg, qa, ses, zorla.get(ses))
        for rep in (r for r in cfg["replikler"] if r["ses"] == ses and r["id"] in qa and (not args.id or r["id"] in args.id)):
            adaylar = [s for s in qa[rep["id"]] if s["etiket"] == et and s["puan"] > -100]
            if not adaylar:
                print(f"!! {rep['id']}: geçerli çekim yok (etiket={et})", flush=True)
                continue
            sira = sorted(adaylar, key=lambda s: -s["puan"])
            if rep["id"] in zorla_cekim:  # elle seçim: --cekim <id>=<çekim dosya adı>
                sira = [s for s in qa[rep["id"]] if s["dosya"] == zorla_cekim[rep["id"]] and s["asr_eslesme"]] or sira
            for s in sira:  # en iyi çekim; sığdırılmış klibin dökümü tutmazsa sıradaki çekime geç
                yol = kok / rep["id"] / s["dosya"]
                x48 = olcum.yuksek_geciren(olcum.oku(yol, SR_CIKTI)[0], SR_CIKTI, cfg["ustalastirma"]["yuksek_gecirgen_hz"])
                x48 = kuyruk_kes(x48, SR_CIKTI, s.get("kuyruk_kesim"))
                x24, sr24 = olcum.oku(yol)
                x24 = kuyruk_kes(x24, sr24, s.get("kuyruk_kesim"))
                kel = sinirlari_duzelt(kelimeleri_esle(rep["metin"], asr(yol)["kelimeler"]), x24, sr24)
                dogal = dogal_kurgu(x48, SR_CIKTI, kel, rep)
                en_az = rep["hedef_sure"].get("en_az")
                if en_az and len(dogal) / SR_CIKTI <= rep["hedef_sure"]["en_fazla"]:
                    y, tempo = dogal.copy(), 1.0  # aralıkta ya da daha kısa: asla yavaşlatma, doğal bırak
                    a, kelf = _asr_dizi(y, rep, gecici)
                else:
                    y, tempo, kelf, a = sigdir(dogal, rep, cfg, gecici, vo_dir)
                if olcum.ayni_metin(a["metin"], rep["metin"]):
                    break
                print(f"   {rep['id']}: {s['dosya']} sığdırılınca döküm tutmadı ({a['metin']!r}); sıradaki çekim deneniyor", flush=True)
            isler.append((rep, s, et, yol, dogal, y, tempo, kelf, a))
    eski_hedef = vo.get("mastering", {}).get("loudness_target_lufs")
    hedef_l = ortak_lufs([k for i in isler for k in (i[4], i[5])], SR_CIKTI, cfg)
    if args.id and eski_hedef is not None:
        hedef_l = eski_hedef  # kısmi çalıştırmada önceki ortak hedef korunur
    vo["mastering"] = {"highpass_hz": cfg["ustalastirma"]["yuksek_gecirgen_hz"], "loudness_target_lufs": hedef_l,
                       "peak_ceiling_dbfs": cfg["ustalastirma"]["tepe_ust_siniri_dbfs"], "note": "gain only; no EQ/compression/limiting"}
    for rep, s, et, yol, dogal, y, tempo, kelf, a in isler:
        tepe_s = cfg["ustalastirma"]["tepe_ust_siniri_dbfs"]
        dogal_m, _ = ustalastir(dogal, SR_CIKTI, hedef_l, tepe_s)
        y_m, kazanc = ustalastir(y, SR_CIKTI, hedef_l, tepe_s)
        olcum.yaz(vo_dir / f"{rep['id']}_dogal.wav", dogal_m, SR_CIKTI)
        olcum.yaz(vo_dir / f"{rep['id']}.wav", y_m, SR_CIKTI)
        kayit = klip_kaydi(
            rep, y_m, kelf, a, f"{rep['id']}.wav",
            natural_file=f"{rep['id']}_dogal.wav", natural_duration=round(len(dogal_m) / SR_CIKTI, 3),
            tempo=round(tempo, 4), target=rep["hedef_sure"],
            within_target=bool(len(y_m) / SR_CIKTI <= rep["hedef_sure"]["en_fazla"] + 0.002
                               and len(y_m) / SR_CIKTI >= rep["hedef_sure"].get("en_az", 0) - 0.002),
        )
        kayit["source"] = {"engine": cfg["motor"]["ad"], "take": s["dosya"], "label": et, "seed": s["tohum"],
                           "settings": s["ayar"], "score": s["puan"], "score_notes": s["gerekce"],
                           "gain_db": round(kazanc, 2)}
        kayit["sha1"] = sha1(vo_dir / f"{rep['id']}.wav")
        vo["clips"][rep["id"]] = kayit
        ve = yol.with_suffix(".ve.npy")
        if ve.exists():
            secilen_ve[rep["id"]] = np.load(ve)
        print(f"{rep['id']}: {s['dosya']} doğal={kayit['natural_duration']:.2f}s → {kayit['duration']:.2f}s "
              f"(tempo×{tempo:.3f}) hedef={rep['hedef_sure']} eşleşme={kayit['asr_match']} "
              f"f0={kayit['f0_median']} hece/s={kayit['syllables_per_s']}", flush=True)
    # kimlik benzerliği: bu çalıştırmada işlenmeyenler dahil, vo.json'daki TÜM seçili çekimlerin gömmeleriyle
    for i, c in vo["clips"].items():
        ve = (kok / i / str((c.get("source") or {}).get("take", "-"))).with_suffix(".ve.npy")
        if i not in secilen_ve and ve.exists():
            secilen_ve[i] = np.load(ve)
    if len(secilen_ve) > 1:
        vo["speaker_similarity"] = _kimlik(cfg, secilen_ve)
    _vo_yaz(vo_dir, vo, cfg)


def _kimlik(cfg: dict, ve: dict) -> dict:
    """Chatterbox konuşmacı kodlayıcısı gömmeleri arasında kosinüs benzerliği (1 = aynı ses)."""
    def cos(a, b):
        return float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-12))
    ses = {r["id"]: r["ses"] for r in cfg["replikler"]}
    ids = sorted(ve)
    cift = {f"{a}~{b}": round(cos(ve[a], ve[b]), 3) for i, a in enumerate(ids) for b in ids[i + 1:]}
    ayni = [v for k, v in cift.items() if ses[k.split("~")[0]] == ses[k.split("~")[1]]]
    farkli = [v for k, v in cift.items() if ses[k.split("~")[0]] != ses[k.split("~")[1]]]
    return {"method": "cosine similarity of Chatterbox voice-encoder embeddings of the selected raw takes",
            "same_voice_min": round(min(ayni), 3) if ayni else None, "same_voice_mean": round(float(np.mean(ayni)), 3) if ayni else None,
            "different_voice_max": round(max(farkli), 3) if farkli else None, "pairs": cift}


# ---------------------------------------------------------------------------- hizala
def _vo_oku(vo_dir: Path, cfg: dict) -> dict:
    """vo.json → iç yapı {"clips": {id: kayıt}, ...meta}. Dosyada üst düzey anahtarlar klip id'leridir; meta `_meta` altındadır."""
    p = vo_dir / "vo.json"
    if p.exists():
        d = json.loads(p.read_text(encoding="utf-8"))
        meta = d.get("_meta", {})
        return {"clips": {k: v for k, v in d.items() if k != "_meta" and isinstance(v, dict)},
                **{k: v for k, v in meta.items() if k in ("mastering", "speaker_similarity")}}
    return {"clips": {}}


def _vo_yaz(vo_dir: Path, vo: dict, cfg: dict) -> None:
    sira = [r["id"] for r in cfg["replikler"]]
    meta = {
        "format": {"sample_rate": SR_CIKTI, "channels": 1, "subtype": "PCM_24", "times": "seconds from clip start"},
        "asr": "faster-whisper large-v3 (int8, language=tr, no prompt); word boundaries snapped to energy; asr_match compares "
               "lower-cased text without punctuation and without spaces (clitic da/de written attached or separate sounds identical)",
        "fields": "duration = fitted clip <id>.wav; natural_duration = <id>_dogal.wav; tempo = rubberband factor applied to the natural clip",
        "order": [i for i in sira if i in vo["clips"]],
        **{k: v for k, v in vo.items() if k in ("mastering", "speaker_similarity")},
    }
    cikti = {"_meta": meta, **{i: vo["clips"][i] for i in sira if i in vo["clips"]}}
    (vo_dir / "vo.json").write_text(json.dumps(cikti, ensure_ascii=False, indent=1), encoding="utf-8")


def cmd_hizala(args) -> None:
    """ses/cikti/vo/ içindeki <id>.wav dosyalarını (hangi kaynaktan gelirse gelsin) yeniden ölçer ve hizalar."""
    cfg = json.loads(Path(args.metinler).read_text(encoding="utf-8"))
    vo_dir, gecici = Path(args.vo), Path(args.gecici)
    vo = _vo_oku(vo_dir, cfg)
    for rep in cfg["replikler"]:
        if args.id and rep["id"] not in args.id:
            continue
        yol = vo_dir / f"{rep['id']}.wav"
        if not yol.exists():
            print(f"-- {rep['id']}: dosya yok, atlandı")
            continue
        eski = vo["clips"].get(rep["id"], {})
        degismis = eski.get("sha1") != sha1(yol)
        y, _ = olcum.oku(yol, SR_CIKTI)  # başka örnekleme hızı/kanal sayısı da kabul edilir
        a, kel = _asr_dizi(y, rep, gecici)
        dogal = vo_dir / f"{rep['id']}_dogal.wav"
        ek = {
            "natural_file": dogal.name if dogal.exists() else None,
            "natural_duration": round(len(olcum.oku(dogal)[0]) / olcum.oku(dogal)[1], 3) if dogal.exists() else None,
            "tempo": eski.get("tempo") if not degismis else None,
            "target": rep["hedef_sure"],
            "within_target": bool(rep["hedef_sure"].get("en_az", 0) - 0.002 <= len(y) / SR_CIKTI <= rep["hedef_sure"]["en_fazla"] + 0.002),
        }
        kayit = klip_kaydi(rep, y, kel, a, yol.name, **ek)
        kayit["source"] = eski.get("source") if not degismis else {"engine": "external / replaced clip", "note": "yerine konmuş klip; tempo bilinmiyor"}
        kayit["sha1"] = sha1(yol)
        vo["clips"][rep["id"]] = kayit
        print(f"{rep['id']}: {kayit['duration']:.2f}s hedef={rep['hedef_sure']} sığıyor={kayit['within_target']} "
              f"eşleşme={kayit['asr_match']} {'(DEĞİŞMİŞ KLİP)' if degismis else ''}"
              + ("" if kayit["asr_match"] else f" | ASR: {a['metin']}"), flush=True)
    if any(not c.get("source", {}).get("take") for c in vo["clips"].values()):
        vo.pop("speaker_similarity", None)  # dış klip varsa eski benzerlik ölçümü geçersiz
    _vo_yaz(vo_dir, vo, cfg)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--metinler", default=str(BURASI / "metinler.json"))
    ap.add_argument("--gecici", default=os.environ.get("TTS_TMP", "/tmp"))
    sub = ap.add_subparsers(dest="komut", required=True)
    a = sub.add_parser("cekimler"); a.add_argument("--cekimler", required=True); a.add_argument("--id", nargs="*")
    b = sub.add_parser("sec"); b.add_argument("--cekimler", required=True); b.add_argument("--cikti", default=str(VO_VARSAYILAN))
    b.add_argument("--id", nargs="*"); b.add_argument("--etiket", nargs="*", help="ses=etiket (seçimi zorla)")
    b.add_argument("--cekim", nargs="*", help="id=çekim_dosyası.wav (puanı yok sayıp bu çekimi kullan)")
    c = sub.add_parser("hizala"); c.add_argument("--vo", default=str(VO_VARSAYILAN)); c.add_argument("--id", nargs="*")
    args = ap.parse_args()
    {"cekimler": cmd_cekimler, "sec": cmd_sec, "hizala": cmd_hizala}[args.komut](args)


if __name__ == "__main__":
    sys.exit(main())
