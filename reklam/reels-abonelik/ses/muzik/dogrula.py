#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Rango reklamı — miks doğrulaması: kimse dinleyemediği için sonuç nesnel ölçümlerle denetlenir.

    python dogrula.py [--kurgu kurgu.json] [--cikti KLASOR] [--vo-dir KLASOR] [--hizli] [--resimsiz]

`miks.py`'nin yazdığı dosyaları (miks.wav, muzik.wav, sfx.wav, vo.wav) okur, müziği kurgudan yeniden
üretip (belirlenimli) çalgı katmanlarını inceler ve şunları sınar (--kurgu verilmezse miks.py'nin çıktı
klasörüne koyduğu kurgu kopyası, miks-kurgu.json, kullanılır):

  dosya biçimi ve süre · miksin güncelliği (kurgu ya da seslendirme miksten sonra değiştiyse KALDI) ·
  kırpma yok / gerçek tepe · bütünleşik yükseklik · baş ve son temizliği ·
  müzik girişinden önce müzik yolunda sessizlik · dur-kalk penceresi · kapanış zilinin notaları ve anları ·
  son akor · vuruşların salınımlı ızgaraya oturması ve tempo · bas notalarının tonda olması ·
  oktav dengesi (2–5 kHz'in dizginlenmesi) · stereo bağıntı / mono uyumu / peslerin mono oluşu ·
  DC ve 20 Hz altı · konuşma–altyapı marjı (3 s'lik marj ve yatak tepesi; tam + telefon) · katmanların toplamı = miks ·
  yeniden üretimde aynı sonuç (--hizli ile atlanır).

Çıktılar (--cikti içine): miks-dogrulama.json ve miks-spektrogram.png (--resimsiz ile atlanır).
Bütün sınamalar geçerse çıkış kodu 0, yoksa 1.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

import ortak as o          # ilk: numpy yüklenmeden önce iş parçacığı sınırlarını (≤ 2) koyar

import numpy as np
import soundfile as sf
from scipy import signal

import miks as miks_modulu
import muzik
import olcum
from ortak import SR

BURASI = os.path.dirname(os.path.abspath(__file__))
NOTA_ADLARI = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")


class Sinamalar:
    def __init__(self):
        self.liste: list[dict] = []

    def ekle(self, ad: str, gecti: bool, olculen, beklenen: str, ayrinti=None) -> bool:
        self.liste.append(dict(ad=ad, gecti=bool(gecti), olculen=olculen, beklenen=beklenen, ayrinti=ayrinti))
        return bool(gecti)

    @property
    def hepsi(self) -> bool:
        return all(s["gecti"] for s in self.liste)


def _db(v, taban=1e-12) -> float:
    return float(o.lin2db(v, taban))


def _tepe_db(x) -> float:
    return _db(np.max(np.abs(x))) if len(x) else -240.0


def _kes(x, a: float, b: float):
    return x[max(int(round(a * SR)), 0): max(int(round(b * SR)), 0)]


def _yuv(v, n=2):
    return olcum._yuvarla(v, n)


# ----------------------------------------------------------------------------- sınamalar


def dosya_sinamalari(S: Sinamalar, cikti: str, kurgu: dict) -> dict:
    sure = float(kurgu["sure"])
    n = int(round(sure * SR))
    ses = {}
    for ad in ("miks", "muzik", "sfx", "vo"):
        yol = os.path.join(cikti, f"{ad}.wav")
        b = sf.info(yol)
        x, _ = sf.read(yol, dtype="float64", always_2d=True)
        ses[ad] = x
        tamam = b.samplerate == SR and b.channels == 2 and b.frames == n and (ad != "miks" or b.subtype == "PCM_24")
        S.ekle(f"dosya: {ad}.wav", tamam,
               f"{b.samplerate} Hz, {b.channels} kanal, {b.subtype}, {b.frames} örnek = {b.frames / b.samplerate:.6f} s",
               f"{SR} Hz, 2 kanal, {n} örnek (tam {sure:g} s)" + (", PCM_24" if ad == "miks" else ""))
    return ses


def duzey_sinamalari(S: Sinamalar, ses: dict, cikti: str, A: dict) -> dict:
    x = ses["miks"]
    ornek_tepe = _tepe_db(x)
    tp = o.gercek_tepe_db(x, 8)
    ff = olcum.ffmpeg_ebur128(os.path.join(cikti, "miks.wav")) or {}
    S.ekle("kırpma yok (örnek tepe)", ornek_tepe < -0.5 and float(np.mean(np.abs(x) >= 0.999)) == 0.0,
           f"{ornek_tepe:.2f} dBFS", "< −0,5 dBFS, tam ölçekte örnek yok")
    S.ekle("gerçek tepe", tp <= A["tavan_dbtp"] + 0.005 and (ff.get("gercek_tepe_dbtp") is None or ff["gercek_tepe_dbtp"] <= A["tavan_dbtp"] + 0.05),
           f"{tp:.2f} dBTP (8× örnekleme); ffmpeg: {ff.get('gercek_tepe_dbtp')}", f"≤ {A['tavan_dbtp']:.1f} dBTP")
    l = o.lufs(x)
    try:
        import pyloudnorm
        pyl = float(pyloudnorm.Meter(SR).integrated_loudness(x))
    except Exception:                                          # pyloudnorm isteğe bağlı
        pyl = None
    olc = [v for v in (l, pyl, ff.get("lufs")) if v is not None]
    S.ekle("bütünleşik yükseklik", all(abs(v - A["hedef_lufs"]) <= 0.5 for v in olc),
           f"{l:.2f} LUFS (kendi ölçer); pyloudnorm: {_yuv(pyl)}; ffmpeg ebur128: {ff.get('lufs')}",
           f"{A['hedef_lufs']:.1f} ± 0,5 LUFS")
    S.ekle("baş temiz", float(np.abs(x[0]).max()) < 1e-6 and _tepe_db(x[: SR // 4000]) < -30.0,
           f"ilk örnek {float(np.abs(x[0]).max()):.1e}; ilk 0,25 ms tepe {_tepe_db(x[: SR // 4000]):.1f} dBFS, ilk 5 ms tepe {_tepe_db(x[: SR // 200]):.1f} dBFS",
           "ilk örnek 0 ve ilk 0,25 ms < −30 dBFS (sıfırdan yumuşak giriş, tıkırtı yok)")
    son = {ad: _tepe_db(y[-SR // 10:]) for ad, y in ses.items()}
    S.ekle("son 100 ms sessiz", all(v <= -120.0 for v in son.values()),
           ", ".join(f"{ad} {v:.0f} dBFS" for ad, v in son.items()), "bütün dosyalarda ≤ −120 dBFS (sayısal sessizlik)")
    # sönüş: miksin son saniyelerdeki 50 ms'lik RMS düzeyleri; güvenlik kapanışı (son 200→120 ms) duyulur bir şeyi kesmemeli
    n = len(x)
    inis = {}
    for geri in (2.0, 1.5, 1.0, 0.5, 0.3, 0.2):
        seg = x[n - int(geri * SR): n - int(geri * SR) + SR // 20]
        inis[f"-{geri:g}s"] = _yuv(_db(np.sqrt(np.mean(seg ** 2))), 1)
    kesilen = _db(np.sqrt(np.mean(x[n - int(0.30 * SR): n - int(0.20 * SR)] ** 2)))
    S.ekle("bitişte kesilen ses yok", kesilen <= -35.0,
           f"son 300–200 ms arası {kesilen:.1f} dBFS RMS; miksin inişi: " + " → ".join(f"{k} {inis[k]:.1f}" for k in inis) + " dBFS (50 ms RMS)",
           "≤ −35 dBFS (sondaki güvenlik kapanışına gelmeden her şey sönmüş olmalı)")
    kanal_dc = [float(c) for c in x.mean(axis=0)]
    S.ekle("DC yok", max(abs(c) for c in kanal_dc) < 1e-4, f"sol {kanal_dc[0]:.1e}, sağ {kanal_dc[1]:.1e}", "|ortalama| < 1e−4")
    return dict(lufs=l, tp=tp, ffmpeg=ff, inis=inis)


def muzik_yolu_sinamalari(S: Sinamalar, ses: dict, h: muzik.Harita, kurgu: dict, ham_muzik: np.ndarray) -> None:
    n = len(ham_muzik)
    adimlar = (1.0, 0.8, 0.6, 0.45, 0.35, 0.25, 0.18)
    dz = [_db(np.sqrt(np.mean(ham_muzik[n - int(g * SR): n - int(g * SR) + SR // 20] ** 2))) for g in adimlar]
    S.ekle("son akor doğal sönüyor (müzik)", all(b <= a + 0.5 for a, b in zip(dz, dz[1:])) and dz[-1] <= dz[0] - 30.0 and dz[0] > -60.0,
           " → ".join(f"−{g:g} s: {v:.1f}" for g, v in zip(adimlar, dz)) + " dBFS (ham müzik, 50 ms RMS)",
           "son 1 s boyunca tekdüze azalan düzey (≥ 30 dB iniş); son akor −1 s'de hâlâ duyuluyor (> −60 dBFS)")
    m = ses["muzik"]
    once = _tepe_db(_kes(m, 0.0, h.t_giris - 0.002))
    ilk = np.flatnonzero(np.abs(m).max(axis=1) > 10 ** (-70 / 20))
    t_ilk = float(ilk[0]) / SR if len(ilk) else None
    S.ekle("müzik girişinden önce müzik yolu sessiz", once <= -120.0 and t_ilk is not None and -0.002 <= t_ilk - h.t_giris <= 0.05,
           f"0 … {h.t_giris - 0.002:.3f} s tepe {once:.0f} dBFS; müzik yolunda ilk ses {t_ilk if t_ilk is None else round(t_ilk, 4)} s",
           f"≤ −120 dBFS; ilk ses muzik_giris = {h.t_giris:g} s'de (+0…50 ms)")
    for i, d in enumerate(kurgu.get("muzik_dur", []) or []):
        t0, t1 = float(d["t0"]), float(d["t1"])
        es = [(a, b) for a, b in h.durlar if abs(a - t0) < 1e-6]
        if not es:
            S.ekle(f"dur-kalk {i + 1}", False, "haritada karşılığı yok", f"{t0:g}–{t1:g} s penceresinde sessizlik")
            continue
        t_don = es[0][1]
        ic = _tepe_db(_kes(m, t0 + 0.075, t_don - 0.004))
        kur = _db(np.sqrt(np.mean(_kes(m, t0, t1) ** 2)))
        once_db = _db(np.sqrt(np.mean(_kes(m, t0 - 1.0, t0) ** 2)))
        sonra = np.flatnonzero(np.abs(_kes(m, t_don - 0.004, t_don + 0.2)).max(axis=1) > 10 ** (-60 / 20))
        t_gir = t_don - 0.004 + float(sonra[0]) / SR if len(sonra) else None
        # dönüş, pencerenin hemen ardındaki `dogru_akor` efektine eşlendiyse: orkestranın "bir"i akorla birlikte mi?
        j = next(n for n, (a_, _) in enumerate(h.durlar) if abs(a_ - t0) < 1e-6)
        akor = sorted(float(e["t"]) for e in kurgu.get("sfx", []) or []
                      if e.get("ad") == "dogru_akor" and t1 - 1e-6 <= float(e["t"]) <= t1 + 0.15)
        esli = j < len(h.dur_esli) and h.dur_esli[j] and bool(akor)
        akor_tamam = (not esli) or (t_gir is not None and abs(t_gir - akor[0]) <= 0.035)
        S.ekle(f"dur-kalk {i + 1}: pencere sessiz, dönüş vuruşta",
               ic <= -120.0 and -1e-6 <= t_don - t1 < h.spb + 1e-6 and t_gir is not None and abs(t_gir - t_don) < 0.02
               and akor_tamam,
               f"{t0 + 0.075:.3f}–{t_don:.3f} s tepe {ic:.0f} dBFS; kurgu penceresi ({t0:g}–{t1:g}) RMS {kur:.1f} dBFS "
               f"(öncesindeki 1 s: {once_db:.1f}); dönüş {t_gir if t_gir is None else round(t_gir, 4)} s (ızgara: {t_don:.4f})"
               + (f"; dogru_akor efekti {akor[0]:.3f} s'de (Δ {1000 * (t_gir - akor[0]):+.1f} ms)" if esli and t_gir is not None else ""),
               f"t0'dan 75 ms sonra ≤ −120 dBFS; dönüş t1 = {t1:g} s'de ya da hemen sonraki vuruşta (< 1 vuruş = {h.spb:.3f} s)"
               + ("; hemen ardındaki dogru_akor ile birlikte (|Δ| ≤ 35 ms)" if esli else ""))


def kapanis_sinamalari(S: Sinamalar, ses: dict, h: muzik.Harita, kurgu: dict, katman: dict) -> dict:
    k = h.kap
    bilgi = {}
    if k["zil_ding"] is None:
        S.ekle("kapanış zili", True, "kurguda kapanis.zil_ding yok — atlandı", "—")
    else:
        sonuc = []
        tamam = True
        for ad, nota, t_bek in (("ding", "E5", k["zil_ding"]), ("dong", "C5", k["zil_dong"])):
            f0 = float(o.nota_hz(nota))
            b = olcum.ton_baslangici(ses["sfx"], f0, t_bek)
            if b is None:
                tamam = False
                sonuc.append(f"{ad}: {nota} bulunamadı")
                continue
            fo = olcum.tepe_frekansi(_kes(ses["sfx"], b[0] + 0.03, b[0] + 0.38), f0)
            sent = 1200.0 * np.log2(fo / f0) if fo else None
            tamam &= abs(b[0] - t_bek) <= 0.012 and sent is not None and abs(sent) <= 8.0
            sonuc.append(f"{ad}: {nota} {b[0]:.4f} s (kurgu {t_bek:g}; Δ {1000 * (b[0] - t_bek):+.1f} ms), "
                         f"{fo:.2f} Hz ({sent:+.1f} sent)")
            bilgi[ad] = dict(t=b[0], hz=fo, sent=sent)
        S.ekle("kapanış zili: E5 → C5, kurgu anlarında", tamam, "; ".join(sonuc), "|Δt| ≤ 12 ms, |perde sapması| ≤ 8 sent (efekt yolunda)")
        # aynı tını: açılıştaki üreteçle (efektler.kapi_zili) birebir aynı sinyal mi?
        import efektler
        z = efektler.uret("kapi_zili", siddet=k["zil_siddet"], aralik=k["aralik"])
        i0 = int(round(k["zil_ding"] * SR))
        uz = min(len(z), int(1.2 * SR), len(ses["sfx"]) - i0)
        a_, b_ = o.mono(katman["zil"][i0:i0 + uz]), o.mono(z[:uz])
        ilinti = float(np.sum(a_ * b_) / (np.sqrt(np.sum(a_ ** 2) * np.sum(b_ ** 2)) + 1e-20))
        acilis = [e for e in kurgu.get("sfx", []) if e.get("ad") == "kapi_zili"]
        ar_acilis = float(acilis[0].get("aralik", 0.42)) if acilis else None
        S.ekle("kapanış zili açılıştaki kapı ziliyle aynı üreteç/tını", ilinti > 0.98,
               f"üreteç çıktısıyla ilinti {ilinti:.4f}; nota aralığı {k['aralik']:.3f} s"
               + (f" (açılıştaki zil: {ar_acilis:.3f} s)" if ar_acilis is not None else " (kurguda açılış zili yok)"),
               "ilinti > 0,98 (aynı sinyal; yalnız sondaki yumuşak kapanış farkı)")
    # orkestranın yanıtı ve son akor
    sa = k["son_akor"]
    m = ses["muzik"]
    dav = olcum.vuruslar(katman["davul"], f1=1500.0, esik_db=-36.0)
    # kapanışın ilk akoru (Fmaj7): haritadaki anında mı, zilin "ding"inden sonraya kalmıyor mu?
    ilk = dav[np.argmin(np.abs(dav - h.t_son))] if len(dav) else None
    zd = k["zil_ding"]
    S.ekle("kapanışın ilk akoru yerinde (zilden önce ya da zille birlikte)",
           ilk is not None and abs(ilk - h.t_son) <= 0.012 and (zd is None or h.t_son <= zd + 0.05 + 1e-6),
           (f"davul vuruşu {ilk:.4f} s (harita {h.t_son:.4f}; Δ {1000 * (ilk - h.t_son):+.1f} ms)" if ilk is not None else "davul vuruşu yok")
           + ("" if zd is None else f"; zil ding {zd:.4f} s → akor dingden {1000 * (zd - h.t_son):.0f} ms önce"
              + (" (birlikte)" if k.get("ilk_akor_zille_birlikte") else ""))
           + f"; kurgudaki kapanış kesmesi {k['t_kurgu']:.3f} s (sapma {k['sapma']:+.3f} s)",
           "|Δt| ≤ 12 ms; akor ding + 50 ms'den geç değil")
    yakin = dav[np.argmin(np.abs(dav - sa))] if len(dav) else None
    c6 = olcum.ton_baslangici(m, float(o.nota_hz("C6")), sa, ara=0.25)
    sonuc = [f"davul vuruşu {yakin:.4f} s (Δ {1000 * (yakin - sa):+.1f} ms)" if yakin is not None else "davul vuruşu yok"]
    tamam = yakin is not None and abs(yakin - sa) <= 0.012
    if c6:
        sonuc.append(f"çan C6 {c6[0]:.4f} s (Δ {1000 * (c6[0] - sa):+.1f} ms)")
        tamam &= abs(c6[0] - sa) <= 0.015
    else:
        tamam = False
    if k["yanit"] is not None:
        e6 = olcum.ton_baslangici(m, float(o.nota_hz("E6")), k["yanit"], ara=0.2)
        if e6:
            sonuc.append(f"orkestranın E'si (çan E6) {e6[0]:.4f} s (beklenen {k['yanit']:.4f}; Δ {1000 * (e6[0] - k['yanit']):+.1f} ms)")
            tamam &= abs(e6[0] - k["yanit"]) <= 0.015
        else:
            tamam = False
            sonuc.append("orkestranın E'si bulunamadı")
    S.ekle("son akor kurgu anında (kapanis.son_akor)", tamam, "; ".join(sonuc), f"son_akor = {sa:g} s, |Δt| ≤ 12–15 ms")
    # son akorun sesleri: güçlü tayf tepeleri Do majör pentatonikte mi (C6/9), kök Do mu?
    seg = o.mono(_kes(m, sa + 0.25, min(sa + 1.25, h.sure - 0.5)))
    if len(seg) > SR // 4:
        N = 1 << 17
        F = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), N))
        f = np.fft.rfftfreq(N, 1.0 / SR)
        sec = (f >= 55.0) & (f <= 1100.0)
        tepe, _ = signal.find_peaks(F * sec, height=F[sec].max() * 10 ** (-24 / 20), distance=int(8.0 / (f[1] - f[0])))
        notalar, dogusken = [], []
        for i in tepe:
            y0, y1, y2 = np.log(F[i - 1] + 1e-20), np.log(F[i] + 1e-20), np.log(F[i + 1] + 1e-20)
            fi = (i + 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2 + 1e-20)) * SR / N
            mm = 69 + 12 * np.log2(fi / 440.0)
            # eşit düzenli bir perdeden > 20 sent uzaktaki tepe çalınan nota değil, bas sesinin doğuşkanıdır (ör. 7. doğuşkan)
            (notalar if abs(mm - round(mm)) <= 0.20 else dogusken).append((int(round(mm)), fi))
        midi = sorted({n for n, _ in notalar})
        siniflar = {n % 12 for n in midi}
        adlar = [o.midi_ad(n) for n in midi]
        pent = {0, 2, 4, 7, 9}
        S.ekle("son akor Do majör (C6/9), kök Do", bool(midi) and siniflar <= pent and {0, 4, 7} <= siniflar and midi[0] % 12 == 0,
               f"güçlü tepeler (−24 dB'ye kadar): {' '.join(adlar)}"
               + (f"; nota sayılmayan doğuşkan tepeleri: {', '.join(f'{fi:.0f} Hz' for _, fi in dogusken)}" if dogusken else ""),
               "yalnız C D E G A sesleri; C, E, G var; en pes ses C")
        bilgi["son_akor_notalari"] = adlar
    return bilgi


def izgara_sinamalari(S: Sinamalar, h: muzik.Harita, katman: dict) -> dict:
    """Davul vuruşları salınımlı 16'lık ızgaraya oturuyor mu? Izgara doğrudan kurgudan: t_d0 + (k + kesir)·vuruş."""
    dav = olcum.vuruslar(katman["davul"], f1=1500.0, esik_db=-36.0)    # 1,5 kHz üstü: vuruşların tık/çıtırtı kısmı
    dav = dav[(dav >= h.t_giris) & (dav < h.t_son - 0.02)]
    if len(dav) < 16:
        S.ekle("vuruşlar ızgarada", False, f"yalnız {len(dav)} vuruş bulundu", "en az 16 vuruş")
        return {}
    sw = h.sw
    kesirler = np.array([0.0, 0.5 * sw, 0.5, 0.5 + 0.5 * sw])
    duz = np.array([0.0, 0.25, 0.5, 0.75])
    konum = h.vurus_konumu(dav)                  # dur-kalk dönüşlerindeki ızgara kaymaları dahil

    def sapma(kes):
        taban = np.floor(konum)
        aday = (taban[:, None] + np.concatenate([kes, [1.0]])[None, :])
        j = np.argmin(np.abs(aday - konum[:, None]), axis=1)
        en = aday[np.arange(len(konum)), j]
        return (konum - en) * h.spb, j % 4, en

    d_sal, adim, en = sapma(kesirler)
    d_duz, _, _ = sapma(duz)
    ic = np.abs(d_sal) <= 0.012
    tek = (adim % 2 == 1) & ic
    # ölçülen salınım: tek 16'lıkların sekizlik içindeki yeri
    if tek.sum() >= 8:
        yer = ((konum[tek] * 2.0) % 1.0)
        olculen_sw = float(np.mean(yer))
    else:
        olculen_sw = None
    # tempo: ızgara konumu ↔ zaman doğrusunun eğimi
    kay = dav - h.t_d0 - konum * h.spb           # o vuruşa uygulanan ızgara kayması (s)
    egim, kesme = np.polyfit(en[ic], (dav - kay)[ic], 1)
    bpm = 60.0 / egim
    oran, oran_duz = float(np.mean(ic)), float(np.mean(np.abs(d_duz) <= 0.012))
    tamam = oran >= 0.97 and abs(bpm - h.bpm) <= 0.05 * h.bpm / 100.0 and (olculen_sw is None or abs(olculen_sw - sw) <= 0.012)
    S.ekle("vuruşlar salınımlı ızgarada, tempo doğru", tamam,
           f"{len(dav)} davul vuruşu; ızgaraya ±12 ms içinde: %{100 * oran:.1f} (düz 16'lık ızgaraya: %{100 * oran_duz:.1f}); "
           f"|sapma| ortanca {1000 * np.median(np.abs(d_sal)):.1f} ms, %95 {1000 * np.percentile(np.abs(d_sal), 95):.1f} ms; "
           f"ölçülen tempo {bpm:.2f} BPM; ölçülen salınım %{100 * olculen_sw:.1f}" if olculen_sw is not None else
           f"{len(dav)} vuruş; ±12 ms içinde %{100 * oran:.1f}; tempo {bpm:.2f}",
           f"≥ %97'si ±12 ms içinde; tempo {h.bpm:g} BPM (±%0,05); salınım %{100 * sw:.1f} (±1,2)")
    return dict(vurus_sayisi=int(len(dav)), izgarada_orani=oran, duz_izgarada_orani=oran_duz, bpm=float(bpm),
                salinim=olculen_sw, sapma_ortanca_ms=float(1000 * np.median(np.abs(d_sal))),
                sapma_y95_ms=float(1000 * np.percentile(np.abs(d_sal), 95)))


def bas_sinamalari(S: Sinamalar, h: muzik.Harita, katman: dict, olaylar) -> dict:
    """Bas notaları tonda mı (La minör / Do majör dizisi) ve akortlu mu?"""
    bas = o.mono(katman["bas"])
    dizi = set(muzik.LA_MINOR)
    # (1) olay anlarından yararlanarak: her uzun notanın sesten ölçülen perdesi
    olc = []
    for t, _, midi, sure, vel, olu in olaylar.bas:
        if olu or sure < 0.13:
            continue
        seg = bas[int((t + 0.04) * SR): int((t + min(sure, 0.30)) * SR)]
        f = olcum.perde(seg, 38.0, 220.0)
        if f:
            olc.append((69 + 12 * np.log2(f / 440.0), midi))
    olc = np.array(olc) if olc else np.zeros((0, 2))
    sapma = (olc[:, 0] - np.round(olc[:, 0])) * 100.0 if len(olc) else np.array([])
    sinif = np.round(olc[:, 0]).astype(int) % 12 if len(olc) else np.array([], dtype=int)
    tonda = float(np.mean([s in dizi for s in sinif])) if len(sinif) else 0.0
    dogru = float(np.mean(np.round(olc[:, 0]) == olc[:, 1])) if len(olc) else 0.0
    say = {NOTA_ADLARI[s]: int(np.sum(sinif == s)) for s in sorted(set(sinif.tolist()))}
    # (2) olaylardan bağımsız: 80 ms'lik çerçevelerde özilinti perdesi, yalnız kararlı çerçeveler
    cer, hop = int(0.08 * SR), int(0.04 * SR)
    esik = np.sqrt(np.mean(bas ** 2)) * 0.25
    kor_sinif = []
    for i in range(int(h.t_giris * SR), len(bas) - cer, hop):
        seg = bas[i:i + cer]
        if np.sqrt(np.mean(seg ** 2)) < esik:
            continue
        r = olcum.perde(seg, 38.0, 220.0, guc=True)
        if r and r[1] >= 0.93:
            mm = 69 + 12 * np.log2(r[0] / 440.0)
            if abs(mm - round(mm)) <= 0.25:
                kor_sinif.append(int(round(mm)) % 12)
    kor_tonda = float(np.mean([s in dizi for s in kor_sinif])) if kor_sinif else 0.0
    S.ekle("bas notaları tonda (La minör / Do majör) ve akortlu",
           len(olc) >= 10 and tonda >= 0.999 and dogru >= 0.97 and float(np.percentile(np.abs(sapma), 95)) <= 12.0 and kor_tonda >= 0.97,
           f"{len(olc)} uzun nota: %{100 * tonda:.1f}'i dizide, %{100 * dogru:.1f}'i yazılan nota; akort sapması ortanca "
           f"{np.median(np.abs(sapma)):.1f} sent, %95 {np.percentile(np.abs(sapma), 95):.1f} sent; dağılım {say}; "
           f"olaylardan bağımsız {len(kor_sinif)} kararlı çerçevenin %{100 * kor_tonda:.1f}'i dizide",
           "hepsi A B C D E F G; yazılan notayla ≥ %97 aynı; akort sapması %95 ≤ 12 sent; bağımsız çerçeveler ≥ %97 dizide")
    return dict(nota_sayisi=int(len(olc)), tonda_orani=tonda, dogru_orani=dogru, dagilim=say,
                bagimsiz_cerceve=len(kor_sinif), bagimsiz_tonda_orani=kor_tonda)


def tayf_sinamalari(S: Sinamalar, ses: dict, h: muzik.Harita, ham_muzik: np.ndarray) -> dict:
    mz = olcum.oktav_bantlari(_kes(ham_muzik, h.t_d0, h.t_son))
    mk = olcum.oktav_bantlari(ses["miks"])
    g = mz["1k_bandina_gore_db"]
    egim_tamam = (g["63"] >= g["250"] >= g["1000"] >= g["2000"] >= g["4000"] >= g["8000"] >= g["16000"]
                  and 4.0 <= g["63"] <= 15.0 and g["31.5"] < g["63"] - 12.0)
    S.ekle("müziğin oktav dengesi (peslerden tizlere düzgün iniş)", egim_tamam,
           "1 kHz bandına göre dB: " + ", ".join(f"{k}: {v:+.1f}" for k, v in g.items()),
           "63 ≥ 250 ≥ 1k ≥ 2k ≥ 4k ≥ 8k ≥ 16k; 63 Hz bandı 1 kHz'in +4…+15 dB üstünde; 31,5 Hz bandı 63'ün ≥ 12 dB altında")
    S.ekle("müzikte 2–5 kHz dizginli", mz["2k_5k_db_toplama_gore"] <= -12.0,
           f"2–5 kHz enerjisi toplamın {mz['2k_5k_db_toplama_gore']:.1f} dB altında (miks geneli: {mk['2k_5k_db_toplama_gore']:.1f} dB)",
           "müzikte ≤ −12 dB (konuşmanın anlaşılırlık bandı boş kalsın)")
    alt = {ad: olcum.oktav_bantlari(x)["20hz_alti_db_toplama_gore"] for ad, x in (("miks", ses["miks"]), ("muzik", ses["muzik"]))}
    S.ekle("20 Hz altında çöp yok", all(v <= -40.0 for v in alt.values()),
           ", ".join(f"{ad}: {v:.1f} dB" for ad, v in alt.items()) + " (toplam güce göre)", "≤ −40 dB")
    return dict(muzik=mz, miks=mk)


def stereo_sinamalari(S: Sinamalar, ses: dict) -> dict:
    cik = {}
    tamam = True
    for ad in ("miks", "muzik"):
        b = olcum.stereo_bagintisi(ses[ad])
        cik[ad] = b
        tamam &= b["genel"] > 0.5 and b["en_dusuk_yarim_saniye"] > 0.0 and b["mono_toplam_farki_lu"] > -1.5
    S.ekle("stereo bağıntı pozitif, mono uyumlu", tamam,
           "; ".join(f"{ad}: genel {b['genel']:.3f}, en düşük 0,5 s {b['en_dusuk_yarim_saniye']:.3f}, mono toplamda {b['mono_toplam_farki_lu']:+.2f} LU"
                     for ad, b in cik.items()),
           "genel > 0,5; hiçbir 0,5 s'lik pencerede ≤ 0 değil; mono toplam kaybı < 1,5 LU")
    m = ses["muzik"]
    orta, yan = m.mean(axis=1), (m[:, 0] - m[:, 1]) / 2.0
    oran = _db(np.sqrt(np.mean(o.alcak(yan, 120.0, 4) ** 2)) / (np.sqrt(np.mean(o.alcak(orta, 120.0, 4) ** 2)) + 1e-20))
    S.ekle("müziğin pesleri mono (< ~150 Hz)", oran <= -35.0, f"120 Hz altında yan/orta = {oran:.1f} dB", "≤ −35 dB")
    cik["pes_yan_orta_db"] = oran
    return cik


def marj_sinamalari(S: Sinamalar, ses: dict, A: dict) -> dict:
    olcer = olcum.MarjOlcer(ses["vo"])
    if not olcer.var:
        S.ekle("konuşma–altyapı marjı", True, "seslendirme yok — atlandı", "—")
        return {}
    r = olcer.rapor(ses["muzik"] + ses["sfx"], [])
    cik = {}
    tamam = True
    parca = []
    for tur in ("tam", "telefon"):
        k3, kt, k4 = r[tur]["3s"]["genel"], r[tur]["yatak_tepesi"]["genel"], r[tur]["400ms"]["genel"]
        cik[tur] = dict(kisa_3s=k3, yatak_tepesi=kt, anlik_400ms=k4)
        tamam &= k3["en_az"] >= A["marj_hedef_db"] - 0.05 and kt["en_az"] >= A["marj_tepe_hedef_db"] - 0.05
        parca.append(f"{tur}: 3 s'lik marj en az {k3['en_az']:.1f} dB ({k3['en_az_ani']:.1f} s'de), ortanca {k3['ortanca']:.1f}; "
                     f"yatak tepesi en az {kt['en_az']:.1f} dB ({kt['en_az_ani']:.1f} s'de); "
                     f"[tanı: anlık 400 ms %5'lik {k4['y5']:.1f}, ortanca {k4['ortanca']:.1f}]")
    S.ekle("konuşma, 1–4 kHz'te altyapının üstünde (tam + telefon)", tamam, "; ".join(parca),
           f"3 s'lik pencerelerin en azı ≥ {A['marj_hedef_db']:g} dB; altyapının 400 ms'lik tepesi konuşmanın 3 s'lik düzeyinin "
           f"en az {A['marj_tepe_hedef_db']:g} dB altında")
    return cik


def guncellik_sinamasi(S: Sinamalar, rapor: dict, kurgu: dict, vo_dir: str) -> None:
    """Diskteki miks, şimdiki kurgu ve seslendirme dosyalarından mı üretilmiş?"""
    kay = rapor.get("kaynaklar")
    if not kay:
        S.ekle("miks güncel (kurgu ve seslendirme değişmemiş)", False, "miks-rapor.json'da kaynak özetleri yok",
               "miks.py'nin yazdığı rapor")
        return
    simdi = miks_modulu.parmak_izleri(kurgu, vo_dir)
    degisen = [] if simdi["kurgu_sha1"] == kay.get("kurgu_sha1") else ["kurgu"]
    degisen += [k for k in sorted(set(simdi["vo"]) | set(kay.get("vo", {}))) if simdi["vo"].get(k) != kay.get("vo", {}).get(k)]
    S.ekle("miks güncel (kurgu ve seslendirme değişmemiş)", not degisen,
           "değişen yok" if not degisen else "miksten sonra değişenler: " + ", ".join(degisen) + " → miks.py'yi yeniden çalıştırın",
           "kurgu ve seslendirme dosyalarının özetleri rapordakilerle aynı")


# ----------------------------------------------------------------------------- görsel


def _efekt_etiketleri(kurgu: dict, h: muzik.Harita, sure: float) -> list[dict]:
    """Efekt şeridinin etiketleri: art arda gelen aynı adlı olaylar tek etikette toplanır ("adim ×3"); etiketler
    basamak düzeniyle satırlara dağıtılır (bir etiket, genişliği içine düşen sonraki etiketlerin bir satır altında durur),
    böylece ne etiketler üst üste biner ne de kılavuz çizgileri etiketlerin üstünden geçer. → [{ad, xs, satir}]"""
    olaylar = [(float(e["t"]), e["ad"]) for e in kurgu.get("sfx", [])]
    if h.kap["zil_ding"] is not None:
        olaylar.append((float(h.kap["zil_ding"]), "kapi_zili (kapanış)"))
    olaylar.sort()
    gruplar: list[dict] = []
    for t, ad in olaylar:
        if gruplar and gruplar[-1]["ad0"] == ad and t - gruplar[-1]["xs"][-1] <= 0.6 * sure / 50.0:
            gruplar[-1]["xs"].append(t)
        else:
            gruplar.append(dict(ad0=ad, xs=[t]))
    for g in gruplar:
        g["ad"] = g["ad0"] + (f" ×{len(g['xs'])}" if len(g["xs"]) > 1 else "")
        g["gen"] = (0.23 * len(g["ad"]) + 0.35) * sure / 50.0            # yazının yaklaşık genişliği (s)
    for i in range(len(gruplar) - 1, -1, -1):
        g = gruplar[i]
        icinde = [gruplar[j]["satir"] for j in range(i + 1, len(gruplar)) if gruplar[j]["xs"][0] < g["xs"][0] + g["gen"]]
        g["satir"] = (max(icinde) + 1) if icinde else 0
    return gruplar


def spektrogram_ciz(yol: str, ses: dict, kurgu: dict, h: muzik.Harita, vo_bilgi: list, olcumler: dict) -> None:
    """Miksin spektrogramı + kurgu şeritleri + konuşma marjı. Koyu zemin, tek renk (mavi) sıralı ölçek."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.colors import LinearSegmentedColormap

    ZEMIN, MUREKKEP, IKINCIL, IZGARA, EKSEN = "#191919", "#efefef", "#9c9c9c", "#303030", "#474747"
    SERI1, SERI2 = "#338ced", "#e76624"
    harita = LinearSegmentedColormap.from_list("mavi", [ZEMIN, "#0e3d7e", "#1757ac", "#257de0", "#6aabf1", "#cce3fd"])
    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 9, "text.color": MUREKKEP, "axes.labelcolor": IKINCIL,
                         "xtick.color": IKINCIL, "ytick.color": IKINCIL, "axes.edgecolor": EKSEN})
    sure = float(kurgu["sure"])
    etiketler = _efekt_etiketleri(kurgu, h, sure)
    satir_sayisi = max([g["satir"] for g in etiketler], default=0) + 1
    alt_y = -0.23 - 0.42 * max(satir_sayisi, 6)                       # efekt etiketlerinin en alt satırının altı
    ek = 0.19 * max(satir_sayisi - 6, 0)                              # kalabalık kurguda şerit için ek yükseklik (inç)
    yuk = 10.0 + ek
    fig = plt.figure(figsize=(16, yuk), dpi=110, facecolor=ZEMIN)
    gs = fig.add_gridspec(3, 2, height_ratios=[2.15 + ek * 9.25 / (0.865 * 10.0), 5.2, 1.9], width_ratios=[60, 1], hspace=0.10,
                          wspace=0.02, left=0.065, right=0.955, top=1.0 - 0.75 / yuk, bottom=0.6 / yuk)
    ax_s, ax_g, ax_m = fig.add_subplot(gs[0, 0]), fig.add_subplot(gs[1, 0]), fig.add_subplot(gs[2, 0])
    ax_r = fig.add_subplot(gs[1, 1])
    for ax in (ax_s, ax_g, ax_m):
        ax.set_facecolor(ZEMIN)
        ax.set_xlim(0, sure)
        for k in ("top", "right"):
            ax.spines[k].set_visible(False)

    # ---- spektrogram (log frekans ekseni)
    m = ses["miks"].mean(axis=1)
    npr, hop = 4096, 480
    f, t, P = signal.spectrogram(m, SR, window="hann", nperseg=npr, noverlap=npr - hop, scaling="density", mode="psd")
    satir = 380
    kenar = np.geomspace(30.0, 20000.0, satir + 1)
    kum = np.vstack([np.zeros((1, P.shape[1])), np.cumsum(P, axis=0)])
    df = f[1] - f[0]
    goruntu = np.empty((satir, P.shape[1]))
    for i in range(satir):
        a, b = kenar[i] / df, kenar[i + 1] / df
        ia, ib = int(np.floor(a + 0.5)), int(np.floor(b + 0.5))
        if ib > ia:
            goruntu[i] = (kum[min(ib, len(f))] - kum[min(ia, len(f))]) / (ib - ia)
        else:                                       # bant bir FFT kutusundan dar: iki komşu kutu arasında doğrusal ara değer
            x = 0.5 * (a + b)
            j = int(np.clip(np.floor(x), 0, len(f) - 2))
            w = x - j
            goruntu[i] = (1 - w) * P[j] + w * P[j + 1]
    db = 10.0 * np.log10(goruntu + 1e-20)
    ust = float(np.percentile(db, 99.9))
    alt = ust - 80.0
    gor = ax_g.imshow(db, origin="lower", aspect="auto", cmap=harita, vmin=alt, vmax=ust,
                      extent=(0.0, len(m) / SR, np.log10(30.0), np.log10(20000.0)), interpolation="nearest")
    tikler = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]
    ax_g.set_yticks(np.log10(tikler))
    ax_g.set_yticklabels(["50", "100", "200", "500", "1k", "2k", "5k", "10k", "20k"])
    ax_g.set_ylabel("frekans (Hz)")
    ax_g.tick_params(axis="x", labelbottom=False, length=0)
    cb = fig.colorbar(gor, cax=ax_r)
    cb.set_label("güç yoğunluğu (dB, tepeye göre)", color=IKINCIL)
    cb.set_ticks([ust - d for d in (0, 20, 40, 60, 80)])
    cb.set_ticklabels(["0", "−20", "−40", "−60", "−80"])
    cb.outline.set_edgecolor(EKSEN)
    # bölüm başları: ince çizgi (şeritlerdeki adlarla hizalı)
    sinirlar = [h.t_giris] + [b["t_hizali"] for b in h.bolum_bilgi[1:]] + [h.t_son]
    for x in sinirlar:
        ax_g.axvline(x, color=MUREKKEP, lw=0.6, alpha=0.28)

    # ---- kurgu şeritleri: seslendirme / müzik / efekt
    ax_s.set_ylim(alt_y, 2.6)
    ax_s.set_yticks([2.0, 1.0, -0.4])
    ax_s.set_yticklabels(["seslendirme", "müzik", "efekt"])
    ax_s.tick_params(axis="both", length=0, labelbottom=False)
    for k in ("left", "bottom"):
        ax_s.spines[k].set_visible(False)
    bosluk = 0.06                                    # komşu şeritler arasında zemin rengi boşluk
    for v in vo_bilgi:
        a, b = v["t"], min(v["bitis"], sure)
        ax_s.broken_barh([(a + bosluk / 2, max(b - a - bosluk, 0.05))], (1.68, 0.64), facecolors=EKSEN, edgecolor="none")
        if b - a > 0.24 * len(v["id"]) * sure / 50.0:
            ax_s.text(0.5 * (a + b), 2.0, v["id"], ha="center", va="center", fontsize=7.6)
        else:
            ax_s.text(0.5 * (a + b), 2.42, v["id"], ha="center", va="bottom", fontsize=7.2, color=IKINCIL)
    kes = h.bolum_bilgi
    for i, b in enumerate(kes):
        a0 = h.t_giris if i == 0 else b["t_hizali"]
        a1 = b["t_bitis"]
        ax_s.broken_barh([(a0 + bosluk / 2, max(a1 - a0 - bosluk, 0.05))], (0.68, 0.64), facecolors=EKSEN, edgecolor="none")
        if a1 - a0 > 1.6:
            ax_s.text(0.5 * (a0 + a1), 1.0, b["ad"], ha="center", va="center", fontsize=7.8)
    ax_s.broken_barh([(h.t_son + bosluk / 2, sure - 0.15 - h.t_son - bosluk)], (0.68, 0.64), facecolors=EKSEN, edgecolor="none")
    ax_s.text(0.5 * (h.t_son + sure - 0.15), 1.0, "kapanış", ha="center", va="center", fontsize=7.8)
    for tk, td in h.durlar:
        if td - tk > 2.0 * sure / 50.0:              # boşluk yazıya yetiyorsa içine, yetmiyorsa şeridin hemen altına
            ax_s.text(0.5 * (tk + td), 1.0, "dur-kalk", ha="center", va="center", fontsize=7.0, color=IKINCIL)
        else:
            ax_s.text(0.5 * (tk + td), 0.42, "dur-kalk", ha="center", va="center", fontsize=7.0, color=IKINCIL)
    for g in etiketler:
        y = -0.42 - 0.42 * g["satir"]
        x0 = g["xs"][0]
        ax_s.plot([x0, x0], [0.05, y + 0.16], color=EKSEN, lw=0.8)
        ax_s.plot(g["xs"], [0.05] * len(g["xs"]), ls="none", marker="o", ms=3.2, color=MUREKKEP, mec=ZEMIN, mew=0.6)
        ax_s.text(x0 + 0.1 * sure / 50.0, y, g["ad"], ha="left", va="center", fontsize=7.2, color=IKINCIL)

    # ---- konuşma − altyapı marjı (1–4 kHz)
    olcer = olcum.MarjOlcer(ses["vo"])
    ax_m.set_ylim(0, 46)
    ax_m.set_yticks([0, 6, 12, 24, 36])
    ax_m.grid(axis="y", color=IZGARA, lw=0.6)
    ax_m.set_axisbelow(True)
    ax_m.set_ylabel("dB")
    ax_m.set_xlabel("zaman (s)")
    ax_m.set_xticks(np.arange(0, sure + 0.1, 5))
    if olcer.var:
        gucu = olcer.blok_gucu(olcer.bant_sinyalleri(ses["muzik"] + ses["sfx"])["tam"])
        tt, mm, aa = olcer.tepe_egrisi(gucu, "tam")
        ax_m.plot(tt, np.where(aa, np.minimum(mm, 44.5), np.nan), color=SERI1, lw=1.3, solid_capstyle="round",
                  label="altyapının 400 ms'lik tepesine göre")
        tt, mm, aa = olcer.egri(gucu, "tam", 3.0)
        ax_m.plot(tt, np.where(aa, np.minimum(mm, 44.5), np.nan), color=SERI2, lw=2.0, solid_capstyle="round",
                  label="3 s'lik marj")
        ax_m.axhline(12.0, color=IKINCIL, lw=1.5, ls=(0, (6, 4)))
        ax_m.text(sure + 0.25, 12.0, "hedef 12 dB\n(3 s)", ha="left", va="center", fontsize=8, color=IKINCIL, clip_on=False)
        ax_m.axhline(6.0, color=IKINCIL, lw=1.0, ls=(0, (2, 3)))
        ax_m.text(sure + 0.25, 5.0, "alt sınır 6 dB\n(tepe)", ha="left", va="center", fontsize=8, color=IKINCIL, clip_on=False)
        lej = ax_m.legend(loc="lower right", bbox_to_anchor=(1.0, 1.0), ncol=2, frameon=False, fontsize=8,
                          handlelength=1.6, borderaxespad=0.15, columnspacing=1.4)
        for yazi in lej.get_texts():
            yazi.set_color(MUREKKEP)
    ax_m.text(0.0, 1.035, "konuşma − (müzik + efekt), 1–4 kHz bandı (yalnız konuşma sürerken)", transform=ax_m.transAxes,
              ha="left", va="bottom", fontsize=8.6, color=MUREKKEP)

    yer_tutucu = [v["id"] for v in vo_bilgi if v.get("yer_tutucu")]
    fig.text(0.065, 1.0 - 0.28 / yuk, "miks.wav — spektrogram", fontsize=14, fontweight="bold", ha="left", va="top", color=MUREKKEP)
    alt_yazi = (f"{olcumler['lufs']:.1f} LUFS · gerçek tepe {olcumler['tp']:.1f} dBTP · {sure:g} s · {h.bpm:g} BPM".replace("-", "−")
                + (f" · {len(yer_tutucu)}/{len(vo_bilgi)} seslendirme yer tutucu (gerçek kayıt yok)" if yer_tutucu else ""))
    fig.text(0.065, 1.0 - 0.52 / yuk, alt_yazi, fontsize=9.5, ha="left", va="top", color=IKINCIL)
    fig.savefig(yol, facecolor=ZEMIN)
    plt.close(fig)


# ----------------------------------------------------------------------------- ana akış


def dogrula(kurgu: dict, cikti: str, vo_dir: str, metinler: str | None, hizli: bool = False, resim: bool = True,
            yaz=print) -> tuple[Sinamalar, dict]:
    S = Sinamalar()
    A = dict(miks_modulu.AYAR)
    rapor_yolu = os.path.join(cikti, "miks-rapor.json")
    rapor = {}
    if os.path.isfile(rapor_yolu):
        with open(rapor_yolu, encoding="utf-8") as fh:
            rapor = json.load(fh)
        A.update({k: v for k, v in (rapor.get("ayar") or {}).items() if k in A})
    ses = dosya_sinamalari(S, cikti, kurgu)
    guncellik_sinamasi(S, rapor, kurgu, vo_dir)
    olcumler = duzey_sinamalari(S, ses, cikti, A)

    mz = muzik.uret(kurgu, uyar=lambda _m: None)              # belirlenimli: mikstekiyle aynı müzik
    h = mz.harita
    katman = dict(mz.katmanlar, zil=mz.zil)
    muzik_yolu_sinamalari(S, ses, h, kurgu, mz.muzik)
    ek = dict(kapanis=kapanis_sinamalari(S, ses, h, kurgu, katman))
    ek["izgara"] = izgara_sinamalari(S, h, katman)
    ek["bas"] = bas_sinamalari(S, h, katman, mz.olaylar)
    ek["tayf"] = tayf_sinamalari(S, ses, h, mz.muzik)
    ek["stereo"] = stereo_sinamalari(S, ses)
    ek["marj"] = marj_sinamalari(S, ses, A)
    fark = _tepe_db(ses["muzik"] + ses["sfx"] + ses["vo"] - ses["miks"])
    S.ekle("katmanların toplamı = miks", fark <= -110.0, f"en büyük fark {fark:.1f} dBFS", "≤ −110 dBFS (24 bit yuvarlama)")

    vo_bilgi = rapor.get("seslendirme")
    if not hizli:
        t0 = time.time()
        s2 = miks_modulu.miksle(kurgu, vo_dir, metinler,
                                {k: A[k] for k in ("muzik_db", "sfx_db", "vo_db", "hedef_lufs", "tini_en_cok_db")},
                                uyar=lambda _m: None)
        f2 = _tepe_db(s2["miks"] - ses["miks"])
        eski = any(x["ad"].startswith("miks güncel") and not x["gecti"] for x in S.liste)
        S.ekle("yeniden üretim aynı sonucu veriyor (belirlenim)", f2 <= -130.0,
               f"yeniden üretilen miks ile diskteki dosya arasındaki en büyük fark {f2:.1f} dBFS ({time.time() - t0:.1f} s)"
               + (" — girdiler miksten sonra değişmiş; önce miks.py'yi yeniden çalıştırın" if eski and f2 > -130.0 else ""),
               "≤ −130 dBFS (yalnız 24 bit yuvarlama)")
        vo_bilgi = s2["vo_bilgi"]
    if vo_bilgi is None:
        vo_bilgi = [dict(id=v["id"], t=float(v["t"]), bitis=float(v["t"]) + 1.0) for v in kurgu.get("vo", [])]
    if resim:
        yol = os.path.join(cikti, "miks-spektrogram.png")
        try:
            spektrogram_ciz(yol, ses, kurgu, h, vo_bilgi, olcumler)
            yaz(f"spektrogram: {yol}")
        except ImportError as hata:
            yaz(f"UYARI: spektrogram çizilemedi (matplotlib yok: {hata}); sınamalar etkilenmez")
    return S, dict(olcumler=dict(lufs=_yuv(olcumler["lufs"]), gercek_tepe_dbtp=_yuv(olcumler["tp"]), ffmpeg=olcumler["ffmpeg"],
                                 bitis_inisi_dbfs=olcumler["inis"]), **ek)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Rango reklamı: miksin nesnel doğrulaması + spektrogram.")
    ap.add_argument("--kurgu", help="miksin üretildiği kurgu (cue) JSON dosyası (verilmezse: <cikti>/miks-kurgu.json, "
                                    "yani miks.py'nin sakladığı kopya)")
    ap.add_argument("--cikti", default=os.path.join(BURASI, "..", "cikti"), help="miks.py çıktılarının klasörü")
    ap.add_argument("--vo-dir", default=os.path.join(BURASI, "..", "cikti", "vo"))
    ap.add_argument("--metinler", default=os.path.join(BURASI, "..", "seslendirme", "metinler.json"))
    ap.add_argument("--hizli", action="store_true", help="yeniden üretim (belirlenim) sınamasını atla")
    ap.add_argument("--resimsiz", action="store_true", help="spektrogram PNG'sini yazma")
    a = ap.parse_args(argv)
    if not a.kurgu:
        a.kurgu = os.path.join(a.cikti, "miks-kurgu.json")
        if not os.path.isfile(a.kurgu):
            ap.error(f"--kurgu verilmedi ve {a.kurgu} yok (önce miks.py'yi çalıştırın)")
    with open(a.kurgu, encoding="utf-8") as fh:
        kurgu = json.load(fh)
    t0 = time.time()
    S, ek = dogrula(kurgu, a.cikti, a.vo_dir, a.metinler, a.hizli, not a.resimsiz)
    for s in S.liste:
        print(f"[{'GEÇTİ' if s['gecti'] else 'KALDI'}] {s['ad']}\n         ölçülen : {s['olculen']}\n         beklenen: {s['beklenen']}")
    kalan = [s["ad"] for s in S.liste if not s["gecti"]]
    print(f"\n{len(S.liste) - len(kalan)}/{len(S.liste)} sınama geçti ({time.time() - t0:.1f} s)."
          + (f" KALANLAR: {'; '.join(kalan)}" if kalan else ""))
    olcum.json_yaz(os.path.join(a.cikti, "miks-dogrulama.json"),
                   dict(kurgu=os.path.abspath(a.kurgu), hepsi_gecti=S.hepsi, sinamalar=S.liste, ek_olcumler=ek))
    return 0 if S.hepsi else 1


if __name__ == "__main__":
    sys.exit(main())
