# -*- coding: utf-8 -*-
"""Ortak DSP araçları — müzik, efekt ve miks betiklerinin paylaştığı yapı taşları.

Her şey 48 kHz, float64. Tek kanallı sinyaller (n,), çift kanallılar (n, 2) biçimindedir.
Hiçbir örnek/ses dosyası kullanılmaz; bütün ses buradaki sentez parçalarından üretilir.
"""
from __future__ import annotations

import os

# Makine başka ağır işlerle paylaşılıyor: sayısal kitaplıklar en çok 2 iş parçacığı kullansın.
for _d in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS",
           "NUMEXPR_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
    try:
        if int(os.environ.get(_d, "999")) > 2:
            os.environ[_d] = "2"
    except ValueError:
        os.environ[_d] = "2"

import functools
import zlib

import numpy as np
from scipy import ndimage, signal

SR = 48000

# Miks öncesi başvuru düzeyleri (LUFS). Efektlerin "seviye" değerleri konuşma düzeyine görelidir.
VO_HEDEF_LUFS = -18.0

# ----------------------------------------------------------------------------- temel yardımcılar


def db2lin(db):
    return 10.0 ** (np.asarray(db, dtype=float) / 20.0)


def lin2db(x, taban=1e-12):
    return 20.0 * np.log10(np.maximum(np.abs(x), taban))


_NOTA = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
NOTA_ADLARI = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def nota_midi(ad: str) -> int:
    """'E5', 'F#2', 'Bb3' → MIDI numarası (A4 = 69)."""
    ad = ad.strip()
    pc = _NOTA[ad[0].upper()]
    i = 1
    while i < len(ad) and ad[i] in "#b":
        pc += 1 if ad[i] == "#" else -1
        i += 1
    return 12 * (int(ad[i:]) + 1) + pc


def midi_hz(m):
    return 440.0 * 2.0 ** ((np.asarray(m, dtype=float) - 69.0) / 12.0)


def nota_hz(ad: str) -> float:
    return float(midi_hz(nota_midi(ad)))


def midi_ad(m: int) -> str:
    return f"{NOTA_ADLARI[int(m) % 12]}{int(m) // 12 - 1}"


def rastgele(tohum, *anahtar) -> np.random.Generator:
    """Belirlenimci alt akış: aynı (tohum, anahtar) her zaman aynı sayıları verir."""
    parcalar = [int(tohum) & 0xFFFFFFFF]
    for a in anahtar:
        if isinstance(a, str):
            parcalar.append(zlib.crc32(a.encode("utf-8")))
        else:
            parcalar.append(int(a) & 0xFFFFFFFF)
    return np.random.default_rng(np.random.SeedSequence(parcalar))


def stereo(x) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    if x.ndim == 1:
        return np.stack([x, x], axis=1)
    return x


def mono(x) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    if x.ndim == 2:
        return x.mean(axis=1)
    return x


def pan(x, p: float) -> np.ndarray:
    """Sabit güçlü pan. p: −1 (sol) … +1 (sağ). Tek kanal girer, çift kanal çıkar; ortada kazanç 1."""
    p = float(np.clip(p, -1.0, 1.0))
    aci = (p + 1.0) * np.pi / 4.0
    k = np.sqrt(2.0)
    x = np.asarray(x, dtype=float)
    if x.ndim == 2:  # zaten stereo: denge kaydır
        return np.stack([x[:, 0] * min(1.0, np.cos(aci) * k), x[:, 1] * min(1.0, np.sin(aci) * k)], axis=1)
    return np.stack([x * np.cos(aci) * k, x * np.sin(aci) * k], axis=1)


def pan_egri(x, p) -> np.ndarray:
    """Zamana bağlı pan eğrisiyle (dizi) tek kanalı stereoya yerleştirir."""
    aci = (np.clip(p, -1.0, 1.0) + 1.0) * np.pi / 4.0
    k = np.sqrt(2.0)
    return np.stack([x * np.cos(aci) * k, x * np.sin(aci) * k], axis=1)


def ekle(hedef: np.ndarray, kaynak, t: float, kazanc: float = 1.0) -> None:
    """kaynak'ı hedef'e t saniyesinden başlayarak toplar (sınırları kırpar)."""
    kaynak = np.asarray(kaynak, dtype=float)
    i0 = int(round(t * SR))
    j0 = 0
    if i0 < 0:
        j0 = -i0
        i0 = 0
    n = min(len(kaynak) - j0, len(hedef) - i0)
    if n <= 0:
        return
    if hedef.ndim == 2 and kaynak.ndim == 1:
        hedef[i0:i0 + n, 0] += kaynak[j0:j0 + n] * kazanc
        hedef[i0:i0 + n, 1] += kaynak[j0:j0 + n] * kazanc
    elif hedef.ndim == 1 and kaynak.ndim == 2:
        hedef[i0:i0 + n] += kaynak[j0:j0 + n].mean(axis=1) * kazanc
    else:
        hedef[i0:i0 + n] += kaynak[j0:j0 + n] * kazanc


def kenar(x, giris: float = 0.002, cikis: float = 0.005) -> np.ndarray:
    """Baş ve sona yükseltilmiş kosinüs geçişi uygular (tıkırtı olmasın)."""
    y = np.array(x, dtype=float, copy=True)
    n = len(y)
    a = min(int(giris * SR), n // 2)
    b = min(int(cikis * SR), n // 2)
    if a > 0:
        w = 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
        y[:a] = (y[:a].T * w).T
    if b > 0:
        w = 0.5 + 0.5 * np.cos(np.pi * (np.arange(b) + 1) / b)
        y[n - b:] = (y[n - b:].T * w).T
    return y


def ustel(n: int, tau: float) -> np.ndarray:
    return np.exp(-np.arange(n) / (tau * SR))


def kosinus_gecis(n: int, yukari: bool = True) -> np.ndarray:
    if n <= 0:
        return np.zeros(0)
    w = 0.5 - 0.5 * np.cos(np.pi * (np.arange(n) + 0.5) / n)
    return w if yukari else w[::-1]


# ----------------------------------------------------------------------------- süzgeçler


@functools.lru_cache(maxsize=1024)
def _butter(tur: str, f1: float, f2: float, derece: int):
    nyq = SR / 2.0
    f1 = min(max(f1, 1.0), nyq * 0.98)
    if tur == "lp":
        return signal.butter(derece, f1 / nyq, "lowpass", output="sos")
    if tur == "hp":
        return signal.butter(derece, f1 / nyq, "highpass", output="sos")
    f2 = min(max(f2, f1 * 1.01), nyq * 0.99)
    return signal.butter(derece, [f1 / nyq, f2 / nyq], "bandpass", output="sos")


# Sessiz bölgelerde IIR süzgeç durumları "denormal" sayılara düşüp işlemi 10–20 kat yavaşlatır.
# Girişe −300 dBFS düzeyinde sabit bir gürültü eklemek bunu önler (duyulmaz, 24 bitte sıfıra yuvarlanır).
_TITRESIM = np.random.default_rng(12345).standard_normal(1 << 16) * 1e-15


def titresim(x: np.ndarray) -> np.ndarray:
    t = np.resize(_TITRESIM, len(x))
    return x + (t if x.ndim == 1 else t[:, None])


def _uygula(sos, x, sifir_faz=False):
    x = titresim(np.asarray(x, dtype=float))
    if sifir_faz:
        return signal.sosfiltfilt(sos, x, axis=0)
    return signal.sosfilt(sos, x, axis=0)


def alcak(x, fc, derece=2, sifir_faz=False):
    return _uygula(_butter("lp", float(fc), 0.0, int(derece)), x, sifir_faz)


def yuksek(x, fc, derece=2, sifir_faz=False):
    return _uygula(_butter("hp", float(fc), 0.0, int(derece)), x, sifir_faz)


def bant(x, f1, f2, derece=2, sifir_faz=False):
    return _uygula(_butter("bp", float(f1), float(f2), int(derece)), x, sifir_faz)


@functools.lru_cache(maxsize=2048)
def biquad(tur: str, f0: float, q: float = 0.7071, db: float = 0.0) -> np.ndarray:
    """RBJ biquad katsayıları, tek bölümlük SOS (1, 6) olarak. tur: lp, hp, bp, tepe, araf, yraf."""
    f0 = min(max(float(f0), 5.0), SR * 0.49)
    w0 = 2.0 * np.pi * f0 / SR
    c, s = np.cos(w0), np.sin(w0)
    alfa = s / (2.0 * q)
    if tur == "lp":
        b = [(1 - c) / 2, 1 - c, (1 - c) / 2]
        a = [1 + alfa, -2 * c, 1 - alfa]
    elif tur == "hp":
        b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]
        a = [1 + alfa, -2 * c, 1 - alfa]
    elif tur == "bp":  # tepe kazancı 0 dB
        b = [alfa, 0.0, -alfa]
        a = [1 + alfa, -2 * c, 1 - alfa]
    elif tur == "tepe":
        A = 10.0 ** (db / 40.0)
        b = [1 + alfa * A, -2 * c, 1 - alfa * A]
        a = [1 + alfa / A, -2 * c, 1 - alfa / A]
    elif tur in ("araf", "yraf"):
        A = 10.0 ** (db / 40.0)
        k = 2.0 * np.sqrt(A) * alfa
        if tur == "araf":
            b = [A * ((A + 1) - (A - 1) * c + k), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - k)]
            a = [(A + 1) + (A - 1) * c + k, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - k]
        else:
            b = [A * ((A + 1) + (A - 1) * c + k), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - k)]
            a = [(A + 1) - (A - 1) * c + k, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - k]
    else:
        raise ValueError(tur)
    b = np.asarray(b, dtype=float) / a[0]
    a = np.asarray(a, dtype=float) / a[0]
    return np.concatenate([b, a])[None, :]


def tepe_eq(x, f0, db, q=1.0, sifir_faz=False):
    return _uygula(biquad("tepe", float(f0), float(q), float(db)), x, sifir_faz)


def raf_eq(x, f0, db, yuksek_raf=True, q=0.7071):
    return _uygula(biquad("yraf" if yuksek_raf else "araf", float(f0), float(q), float(db)), x)


def rezonans(x, f0, q):
    return _uygula(biquad("bp", float(f0), float(q)), x)


def tarama_suzgec(x, fc, tur="lp", q=1.2, fmin=100.0, fmax=4000.0, adim=0.25):
    """Kesim/merkez frekansı zamanla değişen süzgeç.

    Sabit biquad'lardan oluşan bir banka (adim oktav aralıkla) kurulur ve komşu iki çıkış
    log-frekansta doğrusal geçişle karıştırılır; böylece örnek başına döngü gerekmez.
    """
    x = titresim(np.asarray(x, dtype=float))
    n = len(x)
    fc = np.broadcast_to(np.asarray(fc, dtype=float), (n,))
    K = int(np.ceil(np.log2(fmax / fmin) / adim)) + 1
    konum = np.clip(np.log2(np.clip(fc, fmin, fmax) / fmin) / adim, 0.0, K - 1 - 1e-9)
    i0 = np.floor(konum).astype(np.int32)
    kes = konum - i0
    y = np.zeros(n)
    for k in range(K):
        w = np.where(i0 == k, 1.0 - kes, 0.0)
        if k > 0:
            w = w + np.where(i0 == k - 1, kes, 0.0)
        if not np.any(w > 0.0):
            continue
        y += w * signal.sosfilt(biquad(tur, float(fmin * 2.0 ** (k * adim)), float(q)), x)
    return y


# ----------------------------------------------------------------------------- gürültü


def beyaz(n: int, g: np.random.Generator) -> np.ndarray:
    return g.standard_normal(n)


def renkli(n: int, g: np.random.Generator, us: float = 1.0, f_alt: float = 20.0) -> np.ndarray:
    """Güç spektrumu 1/f^us olan gürültü (us=1 pembe, us=2 kahverengi), birim RMS."""
    n2 = max(int(n), 16)
    X = np.fft.rfft(g.standard_normal(n2))
    f = np.fft.rfftfreq(n2, 1.0 / SR)
    f[0] = f[1]
    X *= np.maximum(f, f_alt) ** (-us / 2.0)
    X[f < f_alt * 0.5] = 0.0
    y = np.fft.irfft(X, n2)[:n]
    return y / (np.sqrt(np.mean(y ** 2)) + 1e-12)


# ----------------------------------------------------------------------------- yankı (evrişim)


@functools.lru_cache(maxsize=64)
def yanki_ir(rt60: float = 0.5, tohum: int = 1, on_gecikme: float = 0.0, parlaklik: float = 0.5,
             erken: float = 0.6, alt_kes: float = 220.0, ust_kes: float = 8000.0) -> np.ndarray:
    """Yapay oda/plaka dürtü yanıtı (stereo, kanal başına birim enerji).

    Üstel sönen gürültü kuyruğu (frekansa bağlı sönüm) + birkaç erken yansıma.
    """
    n = int((rt60 * 1.3 + on_gecikme + 0.06) * SR)
    t = np.arange(n) / SR
    g = rastgele(tohum, "ir", int(rt60 * 1000))
    ir = np.zeros((n, 2))
    for kanal in range(2):
        gur = g.standard_normal(n)
        dusuk = alcak(gur, 500.0, 2) * np.exp(-6.908 * t / (rt60 * 1.15))
        orta = bant(gur, 500.0, 3500.0, 1) * np.exp(-6.908 * t / rt60)
        yuks = yuksek(gur, 3500.0, 2) * np.exp(-6.908 * t / (rt60 * (0.35 + 0.45 * parlaklik)))
        kuyruk = (dusuk + orta + yuks) * (1.0 - np.exp(-t / 0.004))
        kuyruk /= np.sqrt(np.sum(kuyruk ** 2)) + 1e-12
        e = np.zeros(n)
        m = 7
        gec = np.sort(g.uniform(0.003, 0.012 + 0.045 * min(rt60, 1.0), m))
        for j in range(m):
            k = int(gec[j] * SR)
            if k < n:
                e[k] += (0.75 ** j) * (1.0 if g.random() > 0.4 else -1.0)
        e /= np.sqrt(np.sum(e ** 2)) + 1e-12
        ir[:, kanal] = erken * e + kuyruk
    gec_n = int(on_gecikme * SR)
    if gec_n > 0:
        ir = np.vstack([np.zeros((gec_n, 2)), ir])[:n]
    ir = yuksek(ir, alt_kes, 2)
    ir = alcak(ir, ust_kes, 2)
    ir /= np.sqrt(np.mean(np.sum(ir ** 2, axis=0))) + 1e-12
    ir.setflags(write=False)
    return ir


def yanki(x, ir: np.ndarray, kuyruk: bool = True) -> np.ndarray:
    """x'i (tek ya da çift kanal) stereo dürtü yanıtıyla evriştirir; yalnız ıslak sinyali döndürür."""
    x = np.asarray(x, dtype=float)
    sol = x if x.ndim == 1 else x[:, 0]
    sag = x if x.ndim == 1 else x[:, 1]
    y = np.stack([signal.oaconvolve(sol, ir[:, 0]), signal.oaconvolve(sag, ir[:, 1])], axis=1)
    return y if kuyruk else y[:len(x)]


# ----------------------------------------------------------------------------- telli çalgı (Karplus–Strong)


def tel(frekans: float, sure: float, t60: float = 2.0, parlaklik: float = 0.6,
        vurus: float = 0.6, konum: float = 0.18, tohum: int = 0) -> np.ndarray:
    """Genişletilmiş Karplus–Strong tel modeli (tek kanal, tepe ≈ 1).

    Döngü: M örnek gecikme + 3 katsayılı simetrik alçak geçiren (sönüm) + 1. derece tümgeçiren
    (kesirli akort). Tek bir IIR olarak `lfilter` ile çözülür — örnek başına Python döngüsü yok.
    parlaklik: telin tizleri ne kadar uzun taşıdığı; vurus: mızrap/parmak sertliği; konum: vuruş yeri.
    """
    N = SR / float(frekans)
    g1 = 0.25 * (1.0 - float(np.clip(parlaklik, 0.0, 1.0))) ** 1.5 + 0.008
    g0 = 1.0 - 2.0 * g1
    D = N - 1.0
    M = int(np.floor(D - 0.1))
    if M < 1:
        raise ValueError("frekans çok yüksek")
    d = D - M
    C = (1.0 - d) / (1.0 + d)
    rho = 10.0 ** (-3.0 / (frekans * max(t60, 0.01)))
    fir = np.convolve([g1, g0, g1], [C, 1.0])
    a = np.zeros(M + 4)
    a[0] = 1.0
    a[1] += C
    a[M:M + 4] -= rho * fir
    b = np.array([1.0, C])
    n = max(int(sure * SR), 8)
    g = rastgele(tohum, "tel", int(round(frekans * 10)))
    L = max(int(round(N)), 4)
    uy = g.uniform(-1.0, 1.0, L)
    uy -= uy.mean()
    fc = 700.0 + 9000.0 * float(np.clip(vurus, 0.0, 1.0)) ** 2
    k = np.exp(-2.0 * np.pi * fc / SR)
    for _ in range(2):  # iki kez tek kutuplu alçak geçiren (dairesel başlatma)
        uy = signal.lfilter([1.0 - k], [1.0, -k], np.concatenate([uy, uy]))[L:]
    kay = int(round(np.clip(konum, 0.03, 0.5) * N))
    uy = uy - np.roll(uy, kay)
    uy -= uy.mean()
    x = np.zeros(n)
    m = min(L, n)
    x[:m] = uy[:m]
    y = signal.lfilter(b, a, x)
    tepe = np.max(np.abs(y[:min(n, int(0.08 * SR) + L)])) + 1e-12
    return y / tepe


# ----------------------------------------------------------------------------- dinamik


def ar_yumusat(hedef: np.ndarray, atak: float, birakma: float, hiz: float) -> np.ndarray:
    """Yükselirken `atak`, düşerken `birakma` zaman sabitiyle yumuşatır (denetim hızında döngü)."""
    ka = float(np.exp(-1.0 / (max(atak, 1e-5) * hiz)))
    kb = float(np.exp(-1.0 / (max(birakma, 1e-5) * hiz)))
    cik = []
    ek = cik.append
    s = float(hedef[0]) if len(hedef) else 0.0
    for h in hedef.tolist():
        s = h + (s - h) * (ka if h > s else kb)
        ek(s)
    return np.asarray(cik)


def blok_olcu(x, blok: int, kip: str = "tepe") -> np.ndarray:
    """Blok başına tepe ya da RMS (stereo ise kanalların en büyüğü / ortak gücü)."""
    x = np.asarray(x, dtype=float)
    if x.ndim == 1:
        x = x[:, None]
    n = len(x)
    nb = int(np.ceil(n / blok))
    dolgu = nb * blok - n
    if dolgu:
        x = np.vstack([x, np.zeros((dolgu, x.shape[1]))])
    y = x.reshape(nb, blok, x.shape[1])
    if kip == "tepe":
        return np.abs(y).max(axis=(1, 2))
    return np.sqrt((y ** 2).mean(axis=(1, 2)))


def kompresor_kazanc(x, esik_db: float, oran: float, diz_db: float = 6.0, atak: float = 0.008,
                     birakma: float = 0.12, hiz: int = 2000, kip: str = "rms") -> np.ndarray:
    """İleri beslemeli kompresörün örnek başına doğrusal kazanç eğrisini verir (uygulamaz)."""
    n = len(x)
    blok = SR // hiz
    sev = blok_olcu(x, blok, kip)
    if kip == "rms":  # ~10 ms pencereye yay
        w = max(int(0.010 * hiz), 1)
        sev = np.sqrt(np.maximum(ndimage.uniform_filter1d(sev ** 2, size=w, mode="nearest"), 0.0))
    sev_db = lin2db(sev, 1e-9)
    asim = sev_db - esik_db
    egim = 1.0 - 1.0 / oran
    gr = np.where(asim <= -diz_db / 2.0, 0.0,
                  np.where(asim >= diz_db / 2.0, asim * egim,
                           egim * (asim + diz_db / 2.0) ** 2 / (2.0 * diz_db)))
    gr = ar_yumusat(gr, atak, birakma, hiz)
    merkez = (np.arange(len(gr)) + 0.5) * blok
    return db2lin(-np.interp(np.arange(n), merkez, gr))


def sinirlayici(x: np.ndarray, tavan_db: float = -1.2, bakis: float = 0.005,
                birakma: float = 0.10, kat: int = 4):
    """İleri bakışlı gerçek-tepe sınırlayıcı. (çıkış, kazanç eğrisi) döndürür.

    4× aşırı örneklenmiş tepe → gereken kazanç → dB'de üstel bırakma → ileri bakış penceresinde
    en küçük + Hann yumuşatma. Yumuşatılmış kazanç hiçbir örnekte gerekenin üstüne çıkmaz.
    """
    x = stereo(x)
    n = len(x)
    tavan = float(db2lin(tavan_db))
    xo = signal.resample_poly(x, kat, 1, axis=0)
    tepe = np.abs(xo[: n * kat]).max(axis=1).reshape(n, kat).max(axis=1)
    tepe = np.maximum(tepe, np.abs(x).max(axis=1))
    g_ist = np.minimum(1.0, tavan / np.maximum(tepe, 1e-12))
    if float(g_ist.min()) >= 1.0:
        return x.copy(), np.ones(n)
    B = 32
    nb = int(np.ceil(n / B))
    gp = np.ones(nb * B)
    gp[:n] = g_ist
    gr = (-20.0 * np.log10(gp.reshape(nb, B).min(axis=1))).tolist()
    k = float(np.exp(-1.0 / (birakma * SR / B)))
    cik = []
    ek = cik.append
    r = 0.0
    for v in gr:
        r = v if v > r * k else r * k
        ek(r)
    g_r = np.repeat(10.0 ** (-np.asarray(cik) / 20.0), B)[:n]
    L = int(bakis * SR) | 1
    m = ndimage.minimum_filter1d(g_r, size=L, mode="nearest")
    w = np.hanning(L + 2)[1:-1]
    w /= w.sum()
    s = np.convolve(np.pad(m, (L // 2, L // 2), mode="edge"), w, mode="valid")
    return x * s[:, None], s


# ----------------------------------------------------------------------------- ölçüm çekirdeği

# ITU-R BS.1770 K-ağırlığı (48 kHz): tiz raf + yüksek geçiren
_K_SOS = np.array([
    [1.53512485958697, -2.69169618940638, 1.19839281085285, 1.0, -1.69065929318241, 0.73248077421585],
    [1.0, -2.0, 1.0, 1.0, -1.99004745483398, 0.99007225036621],
])


def k_agirlik(x):
    return signal.sosfilt(_K_SOS, titresim(np.asarray(x, dtype=float)), axis=0)


def pencere_gucu(x, pencere: float, adim: float):
    """Kayan pencerede ortalama kare (kanallar toplanır). (merkez zamanları, güç) döndürür."""
    x = stereo(x)
    p = x ** 2
    cs = np.vstack([np.zeros((1, 2)), np.cumsum(p, axis=0)])
    nb = max(int(round(pencere * SR)), 1)
    na = max(int(round(adim * SR)), 1)
    if len(x) < nb:
        return np.array([len(x) / SR / 2.0]), np.array([p.sum() / nb])
    bas = np.arange(0, len(x) - nb + 1, na)
    z = ((cs[bas + nb] - cs[bas]) / nb).sum(axis=1)
    return bas / SR + pencere / 2.0, z


def lufs_egri(x, pencere: float = 0.4, adim: float = 0.1):
    """Anlık (400 ms) ya da kısa süreli (3 s) yükseklik eğrisi: (zaman, LUFS)."""
    t, z = pencere_gucu(k_agirlik(stereo(x)), pencere, adim)
    return t, -0.691 + 10.0 * np.log10(np.maximum(z, 1e-12))


def lufs(x) -> float:
    """Bütünleşik yükseklik (BS.1770-4, kapılı). Tek kanal verilirse ortalanmış çift-mono sayılır."""
    _, z = pencere_gucu(k_agirlik(stereo(x)), 0.4, 0.1)
    l = -0.691 + 10.0 * np.log10(np.maximum(z, 1e-12))
    m = l > -70.0
    if not m.any():
        return float("-inf")
    esik = -0.691 + 10.0 * np.log10(z[m].mean()) - 10.0
    m2 = m & (l > esik)
    if not m2.any():
        return float("-inf")
    return float(-0.691 + 10.0 * np.log10(z[m2].mean()))


def seviye_hizli(x, pencere: float = 0.1) -> float:
    """Kısa seslerin algılanan düzeyi: K-ağırlıklı, 100 ms pencerelerin en yükseği (LUFS benzeri)."""
    x = stereo(x)
    nb = int(pencere * SR)
    if len(x) < nb + 8:
        x = np.vstack([x, np.zeros((nb + 8 - len(x), 2))])
    _, z = pencere_gucu(k_agirlik(x), pencere, pencere / 4.0)
    return float(-0.691 + 10.0 * np.log10(max(float(z.max()), 1e-12)))


def gercek_tepe_db(x, kat: int = 4) -> float:
    x = stereo(x)
    y = signal.resample_poly(x, kat, 1, axis=0)
    return float(lin2db(max(float(np.abs(y).max()), float(np.abs(x).max()))))


# ----------------------------------------------------------------------------- dosya


def wav_yaz(yol, x, alt_tip: str = "PCM_24") -> None:
    import soundfile as sf
    sf.write(str(yol), np.asarray(x), SR, subtype=alt_tip)


def wav_oku(yol) -> np.ndarray:
    """WAV okur; gerekirse 48 kHz'e yeniden örnekler. Kanal yapısını korur."""
    import soundfile as sf
    x, sr = sf.read(str(yol), dtype="float64", always_2d=False)
    if sr != SR:
        from math import gcd
        g = gcd(int(sr), SR)
        x = signal.resample_poly(x, SR // g, int(sr) // g, axis=0)
    return x
