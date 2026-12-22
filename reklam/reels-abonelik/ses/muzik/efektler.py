#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Rango reklamı — sentezlenmiş ses efektleri (örnek/kayıt yok, hepsi koddan).

Kullanım (içe aktararak):
    import efektler
    x = efektler.uret("kapi_zili", siddet=0.9, aralik=0.42)      # (n, 2) stereo, 48 kHz
    iz = efektler.sfx_izi(kurgu)                                   # kurgu dosyasındaki bütün efektler

Komut satırı:
    python efektler.py --liste                                     # adlar + parametreler
    python efektler.py --tek mat_acil --cikti /tmp/mat.wav sure=1.5 tohum=3
    python efektler.py --kurgu kurgu-ornek.json --cikti sfx.wav

Her efektin ortak parametreleri: `sure` (saniye; verilmezse efektin varsayılanı), `siddet` (0–1 doğrusal
kazanç), `pan` (−1 sol … +1 sağ), `tohum` (rastgelelik tohumu; aynı tohum → aynı ses).
Düzeyler konuşma düzeyine göre ayarlıdır: `seviye_db`, siddet=1 iken efektin en yüksek 100 ms'lik
K-ağırlıklı düzeyinin konuşmanın (VO_HEDEF_LUFS) kaç dB altında olduğunu söyler.
"""
from __future__ import annotations

import inspect
import sys

import ortak as o          # ilk: numpy yüklenmeden önce iş parçacığı sınırlarını (≤ 2) koyar

import numpy as np

from ortak import SR

_KAYIT: dict[str, dict] = {}
_ORTAK = ("siddet", "pan")


def efekt(ad: str, seviye_db, aciklama: str):
    def sarici(fn):
        imza = inspect.signature(fn)
        _KAYIT[ad] = dict(fn=fn, seviye_db=seviye_db, aciklama=aciklama,
                          parametreler={p.name: p.default for p in imza.parameters.values()})
        return fn
    return sarici


def adlar() -> list[str]:
    return sorted(_KAYIT)


def uret(ad: str, siddet: float = 1.0, pan: float = 0.0, **parametreler) -> np.ndarray:
    """Adı verilen efekti üretir → (n, 2). Bilinmeyen ad ya da parametre yüksek sesle hata verir."""
    if ad not in _KAYIT:
        raise ValueError(f"Bilinmeyen efekt adı: {ad!r}. Geçerli adlar: {', '.join(adlar())}")
    k = _KAYIT[ad]
    yabanci = sorted(set(parametreler) - set(k["parametreler"]))
    if yabanci:
        raise ValueError(f"'{ad}' efekti şu parametreleri tanımıyor: {', '.join(yabanci)}. "
                         f"Geçerli: {', '.join(list(k['parametreler']) + list(_ORTAK))}")
    parametreler = {a: v for a, v in parametreler.items() if v is not None}
    ham = np.asarray(k["fn"](**parametreler), dtype=float)
    if k["seviye_db"] is not None:
        olcum = o.seviye_hizli(ham)
        ham = ham * float(o.db2lin(o.VO_HEDEF_LUFS + k["seviye_db"] - olcum))
    y = o.pan(ham, pan) * float(siddet)
    return o.kenar(y, 0.001, 0.004)


def sfx_izi(kurgu: dict, sure: float | None = None, uyar=print) -> np.ndarray:
    """Kurgu dosyasındaki `sfx` listesini tek bir stereo ize yerleştirir."""
    sure = float(kurgu["sure"] if sure is None else sure)
    iz = np.zeros((int(round(sure * SR)), 2))
    for i, olay in enumerate(kurgu.get("sfx", [])):
        olay = dict(olay)
        if "ad" not in olay or "t" not in olay:
            raise ValueError(f"sfx[{i}]: 'ad' ve 't' zorunlu: {olay}")
        ad = olay.pop("ad")
        t = float(olay.pop("t"))
        x = uret(ad, **olay)
        if t >= sure or t + len(x) / SR <= 0:
            uyar(f"UYARI: sfx[{i}] '{ad}' t={t:.2f} s kurgunun dışında kalıyor, atlandı")
            continue
        o.ekle(iz, x, t)
    return iz


# ----------------------------------------------------------------------------- küçük yardımcılar


def _n(sure: float, en_az: float = 0.02) -> int:
    return max(int(round(max(float(sure), en_az) * SR)), 64)


def _vur(n: int, tau: float, atak: float = 0.0005) -> np.ndarray:
    """Vurmalı zarf: çok kısa yükseliş + üstel sönüm."""
    t = np.arange(n) / SR
    return (1.0 - np.exp(-t / atak)) * np.exp(-t / tau)


def _kayan_sinus(f0: float, f1: float, n: int, tau: float) -> np.ndarray:
    """f0'dan f1'e üstel yaklaşan sinüs (tau: frekans zaman sabiti)."""
    t = np.arange(n) / SR
    f = f1 + (f0 - f1) * np.exp(-t / tau)
    return np.sin(2.0 * np.pi * np.cumsum(f) / SR)


def _can(n: int, tepe: float = 0.5, us: float = 1.5) -> np.ndarray:
    """Çan biçimli zarf; tepe noktası süre içinde `tepe` oranında."""
    u = (np.arange(n) + 0.5) / n
    w = np.where(u < tepe, u / tepe * 0.5, 0.5 + (u - tepe) / (1.0 - tepe) * 0.5)
    return np.sin(np.pi * w) ** us


def _ton(f: float, n: int, tau: float, atak: float = 0.001, faz: float = 0.0) -> np.ndarray:
    t = np.arange(n) / SR
    return np.sin(2.0 * np.pi * f * t + faz) * (1.0 - np.exp(-t / atak)) * np.exp(-t / tau)


def _tik(n: int, g, f1: float, f2: float, tau: float) -> np.ndarray:
    return o.bant(o.beyaz(n, g), f1, f2, 2) * _vur(n, tau, 0.0002)


# ----------------------------------------------------------------------------- kapı zili (müzik kapanışı da bunu kullanır)

ZIL_ORANLAR = (1.0, 2.756, 5.404, 8.933)       # serbest çubuğun kipleri — hafif uyumsuz
ZIL_GENLIK = (1.0, 0.30, 0.10, 0.035)
ZIL_TAU = (1.05, 0.38, 0.13, 0.05)


def zil_notasi(frekans: float, sure: float = 2.6, tokmak: float = 1.0, tohum: int = 0) -> np.ndarray:
    """Tek bir kapı zili çubuğu (tek kanal, kuru). Kapı zili efekti ve müzik kapanışı aynı tınıyı paylaşır."""
    n = _n(sure)
    t = np.arange(n) / SR
    g = o.rastgele(tohum, "zil", int(frekans))
    olcek = (659.26 / frekans) ** 0.35
    y = np.zeros(n)
    for oran, genlik, tau in zip(ZIL_ORANLAR, ZIL_GENLIK, ZIL_TAU):
        f = frekans * oran
        if f > SR * 0.45:
            continue
        zarf = np.exp(-t / (tau * olcek))
        # iki çok yakın bileşen: hafif, yavaş bir titreşim (çubuk + rezonatör)
        y += genlik * zarf * (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * (f * 1.0012 + 0.4) * t + 1.0))
    y *= 1.0 - np.exp(-t / 0.0012)
    # tokmağın çubuğa vuruşu: kısa parlak tık + alçak mekanik "tak"
    m = min(n, int(0.08 * SR))
    y[:m] += tokmak * 0.16 * _tik(m, g, 1500.0, 5200.0, 0.004)
    y[:m] += tokmak * 0.10 * _kayan_sinus(260.0, 170.0, m, 0.02) * _vur(m, 0.022)
    return o.kenar(y, 0.0, min(0.25, sure * 0.2))


@efekt("kapi_zili", -4.0, "İki notalı kapı zili (ding-dong): E5 → C5, vurulan çubuk tınısı + hafif oda kuyruğu")
def kapi_zili(sure=None, tohum=0, aralik=0.42, nota1="E5", nota2="C5", oda=0.5):
    """aralik: iki nota arası (s). oda: oda kuyruğu miktarı (0–1). sure: toplam uzunluk (kuyruk dahil)."""
    aralik = float(aralik)
    toplam = float(sure) if sure else aralik + 2.6
    n = _n(toplam)
    kuru = np.zeros(n)
    o.ekle(kuru, zil_notasi(o.nota_hz(nota1), min(2.6, toplam), tohum=tohum), 0.0)
    o.ekle(kuru, zil_notasi(o.nota_hz(nota2), min(2.6, max(toplam - aralik, 0.2)), tohum=tohum + 1), aralik, 0.9)
    y = o.stereo(kuru)
    if oda > 0:
        ir = o.yanki_ir(0.55, 11, 0.006, 0.45, 0.7)
        y = y + o.yanki(kuru, ir, kuyruk=False) * float(o.db2lin(-15.0 + 6.0 * (oda - 0.5)))
    return o.kenar(y, 0.0, 0.12)


# ----------------------------------------------------------------------------- stüdyo ortamı


def _kus(g: np.random.Generator, tur: int) -> np.ndarray:
    parca = []
    if tur == 0:      # serçe: aşağı kayan kısa "cik"ler
        for _ in range(int(g.integers(2, 5))):
            d = g.uniform(0.04, 0.07)
            n = int(d * SR)
            t = np.arange(n) / SR
            fa, fb = g.uniform(4200, 5600), g.uniform(2700, 3500)
            f = fa * (fb / fa) ** (t / d)
            parca.append(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.hanning(n) ** 0.8 * g.uniform(0.6, 1.0))
            parca.append(np.zeros(int(g.uniform(0.05, 0.10) * SR)))
    elif tur == 1:    # baştankara: iki tonlu "ti-tü"
        for _ in range(int(g.integers(1, 3))):
            for f0, d in ((g.uniform(4400, 4900), 0.13), (g.uniform(3500, 3900), 0.16)):
                n = int(d * SR)
                t = np.arange(n) / SR
                f = f0 * (1.0 + 0.012 * np.sin(2 * np.pi * 28.0 * t))
                parca.append(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.hanning(n) ** 0.5)
                parca.append(np.zeros(int(0.03 * SR)))
            parca.append(np.zeros(int(g.uniform(0.10, 0.16) * SR)))
    else:             # kısa tril
        f0 = g.uniform(5000, 6200)
        for i in range(int(g.integers(6, 11))):
            n = int(0.018 * SR)
            parca.append(np.sin(2 * np.pi * f0 * (1 - 0.02 * i) * np.arange(n) / SR) * np.hanning(n))
            parca.append(np.zeros(int(0.016 * SR)))
    return np.concatenate(parca)


@efekt("ambiyans_studyo", None, "Sessiz stüdyo oda tonu; açık kapıdan gelen uzak sabah kuşları")
def ambiyans_studyo(sure=6.0, tohum=0, kus=1.0, giris=0.25, cikis=None):
    """kus: kuş sesi miktarı (0 = yok). giris/cikis: açılış ve kapanış geçiş süreleri (s)."""
    n = _n(sure, 0.5)
    t = np.arange(n) / SR
    g = o.rastgele(tohum, "ambiyans")
    # oda tonu: alçak uğultu (mono) + hafif orta/tiz hava (kanallar arası kısmen bağımsız)
    alt = o.bant(o.renkli(n, g, 2.0), 45.0, 320.0, 2)
    y = np.zeros((n, 2))
    ortak_orta = o.bant(o.renkli(n, g, 1.0), 250.0, 2600.0, 1)
    for k in range(2):
        yan = o.bant(o.renkli(n, g, 1.0), 250.0, 2600.0, 1)
        hava = o.yuksek(o.beyaz(n, g), 4500.0, 2)
        y[:, k] = alt * 1.0 + (0.6 * ortak_orta + 0.8 * yan) * 0.42 + hava * 0.035
    y *= (1.0 + 0.12 * np.sin(2 * np.pi * 0.11 * t + g.uniform(0, 6.28)))[:, None]
    # düzey: oda tonu konuşmanın 21 dB altında (siddet=1 iken)
    y *= float(o.db2lin(o.VO_HEDEF_LUFS - 21.0 - o.lufs_egri(y, min(3.0, sure * 0.9), 0.5)[1].max()))
    if kus > 0:
        kuslar = np.zeros(n)
        ts = 0.35 + g.uniform(0.0, 0.5)
        while ts < sure - 0.9:
            c = _kus(g, int(g.integers(0, 3))) * g.uniform(0.35, 1.0)
            o.ekle(kuslar, c, ts)
            ts += len(c) / SR + g.uniform(0.45, 1.5)
        kuslar = o.alcak(kuslar, 7500.0, 2)
        kuslar = kuslar + 0.3 * np.concatenate([np.zeros(int(0.031 * SR)), kuslar])[:n]   # dışarıdan tek yansıma
        ks = o.pan(kuslar, 0.55) + o.yanki(kuslar, o.yanki_ir(0.7, 23, 0.012, 0.4, 0.4), kuyruk=False) * 0.6
        oda_rms = np.sqrt(np.mean(y ** 2))
        ks *= float(kus) * 3.2 * oda_rms / (np.max(np.abs(ks)) + 1e-12)
        y += ks
    cikis = min(1.2, sure * 0.25) if cikis is None else float(cikis)
    return o.kenar(y, float(giris), cikis)


# ----------------------------------------------------------------------------- sahne efektleri


@efekt("kapi", -10.0, "Yumuşak kapı hareketi + dil (mandal) tıkırtısı")
def kapi(sure=0.6, tohum=0, gicirti=0.15):
    n = _n(sure, 0.3)
    t = np.arange(n) / SR
    g = o.rastgele(tohum, "kapi")
    hava = o.bant(o.renkli(n, g, 1.5), 90.0, 700.0, 2) * _can(n, 0.4, 1.5) * 0.6
    y = hava
    if gicirti > 0:
        f = 290.0 + 40.0 * np.sin(2 * np.pi * 3.1 * t) - 60.0 * t / max(sure, 0.1)
        testere = 2.0 * ((np.cumsum(f) / SR) % 1.0) - 1.0
        y = y + o.bant(testere, 700.0, 2400.0, 2) * _can(n, 0.35, 3.0) * 0.25 * float(gicirti)
    tm = int(min(0.62 * sure, sure - 0.16) * SR)
    m = n - tm
    dil = (_tik(m, g, 1200.0, 4200.0, 0.003) * 0.9 + _ton(950.0, m, 0.022) * 0.35 + _ton(2300.0, m, 0.010) * 0.2
           + _kayan_sinus(150.0, 100.0, m, 0.03) * _vur(m, 0.04) * 0.8)
    y[tm:] += dil * 1.15
    k2 = int(0.014 * SR)
    if m > k2 + 64:
        y[tm + k2:] += _tik(m - k2, g, 1500.0, 5000.0, 0.002) * 0.4
    return y


@efekt("kagit", -13.0, "Hafif kâğıt hışırtısı (tohumla çeşitlenir)")
def kagit(sure=0.5, tohum=0):
    n = _n(sure, 0.08)
    g = o.rastgele(tohum, "kagit")
    govde = o.tepe_eq(o.alcak(o.yuksek(o.beyaz(n, g), 1700.0, 2), 11000.0, 2), 4500.0, 4.0, 0.8)
    # çıtırtı zarfı: rastgele anlarda kısa darbeler
    darbe = np.zeros(n)
    adet = max(int(sure * g.uniform(70, 110)), 3)
    yer = g.integers(0, n, adet)
    np.add.at(darbe, yer, g.exponential(1.0, adet))
    k = np.exp(-1.0 / (0.004 * SR))
    citir = o.signal.lfilter([1.0 - k], [1.0, -k], darbe)
    # hareket zarfı: birkaç üst üste binen kabarma
    har = np.zeros(n)
    for _ in range(int(g.integers(2, 5))):
        uz = int(g.uniform(0.25, 0.6) * n)
        bas = int(g.uniform(0, max(n - uz, 1)))
        har[bas:bas + uz] += np.hanning(uz)[: len(har[bas:bas + uz])] * g.uniform(0.5, 1.0)
    har /= har.max() + 1e-9
    y = govde * (0.18 * har + citir / (citir.max() + 1e-9) * (0.25 + 0.75 * har))
    y += o.bant(o.beyaz(n, g), 300.0, 900.0, 1) * har * 0.05
    return o.kenar(y, 0.004, 0.02)


@efekt("adim", -15.0, "Küçük, yumuşak ayak sesi")
def adim(sure=0.18, tohum=0):
    n = _n(sure, 0.08)
    g = o.rastgele(tohum, "adim")
    y = _kayan_sinus(115.0, 68.0, n, 0.03) * _vur(n, 0.035, 0.002) * 1.0
    # orta bant (küçük hoparlörde de duyulan kısım): taban tıkırtısı + ahşap zeminin kısa tok sesi
    y += o.bant(o.beyaz(n, g), 380.0, 1700.0, 2) * _vur(n, 0.014, 0.001) * 1.9
    y += _ton(470.0, n, 0.018, 0.001) * 0.45 + _ton(820.0, n, 0.010, 0.001) * 0.2
    y += o.yuksek(o.beyaz(n, g), 3000.0, 2) * _vur(n, 0.008, 0.0005) * 0.12
    return y


@efekt("mat_indir", -9.0, "Yumuşak köpük matın yere bırakılışı")
def mat_indir(sure=0.4, tohum=0):
    n = _n(sure, 0.15)
    g = o.rastgele(tohum, "mat_indir")
    y = _kayan_sinus(88.0, 54.0, n, 0.05) * _vur(n, 0.07, 0.004) * 1.0
    y += o.alcak(o.beyaz(n, g), 350.0, 2) * _vur(n, 0.05, 0.003) * 0.8
    # köpüğün "pat"ı: orta bantta gövde (küçük hoparlörde efektin duyulan kısmı)
    y += o.bant(o.beyaz(n, g), 260.0, 1100.0, 2) * _vur(n, 0.038, 0.002) * 1.7
    t = np.arange(n) / SR
    puf = (1.0 - np.exp(-t / 0.015)) * np.exp(-t / 0.09)
    y += o.bant(o.beyaz(n, g), 600.0, 2200.0, 1) * puf * 0.4
    return y


@efekt("mat_acil", -4.0, "Rulo matın birden açılıp salon boyunca yuvarlanması: şak + yuvarlanma + son şaplak")
def mat_acil(sure=1.4, tohum=0, yon=1.0):
    """yon: +1 soldan sağa, −1 sağdan sola yuvarlanır (pan parametresi bütün yolu kaydırır)."""
    n = _n(sure, 0.6)
    t = np.arange(n) / SR
    g = o.rastgele(tohum, "mat_acil")
    t_son = sure - 0.17
    u = np.clip(t / t_son, 0.0, 1.0)
    zr = (1.0 - np.exp(-t / 0.03)) * (1.0 - 0.6 * u)
    i_son = int(t_son * SR)
    bit = int(0.09 * SR)
    zr[i_son - bit:i_son] *= o.kosinus_gecis(bit, False)
    zr[i_son:] = 0.0
    fb = 9.0 + 8.0 * u ** 0.7 - 3.0 * u ** 3
    tumsek = (0.5 + 0.5 * np.cos(2 * np.pi * np.cumsum(fb) / SR)) ** 3
    gumbur = o.bant(o.renkli(n, g, 1.6), 80.0, 650.0, 2) * (0.35 + 0.65 * tumsek)
    fc = 450.0 * 2.0 ** (1.6 * np.sin(np.pi * u) ** 1.0 * (1.0 - 0.35 * u))
    his = o.tarama_suzgec(o.beyaz(n, g), fc, "bp", 1.2, 300.0, 2400.0) * (0.6 + 0.4 * tumsek)
    rulo = (gumbur * 0.85 + his * 1.0) * zr
    y = o.pan_egri(rulo, float(yon) * (-0.6 + 1.2 * u))
    # açılış şaklaması
    sn = min(n, int(0.14 * SR))
    ts = np.arange(sn) / SR
    sak = (o.bant(o.beyaz(sn, g), 280.0, 2800.0, 2) * np.exp(-ts / 0.018) * 1.4
           + o.yuksek(o.beyaz(sn, g), 3000.0, 2) * np.exp(-ts / 0.004) * 0.35
           + _kayan_sinus(105.0, 62.0, sn, 0.02) * _vur(sn, 0.045, 0.001) * 1.0)
    y[:sn] += o.pan(sak * 1.5, -0.6 * float(yon))
    # sondaki yumuşak şaplak
    fl = n - i_son
    tf = np.arange(fl) / SR
    sap = (o.bant(o.beyaz(fl, g), 220.0, 1600.0, 2) * np.exp(-tf / 0.03) * 1.4
           + _kayan_sinus(90.0, 60.0, fl, 0.02) * _vur(fl, 0.05, 0.002) * 0.7)
    y[i_son:] += o.pan(sap * 0.9, 0.6 * float(yon))
    return y


@efekt("vis", -11.0, "Geçiş vınlaması (whoosh)")
def vis(sure=0.4, tohum=0, yon=1.0, f_alt=400.0, f_ust=2800.0):
    """yon: +1 pesten tize, −1 tizden pese. f_alt/f_ust: süpürme aralığı (Hz)."""
    n = _n(sure, 0.1)
    g = o.rastgele(tohum, "vis")
    u = (np.arange(n) + 0.5) / n
    if yon < 0:
        u = u[::-1]
    fc = f_alt * (f_ust / f_alt) ** u
    govde = o.tarama_suzgec(o.beyaz(n, g), fc, "bp", 1.4, f_alt * 0.9, f_ust * 1.1)
    hava = o.bant(o.renkli(n, g, 1.0), 150.0, 420.0, 1) * 0.35
    zarf = _can(n, 0.58, 2.0)
    return o.pan_egri((govde + hava) * zarf, 0.3 * (2.0 * (np.arange(n) / n) - 1.0))


@efekt("kaydir", -14.0, "Kâğıt/parmak kaydırma sesi")
def kaydir(sure=0.22, tohum=0):
    n = _n(sure, 0.08)
    g = o.rastgele(tohum, "kaydir")
    u = (np.arange(n) + 0.5) / n
    fc = 1800.0 * (5200.0 / 1800.0) ** u
    y = o.tarama_suzgec(o.beyaz(n, g), fc, "bp", 1.1, 1500.0, 6000.0)
    surt = 1.0 + 0.35 * o.alcak(o.beyaz(n, g), 110.0, 2) * 6.0
    y = y * np.clip(surt, 0.2, 2.0) * _can(n, 0.3, 1.3)
    y += o.bant(o.beyaz(n, g), 400.0, 1200.0, 1) * _can(n, 0.4, 2.0) * 0.12
    return y


@efekt("dokun", -15.0, "Arayüz dokunma sesi (yumuşak 'tık')")
def dokun(sure=0.09, tohum=0, frekans=1046.5):
    n = _n(sure, 0.04)
    g = o.rastgele(tohum, "dokun")
    olcek = sure / 0.09
    y = _kayan_sinus(frekans, frekans * 0.78, n, 0.012) * _vur(n, 0.020 * olcek, 0.001)
    y += o.yuksek(o.beyaz(n, g), 2500.0, 2) * _vur(n, 0.0025, 0.0002) * 0.18
    return y


def _yumusak_nota(f: float, n: int, tau: float, parlak: float = 0.2) -> np.ndarray:
    t = np.arange(n) / SR
    zarf = (1.0 - np.exp(-t / 0.002)) * np.exp(-t / tau)
    ind = 1.4 * np.exp(-t / 0.018)
    return zarf * (np.sin(2 * np.pi * f * t + ind * np.sin(2 * np.pi * f * 2 * t))
                   + parlak * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / (tau * 0.5))
                   + parlak * 0.3 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t / (tau * 0.3)))


@efekt("bildirim", -9.0, "Kısa, hoş bildirim sesi: yükselen iki nota (kapı zilinden belirgin biçimde farklı)")
def bildirim(sure=0.8, tohum=0, nota1="D6", nota2="G6", aralik=0.095):
    n = _n(sure, 0.3)
    kuru = np.zeros(n)
    o.ekle(kuru, _yumusak_nota(o.nota_hz(nota1), min(n, int(0.35 * SR)), 0.075), 0.0, 0.85)
    n2 = n - int(aralik * SR)
    o.ekle(kuru, _yumusak_nota(o.nota_hz(nota2), n2, min(0.26, sure * 0.33)), aralik, 1.0)
    y = o.stereo(kuru) + o.yanki(kuru, o.yanki_ir(0.5, 31, 0.004, 0.6, 0.3), kuyruk=False) * float(o.db2lin(-16.0))
    return o.kenar(y, 0.0, 0.05)


@efekt("sandalye", -11.0, "Sandalyenin ahşap zeminde çekilmesi")
def sandalye(sure=0.45, tohum=0):
    n = _n(sure, 0.2)
    t = np.arange(n) / SR
    g = o.rastgele(tohum, "sandalye")
    u = t / sure
    f = 38.0 + 20.0 * u + 4.0 * o.alcak(o.beyaz(n, g), 12.0, 1) * 10.0
    faz = (np.cumsum(np.clip(f, 20.0, 90.0)) / SR) % 1.0
    titre = (1.0 - faz) ** 3                               # tutun-kay darbeleri
    kaynak = o.bant(o.beyaz(n, g), 220.0, 1500.0, 2)
    surt = kaynak * (0.35 + 0.65 * titre)
    surt = surt + 1.1 * o.rezonans(surt, 330.0, 5.0) + 1.5 * o.rezonans(surt, 790.0, 5.0) + 0.7 * o.rezonans(surt, 1280.0, 6.0)
    zarf = (1.0 - np.exp(-t / 0.03)) * np.clip((sure - 0.07 - t) / 0.05, 0.0, 1.0)
    y = surt * zarf
    tm = int(max(sure - 0.09, 0.05) * SR)
    m = n - tm
    y[tm:] += (_kayan_sinus(170.0, 125.0, m, 0.02) * _vur(m, 0.03, 0.001) * 1.5
               + _tik(m, g, 500.0, 3000.0, 0.005) * 1.8)
    return y


@efekt("sise", -13.0, "Küçük cam şişe tıngırtısı")
def sise(sure=0.45, tohum=0, cift=True):
    """cift: iki şişenin birbirine değmesi gibi ikinci, daha hafif bir tıngırtı ekler."""
    n = _n(sure, 0.15)
    g = o.rastgele(tohum, "sise")
    y = np.zeros(n)
    for sira, (gecikme, kazanc, carpan) in enumerate(((0.0, 1.0, 1.0), (0.085, 0.55, 1.071))):
        if sira == 1 and not cift:
            break
        i0 = int(gecikme * SR)
        m = n - i0
        if m < 256:
            break
        for f, a, tau in ((2350.0, 1.0, 0.11), (3920.0, 0.7, 0.08), (5480.0, 0.45, 0.05),
                          (7340.0, 0.3, 0.035), (9100.0, 0.15, 0.02)):
            y[i0:] += kazanc * a * _ton(f * carpan * g.uniform(0.985, 1.015), m, tau, 0.0004, g.uniform(0, 6.28))
        y[i0:] += kazanc * o.yuksek(o.beyaz(m, g), 5000.0, 2) * _vur(m, 0.0015, 0.0001) * 0.7
    return y


@efekt("kasa", -13.0, "Hafif kasa/bozuk para tıkırtısı")
def kasa(sure=0.4, tohum=0):
    n = _n(sure, 0.15)
    g = o.rastgele(tohum, "kasa")
    y = _tik(n, g, 1500.0, 5000.0, 0.002) * 0.9 + _ton(1100.0, n, 0.008) * 0.5
    i0 = int(0.045 * SR)
    m = n - i0
    t = np.arange(m) / SR
    salla = 1.0 + 0.35 * np.sin(2 * np.pi * 34.0 * t)
    for f, a, tau in ((3520.0, 1.0, 0.12), (5274.0, 0.6, 0.08), (7900.0, 0.3, 0.05)):
        y[i0:] += a * _ton(f * g.uniform(0.99, 1.01), m, tau, 0.0005, g.uniform(0, 6.28)) * salla * 0.6
    return y


@efekt("gonder", -11.0, "İleti gönderildi: kısa vınlama + yükselen bip")
def gonder(sure=0.36, tohum=0):
    n = _n(sure, 0.2)
    g = o.rastgele(tohum, "gonder")
    m = int(0.5 * n)
    u = (np.arange(m) + 0.5) / m
    vin = o.tarama_suzgec(o.beyaz(m, g), 700.0 * (4500.0 / 700.0) ** u, "bp", 1.3, 600.0, 5000.0) * _can(m, 0.7, 1.6)
    y = np.zeros(n)
    y[:m] += vin * 0.8
    i0 = int(0.38 * n)
    k = n - i0
    t = np.arange(k) / SR
    f = 880.0 + (1318.5 - 880.0) * (1.0 - np.exp(-t / 0.02))
    y[i0:] += np.sin(2 * np.pi * np.cumsum(f) / SR) * (1.0 - np.exp(-t / 0.003)) * np.exp(-t / 0.06)
    return y


@efekt("kamera_bip", -13.0, "Kamera kayıt başlangıcı: çift bip")
def kamera_bip(sure=0.2, tohum=0, frekans=2093.0):
    n = _n(sure, 0.12)
    uz = int(n * 0.35)
    t = np.arange(uz) / SR
    bip = o.kenar(np.sin(2 * np.pi * frekans * t) + 0.15 * np.sin(2 * np.pi * 3 * frekans * t), 0.004, 0.006)
    y = np.zeros(n)
    y[:uz] += bip
    y[n - uz:] += bip
    return y


# ----------------------------------------------------------------------------- akustik gitar akorları

_AKORLAR = {
    "Am7": (45, 52, 55, 60, 64),
    "Am": (45, 52, 57, 60, 64),
    "C": (48, 52, 55, 60, 64),
    "Cadd9": (48, 52, 55, 62, 64),
    "Fmaj7": (41, 48, 53, 57, 60, 64),
    "G": (43, 47, 50, 55, 59, 67),
    "Em7": (40, 47, 52, 55, 62, 64),
    "Dm7": (50, 57, 60, 65),
}


def _govde(x: np.ndarray) -> np.ndarray:
    """Akustik gitar gövdesi: birkaç paralel rezonans + yumuşak tiz kesimi."""
    y = 0.8 * x + 0.9 * o.rezonans(x, 105.0, 6.0) + 0.7 * o.rezonans(x, 205.0, 5.0) + 0.35 * o.rezonans(x, 410.0, 4.0)
    return o.yuksek(o.alcak(y, 5500.0, 2), 70.0, 2)


def _tingirti(notalar, n, yayilma, t60, parlaklik, vurus, g, akort_cent=0.0, vizlayan=None):
    y = np.zeros(n)
    gecikme = 0.0
    for i, m in enumerate(notalar):
        f = float(o.midi_hz(m)) * 2.0 ** (g.uniform(-akort_cent, akort_cent) / 1200.0)
        tl = o.tel(f, n / SR, t60=t60 * (1.0 - 0.06 * i) * g.uniform(0.85, 1.1), parlaklik=parlaklik,
                   vurus=vurus * g.uniform(0.85, 1.1), konum=g.uniform(0.14, 0.24), tohum=int(g.integers(1, 1 << 30)))
        if vizlayan is not None and i == vizlayan:      # perdeye tam basılmamış, vızlayan tel
            tl = np.tanh(tl * 6.0) * 0.45 * np.exp(-np.arange(n) / (0.11 * SR))
            tl = o.yuksek(tl, 400.0, 1)
        o.ekle(y, tl, gecikme, g.uniform(0.75, 1.0))
        gecikme += yayilma * g.uniform(0.6, 1.4)
    return y


@efekt("yanlis_akor", -3.0, "Beceriksiz, akortsuz ve kakışan gitar akoru; ardından elle boğulur (komik yanlış akor)")
def yanlis_akor(sure=0.75, tohum=0, akort=28.0):
    """akort: tellerin rastgele akort sapması (cent)."""
    n = _n(sure, 0.35)
    g = o.rastgele(tohum, "yanlis_akor")
    t = np.arange(n) / SR
    y = _tingirti((45, 53, 59, 60, 66), n, 0.036, 1.6, 0.5, 0.42, g, akort_cent=float(akort), vizlayan=1)
    y = _govde(y)
    t_bog = min(0.6 * sure, sure - 0.14)
    y *= np.where(t < t_bog, 1.0, np.exp(-(t - t_bog) / 0.022))
    ib = int(t_bog * SR)
    m = n - ib
    y[ib:] += (o.bant(o.beyaz(m, g), 140.0, 520.0, 2) * _vur(m, 0.02, 0.002) * 0.35
               + _tik(m, g, 1500.0, 4500.0, 0.003) * 0.10)
    return y


@efekt("dogru_akor", -5.0, "Temiz, sıcak gitar akoru (tonda): varsayılan Am7")
def dogru_akor(sure=1.8, tohum=0, akor="Am7"):
    """akor: Am7, Am, C, Cadd9, Fmaj7, G, Em7, Dm7."""
    if akor not in _AKORLAR:
        raise ValueError(f"dogru_akor: bilinmeyen akor {akor!r}. Geçerli: {', '.join(_AKORLAR)}")
    n = _n(sure, 0.4)
    g = o.rastgele(tohum, "dogru_akor")
    y = _govde(_tingirti(_AKORLAR[akor], n, 0.015, 2.6, 0.5, 0.4, g, akort_cent=2.0))
    return o.kenar(y, 0.0, min(0.35, sure * 0.3))


# ----------------------------------------------------------------------------- arayüz / grafik efektleri


@efekt("kalkan", -11.0, "Koruyucu yumuşak ışıltı + kilit tıkı")
def kalkan(sure=0.9, tohum=0):
    n = _n(sure, 0.4)
    t = np.arange(n) / SR
    g = o.rastgele(tohum, "kalkan")
    zarf = (1.0 - np.exp(-t / 0.09)) ** 2 * np.exp(-t / (0.36 * sure / 0.9))
    y = np.zeros((n, 2))
    for f, a, p in ((1046.5, 1.0, -0.4), (1568.0, 0.7, 0.4), (2093.0, 0.4, 0.0)):
        vib = 1.0 + 0.002 * np.sin(2 * np.pi * 5.5 * t + g.uniform(0, 6.28))
        y += o.pan(a * np.sin(2 * np.pi * f * np.cumsum(vib) / SR) * zarf, p)
    hava = o.yuksek(o.beyaz(n, g), 6000.0, 2) * _can(n, 0.3, 2.0) * 0.10
    y += o.stereo(hava)
    kuru = y.mean(axis=1)
    y += o.yanki(kuru, o.yanki_ir(0.8, 41, 0.008, 0.7, 0.2), kuyruk=False) * float(o.db2lin(-12.0))
    tk = int(min(0.5 * sure, sure - 0.12) * SR)
    m = n - tk
    kilit = (_tik(m, g, 2000.0, 5500.0, 0.002) * 1.0 + _ton(2900.0, m, 0.015) * 0.3
             + _kayan_sinus(240.0, 200.0, m, 0.02) * _vur(m, 0.018, 0.001) * 0.7)
    k2 = int(0.028 * SR)
    if m > k2 + 64:
        kilit[k2:] += _tik(m - k2, g, 2200.0, 6000.0, 0.0015) * 0.7
    y[tk:] += o.stereo(kilit * 1.3)
    return o.kenar(y, 0.0, 0.05)


@efekt("bolme", -12.0, "Ekranın ikiye bölünmesi: hızlı vınlama + tık")
def bolme(sure=0.25, tohum=0):
    n = _n(sure, 0.12)
    g = o.rastgele(tohum, "bolme")
    m = int(0.62 * n)
    u = (np.arange(m) + 0.5) / m
    vin = o.tarama_suzgec(o.beyaz(m, g), 3200.0 * (600.0 / 3200.0) ** u, "bp", 1.3, 500.0, 3600.0) * _can(m, 0.65, 1.6)
    y = np.zeros(n)
    y[:m] += vin * 0.7
    i0 = int(0.58 * n)
    k = n - i0
    y[i0:] += _ton(1250.0, k, 0.006) * 0.9 + _tik(k, g, 1800.0, 6000.0, 0.002) * 0.8 + _ton(420.0, k, 0.012) * 0.5
    return y


@efekt("odeme", -9.0, "Ödeme başarılı: yükselen üç notalı onay sesi")
def odeme(sure=1.0, tohum=0, notalar=("C6", "E6", "G6"), aralik=0.07):
    n = _n(sure, 0.4)
    g = o.rastgele(tohum, "odeme")
    kuru = np.zeros(n)
    notalar = list(notalar)
    for i, ad in enumerate(notalar):
        son = i == len(notalar) - 1
        m = n - int(i * aralik * SR)
        if m < 256:
            break
        f = o.nota_hz(ad)
        t = np.arange(m) / SR
        tau = min(0.42, sure * 0.42) if son else 0.16
        nota = (np.sin(2 * np.pi * f * t) + 0.14 * np.sin(2 * np.pi * 3.0 * f * t) * np.exp(-t / (tau * 0.4))
                + 0.06 * np.sin(2 * np.pi * 4.2 * f * t) * np.exp(-t / (tau * 0.25)))
        nota *= (1.0 - np.exp(-t / 0.0015)) * np.exp(-t / tau)
        o.ekle(kuru, nota, i * aralik, 1.0 if son else 0.8)
    i_son = int((len(notalar) - 1) * aralik * SR)
    m = n - i_son
    if m > 256:
        kuru[i_son:] += o.yuksek(o.beyaz(m, g), 6000.0, 2) * _vur(m, 0.03, 0.001) * 0.08
    y = o.stereo(kuru) + o.yanki(kuru, o.yanki_ir(0.6, 51, 0.006, 0.7, 0.3), kuyruk=False) * float(o.db2lin(-15.0))
    return o.kenar(y, 0.0, 0.06)


@efekt("onay", -15.0, "Küçük onay tıkı (işaret kutusu)")
def onay(sure=0.08, tohum=0, frekans=1568.0):
    n = _n(sure, 0.04)
    g = o.rastgele(tohum, "onay")
    y = _ton(frekans, n, 0.022 * sure / 0.08, 0.0008) * 0.9
    y += o.yuksek(o.beyaz(n, g), 2500.0, 2) * _vur(n, 0.0015, 0.0002) * 0.35
    return y


@efekt("parilti", -12.0, "Logo için hafif ışıltı (C majör pentatonik parıltılar)")
def parilti(sure=1.2, tohum=0, adet=10):
    n = _n(sure, 0.4)
    g = o.rastgele(tohum, "parilti")
    havuz = [o.nota_hz(a) for a in ("C7", "D7", "E7", "G7", "A7", "C8")]
    y = np.zeros((n, 2))
    for i in range(int(adet)):
        ts = float(np.clip(g.exponential(sure * 0.22), 0.0, sure * 0.7)) if i else 0.0
        m = n - int(ts * SR)
        if m < 256:
            continue
        f = havuz[int(g.integers(0, len(havuz)))]
        y_i = _ton(f, m, g.uniform(0.10, 0.24), 0.0008, g.uniform(0, 6.28)) * g.uniform(0.35, 1.0)
        o.ekle(y, o.pan(y_i, g.uniform(-0.7, 0.7)), ts)
    hava = o.yuksek(o.beyaz(n, g), 8000.0, 2) * _can(n, 0.25, 2.0) * 0.05
    y += o.stereo(hava)
    y += o.yanki(y.mean(axis=1), o.yanki_ir(1.1, 61, 0.01, 0.8, 0.15, 400.0, 11000.0), kuyruk=False) * float(o.db2lin(-11.0))
    return o.kenar(y, 0.0, min(0.3, sure * 0.3))


# ----------------------------------------------------------------------------- komut satırı


def _liste_yaz() -> None:
    print("Efekt adları ve parametreleri (ortak: siddet=1.0, pan=0.0):\n")
    for ad in adlar():
        k = _KAYIT[ad]
        par = ", ".join(f"{a}={v!r}" for a, v in k["parametreler"].items())
        sev = "kendi içinde" if k["seviye_db"] is None else f"{k['seviye_db']:+.0f} dB"
        print(f"  {ad:16s} {k['aciklama']}\n  {'':16s} parametreler: {par}   (konuşmaya göre düzey: {sev})")


def _deger(s: str):
    for tur in (int, float):
        try:
            return tur(s)
        except ValueError:
            pass
    if s.lower() in ("true", "false"):
        return s.lower() == "true"
    return s


def main(argv=None) -> int:
    import argparse
    import json
    ap = argparse.ArgumentParser(description="Rango reklamı ses efektleri (tamamı sentez).")
    ap.add_argument("--liste", action="store_true", help="efekt adlarını ve parametrelerini yazdır")
    ap.add_argument("--tek", metavar="AD", help="tek bir efekti üret")
    ap.add_argument("--kurgu", help="kurgu dosyasındaki bütün efektleri tek ize yerleştir")
    ap.add_argument("--cikti", help="yazılacak WAV yolu")
    ap.add_argument("parametre", nargs="*", help="--tek için ad=değer çiftleri (örn. sure=1.5 tohum=3)")
    a = ap.parse_args(argv)
    if a.liste or not (a.tek or a.kurgu):
        _liste_yaz()
        return 0
    if not a.cikti:
        ap.error("--cikti gerekli")
    try:
        if a.tek:
            par = dict(p.split("=", 1) for p in a.parametre)
            x = uret(a.tek, **{k: _deger(v) for k, v in par.items()})
        else:
            with open(a.kurgu, encoding="utf-8") as f:
                x = sfx_izi(json.load(f))
    except ValueError as hata:                        # bilinmeyen efekt adı / parametre: geçerli olanların listesiyle
        print(f"HATA: {hata}", file=sys.stderr)
        return 2
    o.wav_yaz(a.cikti, x)
    print(f"yazıldı: {a.cikti}  ({len(x) / SR:.2f} s, tepe {float(o.lin2db(np.abs(x).max())):.1f} dBFS)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
