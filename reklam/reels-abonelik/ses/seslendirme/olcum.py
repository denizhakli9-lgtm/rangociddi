"""Nesnel ses ölçümleri ve küçük kurgu yardımcıları (numpy / scipy / soundfile / pyworld).

Hiç kimsenin sesi dinleyemediği bir işte kaliteyi sayılarla güvenceye almak için:
süre, hece hızı, F0 (WORLD harvest), tepe/RMS/LUFS, gürültü tabanı ~ SNR, iç sessizlikler.
"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

UNLULER = set("aeıioöuüâîû")
_NOKTALAMA = re.compile(r"[^\w\s]", re.UNICODE)


# ----------------------------------------------------------------------------- metin
def tr_kucuk(s: str) -> str:
    """Türkçe kurallarıyla küçük harf (I→ı, İ→i)."""
    return s.replace("I", "ı").replace("İ", "i").lower()


def normallestir(s: str) -> str:
    """ASR karşılaştırması için: Türkçe küçük harf, noktalama ve kesme işaretleri atılır."""
    s = tr_kucuk(s)
    s = s.replace("%10", "yüzde on").replace("% 10", "yüzde on")
    s = re.sub(r"(?<![\w])10(?![\w])", "on", s)
    s = s.replace("’", "").replace("'", "").replace("‘", "").replace("`", "")
    s = s.replace("â", "a").replace("î", "i").replace("û", "u")
    s = _NOKTALAMA.sub(" ", s)
    return " ".join(s.split())


def ayni_metin(a: str, b: str) -> bool:
    """Döküm = senaryo mu? Boşluklar yok sayılır: «randevuların da» ile «randevularında» (ayrı/bitişik da-de-ki-mi)
    aynı ses dizisidir; ASR yazımı hangisini seçerse seçsin duyulan şey aynıdır. Eksik/fazla/yanlış ses yine yakalanır."""
    return normallestir(a).replace(" ", "") == normallestir(b).replace(" ", "")


def hece_say(s: str) -> int:
    """Türkçede hece sayısı = ünlü sayısı."""
    return sum(1 for ch in tr_kucuk(s) if ch in UNLULER)


# ------------------------------------------------------------------------------- g/ç
def oku(yol: str | Path, hedef_sr: int | None = None) -> tuple[np.ndarray, int]:
    x, sr = sf.read(str(yol), dtype="float64", always_2d=True)
    x = x.mean(axis=1)
    if hedef_sr and hedef_sr != sr:
        import soxr

        x = soxr.resample(x, sr, hedef_sr, quality="VHQ")
        sr = hedef_sr
    return x, sr


def yaz(yol: str | Path, x: np.ndarray, sr: int, subtype: str = "PCM_24") -> None:
    Path(yol).parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(yol), np.asarray(x, dtype=np.float64), sr, subtype=subtype)


# --------------------------------------------------------------------------- seviye
def db(v: float) -> float:
    return float(20.0 * np.log10(max(float(v), 1e-10)))


def cerceve_db(x: np.ndarray, sr: int, pencere: float = 0.020, adim: float = 0.005) -> tuple[np.ndarray, float]:
    """Kısa süreli RMS zarfı (dBFS). Dönen: (dB dizisi, adım saniye)."""
    n = max(1, int(round(pencere * sr)))
    h = max(1, int(round(adim * sr)))
    if len(x) < n:
        x = np.pad(x, (0, n - len(x)))
    k = 1 + (len(x) - n) // h
    idx = np.arange(n)[None, :] + h * np.arange(k)[:, None]
    rms = np.sqrt(np.mean(x[idx] ** 2, axis=1) + 1e-20)
    return 20.0 * np.log10(rms + 1e-10), h / sr


def konusma_maskesi(
    x: np.ndarray,
    sr: int,
    goreli_esik_db: float = -34.0,
    mutlak_esik_db: float = -62.0,
    en_kisa_sessizlik: float = 0.045,
    en_kisa_konusma: float = 0.020,
) -> tuple[np.ndarray, float]:
    """Enerjiye dayalı konuşma/sessizlik maskesi. Eşik = max(%95 düzeyi + göreli, mutlak)."""
    e, adim = cerceve_db(x, sr)
    ref = float(np.percentile(e, 95))
    esik = max(ref + goreli_esik_db, mutlak_esik_db)
    m = e > esik
    m = _kisa_kosulari_doldur(m, False, int(round(en_kisa_sessizlik / adim)))  # kısa sessizlikleri kapat
    m = _kisa_kosulari_doldur(m, True, int(round(en_kisa_konusma / adim)))  # tek tük tıkları at
    return m, adim


def _kisa_kosulari_doldur(m: np.ndarray, deger: bool, en_kisa: int) -> np.ndarray:
    m = m.copy()
    n = len(m)
    i = 0
    while i < n:
        if m[i] == deger:
            j = i
            while j < n and m[j] == deger:
                j += 1
            if (j - i) < en_kisa and i > 0 and j < n:
                m[i:j] = not deger
            i = j
        else:
            i += 1
    return m


def sessizlikler(x: np.ndarray, sr: int, en_kisa: float = 0.06, **kw) -> list[tuple[float, float]]:
    """Baş/son dahil tüm sessiz aralıklar [(t0, t1), ...]."""
    m, adim = konusma_maskesi(x, sr, **kw)
    out = []
    i, n = 0, len(m)
    while i < n:
        if not m[i]:
            j = i
            while j < n and not m[j]:
                j += 1
            t0, t1 = i * adim, min(j * adim + 0.010, len(x) / sr)
            if t1 - t0 >= en_kisa:
                out.append((float(t0), float(t1)))
            i = j
        else:
            i += 1
    return out


def konusma_sinirlari(x: np.ndarray, sr: int, **kw) -> tuple[float, float]:
    m, adim = konusma_maskesi(x, sr, **kw)
    idx = np.flatnonzero(m)
    if len(idx) == 0:
        return 0.0, len(x) / sr
    return float(idx[0] * adim), float(min(idx[-1] * adim + 0.020, len(x) / sr))


def kirp(x: np.ndarray, sr: int, pay: float = 0.030, fade: float = 0.008, **kw) -> np.ndarray:
    """Baş/son sessizliği ~`pay` saniyeye indir, kısa fade uygula (tık olmasın)."""
    t0, t1 = konusma_sinirlari(x, sr, **kw)
    a = max(0, int(round((t0 - pay) * sr)))
    b = min(len(x), int(round((t1 + pay) * sr)))
    y = x[a:b].copy()
    # konuşma dosya başında/sonunda başlıyorsa eksik payı dijital sessizlikle tamamla
    eksik_bas = int(round(pay * sr)) - int(round(t0 * sr) - a)
    eksik_son = int(round(pay * sr)) - (b - int(round(t1 * sr)))
    if eksik_bas > 0:
        y = np.concatenate([np.zeros(eksik_bas), y])
    if eksik_son > 0:
        y = np.concatenate([y, np.zeros(eksik_son)])
    return fade_uygula(y, sr, fade, fade * 2)


def fade_uygula(x: np.ndarray, sr: int, giris: float = 0.008, cikis: float = 0.016) -> np.ndarray:
    y = x.copy()
    n1 = min(len(y) // 2, int(round(giris * sr)))
    n2 = min(len(y) // 2, int(round(cikis * sr)))
    if n1 > 1:
        y[:n1] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(n1) / n1)
    if n2 > 1:
        y[-n2:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(n2) / n2)
    return y


def yuksek_geciren(x: np.ndarray, sr: int, fc: float = 70.0) -> np.ndarray:
    sos = signal.butter(2, fc, btype="highpass", fs=sr, output="sos")
    return signal.sosfiltfilt(sos, x)


def lufs(x: np.ndarray, sr: int) -> float:
    """Bütünleşik yükseklik (ITU-R BS.1770). Kısa kliplerde (< 3 s) kapı blokları azdır; yaklaşık değerdir."""
    import pyloudnorm as pyln

    blok = 0.400 if len(x) / sr >= 0.8 else max(0.1, len(x) / sr / 2.0)
    try:
        v = float(pyln.Meter(sr, block_size=blok).integrated_loudness(x))
    except Exception:
        v = float("-inf")
    if not np.isfinite(v):
        v = db(np.sqrt(np.mean(x**2))) - 0.7
    return v


def seviye_olc(x: np.ndarray, sr: int) -> dict:
    m, adim = konusma_maskesi(x, sr)
    e, _ = cerceve_db(x, sr)
    aktif = e[m] if m.any() else e
    pasif = e[~m]
    # gürültü tabanı: en sessiz %5'lik çerçevelerin ortalaması (duraklar + kapantılar)
    gercek = e[e > -100.0]  # kurguda eklenen dijital sıfır çerçeveleri gürültü tabanı ölçümüne katılmaz
    gercek = gercek if len(gercek) >= 3 else e
    en_sessiz = np.sort(gercek)[: max(3, len(gercek) // 20)]
    taban = float(np.mean(en_sessiz))
    aktif_duzey = float(10 * np.log10(np.mean(10 ** (aktif / 10))))
    return {
        "tepe_dbfs": round(db(np.max(np.abs(x))), 2),
        "rms_dbfs": round(db(np.sqrt(np.mean(x**2))), 2),
        "lufs": round(lufs(x, sr), 2),
        "konusma_rms_dbfs": round(aktif_duzey, 2),
        "gurultu_tabani_dbfs": round(taban, 2),
        "snr_tahmini_db": round(aktif_duzey - taban, 1),
        "sessiz_cerceve_orani": round(float((~m).mean()), 3),
        "kirpma_ornek_sayisi": int(np.sum(np.abs(x) >= 0.999)),
    }


# -------------------------------------------------------------------------------- F0
def f0_olc(x: np.ndarray, sr: int, taban: float = 60.0, tavan: float = 500.0) -> dict:
    """WORLD harvest ile F0; yalnız sesli çerçeveler. Yarım ton cinsinden yayılım da verilir."""
    import pyworld as pw

    if sr > 24000:
        import soxr

        x = soxr.resample(x, sr, 24000, quality="HQ")
        sr = 24000
    f0, _t = pw.harvest(np.ascontiguousarray(x, dtype=np.float64), sr, f0_floor=taban, f0_ceil=tavan, frame_period=5.0)
    v = f0[f0 > 0]
    if len(v) < 5:
        return {"f0_median": None, "f0_p10": None, "f0_p90": None, "f0_yayilim_yt": None, "sesli_oran": 0.0}
    p10, med, p90 = (float(np.percentile(v, q)) for q in (10, 50, 90))
    return {
        "f0_median": round(med, 1),
        "f0_p10": round(p10, 1),
        "f0_p90": round(p90, 1),
        "f0_yayilim_yt": round(12 * np.log2(p90 / p10), 2),
        "sesli_oran": round(float(len(v) / len(f0)), 3),
    }


def f0_egrisi(x: np.ndarray, sr: int, taban: float = 60.0, tavan: float = 500.0) -> tuple[np.ndarray, np.ndarray]:
    import pyworld as pw

    f0, t = pw.harvest(np.ascontiguousarray(x, dtype=np.float64), sr, f0_floor=taban, f0_ceil=tavan, frame_period=5.0)
    return f0, t


# ------------------------------------------------------------------- zaman / durak
def tempo_uygula(x: np.ndarray, sr: int, tempo: float, gecici: Path) -> np.ndarray:
    """Perdeyi koruyan zaman sıkıştırma — ffmpeg `rubberband` (librubberband)."""
    if abs(tempo - 1.0) < 1e-4:
        return x.copy()
    gecici.mkdir(parents=True, exist_ok=True)
    a, b = gecici / "_tempo_in.wav", gecici / "_tempo_out.wav"
    sf.write(str(a), x, sr, subtype="FLOAT")
    filt = (
        f"rubberband=tempo={tempo:.6f}:transients=crisp:detector=compound:phase=laminar:"
        "window=standard:smoothing=off:pitchq=quality:channels=apart"
    )
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(a), "-af", filt, "-c:a", "pcm_f32le", str(b)],
        check=True,
    )
    y, sr2 = sf.read(str(b), dtype="float64")
    assert sr2 == sr
    a.unlink(missing_ok=True)
    b.unlink(missing_ok=True)
    return y


def aralik_ayarla(x: np.ndarray, sr: int, t0: float, t1: float, hedef: float, xfade: float = 0.012) -> np.ndarray:
    """[t0, t1] sessiz aralığını `hedef` saniyeye getirir.

    Kısaltırken aralığın ortasından keser; uzatırken en düşük enerjili noktaya dijital sessizlik ekler.
    Birleşim yerleri kısa çapraz geçişlidir (tık olmasın).
    """
    mevcut = t1 - t0
    fark = hedef - mevcut
    n = int(round(xfade * sr))
    if abs(fark) < 0.004:
        return x
    if fark < 0:  # kısalt: ortadan |fark| kadar çıkar
        orta = 0.5 * (t0 + t1)
        a = int(round((orta + fark / 2) * sr))
        b = int(round((orta - fark / 2) * sr))
        a = max(n, a)
        b = min(len(x) - n, b)
        sol, sag = x[:a].copy(), x[b:].copy()
        w = 0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n)
        sol[-n:] = sol[-n:] * (1 - w) + x[b - n : b] * w  # çapraz geçiş
        return np.concatenate([sol, sag])
    # uzat: aralık içindeki en sessiz noktaya sıfır ekle
    e, adim = cerceve_db(x, sr, pencere=0.010, adim=0.002)
    i0, i1 = int(t0 / adim), max(int(t0 / adim) + 1, int(t1 / adim))
    k = i0 + int(np.argmin(e[i0:i1])) if i1 > i0 else i0
    p = int(round((k * adim + 0.005) * sr))
    p = min(max(p, n), len(x) - n)
    sol, sag = x[:p].copy(), x[p:].copy()
    w = 0.5 + 0.5 * np.cos(np.pi * np.arange(n) / n)
    sol[-n:] *= w
    sag[:n] *= w[::-1]
    return np.concatenate([sol, np.zeros(int(round(fark * sr))), sag])
