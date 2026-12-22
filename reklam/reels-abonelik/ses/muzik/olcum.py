# -*- coding: utf-8 -*-
"""Nesnel ölçümler: bant düzeyleri, konuşma–altyapı marjı, telefon hoparlörü katlaması, oktav dengesi,
stereo bağıntı, vuruş (onset) ve perde bulma. Kimse dinleyemediği için miks bu sayılarla denetlenir."""
from __future__ import annotations

import json
import re
import subprocess

import ortak as o          # ilk: numpy yüklenmeden önce iş parçacığı sınırlarını (≤ 2) koyar

import numpy as np
from scipy import signal

from ortak import SR

OKTAVLAR = (31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0)


def _yuvarla(v, n=2):
    if v is None:
        return None
    v = float(v)
    if not np.isfinite(v):
        return None
    return round(v, n)


def oktav_bantlari(x) -> dict:
    """Oktav bantlarının gücü (dBFS, kanalların ortalaması) + toplam güce ve 1 kHz bandına göre."""
    x = o.stereo(x)
    f, P = signal.welch(x, SR, nperseg=16384, axis=0)
    P = P.mean(axis=1)
    df = f[1] - f[0]
    toplam = float(P.sum() * df) + 1e-20
    mutlak = {}
    for fc in OKTAVLAR:
        sec = (f >= fc / 2 ** 0.5) & (f < fc * 2 ** 0.5)
        mutlak[fc] = 10.0 * np.log10(float(P[sec].sum() * df) + 1e-20)
    ref = mutlak[1000.0]
    return {
        "bantlar_dbfs": {f"{fc:g}": _yuvarla(v, 1) for fc, v in mutlak.items()},
        "1k_bandina_gore_db": {f"{fc:g}": _yuvarla(v - ref, 1) for fc, v in mutlak.items()},
        "toplama_gore_db": {f"{fc:g}": _yuvarla(v - 10 * np.log10(toplam), 1) for fc, v in mutlak.items()},
        "20hz_alti_db_toplama_gore": _yuvarla(10 * np.log10(float(P[f < 20.0].sum() * df) / toplam + 1e-20), 1),
        "2k_5k_db_toplama_gore": _yuvarla(10 * np.log10(float(P[(f >= 2000) & (f < 5000)].sum() * df) / toplam + 1e-20), 1),
    }


def telefon(x) -> np.ndarray:
    """Telefon hoparlörü katlaması: mono toplam, ~300 Hz–7 kHz bant sınırlı."""
    m = o.mono(x)
    return o.alcak(o.yuksek(m, 300.0, 4), 7000.0, 4)


class MarjOlcer:
    """Konuşma ile altyapı (müzik+efekt) arasındaki 1–4 kHz düzey farkını ölçer.

    * Yalnız konuşmanın gerçekten sürdüğü anlar sayılır: 10 ms'lik bloklarda konuşma etkinliği bulunur,
      hem konuşmanın hem altyapının bant gücü bu etkinlikle ağırlıklanır. Böylece söz aralarında yükselen
      müzik, bitişikteki konuşmanın marjını sahte biçimde düşürmez.
    * Üç ölçü (pencerenin en az yarısında konuşma olmalı):
        - "3s"            kısa süreli marj: konuşma ve altyapı aynı 3 s'lik pencerede (asıl hedef: en azı ≥ 12 dB);
        - "yatak_tepesi"  altyapının 400 ms'lik düzeyi, konuşmanın çevredeki 3 s'lik düzeyine göre (konuşmanın
                          altında kabaran efekt/müzik vurgusunu yakalar; hedef: en azı ≥ 6 dB);
        - "400ms"         anlık marj: ikisi de aynı 400 ms'lik pencerede. Gerçek konuşmada hecelerin kendi 1–4 kHz
                          enerjisi 20–30 dB oynadığından (genizsiler, kapantılar) yalnızca tanı amaçlıdır.
    * İki dinleme: "tam" (stereo miks) ve "telefon" (mono toplam, 300 Hz–7 kHz).
    """

    BLOK = 480                    # 10 ms
    BANT = (1000.0, 4000.0)

    def __init__(self, vo):
        vo = o.stereo(vo)
        self.n = len(vo)
        g = o.blok_olcu(o.mono(vo), self.BLOK, "rms")
        g = np.sqrt(np.maximum(np.convolve(g ** 2, np.ones(3) / 3.0, mode="same"), 0.0))
        db = o.lin2db(g, 1e-9)
        ses = db > -70.0
        self.var = bool(ses.any())
        tavan = float(np.percentile(db[ses], 95)) if self.var else 0.0
        self.etkin = (db > tavan - 30.0).astype(float)
        self.vo = {ad: self.blok_gucu(x) for ad, x in self.bant_sinyalleri(vo).items()}
        self.t = (np.arange(len(self.etkin)) + 0.5) * self.BLOK / SR

    def bant_sinyalleri(self, x) -> dict:
        """Ölçüm bandından geçirilmiş sinyaller (doğrusal işlem: yavaş kazanç eğrileri sonradan uygulanabilir)."""
        x = o.stereo(x)
        return dict(tam=o.bant(x, self.BANT[0], self.BANT[1], 4),
                    telefon=o.bant(telefon(x), self.BANT[0], self.BANT[1], 4))

    def blok_gucu(self, x) -> np.ndarray:
        x = np.asarray(x, dtype=float)
        if x.ndim == 1:
            x = x[:, None]
        nb = int(np.ceil(len(x) / self.BLOK))
        dolgu = nb * self.BLOK - len(x)
        if dolgu:
            x = np.vstack([x, np.zeros((dolgu, x.shape[1]))])
        return (x.reshape(nb, self.BLOK, x.shape[1]) ** 2).mean(axis=1).sum(axis=1)

    def egri(self, yatak_gucu: np.ndarray, tur: str, pencere: float):
        """(zaman, marj dB, geçerli maskesi) — yatak_gucu: `blok_gucu` çıktısı."""
        K = max(int(round(pencere * SR / self.BLOK)), 1)
        c = np.ones(K)
        w = np.convolve(self.etkin, c, mode="same")
        pv = np.convolve(self.vo[tur] * self.etkin, c, mode="same")
        py = np.convolve(yatak_gucu * self.etkin, c, mode="same")
        gecerli = w >= 0.5 * K
        marj = 10.0 * np.log10(np.maximum(pv, 1e-20) / np.maximum(py, 1e-20))
        return self.t, np.minimum(marj, 60.0), gecerli

    def tepe_egrisi(self, yatak_gucu: np.ndarray, tur: str, pencere: float = 0.4, vo_pencere: float = 3.0):
        """(zaman, marj dB, geçerli maskesi) — "yatak tepesi": konuşmanın `vo_pencere` içindeki (etkin anlarının)
        ortalama bant gücü ÷ altyapının `pencere` içindeki (konuşma sürerkenki) ortalama bant gücü."""
        K = max(int(round(pencere * SR / self.BLOK)), 1)
        Kv = max(int(round(vo_pencere * SR / self.BLOK)), 1)
        w = np.convolve(self.etkin, np.ones(K), mode="same")
        py = np.convolve(yatak_gucu * self.etkin, np.ones(K), mode="same") / np.maximum(w, 1.0)
        wv = np.convolve(self.etkin, np.ones(Kv), mode="same")
        pv = np.convolve(self.vo[tur] * self.etkin, np.ones(Kv), mode="same") / np.maximum(wv, 1.0)
        gecerli = w >= 0.5 * K
        marj = 10.0 * np.log10(np.maximum(pv, 1e-20) / np.maximum(py, 1e-20))
        return self.t, np.minimum(marj, 60.0), gecerli

    def eksik_kisa(self, yatak_gucleri: dict, hedef: float) -> float:
        """Kısa süreli (3 s) hedefe göre eksik (dB, > 0 ise yetersiz): iki dinlemenin 3 s'lik pencerelerinin en azı."""
        eksik = -1e9
        for tur, yg in yatak_gucleri.items():
            _, m, a = self.egri(yg, tur, 3.0)
            if a.any():
                eksik = max(eksik, hedef - float(m[a].min()))
        return eksik

    def eksik_tepe(self, yatak_gucleri: dict, hedef: float) -> np.ndarray:
        """Yatak tepesi hedefine göre eksik eğrisi (dB, blok başına; ≤ 0 ise yeterli): iki dinlemenin kötüsü."""
        eksik = np.full(len(self.etkin), -1e9)
        for tur, yg in yatak_gucleri.items():
            _, m, a = self.tepe_egrisi(yg, tur)
            eksik = np.maximum(eksik, np.where(a, hedef - m, -1e9))
        return eksik

    @staticmethod
    def ozet(t, marj, gecerli, t0: float = -1e9, t1: float = 1e9) -> dict | None:
        sec = gecerli & (t >= t0) & (t < t1)
        if not sec.any():
            return None
        m = marj[sec]
        i = int(np.argmin(m))
        return dict(en_az=_yuvarla(m.min(), 1), y5=_yuvarla(np.percentile(m, 5), 1), ortanca=_yuvarla(np.median(m), 1),
                    en_az_ani=_yuvarla(t[sec][i], 2), pencere_sayisi=int(sec.sum()))

    def rapor(self, yatak, bolumler: list[tuple[str, float, float]]) -> dict:
        gucler = {ad: self.blok_gucu(x) for ad, x in self.bant_sinyalleri(yatak).items()}
        cik = {}
        for tur in ("tam", "telefon"):
            cik[tur] = {}
            for etiket, pencere in (("400ms", 0.4), ("3s", 3.0), ("yatak_tepesi", None)):
                t, m, a = self.egri(gucler[tur], tur, pencere) if pencere else self.tepe_egrisi(gucler[tur], tur)
                cik[tur][etiket] = dict(genel=self.ozet(t, m, a),
                                        bolumler={b: self.ozet(t, m, a, t0, t1) for b, t0, t1 in bolumler})
        return cik

    def genel(self, yatak, pencere: float | None = 0.4, tur: str = "tam") -> dict | None:
        """Tek özet; `pencere=None` → yatak tepesi ölçüsü."""
        g = self.blok_gucu(self.bant_sinyalleri(yatak)[tur])
        t, m, a = self.egri(g, tur, pencere) if pencere else self.tepe_egrisi(g, tur)
        return self.ozet(t, m, a)


def stereo_bagintisi(x) -> dict:
    """Sol/sağ bağıntı katsayısı (genel + 0,5 s pencerelerin en düşüğü) ve mono toplam kaybı."""
    x = o.stereo(x)
    sol, sag = x[:, 0], x[:, 1]
    payda = float(np.sqrt(np.sum(sol ** 2) * np.sum(sag ** 2))) + 1e-20
    genel = float(np.sum(sol * sag)) / payda
    nb = SR // 2
    k = len(x) // nb
    en_az = 1.0
    if k:
        a = sol[:k * nb].reshape(k, nb)
        b = sag[:k * nb].reshape(k, nb)
        guc = np.sum(a ** 2, axis=1) + np.sum(b ** 2, axis=1)
        sec = guc > guc.max() * 10 ** (-4.0)
        r = np.sum(a * b, axis=1) / (np.sqrt(np.sum(a ** 2, axis=1) * np.sum(b ** 2, axis=1)) + 1e-20)
        en_az = float(r[sec].min()) if sec.any() else 1.0
    mono_kayip = o.lufs(o.stereo(x.mean(axis=1))) - o.lufs(x)
    return dict(genel=_yuvarla(genel, 3), en_dusuk_yarim_saniye=_yuvarla(en_az, 3),
                mono_toplam_farki_lu=_yuvarla(mono_kayip, 2))


def ffmpeg_ebur128(yol: str) -> dict | None:
    """ffmpeg'in ebur128 süzgeciyle bağımsız ölçüm (bütünleşik LUFS, LRA, gerçek tepe)."""
    try:
        cik = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-threads", "2", "-i", yol,
                              "-af", "ebur128=peak=true", "-f", "null", "-"],
                             capture_output=True, text=True, timeout=120).stderr
    except (OSError, subprocess.SubprocessError):
        return None
    ozet = cik[cik.rfind("Summary:"):]
    def bul(desen):
        m = re.search(desen, ozet)
        return float(m.group(1)) if m else None
    return dict(lufs=bul(r"I:\s+(-?[\d.]+) LUFS"), lra=bul(r"LRA:\s+(-?[\d.]+) LU"),
                gercek_tepe_dbtp=bul(r"Peak:\s+(-?[\d.]+) dBFS"))


# ----------------------------------------------------------------------------- vuruş ve perde


def vuruslar(x, f1: float | None = None, f2: float | None = None, esik_db: float = -30.0,
             en_az_aralik: float = 0.045) -> np.ndarray:
    """Enerji zarfının yükselişinden vuruş başlangıç anları (s).
    Zarf 0,5 ms'lik bloklarla izlenir; pes içerikli sinyalde dalga biçiminin kendisi sahte yükselişler
    üretir, bu yüzden davul gibi kaynaklarda f1 ≈ 1,5 kHz ile (vuruşun tık kısmı) kullanın."""
    m = o.mono(x)
    if f1 and f2:
        m = o.bant(m, f1, f2, 4)
    elif f1:
        m = o.yuksek(m, f1, 4)
    elif f2:
        m = o.alcak(m, f2, 4)
    hop = 24                                        # 0,5 ms
    z = o.blok_olcu(m, hop, "rms")
    z = signal.lfilter([1.0], [1.0, -0.6], z) * 0.4
    db = o.lin2db(z, 1e-9)
    tavan = db.max()
    fark = np.maximum(db[4:] - db[:-4], 0.0)        # 2 ms'de yükseliş
    fark[db[4:] < tavan + esik_db] = 0.0
    tepe, _ = signal.find_peaks(fark, height=6.0, distance=int(en_az_aralik * SR / hop))
    cik = []
    for i in tepe:                                  # yükselişin başladığı yere geri yürü
        j = i + 4
        hedef = db[j] - 12.0
        while j > 0 and db[j] > hedef and db[j - 1] < db[j]:
            j -= 1
        cik.append((j + 1) * hop / SR)
    return np.asarray(cik)


def perde(x, fmin: float = 35.0, fmax: float = 400.0, guc: bool = False):
    """Kısa bir kesitin temel frekansı (özilinti ile, parabolik ince ayar).
    guc=True ise (frekans, özilinti tepe değeri 0–1) döner; bulunamazsa None."""
    m = o.mono(x)
    m = m - m.mean()
    if len(m) < int(SR / fmin * 2) or np.max(np.abs(m)) < 1e-6:
        return None
    m = o.alcak(m, 900.0, 4)
    n = len(m)
    F = np.fft.rfft(m * np.hanning(n), 2 * n)
    r = np.fft.irfft(np.abs(F) ** 2)[: n]
    a, b = int(SR / fmax), min(int(SR / fmin), n - 2)
    if b <= a + 2:
        return None
    r = r / (r[0] + 1e-20)
    # ilk güçlü tepe (oktav hatasına karşı: en yüksek tepenin %85'ini geçen ilk tepe)
    tepe, _ = signal.find_peaks(r[a:b])
    if len(tepe) == 0:
        return None
    tepe = tepe + a
    en = r[tepe].max()
    i = int(tepe[np.argmax(r[tepe] >= 0.85 * en)])
    y0, y1, y2 = r[i - 1], r[i], r[i + 1]
    kay = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2 + 1e-20)
    f = float(SR / (i + kay))
    if guc:
        # pencere çarpımının özilintisi gecikmeyle azalır; aynı pencerenin özilintisine bölerek düzelt
        w = np.hanning(n)
        rw = np.fft.irfft(np.abs(np.fft.rfft(w, 2 * n)) ** 2)[: n]
        return f, float(np.clip(y1 / (rw[i] / rw[0] + 1e-12), 0.0, 1.0))
    return f


def ton_baslangici(x, frekans: float, t_bekle: float, ara: float = 0.35, pencere: float = 0.012):
    """Belirli bir frekanstaki tonun başladığı an: karmaşık demodülasyon + ortalanmış kayan ortalama;
    zarfın, başlangıçtan sonraki tepe değerinin yarısını ilk aştığı an. → (an, tepe genliği) ya da None."""
    m = o.mono(x)
    a, b = max(int((t_bekle - ara) * SR), 0), min(int((t_bekle + ara) * SR), len(m))
    if b - a < int(4 * pencere * SR):
        return None
    t = np.arange(a, b) / SR
    z = m[a:b] * np.exp(-2j * np.pi * frekans * t)
    k = max(int(pencere * SR) | 1, 3)
    zarf = np.abs(np.convolve(z, np.ones(k) / k, mode="same")) * 2.0
    tepe = float(zarf.max())
    if tepe < 1e-7:
        return None
    i = int(np.argmax(zarf >= 0.5 * tepe))
    return float(t[i]), tepe


def tepe_frekansi(x, f_bekle: float, genislik: float = 0.06) -> float | None:
    """f_bekle çevresindeki (± genislik oranı) en güçlü tayf tepesinin frekansı (parabolik ince ayar)."""
    m = o.mono(x)
    n = len(m)
    if n < 2048:
        return None
    N = 1 << int(np.ceil(np.log2(n * 8)))
    F = np.abs(np.fft.rfft(m * np.hanning(n), N))
    f = np.fft.rfftfreq(N, 1.0 / SR)
    sec = np.where((f >= f_bekle * (1 - genislik)) & (f <= f_bekle * (1 + genislik)))[0]
    if len(sec) < 3:
        return None
    i = int(sec[np.argmax(F[sec])])
    y0, y1, y2 = np.log(F[i - 1] + 1e-20), np.log(F[i] + 1e-20), np.log(F[i + 1] + 1e-20)
    kay = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2 + 1e-20)
    return float((i + kay) * SR / N)


def json_yaz(yol: str, veri: dict) -> None:
    with open(yol, "w", encoding="utf-8") as f:
        json.dump(veri, f, ensure_ascii=False, indent=2)
        f.write("\n")
