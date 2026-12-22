#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Rango reklamı — son miks: müzik + efektler + seslendirme → miks.wav, katmanlar ve ölçüm raporu.

    python miks.py --kurgu kurgu.json [--vo-dir KLASOR] [--cikti KLASOR]
                   [--muzik-db DB] [--sfx-db DB] [--vo-db DB] [--hedef-lufs LUFS] [--tini-db DB]

Tek komut müziği ve efektleri kurgudan üretir, seslendirmeyi işler ve hepsini mikser:
  * Seslendirme (<id>.wav, mono; 48 kHz değilse dönüştürülür): 80 Hz yüksek geçiren → tını dengeleme →
    3,3 kHz'te hafif belirginlik (+2,5 dB; zaten parlak seste azaltılır) → 2,8:1 sıkıştırma → "s" yumuşatma →
    yükseklik eşitleme + klip başına tepe sınırlama; ortada. `anlatici…` dışındaki replikler (stüdyodaki diyalog)
    küçük oda yankısı alır; anlatıcı kuru ve yakın kalır. Dosya yoksa konuşma biçimli (LTASS tayflı) bir yer tutucu
    sentezlenir ve uyarı yazılır.
    Tını dengeleme: her sesin (kimliğin `_NN` öncesi: anlatici, egitmen, fatura) konuşma tayfı uzun süreli ortalama
    konuşma tayfıyla (LTASS, Byrne ve ark. 1994) karşılaştırılır; 1,25 kHz üstündeki eksiğin %65'i, en çok
    --tini-db (varsayılan 9 dB) kadar, doğrusal fazlı bir süzgeçle kapatılır. Boğuk TTS seslerini açar; parlak sese
    dokunmaz. Eksik 8 dB'den büyükse uyarı yazılır (kalıcı çözüm kaynağın düzeltilmesidir). --tini-db 0 kapatır.
  * Müzik, konuşmanın altında yumuşak bir yan zincir zarfıyla kısılır (120 ms önden bakış, τ = 30 ms atak, 180 ms
    tutma, τ = 300 ms bırakma; geniş bantta 6 dB) + konuşma varken 1–4 kHz bandında ek 3,5 dB + müzik yolunda
    2,8 kHz'te sabit −3 dB çukur. Efektler daha az kısılır (2,5 dB + bantta 3 dB). Boşluklarda ve son sözden sonra
    müzik yükselir.
  * Anlaşılırlık hedefleri (konuşma sürerken, 1–4 kHz; hem tam mikste hem telefon hoparlörü katlamasında — mono,
    300 Hz–7 kHz):
      (1) 3 s'lik marj: konuşma − (müzik + efekt), 3 s'lik pencerelerin en azı ≥ 12 dB;
      (2) yatak tepesi: altyapının (müzik + efekt) 400 ms'lik düzeyi, konuşmanın çevredeki 3 s'lik düzeyinin
          en az 6 dB altında (tek bir efekt ya da vurgu sözün üstüne çıkmasın).
    Tutmuyorsa miks kendiliğinden ayarlanır ve yaptığı her şeyi rapora yazar: sözün altında kabaran efektler yalnız
    o anda kısılır (bantta toplam 12, geniş bantta toplam 8 dB'ye kadar); müzik kısması derinleşir — önce 1–4 kHz
    (en çok 10 dB), sonra geniş bant (en çok 9 dB), en son müziğin sabit düzeyi (en çok −3 dB); yatak tepesini
    müzik aşıyorsa o vurgu yerel olarak kısılır (bantta +4, geniş bantta +3 dB'ye kadar). Sınırlar yetmezse UYARI.
    (400 ms'lik anlık marj yalnız tanı amaçlı raporlanır: gerçek konuşmanın kendi bant enerjisi 20–30 dB oynar.)
  * Master: hafif yapıştırıcı sıkıştırma (1,5:1), ileri bakışlı gerçek-tepe sınırlayıcı, −14 LUFS (±0,5), ≤ −1 dBTP;
    baştaki ve sondaki örnekler temiz, dosya tam `sure` saniye.

Çıktılar (--cikti, varsayılan ../cikti): miks.wav (24 bit, 48 kHz stereo, tam `sure` saniye),
muzik.wav / sfx.wav / vo.wav (mikste durdukları ve işlendikleri hâliyle — kısma ve master kazancı dahil; toplamları
miks.wav'ı verir), miks-rapor.json (ölçümler, uyarılar, müziğin zaman haritası, kaynak dosyaların parmak izleri),
miks-kurgu.json (miksin üretildiği kurgunun kopyası). Kapanıştaki kapı zili efekt yolundadır (sfx.wav).
Sonucu denetlemek ve spektrogramı çizmek için: python dogrula.py [--kurgu kurgu.json] [--cikti KLASOR]
Kurgu ya da seslendirme değişince yeniden çalıştırın (≈ 20–25 s); dogrula.py bayat miksi yakalar.

Kurguda seslendirme satırı başına isteğe bağlı anahtarlar: `kazanc_db` (o repliğe ek kazanç),
`oda` (true/false: küçük oda yankısı; varsayılan: `anlatici…` dışındakiler için açık).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

import ortak as o          # ilk: numpy yüklenmeden önce iş parçacığı sınırlarını (≤ 2) koyar

import numpy as np
from scipy import ndimage, signal

import efektler
import muzik
import olcum
from ortak import SR

BURASI = os.path.dirname(os.path.abspath(__file__))

AYAR = dict(
    hedef_lufs=-14.0,          # bütünleşik yükseklik hedefi
    tavan_dbtp=-1.0,           # izin verilen en yüksek gerçek tepe
    ic_tavan_dbtp=-1.3,        # sınırlayıcının iç tavanı (pay bırakır)
    muzik_db=0.0, sfx_db=0.0, vo_db=0.0,      # yol kazanç düzeltmeleri
    kis_muzik_db=6.0,          # konuşma altında müziğin geniş bant kısılması (başlangıç değeri)
    kis_bant_db=3.5,           # … buna ek olarak 1–4 kHz bandında
    kis_sfx_db=2.5,            # efektlerin geniş bant kısılması
    kis_sfx_bant_db=3.0,       # … ve 1–4 kHz bandında
    cukur_db=-3.0,             # müzik yolunda 2,8 kHz çevresindeki sabit çukur
    marj_hedef_db=12.0,        # konuşma − (müzik+efekt), 1–4 kHz, 3 s'lik pencerelerin en azı
    marj_tepe_hedef_db=6.0,    # konuşmanın 3 s'lik bant düzeyi − efektlerin 400 ms'lik bant düzeyi, en az
    kis_bant_en_cok_db=10.0,   # hedef tutmazsa kendiliğinden derinleşmenin sınırları
    kis_muzik_en_cok_db=9.0,
    kis_sfx_en_cok_db=8.0,     # (efektlerde yerel ek kısma dahil)
    kis_sfx_bant_en_cok_db=12.0,
    muzik_statik_en_cok_db=3.0,
    muzik_yerel_bant_en_cok_db=4.0,   # konuşmanın altında kabaran müzik vurgusunda yerel ek kısma sınırları
    muzik_yerel_genis_en_cok_db=3.0,
    vo_tepe_payi_db=12.5,      # seslendirmede tepe − yükseklik farkı (kendi sınırlayıcısı)
    tini_guc=0.65,             # boğuk seslendirmede tiz eksikliğinin (LTASS'a göre) kapatılan oranı …
    tini_en_cok_db=12.0,       # … ve en çok yükseltme (0 → tını düzeltmesi kapalı)
)

# ----------------------------------------------------------------------------- seslendirme

# Uzun süreli ortalama konuşma tayfı (LTASS; Byrne ve ark., 1994 — 12 dilin ortalaması, kadın+erkek):
# 1/3 oktav bant düzeyleri, dB (toplam 70 dB SPL). "Tipik konuşma"nın tını dengesi için başvuru.
LTASS_F = np.array([100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150,
                    4000, 5000, 6300, 8000, 10000, 12500, 16000], dtype=float)
LTASS_DB = np.array([54.4, 57.7, 56.8, 60.2, 60.3, 59.0, 62.1, 62.1, 60.5, 56.8, 53.7, 53.0, 52.0, 48.7, 48.1, 46.8,
                     45.6, 44.5, 44.3, 43.7, 43.4, 41.3, 40.7])
_GOVDE = (LTASS_F >= 200) & (LTASS_F <= 1250)        # konuşma enerjisinin gövdesi: karşılaştırmanın dayanağı


def konusma_tayfi(x) -> np.ndarray:
    """Konuşmanın etkin kısımlarının 1/3 oktav bant güçleri (doğrusal; LTASS_F merkezlerinde)."""
    x = o.mono(x)
    blok = SR // 100
    db = o.lin2db(o.blok_olcu(x, blok, "rms"), 1e-9)
    ses = db > -70.0
    if not ses.any():
        return np.zeros(len(LTASS_F))
    etkin = np.repeat(db > np.percentile(db[ses], 95) - 30.0, blok)[:len(x)]
    y = x[:len(etkin)][etkin]
    if len(y) < 2048:
        return np.zeros(len(LTASS_F))
    f, P = signal.welch(y, SR, nperseg=min(4096, len(y)), noverlap=min(4096, len(y)) // 2)
    return np.array([P[(f >= fc / 2 ** (1 / 6)) & (f < fc * 2 ** (1 / 6))].sum() for fc in LTASS_F])


def ltass_farki(tayf: np.ndarray, yumusat: bool = True) -> np.ndarray:
    """Tayfın LTASS'tan farkı (dB; gövde bandına [200 Hz–1,25 kHz] göre hizalı, istenirse 1 oktav yumuşatılmış)."""
    L = 10.0 ** (LTASS_DB / 10.0)
    D = 10 * np.log10(tayf / max(tayf[_GOVDE].sum(), 1e-30) + 1e-12) - 10 * np.log10(L / L[_GOVDE].sum())
    return ndimage.uniform_filter1d(D, 3, mode="nearest") if yumusat else D


def tini_duzeltmesi(fark: np.ndarray, guc: float, tavan: float) -> np.ndarray:
    """Boğuk bir sesin tiz eksikliği için düzeltme eğrisi (dB): yalnız yükseltir, yalnız ≥ 1,25 kHz, tavanla sınırlı.
    Eksikliğin `guc` kadarı kapatılır (tam eşitleme değil: sesin kimliği korunur, olası yapaylıklar abartılmaz)."""
    C = np.clip(-guc * fark, 0.0, tavan)
    C[LTASS_F < 1250] = 0.0
    C[LTASS_F == 10000] *= 0.5
    C[LTASS_F > 10000] = 0.0
    return C


def egri_uygula(x: np.ndarray, kazanc_db: np.ndarray, ntap: int = 1023) -> np.ndarray:
    """LTASS_F noktalarında verilen kazanç eğrisini doğrusal fazlı FIR ile uygular (gecikmesi geri alınır)."""
    if np.max(np.abs(kazanc_db)) < 0.2:
        return x
    f = np.concatenate([[0.0, 70.0], LTASS_F, [20000.0, SR / 2]])
    g = np.concatenate([[kazanc_db[0]] * 2, kazanc_db, [kazanc_db[-1]] * 2])
    h = signal.firwin2(ntap, f, 10.0 ** (g / 20.0), fs=SR)
    return signal.fftconvolve(x, h)[(ntap - 1) // 2:(ntap - 1) // 2 + len(x)]


def ses_adi(kimlik: str) -> str:
    """'anlatici_03' → 'anlatici' (aynı konuşmacının klipleri aynı tını düzeltmesini alır)."""
    bas, _, son = kimlik.rpartition("_")
    return bas if bas and son.isdigit() else kimlik


def yer_tutucu_konusma(sure: float, f0: float = 200.0, tohum: int = 0) -> np.ndarray:
    """Gerçek kayıt gelene kadar miksi sınamak için konuşma biçimli sinyal (ünlü formantları, ıslıklılar, esler)."""
    g = o.rastgele(tohum, "konusma")
    n = int(sure * SR)
    y = np.zeros(n)
    unluler = ((850, 1400, 2800), (600, 2100, 2900), (320, 2500, 3200), (500, 950, 2700),
               (350, 800, 2600), (400, 1500, 2700), (500, 1600, 2600), (330, 1900, 2600))
    olcek = 0.86 if f0 < 150 else 1.0
    t = 0.04
    while t < sure - 0.2:
        if g.random() < 0.7:                       # ünsüz
            d = g.uniform(0.04, 0.09)
            m = int(d * SR)
            tur = g.random()
            if tur < 0.4:                          # ıslıklı (s, ş, ç)
                c = o.bant(o.beyaz(m, g), g.uniform(3500, 5000), 9000.0, 2) * np.hanning(m) * 0.12
            elif tur < 0.7:                        # patlamalı
                c = np.zeros(m)
                k = min(int(0.012 * SR), m)
                c[m - k:] = o.bant(o.beyaz(k, g), 800.0, 4000.0, 2) * np.exp(-np.arange(k) / (0.004 * SR)) * 0.5
            else:                                  # genizsi
                tt = np.arange(m) / SR
                c = o.alcak(np.sign(np.sin(2 * np.pi * f0 * tt)), 350.0, 2) * np.hanning(m) * 0.25
            o.ekle(y, c, t)
            t += d
        d = g.uniform(0.09, 0.19)
        m = int(d * SR)
        tt = np.arange(m) / SR
        f = f0 * (1.10 - 0.14 * t / sure + g.uniform(-0.05, 0.05)) * (1.0 + 0.01 * np.sin(2 * np.pi * 5.5 * tt))
        faz = np.cumsum(f) / SR
        kaynak = o.alcak(2.0 * (faz % 1.0) - 1.0, 1400.0, 1)
        kaynak += o.beyaz(m, g) * 0.02
        F = unluler[int(g.integers(0, len(unluler)))]
        v = (o.rezonans(kaynak, F[0] * olcek, 6.0) * 1.0 + o.rezonans(kaynak, F[1] * olcek, 9.0) * 0.9
             + o.rezonans(kaynak, F[2] * olcek, 10.0) * 0.6)
        zarf = np.minimum(np.minimum(tt / 0.02, 1.0), np.minimum((d - tt) / 0.04, 1.0))
        o.ekle(y, v * zarf * g.uniform(0.7, 1.0), t)
        t += d
        if g.random() < 0.12:
            t += g.uniform(0.12, 0.30)
    # tını dengesini tipik konuşmaya (LTASS) oturt: miks kararları gerçek sese yakın bir yer tutucuyla sınansın
    for _ in range(3):
        y = egri_uygula(y, np.clip(-ltass_farki(konusma_tayfi(y), yumusat=False), -24.0, 24.0), ntap=4095)
    return y / (np.max(np.abs(y)) + 1e-9) * 0.5


def _yer_tutucu_sureleri(kurgu: dict, metinler_yolu: str | None) -> dict:
    vo = sorted(kurgu.get("vo", []), key=lambda v: float(v["t"]))
    hedef = {}
    if metinler_yolu and os.path.isfile(metinler_yolu):
        try:
            with open(metinler_yolu, encoding="utf-8") as f:
                for r in json.load(f).get("replikler", []):
                    hs = r.get("hedef_sure") or {}
                    if "en_fazla" in hs:
                        hedef[r["id"]] = 0.5 * (float(hs.get("en_az", hs["en_fazla"] * 0.92)) + float(hs["en_fazla"]))
        except (OSError, ValueError, KeyError):
            pass
    cik = {}
    for i, v in enumerate(vo):
        t = float(v["t"])
        bosluk = (float(vo[i + 1]["t"]) - t - 0.2) if i + 1 < len(vo) else min(float(kurgu["sure"]) - t - 0.7, 4.0)
        cik[v["id"]] = float(np.clip(min(hedef.get(v["id"], 1e9), bosluk), 0.5, 12.0))
    return cik


def konusma_duzeyi(x) -> float:
    """Konuşmanın etkin düzeyi (LUFS, çift-mono sayılarak). Çok kısa kliplerde düz K-ağırlıklı RMS."""
    if len(x) >= int(0.5 * SR):
        l = o.lufs(x)
        if np.isfinite(l):
            return l
    y = o.k_agirlik(o.stereo(x))
    return float(-0.691 + 10 * np.log10(np.mean(np.sum(y ** 2, axis=1)) + 1e-12))


def s_yumusat(x: np.ndarray, esik_db: float = -12.0, egim: float = 0.6, azami_db: float = 6.0) -> tuple[np.ndarray, float]:
    """Hafif de-esser: 5–9,5 kHz bandının düzeyi, konuşmanın kendi etkin düzeyinin `esik_db` altını aştığında
    yalnız o bandı, aşımın `egim` katı kadar kısar (doğal konuşmada güçlü ıslıklılar ≈ −10 dB'dir; boğuk/ıslıksız
    seslere dokunmaz, parlak ya da sıkıştırmayla öne çıkmış ıslıklıları yumuşatır). → (çıkış, en çok kısma dB)"""
    s = o.bant(x, 5200.0, 9500.0, 2, sifir_faz=True)
    blok = SR // 1000
    es = np.maximum(ndimage.uniform_filter1d(o.blok_olcu(s, blok, "rms") ** 2, 5, mode="nearest"), 0.0) ** 0.5
    et = o.lin2db(o.blok_olcu(x, SR // 100, "rms"), 1e-9)
    ses = et > -70.0
    if not ses.any():
        return x, 0.0
    etkin = et[ses & (et > np.percentile(et[ses], 95) - 30.0)]
    duzey = 10 * np.log10(np.mean(10 ** (etkin / 10)))                 # konuşmanın etkin RMS düzeyi
    gr = np.clip((o.lin2db(es, 1e-9) - (duzey + esik_db)) * egim, 0.0, azami_db)
    gr = o.ar_yumusat(gr, 0.002, 0.04, 1000)
    kb = o.db2lin(-np.interp(np.arange(len(x)), (np.arange(len(gr)) + 0.5) * blok, gr))
    return x - s * (1.0 - kb), float(gr.max()) if len(gr) else 0.0


def vo_isle(x: np.ndarray, oda: bool, tepe_payi: float = AYAR["vo_tepe_payi_db"],
            tini: np.ndarray | None = None, varlik_db: float = 2.5) -> tuple[np.ndarray, dict]:
    """Tek bir seslendirme klibinin işlem zinciri → (stereo, bilgi).
    Yüksek geçiren 80 Hz → (boğuk seslerde) tını düzeltmesi → 3,3 kHz varlık yükseltmesi → 2,8:1 sıkıştırma →
    de-esser → yükseklik eşitleme + tepe sınırlama → (karakter seslerinde) küçük oda yankısı.
    `tini`: sesin tını düzeltme eğrisi (dB, LTASS_F'de); `varlik_db`: varlık yükseltmesi (zaten parlak seste azaltılır)."""
    x = o.mono(x)
    x = x - x.mean()
    x = o.yuksek(x, 80.0, 4)
    giris = konusma_duzeyi(x)
    if tini is not None:
        x = egri_uygula(x, tini)
    x = x * float(o.db2lin(o.VO_HEDEF_LUFS - konusma_duzeyi(x)))
    if varlik_db > 0.05:
        x = o.tepe_eq(x, 3300.0, varlik_db, 0.9)
    kazanc = o.kompresor_kazanc(x, esik_db=-24.0, oran=2.8, diz_db=6.0, atak=0.006, birakma=0.11, kip="rms")
    x = x * kazanc
    x, s_db = s_yumusat(x)
    sin_db = 0.0
    for _ in range(2):          # yükseklik hedefi + tepe payı: sözün tepeleri master sınırlayıcıyı zorlamasın
        x = x * float(o.db2lin(o.VO_HEDEF_LUFS - konusma_duzeyi(x)))
        xs, gs = o.sinirlayici(x, o.VO_HEDEF_LUFS + tepe_payi, bakis=0.003, birakma=0.06)
        x = xs[:, 0]
        sin_db = max(sin_db, float(-o.lin2db(gs.min())))
    x = o.kenar(x, 0.003, 0.01)
    y = o.stereo(x)
    if oda:
        ir = o.yanki_ir(0.45, 13, 0.008, 0.45, 0.9, 250.0, 7000.0)
        islak = o.yanki(x, ir, kuyruk=True) * float(o.db2lin(-15.0))
        y = np.vstack([y, np.zeros((len(islak) - len(y), 2))]) + islak
    return y, dict(giris_lufs=round(giris, 2), sikistirma_en_cok_db=round(float(-o.lin2db(kazanc.min())), 2),
                   sikistirma_ortalama_db=round(float(-np.mean(o.lin2db(kazanc))), 2), s_yumusatma_en_cok_db=round(s_db, 2),
                   tepe_sinirlama_en_cok_db=round(sin_db, 2),
                   tepe_dbfs=round(float(o.lin2db(np.abs(y).max())), 2), sure=round(len(x) / SR, 3), oda=bool(oda))


def vo_hazirla(kurgu: dict, vo_dir: str, n: int, metinler: str | None, uyar=print, ayar: dict | None = None):
    """→ (seslendirme izi, kazanç düzeltmesi uygulanmamış başvuru izi [kısma zarfı bundan çıkarılır], bilgi, tını)."""
    A = dict(AYAR)
    A.update(ayar or {})
    iz = np.zeros((n, 2))
    basvuru = np.zeros((n, 2))
    bilgi = []
    sureler = None
    ham = []
    for i, v in enumerate(kurgu.get("vo", [])):
        kimlik = v["id"]
        yol = os.path.join(vo_dir, f"{kimlik}.wav")
        yer_tutucu = not os.path.isfile(yol)
        if yer_tutucu:
            if sureler is None:
                sureler = _yer_tutucu_sureleri(kurgu, metinler)
            f0 = 105.0 if kimlik.startswith("fatura") else (230.0 if kimlik.startswith("egitmen") else 200.0)
            x = yer_tutucu_konusma(sureler[kimlik], f0, tohum=1000 + i)
            uyar(f"UYARI: seslendirme dosyası yok: {yol} → {sureler[kimlik]:.1f} s'lik yer tutucu kullanıldı")
        else:
            x = o.mono(o.wav_oku(yol))
        ham.append((v, x, yer_tutucu))

    # ---- tını dengesi: her konuşmacının gerçek kliplerinin ortak tayfı tipik konuşmayla (LTASS) karşılaştırılır
    tini, tayflar = {}, {}
    for v, x, yer_tutucu in ham:
        if not yer_tutucu:
            xs = o.yuksek(x - x.mean(), 80.0, 4)
            xs = xs * float(o.db2lin(o.VO_HEDEF_LUFS - konusma_duzeyi(xs)))
            tayflar.setdefault(ses_adi(v["id"]), []).append(konusma_tayfi(xs) * len(xs))
    for ses, liste in tayflar.items():
        fark = ltass_farki(np.sum(liste, axis=0))
        egri = tini_duzeltmesi(fark, A["tini_guc"], A["tini_en_cok_db"])
        varlik_eksigi = float(-np.mean(fark[(LTASS_F >= 2500) & (LTASS_F <= 5000)]))
        # varlık yükseltmesi: sesin 2,5–5 kHz'i tipik konuşmadan zaten güçlüyse (eksik < 0) o ölçüde azalt
        tini[ses] = dict(klip_sayisi=len(liste), egri=egri, fark=fark, varlik_eksigi_db=round(varlik_eksigi, 1),
                         varlik_db=round(float(np.clip(2.5 + 0.5 * min(varlik_eksigi, 0.0), 0.0, 2.5)), 2))
        if varlik_eksigi > 8.0:
            uyar(f"UYARI: '{ses}' sesi 2,5–5 kHz'te tipik konuşmadan {varlik_eksigi:.0f} dB zayıf (boğuk kaynak). Miks en çok "
                 f"+{egri.max():.1f} dB tiz düzeltmesi uyguladı; kalıcı çözüm kaynağın (TTS referans sesinin) parlatılması.")

    for v, x, yer_tutucu in ham:
        kimlik, t = v["id"], float(v["t"])
        oda = bool(v.get("oda", not kimlik.startswith("anlatici")))
        td = tini.get(ses_adi(kimlik)) if not yer_tutucu else None
        egri = td["egri"] if td else None
        y, b = vo_isle(x, oda, A["vo_tepe_payi_db"], egri, td["varlik_db"] if td else 2.5)
        b["tini_duzeltme_en_cok_db"] = round(float(egri.max()), 2) if egri is not None else 0.0
        b["varlik_db"] = td["varlik_db"] if td else 2.5
        o.ekle(basvuru, y, t)
        if "kazanc_db" in v:
            y = y * float(o.db2lin(v["kazanc_db"]))
            b["kazanc_db"] = float(v["kazanc_db"])
        if t + b["sure"] > n / SR + 1e-6:
            uyar(f"UYARI: '{kimlik}' {t + b['sure']:.2f} s'de bitiyor, kurgu süresini ({n / SR:.2f} s) aşıyor — sonu kesilecek")
        elif t + b["sure"] > n / SR - 0.3:
            uyar(f"UYARI: '{kimlik}' {t + b['sure']:.2f} s'de bitiyor; kurgunun sonuna ({n / SR:.2f} s) 0,3 s'den yakın — son 200 ms'deki "
                 f"güvenlik kapanışı sözün sonunu kısabilir; repliği öne alın ya da `sure`yi uzatın")
        o.ekle(iz, y, t)
        bilgi.append(dict(id=kimlik, t=t, bitis=round(t + b["sure"], 3), yer_tutucu=yer_tutucu, **b))
    return iz, basvuru, bilgi, tini


def varlik_egrisi(vo_iz: np.ndarray, on_bakis: float = 0.120, tutma: float = 0.180,
                  atak: float = 0.030, birakma: float = 0.30) -> np.ndarray:
    """Konuşmanın varlığı (0–1). Söz başlamadan 120 ms önce inmeye başlar ve söz başladığında yerindedir
    (τ = 30 ms: bir miksçinin sözden hemen önce müziği çekmesi gibi), 180 ms tutar (virgül eslerinde müzik
    "nefes almasın"), τ = 300 ms ile bırakır."""
    hiz = 1000
    blok = SR // hiz
    rms = o.blok_olcu(o.mono(vo_iz), blok, "rms")
    rms = np.maximum(ndimage.uniform_filter1d(rms ** 2, 20, mode="nearest"), 0.0) ** 0.5
    db = o.lin2db(rms, 1e-9)
    etkin = o.VO_HEDEF_LUFS - 2.3                      # konuşmanın yaklaşık RMS düzeyi (dBFS)
    p = np.clip((db - (etkin - 34.0)) / 10.0, 0.0, 1.0)
    ob, tt = int(round(on_bakis * hiz)), int(round(tutma * hiz))
    p = ndimage.maximum_filter1d(p, size=ob + tt + 1, origin=(tt - ob) // 2, mode="nearest")   # [t − tutma, t + ön bakış]
    p = o.ar_yumusat(p, atak, birakma, hiz)
    n = len(vo_iz)
    return np.clip(np.interp(np.arange(n), (np.arange(len(p)) + 0.5) * blok, p), 0.0, 1.0)


# ----------------------------------------------------------------------------- miks


def _bant(x):
    return o.bant(x, 1100.0, 3800.0, 1, sifir_faz=True)


def miksle(kurgu: dict, vo_dir: str, metinler: str | None = None, ayar: dict | None = None, uyar=print) -> dict:
    A = dict(AYAR)
    A.update(ayar or {})
    sure = float(kurgu["sure"])
    n = int(round(sure * SR))
    sureler = {}
    t0 = time.time()

    mz = muzik.uret(kurgu, uyar)
    sureler["muzik"] = time.time() - t0
    t1 = time.time()
    sfx_ham = (efektler.sfx_izi(kurgu, uyar=uyar) + mz.zil) * float(o.db2lin(A["sfx_db"]))
    sureler["efekt"] = time.time() - t1
    t1 = time.time()
    vo, vo_basvuru, vo_bilgi, vo_tini = vo_hazirla(kurgu, vo_dir, n, metinler, uyar, A)
    vo *= float(o.db2lin(A["vo_db"]))
    sureler["seslendirme"] = time.time() - t1
    t1 = time.time()

    muz_ham = o.tepe_eq(mz.muzik, 2800.0, A["cukur_db"], 1.0) * float(o.db2lin(A["muzik_db"]))
    p = varlik_egrisi(vo_basvuru)                   # kısma zarfı kazanç düzeltmelerinden bağımsız: hep aynı eşikler
    del vo_basvuru
    muz_b, sfx_b = _bant(muz_ham), _bant(sfx_ham)

    def yol(ham, bnt, d, db_, statik=0.0, ek_bant=None, ek_genis=None):
        """Bir yolun kısılmış hâli: geniş bant d·p (+ ek_genis) dB, 1–4 kHz'te ayrıca db_·p (+ ek_bant) dB."""
        gdb = statik - d * p
        bdb = db_ * p
        if ek_genis is not None:
            gdb = gdb - ek_genis
        if ek_bant is not None:
            bdb = bdb + ek_bant
        g = o.db2lin(gdb)
        kb = 1.0 - o.db2lin(-bdb)
        if ham.ndim == 2:
            return g[:, None] * (ham - kb[:, None] * bnt)
        return g * (ham - kb * bnt)

    # ---- anlaşılırlık hedefleri (1–4 kHz; "tam" ve "telefon" dinlemelerinin kötüsü):
    #   (1) yatak tepesi: konuşmanın altındaki hiçbir efekt, 400 ms'lik düzeyiyle konuşmanın bant düzeyine
    #       `marj_tepe_hedef_db`den fazla yaklaşmasın → yalnız o efektin olduğu yerde, önce 1–4 kHz'te sonra geniş bantta ek kısma;
    #   (2) kısa süreli marj: her 3 s'lik pencerede konuşma − (müzik+efekt) ≥ `marj_hedef_db` → en dar pencerede baskın
    #       olan yol derinleştirilir (müzik: 1–4 kHz kısması → geniş bant kısma → en son sabit düzey).
    d_m, d_b, d_s, d_sb, statik = A["kis_muzik_db"], A["kis_bant_db"], A["kis_sfx_db"], A["kis_sfx_bant_db"], 0.0
    H, Ht = A["marj_hedef_db"], A["marj_tepe_hedef_db"]
    olcer = olcum.MarjOlcer(vo)
    nb = len(olcer.etkin)
    # yerel ek kısma eğrileri (dB; 10 ms'lik bloklar): [1–4 kHz, geniş bant] — efekt yolu ve müzik yolu
    ek = dict(s=[np.zeros(nb), np.zeros(nb)], m=[np.zeros(nb), np.zeros(nb)])
    adimlar, yerel, yerel_m = [], [], []
    kalan = dict(kisa_db=0.0, tepe_db=0.0)

    def ornekle(blok_db):
        return np.interp(np.arange(n) / SR, olcer.t, blok_db)

    def pay(hangi):
        """Yerel ek kısmanın üst sınırları: (1–4 kHz, geniş bant)."""
        if hangi == "s":
            return A["kis_sfx_bant_en_cok_db"] - d_sb, A["kis_sfx_en_cok_db"] - d_s
        return A["muzik_yerel_bant_en_cok_db"], A["muzik_yerel_genis_en_cok_db"]

    def yerel_egri(hangi):
        pb, pg = pay(hangi)
        return ornekle(np.minimum(ek[hangi][0], pb)), ornekle(np.minimum(ek[hangi][1], pg))

    if olcer.var:
        mA, mB = olcer.bant_sinyalleri(muz_ham), olcer.bant_sinyalleri(muz_b)
        sA, sB = olcer.bant_sinyalleri(sfx_ham), olcer.bant_sinyalleri(sfx_b)
        onbellek = {}

        def guc_m():
            if "m" not in onbellek:
                eb, eg = yerel_egri("m")
                onbellek["m"] = {tur: olcer.blok_gucu(yol(mA[tur], mB[tur], d_m, d_b, statik, eb, eg)) for tur in ("tam", "telefon")}
            return onbellek["m"]

        def guc_s():
            if "s" not in onbellek:
                eb, eg = yerel_egri("s")
                onbellek["s"] = {tur: olcer.blok_gucu(yol(sA[tur], sB[tur], d_s, d_sb, 0.0, eb, eg)) for tur in ("tam", "telefon")}
            return onbellek["s"]

        def guc_toplam():
            gm, gs = guc_m(), guc_s()
            return {tur: gm[tur] + gs[tur] for tur in gm}

        def yerel_kis(hangi, r, e):
            """Yerel ek kısma: r (0–1 ağırlık, blok başına) × e dB; önce 1–4 kHz'te, o dolunca geniş bantta."""
            pb, pg = pay(hangi)
            eb, eg = ek[hangi]
            dolu = eb >= pb - 0.05
            ek[hangi][1] = np.where(dolu, np.minimum(eg + r * (e + 0.2 * (r > 0)), pg), eg)
            ek[hangi][0] = np.where(dolu, eb, np.minimum(eb + r * (1.5 * e + 0.3 * (r > 0)), pb))
            onbellek.pop(hangi, None)

        def yerel_yer(hangi, sec) -> bool:
            pb, pg = pay(hangi)
            return bool((ek[hangi][0][sec] < pb - 0.05).any() or (ek[hangi][1][sec] < pg - 0.05).any())

        K = int(round(0.4 * SR / olcer.BLOK))

        def tepe_gecisi(guc_f, hangileri, hedef):
            """Yatak tepesi hedefi için yerel kırpma: eksik olan 400 ms'lik pencerelerin tamamı, eksik kadar kısılır.
            `hangileri` birden çoksa her pencerede altyapı gücündeki payı ≥ %30 olan yol(lar) kısılır."""
            for _ in range(8):
                e = olcer.eksik_tepe(guc_f(), hedef)
                if e.max() <= 0.0:
                    return
                e = np.maximum(e, 0.0)
                ilerledi = False
                for hangi in hangileri:
                    ey = e
                    if len(hangileri) > 1:
                        gk, gt = (guc_s() if hangi == "s" else guc_m())["tam"], guc_toplam()["tam"]
                        c = np.ones(K)
                        oran = np.convolve(gk * olcer.etkin, c, "same") / np.maximum(np.convolve(gt * olcer.etkin, c, "same"), 1e-30)
                        ey = np.where(oran >= 0.3, e, 0.0)
                    if ey.max() <= 0.0:
                        continue
                    r = ndimage.maximum_filter1d(ey, size=K + 1, mode="constant")              # eksik pencerenin tamamı
                    r = ndimage.uniform_filter1d(r, 7, mode="nearest")                          # ~70 ms'lik yumuşak geçiş
                    if yerel_yer(hangi, r > 0):
                        yerel_kis(hangi, r / float(r.max()), float(r.max()))
                        ilerledi = True
                if not ilerledi:
                    return

        # (1) konuşmanın altında kabaran efektler: yalnız efekt yoluna bakarak yerel kırpma
        tepe_gecisi(guc_s, ("s",), Ht + 0.3)

        def en_dar():
            """En dar 3 s'lik pencere → (hedefe göre eksik dB, o pencerede altyapı gücünde efektlerin payı, pencere dilimi)."""
            gm, gs = guc_m(), guc_s()
            kotu, efekt_payi, dilim = -1e9, 0.0, slice(0, 0)
            for tur in gm:
                _, m, a_ = olcer.egri(gm[tur] + gs[tur], tur, 3.0)
                if not a_.any():
                    continue
                i = int(np.flatnonzero(a_)[np.argmin(m[a_])])
                if H - m[i] > kotu:
                    sec = slice(max(i - 150, 0), i + 151)
                    pm, ps = float((gm[tur][sec] * olcer.etkin[sec]).sum()), float((gs[tur][sec] * olcer.etkin[sec]).sum())
                    kotu, efekt_payi, dilim = float(H - m[i]), ps / max(pm + ps, 1e-30), sec
            return kotu, efekt_payi, dilim

        # (2) kısa süreli marj: en dar pencerede baskın olan yol derinleşir (efektler yalnız o pencerede)
        for _ in range(40):
            e, efekt_payi, sec = en_dar()
            e += 0.3                                   # küçük güvenlik payı
            if e <= 0.0:
                break
            muz_yer = (d_b < A["kis_bant_en_cok_db"] - 0.01 or d_m < A["kis_muzik_en_cok_db"] - 0.01
                       or statik > -A["muzik_statik_en_cok_db"] + 0.01)
            if yerel_yer("s", sec) and (efekt_payi > 0.5 or (not muz_yer and efekt_payi > 0.1)):
                r = np.zeros(nb)
                r[sec] = 1.0
                yerel_kis("s", ndimage.uniform_filter1d(r, 21, mode="constant"), max(e, 0.3))
            elif muz_yer:
                if d_b < A["kis_bant_en_cok_db"] - 0.01:
                    d_b = min(d_b + max(1.5 * e, 0.3), A["kis_bant_en_cok_db"])
                elif d_m < A["kis_muzik_en_cok_db"] - 0.01:
                    d_m = min(d_m + max(e, 0.2), A["kis_muzik_en_cok_db"])
                else:
                    statik = max(statik - max(e, 0.2), -A["muzik_statik_en_cok_db"])
                onbellek.pop("m", None)
            else:
                break

        # (3) yatak tepesi, müzik + efekt birlikte: kalan eksikte payı olan yol(lar) yerel olarak kısılır
        tepe_gecisi(guc_toplam, ("s", "m"), Ht + 0.2)

        kalan["kisa_db"] = float(max(en_dar()[0], 0.0))
        kalan["tepe_db"] = float(max(olcer.eksik_tepe(guc_toplam(), Ht).max(), 0.0))
        if d_b > A["kis_bant_db"] + 0.01:
            adimlar.append(f"müzik, konuşma altında 1–4 kHz'te {A['kis_bant_db']:g} → {d_b:.1f} dB kısılıyor")
        if d_m > A["kis_muzik_db"] + 0.01:
            adimlar.append(f"müzik, konuşma altında geniş bantta {A['kis_muzik_db']:g} → {d_m:.1f} dB kısılıyor")
        if statik < -0.01:
            adimlar.append(f"müziğin sabit düzeyi {statik:.1f} dB indirildi (kısma sınırları yetmedi)")

        # yerel kırpmaların dökümü: nerede, ne kadar (efektlerde: hangi efekt)
        olaylar = sorted((float(x["t"]), x["ad"]) for x in kurgu.get("sfx", []) if not x["ad"].startswith("ambiyans"))
        if mz.harita.kap.get("zil_ding") is not None:
            olaylar.append((float(mz.harita.kap["zil_ding"]), "kapi_zili (kapanış)"))
        for hangi, liste in (("s", yerel), ("m", yerel_m)):
            pb, pg = pay(hangi)
            ek[hangi] = [np.minimum(ek[hangi][0], pb), np.minimum(ek[hangi][1], pg)]
            etiket, adet = ndimage.label((ek[hangi][0] + ek[hangi][1]) > 0.5)
            for j in range(1, adet + 1):
                ix = np.flatnonzero(etiket == j)
                ta, tb = float(olcer.t[ix[0]]), float(olcer.t[ix[-1]])
                kayit = dict(t0=round(ta, 2), t1=round(tb, 2), bant_ek_db=round(float(ek[hangi][0][ix].max()), 1),
                             genis_ek_db=round(float(ek[hangi][1][ix].max()), 1))
                if hangi == "s":
                    kayit["efektler"] = [ad for t_, ad in sorted(olaylar) if ta - 1.9 <= t_ <= tb]
                liste.append(kayit)
        for y_ in yerel:
            uyar(f"BİLGİ: konuşmanın altındaki efekt kısıldı ({y_['t0']:.2f}–{y_['t1']:.2f} s: {', '.join(y_['efektler']) or '?'}): "
                 f"1–4 kHz'te +{y_['bant_ek_db']:g} dB" + (f", geniş bantta +{y_['genis_ek_db']:g} dB" if y_['genis_ek_db'] > 0.05 else ""))
        for y_ in yerel_m:
            uyar(f"BİLGİ: konuşmanın altında müzik vurgusu kısıldı ({y_['t0']:.2f}–{y_['t1']:.2f} s): 1–4 kHz'te +{y_['bant_ek_db']:g} dB"
                 + (f", geniş bantta +{y_['genis_ek_db']:g} dB" if y_['genis_ek_db'] > 0.05 else ""))
        for adim in adimlar:
            uyar(f"BİLGİ: anlaşılırlık hedefi için kendiliğinden ayar: {adim}")
        if kalan["kisa_db"] > 0.05:
            uyar(f"UYARI: anlaşılırlık hedefi (3 s'lik marj ≥ {H:g} dB) {kalan['kisa_db']:.1f} dB eksik kaldı; kısma sınırlarına ulaşıldı. "
                 f"Seslendirmenin tınısına/düzeyine bakın ya da --muzik-db ile müziği kısın.")
        if kalan["tepe_db"] > 0.05:
            uyar(f"UYARI: konuşmanın altındaki bir efekt/vurgu hâlâ {kalan['tepe_db']:.1f} dB fazla yüksek (yerel kısma sınırına ulaşıldı); "
                 f"rapordaki `kisma.efekt_yerel` ve `anlasilirlik.en_zayif_anlar` listelerine bakın, o efektin `siddet`ini düşürün "
                 f"ya da söz arasına kaydırın.")
        del mA, mB, sA, sB
    muz = yol(muz_ham, muz_b, d_m, d_b, statik, *yerel_egri("m"))
    sfx = yol(sfx_ham, sfx_b, d_s, d_sb, 0.0, *yerel_egri("s"))
    sureler["kisma"] = time.time() - t1
    t1 = time.time()

    # ---- master: yapıştırıcı sıkıştırma → hedef yükseklik + gerçek-tepe sınırlayıcı
    ham = vo + muz + sfx
    l0 = o.lufs(ham)
    g_yap = o.kompresor_kazanc(ham, esik_db=l0 + 1.0, oran=1.5, diz_db=8.0, atak=0.03, birakma=0.25, kip="rms")
    yap = ham * g_yap[:, None]
    kazanc_db = A["hedef_lufs"] - o.lufs(yap)
    for _ in range(6):
        cik, g_sin = o.sinirlayici(yap * float(o.db2lin(kazanc_db)), A["ic_tavan_dbtp"])
        fark = A["hedef_lufs"] - o.lufs(cik)
        if abs(fark) < 0.03:
            break
        kazanc_db += fark
    # baş ve son temiz: ilk 3 ms yumuşak giriş; son 120 ms'de tam sessizliğe iniş
    son = np.ones(n)
    a = int(0.003 * SR)
    son[:a] = o.kosinus_gecis(a, True)
    b0, b1 = n - int(0.20 * SR), n - int(0.12 * SR)
    son[b0:b1] = o.kosinus_gecis(b1 - b0, False)
    son[b1:] = 0.0
    toplam = (g_yap * float(o.db2lin(kazanc_db)) * g_sin * son)[:, None]
    miks = ham * toplam
    tp = o.gercek_tepe_db(miks)
    if tp > A["tavan_dbtp"]:                         # olmaması gerekir; yine de garanti
        duzelt = float(o.db2lin(A["tavan_dbtp"] - 0.05 - tp))
        toplam = toplam * duzelt
        miks = miks * duzelt
        uyar(f"UYARI: gerçek tepe {tp:.2f} dBTP çıktı; {o.lin2db(duzelt):.2f} dB düzeltildi")
    sureler["master"] = time.time() - t1
    katman = dict(muzik=muz * toplam, sfx=sfx * toplam, vo=vo * toplam)
    return dict(miks=miks, katman=katman, muzik_sonuc=mz, vo_bilgi=vo_bilgi, vo_tini=vo_tini, varlik=p, sureler=sureler,
                ayar=A, kisma=dict(muzik_db=round(d_m, 2), muzik_bant_ek_db=round(d_b, 2),
                                   muzik_sabit_db=round(statik, 2), sfx_db=round(d_s, 2),
                                   sfx_bant_ek_db=round(d_sb, 2), kendiliginden=adimlar, efekt_yerel=yerel,
                                   muzik_yerel=yerel_m,
                                   hedefe_kalan_db={a_: round(v_, 2) for a_, v_ in kalan.items()}),
                master=dict(mikste_once_lufs=round(l0, 2), kazanc_db=round(float(kazanc_db), 2),
                            yapistirici_en_cok_db=round(float(-o.lin2db(g_yap.min())), 2),
                            sinirlayici_en_cok_db=round(float(-o.lin2db(g_sin.min())), 2),
                            sinirlayici_etkin_orani=round(float(np.mean(g_sin < 0.999)), 4)))


def parmak_izleri(kurgu: dict, vo_dir: str) -> dict:
    """Miksin girdilerinin SHA-1 özetleri: kurgu (içerik olarak) + kullanılan seslendirme dosyaları.
    `dogrula.py` bunlarla diskteki miksin güncel olup olmadığını denetler."""
    import hashlib
    cik = dict(kurgu_sha1=hashlib.sha1(json.dumps(kurgu, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest(), vo={})
    for v in kurgu.get("vo", []):
        yol = os.path.join(vo_dir, f"{v['id']}.wav")
        if os.path.isfile(yol):
            with open(yol, "rb") as f:
                cik["vo"][v["id"]] = hashlib.sha1(f.read()).hexdigest()
        else:
            cik["vo"][v["id"]] = None
    return cik


def rapor_kur(kurgu: dict, s: dict, miks_yolu: str | None = None) -> dict:
    """miks-rapor.json içeriği: yükseklik, tepe, marjlar, mono uyumu, oktav dengesi, zaman haritası."""
    miks, k = s["miks"], s["katman"]
    h = s["muzik_sonuc"].harita
    n = len(miks)
    sure = n / SR
    yatak = k["muzik"] + k["sfx"]
    # bölüm sınırları: müzik öncesi diyalog + müzik bölümleri + kapanış
    sinir = []
    if h.t_giris > 0.2:
        sinir.append(("acilis", 0.0, h.t_giris))
    kesitler = h.bolum_bilgi
    for i, b in enumerate(kesitler):
        bas = h.t_giris if i == 0 else b["t_hizali"]
        bit = kesitler[i + 1]["t_hizali"] if i + 1 < len(kesitler) else h.t_son
        ad = b["ad"]
        if any(x[0] == ad for x in sinir):
            sinir = [(x[0], x[1], bit) if x[0] == ad else x for x in sinir]
        else:
            sinir.append((ad, bas, bit))
    sinir.append(("kapanis", h.t_son, sure))
    try:
        import pyloudnorm
        pyl = float(pyloudnorm.Meter(SR).integrated_loudness(miks))
    except Exception:
        pyl = None
    _, kisa = o.lufs_egri(miks, 3.0, 0.5)
    _, anlik = o.lufs_egri(miks, 0.4, 0.1)
    p = s["varlik"]
    t = np.arange(n) / SR
    def duzey(x, a, b, maske=None):
        sec = (t >= a) & (t < b)
        if maske is not None:
            sec &= maske
        if sec.sum() < SR // 10:
            return None
        return olcum._yuvarla(10 * np.log10(np.mean(np.sum(o.k_agirlik(x)[sec] ** 2, axis=1)) + 1e-14) - 0.691, 1)
    kz = o.k_agirlik(k["muzik"])
    def kduzey(a, b, maske):
        sec = (t >= a) & (t < b) & maske
        if sec.sum() < SR // 10:
            return None
        v = 10 * np.log10(np.mean(np.sum(kz[sec] ** 2, axis=1)) + 1e-14) - 0.691
        return olcum._yuvarla(v, 1) if v > -100 else None
    bolum_duzey = {ad: dict(muzik_konusma_altinda_lufs=kduzey(a, b, p > 0.9), muzik_boslukta_lufs=kduzey(a, b, p < 0.1))
                   for ad, a, b in sinir}
    olcer = olcum.MarjOlcer(k["vo"])
    marjlar = olcer.rapor(yatak, sinir)
    # en zayıf anlar: altyapının (400 ms) konuşmanın düzeyine en çok yaklaştığı yerler ve o anda baskın olan yol
    gm = olcer.blok_gucu(olcer.bant_sinyalleri(k["muzik"])["tam"])
    gs = olcer.blok_gucu(olcer.bant_sinyalleri(k["sfx"])["tam"])
    tt, mm, aa = olcer.tepe_egrisi(gm + gs, "tam")
    zayif = []
    if aa.any():
        K = 40
        mk = np.where(aa, mm, 99.0)
        for _ in range(6):
            i = int(np.argmin(mk))
            if mk[i] >= 99.0:
                break
            a0, a1 = max(i - K // 2, 0), i + K // 2
            zayif.append(dict(t=round(float(tt[i]), 2), marj_db=round(float(mk[i]), 1),
                              baskin="efekt" if gs[a0:a1].sum() > gm[a0:a1].sum() else "muzik"))
            mk[max(i - 2 * K, 0): i + 2 * K] = 99.0
    rapor = dict(
        dosya=dict(sure_s=round(sure, 6), ornek_sayisi=int(n), ornekleme_hz=SR, kanal=2, bit=24),
        yukseklik=dict(
            butunlesik_lufs=round(o.lufs(miks), 2), pyloudnorm_lufs=olcum._yuvarla(pyl, 2),
            hedef_lufs=s["ayar"]["hedef_lufs"],
            kisa_sureli_en_yuksek_lufs=round(float(kisa.max()), 2), anlik_en_yuksek_lufs=round(float(anlik.max()), 2),
            katmanlar_lufs={ad: olcum._yuvarla(o.lufs(x), 2) for ad, x in k.items()}),
        tepe=dict(gercek_tepe_dbtp=round(o.gercek_tepe_db(miks, 8), 2), ornek_tepe_dbfs=round(float(o.lin2db(np.abs(miks).max())), 2),
                  tavan_dbtp=s["ayar"]["tavan_dbtp"]),
        temizlik=dict(
            ilk_ornek=float(np.abs(miks[0]).max()), ilk_5ms_tepe_dbfs=olcum._yuvarla(o.lin2db(np.abs(miks[: SR // 200]).max()), 1),
            son_100ms_tepe_dbfs=olcum._yuvarla(o.lin2db(np.abs(miks[-SR // 10:]).max(), 1e-12), 1),
            dc=[float(f"{v:.2e}") for v in miks.mean(axis=0)],
            katman_toplami_farki_dbfs=olcum._yuvarla(o.lin2db(np.abs(sum(k.values()) - miks).max(), 1e-12), 1)),
        anlasilirlik=dict(hedef_db=s["ayar"]["marj_hedef_db"], tepe_hedef_db=s["ayar"]["marj_tepe_hedef_db"],
                          aciklama="konuşma − (müzik+efekt), 1–4 kHz bandı; yalnız konuşmanın sürdüğü anlar sayılır "
                                   "(etkinlik ağırlıklı). '3s': kısa süreli marj (hedef: en_az ≥ hedef_db). 'yatak_tepesi': "
                                   "altyapının 400 ms'lik düzeyi, konuşmanın çevredeki 3 s'lik düzeyine göre (hedef: en_az ≥ "
                                   "tepe_hedef_db; konuşmanın altında kabaran efektleri yakalar). '400ms': anlık marj — "
                                   "gerçek konuşmada hecelerin kendi 1–4 kHz enerjisi çok oynadığı için yalnız tanı amaçlı.",
                          **marjlar,
                          yalniz_muzige_karsi={"3s": olcer.genel(k["muzik"], 3.0), "yatak_tepesi": olcer.genel(k["muzik"], None)},
                          yalniz_efekte_karsi={"3s": olcer.genel(k["sfx"], 3.0), "yatak_tepesi": olcer.genel(k["sfx"], None)},
                          en_zayif_anlar=zayif),
        kisma=dict(**s["kisma"], bolumlere_gore=bolum_duzey),
        master=s["master"],
        mono_uyumu=dict(miks=olcum.stereo_bagintisi(miks), muzik=olcum.stereo_bagintisi(k["muzik"])),
        muzik_tayfi=olcum.oktav_bantlari(k["muzik"][int(h.t_d0 * SR): int(h.t_son * SR)]),
        miks_tayfi=olcum.oktav_bantlari(miks),
        seslendirme=s["vo_bilgi"],
        seslendirme_tinisi={ses: dict(
            klip_sayisi=d["klip_sayisi"], varlik_eksigi_db=d["varlik_eksigi_db"], varlik_yukseltmesi_db=d["varlik_db"],
            aciklama="LTASS'a (tipik konuşma tayfı) göre fark ve uygulanan tiz düzeltmesi; 1/3 oktav bantlar, dB",
            ltassa_gore_fark_db={f"{int(f)}": round(float(v), 1) for f, v in zip(LTASS_F, d["fark"]) if 200 <= f <= 10000},
            duzeltme_db={f"{int(f)}": round(float(v), 1) for f, v in zip(LTASS_F, d["egri"]) if v > 0.05})
            for ses, d in s["vo_tini"].items()},
        yer_tutucu_seslendirme=[v["id"] for v in s["vo_bilgi"] if v["yer_tutucu"]],
        muzik_haritasi=muzik.harita_ozeti(h),
        ayar=s["ayar"],
        uretim_suresi_s={a: round(v, 2) for a, v in s["sureler"].items()},
    )
    if miks_yolu:
        rapor["ffmpeg_ebur128"] = olcum.ffmpeg_ebur128(miks_yolu)
    return rapor


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Rango reklamı: müzik + efekt + seslendirme miksi.")
    ap.add_argument("--kurgu", required=True, help="kurgu (cue) JSON dosyası")
    ap.add_argument("--vo-dir", default=os.path.join(BURASI, "..", "cikti", "vo"), help="<id>.wav seslendirmeleri")
    ap.add_argument("--cikti", default=os.path.join(BURASI, "..", "cikti"), help="çıktı klasörü")
    ap.add_argument("--metinler", default=os.path.join(BURASI, "..", "seslendirme", "metinler.json"),
                    help="yer tutucu süreleri için (yalnız okunur; yoksa boşluklardan kestirilir)")
    ap.add_argument("--muzik-db", type=float, default=0.0, help="müzik yoluna ek kazanç (dB)")
    ap.add_argument("--sfx-db", type=float, default=0.0, help="efekt yoluna ek kazanç (dB)")
    ap.add_argument("--vo-db", type=float, default=0.0, help="seslendirme yoluna ek kazanç (dB)")
    ap.add_argument("--hedef-lufs", type=float, default=AYAR["hedef_lufs"])
    ap.add_argument("--tini-db", type=float, default=AYAR["tini_en_cok_db"],
                    help="boğuk seslendirmede en çok tiz düzeltmesi, dB (0: kapalı; varsayılan %(default)s)")
    a = ap.parse_args(argv)
    t0 = time.time()
    with open(a.kurgu, encoding="utf-8") as f:
        kurgu = json.load(f)
    uyarilar = []

    def uyar(m):
        uyarilar.append(m)
        print(m, file=sys.stderr)

    izler = parmak_izleri(kurgu, a.vo_dir)
    try:
        s = miksle(kurgu, a.vo_dir, a.metinler, dict(muzik_db=a.muzik_db, sfx_db=a.sfx_db, vo_db=a.vo_db,
                                                     hedef_lufs=a.hedef_lufs, tini_en_cok_db=a.tini_db), uyar)
    except (ValueError, KeyError) as hata:              # ör. bilinmeyen efekt adı, eksik kurgu anahtarı
        print(f"HATA (kurgu: {a.kurgu}): {hata}", file=sys.stderr)
        return 2
    os.makedirs(a.cikti, exist_ok=True)
    yol = os.path.join(a.cikti, "miks.wav")
    o.wav_yaz(yol, s["miks"])
    for ad, x in s["katman"].items():
        o.wav_yaz(os.path.join(a.cikti, f"{ad}.wav"), x)
    t1 = time.time()
    rapor = rapor_kur(kurgu, s, yol)
    rapor["uyarilar"] = uyarilar
    rapor["kurgu"] = os.path.abspath(a.kurgu)
    if izler != parmak_izleri(kurgu, a.vo_dir):
        uyar("UYARI: seslendirme dosyaları miks sırasında değişti — miks.py'yi yeniden çalıştırın")
    rapor["kaynaklar"] = dict(vo_dir=os.path.abspath(a.vo_dir), **izler)
    rapor["uretim_suresi_s"]["olcum"] = round(time.time() - t1, 2)
    rapor["uretim_suresi_s"]["toplam"] = round(time.time() - t0, 2)
    olcum.json_yaz(os.path.join(a.cikti, "miks-rapor.json"), rapor)
    olcum.json_yaz(os.path.join(a.cikti, "miks-kurgu.json"), kurgu)       # miksin üretildiği kurgunun kopyası
    y, tp, an = rapor["yukseklik"], rapor["tepe"], rapor["anlasilirlik"]
    print(f"miks.wav: {rapor['dosya']['sure_s']:.3f} s | {y['butunlesik_lufs']:.2f} LUFS | gerçek tepe {tp['gercek_tepe_dbtp']:.2f} dBTP")
    for ad in ("tam", "telefon"):
        g3, gt = an[ad]["3s"]["genel"], an[ad]["yatak_tepesi"]["genel"]
        if g3 and gt:
            print(f"  konuşma − altyapı, 1–4 kHz ({ad}): 3 s'lik marj en az {g3['en_az']} dB ({g3['en_az_ani']} s'de), ortanca "
                  f"{g3['ortanca']} dB (hedef ≥ {an['hedef_db']:g}); yatak tepesi en az {gt['en_az']} dB ({gt['en_az_ani']} s'de;"
                  f" hedef ≥ {an['tepe_hedef_db']:g})")
    mh = rapor["muzik_haritasi"]
    print("  bölüm başları (kurgu → müzik): " + ", ".join(
        f"{b['ad']} {b['t_kurgu']:g}→{b['t_hizali']:g} ({b['sapma']:+.2f} s)" for b in mh["bolumler"] if b["sapma"] is not None)
        + f", kapanış {mh['kapanis']['t_kurgu']:g}→{mh['kapanis']['ilk_akor']:g} ({mh['kapanis']['sapma']:+.2f} s)"
        + "".join(f"; dur-kalk {d['t_kes']:g}–{d['t_donus']:g}" for d in mh["dur_kalk"]))
    if rapor["yer_tutucu_seslendirme"]:
        print(f"  DİKKAT: {len(rapor['yer_tutucu_seslendirme'])} seslendirme yer tutucu (dosyası yok): "
              + ", ".join(rapor["yer_tutucu_seslendirme"]))
    ks = rapor["kisma"]
    print(f"  konuşma altında kısma: müzik {ks['muzik_db']} dB (+{ks['muzik_bant_ek_db']} dB 1–4 kHz), efekt {ks['sfx_db']} dB "
          f"(+{ks['sfx_bant_ek_db']} dB 1–4 kHz) | süre: {rapor['uretim_suresi_s']['toplam']} s | çıktı: {os.path.abspath(a.cikti)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
