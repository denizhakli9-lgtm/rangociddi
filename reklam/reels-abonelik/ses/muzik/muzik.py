#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Rango reklamı — özgün müzik: modern, sıcak, hafif funk altyapı (tamamı sentez, örnek yok).

Çalgılar: sıkı/kuru davul (kick, hayalet notalı trampet, 16'lık hi-hat, açık hat, dolu bölümlerde
alkış; en hafif bölümde rim), süzgeç zarflı senkoplu bas + temiz alt (sub), susturmalı "chicken-scratch"
ritim gitarı (Karplus–Strong), FM elektrikli piyano akor vuruşları ve kapı zilinin E→C aralığını
kullanan küçük çan motifi. La minör / Do majör; 4/4; hafif 16'lık salınım.

Düzen kurgu dosyasından sürülür (bkz. `harita_kur`):
  * `muzik_giris`  : müzik tam burada başlar (öncesi mutlak sessizlik): orkestranın kısa ortak vuruşu (kick + bas +
                     akor) ve ardından kısa bir davul/bas dolgusu; `giris_vurus` (varsayılan 2) vuruş sonra ilk güçlü
                     vuruş ve tam ritim.
  * `muzik_dur`    : dur-kalk. t0'dan önceki son sekizlikte ortak vuruş, sonra tam sessizlik; orkestra t1'den sonraki
                     ilk vuruşta döner. O vuruş t1'den 0,12 s'den (`dur_donus_tolerans`) fazla gecikecekse ızgara
                     yeniden demirlenir ve dönüş tam t1'e gelir (sonraki bölümler yeni ızgaraya hizalanır).
                     t1'in hemen ardında (0–0,15 s) bir `dogru_akor` efekti varsa dönüş o akorun anına eşlenir
                     (akor ile orkestranın "bir"i birlikte; `dur_akora_esle: false` kapatır).
  * `bolumler`     : her bölüm başı vuruş ızgarasına hizalanır (bkz. `hizalama`); bölüm adı düzen
                     kalıbını seçer (mat, kesif, panel, reklam, kazanc; `kapanis` final kadansı).
                     Sapmalar raporda (`muzik_haritasi.bolumler[].sapma`); `--bpm-tara` en iyi tempoyu arar.
  * `kapanis`      : ritim, kapanış kesmesine en yakın (zil_ding'i geçmeyen) vuruşta Fmaj7 akorunda durur; o vuruş
                     zil_ding'e çok yakınsa (−50 … +150 ms) akor tam zil_ding anına çekilir. zil_ding / zil_dong
                     anlarında açılıştaki kapı zilinin aynısı çalar (E5, C5 — Fa akorunun büyük yedilisi ve beşlisi).
                     Orkestra aynı iki notayı aynı aralıkla yanıtlar: `son_akor − (zil_dong − zil_ding)` anında
                     tepesinde Mi olan G13, `son_akor` anında tepesinde Do olan C6/9 (V–I kadansı); son akor
                     `sure`ye kadar söner.
İsteğe bağlı kurgu anahtarları: `salinim` (0.5–0.66, varsayılan 0.555), `giris_vurus` (varsayılan 2),
`hizalama` ("oto" | "vurus" | "yarim" | "olcu"; varsayılan "oto": yarım ölçüye, kurgu anından `hizalama_esik`
= 0,25 s'den fazla sapacaksa en yakın vuruşa), `dur_donus_tolerans`, `dur_akora_esle`, `tohum`,
`kapanis.zil_siddet` (varsayılan 0.8), bölümde `stil` (düzen kalıbını adla seç: mat | kesif | panel | reklam | kazanc).

Kullanım:
    python muzik.py --kurgu kurgu-ornek.json --cikti muzik.wav [--katmanlar KLASOR]
    python muzik.py --kurgu kurgu-ornek.json --bpm-tara 94 108      # hangi tempo kurguya en iyi oturuyor?
    import muzik; s = muzik.uret(kurgu)      # s.muzik, s.zil (kapanış kapı zili, SFX yoluna), s.harita
"""
from __future__ import annotations

import functools
import json
import sys
from dataclasses import dataclass, field

import ortak as o          # ilk: numpy yüklenmeden önce iş parçacığı sınırlarını (≤ 2) koyar

import numpy as np

import efektler
from ortak import SR

TOHUM = 2026

# ----------------------------------------------------------------------------- armoni

# ep: elektrikli piyano dizilişi (köksüz), gt: gitarın üst tellerdeki dizilişi (MIDI)
AKOR = {
    "Am9":   dict(kok=9, tur="min", ep=(59, 60, 64, 67), gt=(55, 60, 64, 69)),
    "D13":   dict(kok=2, tur="dom", ep=(59, 60, 64, 66), gt=(54, 60, 64, 71)),
    "Fmaj7": dict(kok=5, tur="maj", ep=(57, 60, 64, 67), gt=(53, 60, 64, 69)),
    "E7#9":  dict(kok=4, tur="dom", ep=(56, 62, 67),     gt=(56, 62, 67)),
    "Dm9":   dict(kok=2, tur="min", ep=(60, 64, 65, 69), gt=(53, 60, 64, 69)),
    "G13":   dict(kok=7, tur="dom", ep=(59, 64, 65, 69), gt=(53, 59, 64)),
    "Cmaj9": dict(kok=0, tur="maj", ep=(59, 62, 64, 67), gt=(55, 60, 64, 71)),
    "Em7":   dict(kok=4, tur="min", ep=(59, 62, 64, 67), gt=(55, 59, 62, 67)),
}
# Çan motifi: akora göre (1. nota, 2. nota, isteğe bağlı 3. nota). Çoğu akorda kapı zilinin E→C'si.
KANCA = {
    "Am9": ("E6", "C6", "A5"), "D13": ("E6", "C6", "A5"), "Fmaj7": ("E6", "C6", "A5"),
    "Dm9": ("E6", "C6", "A5"), "Cmaj9": ("E6", "C6", "G5"), "G13": ("E6", "D6", "B5"),
    "E7#9": ("G6", "E6", "D6"), "Em7": ("E6", "D6", "B5"),
}
LA_MINOR = (9, 11, 0, 2, 4, 5, 7)


def bas_nota(akor: str, derece: str) -> int:
    """Akor derecesini bas için uygun oktavda MIDI notasına çevirir (kök G1–F#2 arasında)."""
    a = AKOR[akor]
    R = 24 + a["kok"]
    while R < 31:
        R += 12
    while R > 42:
        R -= 12
    if derece == "R":
        return R
    if derece == "8":
        return R + 12
    if derece == "5":
        return R + 7 if R + 7 <= 45 else R - 5
    if derece == "7":            # minör/dominantta küçük yedili, majörde altılı
        ar = 9 if a["tur"] == "maj" else 10
        return R + ar if R + ar <= 46 else R + ar - 12
    raise ValueError(derece)


def bas_yaklasim(hedef: int) -> int:
    """Hedef köke alttan (çok pesteyse üstten) dizi içinden komşu nota."""
    m = hedef - 1
    while m % 12 not in LA_MINOR:
        m -= 1
    if m < 31:
        m = hedef + 1
        while m % 12 not in LA_MINOR:
            m += 1
    return m


# ----------------------------------------------------------------------------- kalıplar (16'lık adımlar)

DAVUL = {
    "A": (dict(k=(0, 7, 10), t=(4, 12), h=(9, 15), acik=()),
          dict(k=(0, 6, 10), t=(4, 12), h=(7, 11), acik=(14,)),
          dict(k=(0, 7, 10), t=(4, 12), h=(9, 11), acik=()),
          dict(k=(0, 7, 11), t=(4, 12), h=(9, 15), acik=(14,))),
    "B": (dict(k=(0, 7, 10), t=(4, 12), h=(9, 11, 15), acik=(14,)),
          dict(k=(0, 6, 10, 15), t=(4, 12), h=(7, 9), acik=(14,)),
          dict(k=(0, 7, 10), t=(4, 12), h=(3, 9, 11), acik=(6,)),
          dict(k=(0, 6, 10, 15), t=(4, 12), h=(7, 9, 13), acik=(14,))),
    "C": (dict(k=(0, 10), t=(4, 12), h=(), acik=()),
          dict(k=(0, 7, 10), t=(4, 12), h=(), acik=())),
}
# (adım, derece, uzunluk[adım], hız[, "olu"]) — davul kalıplarıyla aynı sırada; bas kick'le kilitlenir
BAS = {
    "A": (((0, "R", 2.6, 1.0), (3, "R", .7, .58), (6, "8", .7, .68), (7, "R", 1.8, .9), (10, "5", 1.7, .84),
           (13, "7", .8, .64), (14, "8", .9, .7)),
          ((0, "R", 2.6, 1.0), (3, "R", .7, .6), (6, "R", 1.5, .9), (8, "8", .7, .62), (10, "7", 1.7, .84),
           (12, "R", .5, .5, "olu"), (14, "5", .9, .7), (15, "yak", .8, .72)),
          ((0, "R", 2.6, 1.0), (3, "R", .7, .58), (6, "8", .7, .66), (7, "R", 1.8, .9), (10, "7", 1.7, .84),
           (14, "5", .9, .7), (15, "yak", .8, .72)),
          ((0, "R", 3.2, 1.0), (6, "8", .7, .66), (7, "R", 1.6, .9), (10, "R", .5, .5, "olu"), (11, "5", 1.6, .86),
           (14, "7", .9, .7), (15, "yak", .8, .7))),
    "B": (((0, "R", 1.8, 1.0), (2, "8", .7, .66), (3, "R", .7, .6), (6, "8", .7, .7), (7, "R", 1.6, .9),
           (10, "5", 1.5, .85), (12, "7", .8, .66), (14, "8", .7, .72), (15, "yak", .8, .74)),
          ((0, "R", 2.4, 1.0), (3, "R", .7, .6), (6, "R", 1.4, .9), (8, "7", .7, .64), (10, "5", 1.6, .86),
           (13, "8", .7, .68), (15, "yak", .9, .8)),
          ((0, "R", 1.8, 1.0), (2, "8", .7, .66), (3, "R", .7, .6), (7, "R", 1.6, .9), (9, "R", .5, .5, "olu"),
           (10, "7", 1.5, .85), (12, "5", .8, .66), (14, "8", .7, .72), (15, "yak", .8, .74)),
          ((0, "R", 2.4, 1.0), (3, "R", .7, .6), (6, "R", 1.4, .9), (8, "8", .7, .64), (10, "5", 1.6, .86),
           (13, "7", .7, .68), (15, "yak", .9, .8))),
    "C": (((0, "R", 5.5, .92), (10, "R", 1.8, .74), (14, "5", 1.4, .62)),
          ((0, "R", 5.5, .92), (7, "5", 1.2, .6), (10, "R", 3.0, .76))),
}
# S: vurgulu kısa akor, s: yumuşak akor, x: susturulmuş (ölü) tırmalama, .: boş. Çift adım aşağı, tek adım yukarı vuruş.
GITAR = {
    "G1": "..xS.xSx.xxS.xSx",
    "G2": ".xS.x.xS.xS.xSx.",
    "G3": ".xSS.xSxxSxS.xSx",
}
# (adım, uzunluk[adım], hız)
PIYANO = {
    "seyrek": (((0, 5, .72), (7, 2.5, .55)), ((0, 5, .70), (10, 3, .50))),
    "orta":   (((0, 3, .74), (7, 4, .64), (14, 1.5, .50)), ((0, 3, .74), (6, 1.5, .50), (10, 4, .62))),
    "dolu":   (((0, 2, .80), (3, 1.5, .55), (7, 4, .70), (14, 1.5, .58)),
               ((0, 2, .80), (3, 1.5, .55), (10, 3, .68), (13, 1.5, .55))),
    "uzun":   (((0, 13, .50),), ((0, 13, .46),)),
}
STILLER = {
    "mat":    dict(dongu=("Am9", "D13"), davul="A", gitar=("G1", "G2"), gitar_kazanc=0.85,
                   piyano="seyrek", piyano_kazanc=0.9, kanca=(), hat=1.0, alkis=False, carpma=0.55),
    "kesif":  dict(dongu=("Am9", "D13", "Fmaj7", "E7#9"), davul="A", gitar=("G1", "G2"), gitar_kazanc=0.9,
                   piyano="orta", piyano_kazanc=0.95, kanca=(0, 1), hat=1.0, alkis=False, carpma=0.32),
    "panel":  dict(dongu=("Am9", "Dm9", "G13", "Cmaj9"), davul="B", gitar=("G3", "G1", "G3", "G2"), gitar_kazanc=1.0,
                   piyano="dolu", piyano_kazanc=1.0, kanca=(1, 3), hat=1.08, alkis=True, carpma=0.5),
    "reklam": dict(dongu=("Am9", "D13"), davul="A", gitar=("G2", "G1"), gitar_kazanc=1.0,
                   piyano="seyrek", piyano_kazanc=0.85, kanca=(), hat=0.95, alkis=False, carpma=0.32),
    "kazanc": dict(dongu=("Am9", "Fmaj7"), davul="C", gitar=(), gitar_kazanc=0.0,
                   piyano="uzun", piyano_kazanc=0.85, kanca=(), hat=0.8, alkis=False, carpma=0.0),
}
YEDEK_STIL = ("kesif", "panel", "reklam", "mat")
# dolgular: (son vuruşun içindeki adım, ses, hız)
DOLGU = {
    "trampet": ((0, "trampet", .78), (1, "hayalet", .28), (2, "trampet", .56), (3, "trampet", .86), (0, "kick", .8)),
    "tom":     ((0, "trampet", .7), (1, "tom1", .6), (2, "tom2", .7), (3, "tom3", .84), (0, "kick", .8)),
    "acik":    ((0, "trampet", .85), (2, "acik", .6), (2, "kick", .75), (3, "hayalet", .3)),
    "hafif":   ((0, "trampet", .7), (2, "acik", .4), (3, "hayalet", .25)),
    "son":     ((0, "rim", .8), (1, "hayalet", .2), (2, "hayalet", .28), (3, "tom2", .5)),
}
# çalgı yolları için sabit kazançlar (ölçümle ayarlandı; düzen değişse de denge değişmez)
KAZANC = dict(davul=0.245, bas=0.215, gitar=0.127, piyano=0.085, kanca=0.035, zil_cift=0.036)


# ----------------------------------------------------------------------------- zaman haritası


@dataclass
class Olcu:
    t0: float                 # ölçünün ilk vuruşunun zamanı (s)
    k0: int                   # ilk vuruşun genel vuruş numarası (0 = ilk güçlü vuruş)
    nv: int                   # ölçüdeki vuruş sayısı (çoğunlukla 4; bölüm sonlarında 2, 3 ya da 5 olabilir)
    seg: int
    stil_ad: str
    stil: dict
    i: int                    # kesit içindeki ölçü sırası (akor döngüsü)
    ib: int                   # bölüm içindeki ölçü sırası (kalıp çeşitlemesi)
    ilk: bool
    son: bool
    bitis: str                # kesitin bitiş türü: bolum | dur | son
    akorlar: list = field(default_factory=list)      # [(adım, akor)]
    sonraki_akor: str | None = None
    dolgu: str | None = None
    dolgu_bas: int = 10 ** 9
    dur_adim: int | None = None                      # dur-kalk vuruşunun adımı (bu ölçüdeyse)
    sessiz: bool = False                             # dur-kalk vuruşundan sonra kalan ölçü

    @property
    def adim_sayisi(self) -> int:
        return 4 * self.nv


@dataclass
class Harita:
    sure: float
    bpm: float
    spb: float
    sw: float
    t_giris: float
    gv: int
    t_d0: float
    olculer: list
    durlar: list              # [(t_kes, t_donus)]
    kaymalar: list            # [(t_donus, saniye)]: dur-kalk dönüşünde ızgaranın yeniden demirlendiği yerler (birikimli kayma)
    t_son: float              # kapanış kadansının ilk akoru
    kap: dict                 # zil_ding, zil_dong, son_akor, yanit (orkestranın E'si) ya da None
    bolum_bilgi: list
    tohum: int
    dur_esli: list = field(default_factory=list)   # her dur-kalk için: dönüş bir `dogru_akor` efektine eşlendi mi

    def vurus_konumu(self, t):
        """Zaman(lar)ın vuruş cinsinden ızgara konumu (0 = ilk güçlü vuruş); dur-kalk dönüşlerindeki ızgara kaymaları hesaba katılır."""
        t = np.asarray(t, dtype=float)
        kay = np.zeros_like(t)
        for t_bas, ofs in self.kaymalar:
            kay = np.where(t >= t_bas - 0.5 * self.spb, ofs, kay)
        return (t - self.t_d0 - kay) / self.spb

    def zaman(self, ol: Olcu, adim: int) -> float:
        v, alt = divmod(int(adim), 4)
        kay = (0.0, 0.5 * self.sw, 0.5, 0.5 + 0.5 * self.sw)[alt]
        return ol.t0 + (v + kay) * self.spb

    def akor(self, ol: Olcu, adim: int) -> str:
        if adim >= ol.adim_sayisi and ol.sonraki_akor:
            return ol.sonraki_akor
        ad = ol.akorlar[0][1]
        for s, a in ol.akorlar:
            if adim >= s:
                ad = a
        return ad


def _stil_sec(bolum: dict, sira: int, uyar) -> tuple[str, dict]:
    ad = bolum.get("stil", bolum["ad"])
    if ad not in STILLER:
        yedek = YEDEK_STIL[sira % len(YEDEK_STIL)]
        uyar(f"UYARI: '{ad}' için hazır düzen kalıbı yok; '{yedek}' kalıbı kullanılıyor "
             f"(geçerli: {', '.join(STILLER)}, kapanis)")
        ad = yedek
    return ad, STILLER[ad]


def harita_kur(kurgu: dict, uyar=print) -> Harita:
    """Kurgu zamanlarını vuruş ızgarasına oturtur; ölçüleri, akorları, dolguları ve dur-kalkları belirler."""
    sure = float(kurgu["sure"])
    bpm = float(kurgu.get("bpm", 100.0))
    spb = 60.0 / bpm
    bolumler = sorted((dict(b) for b in kurgu.get("bolumler", [])), key=lambda b: float(b["t"]))
    t_giris = float(kurgu.get("muzik_giris", bolumler[0]["t"] if bolumler else 0.0))
    gv = int(kurgu.get("giris_vurus", 2))
    sw = float(np.clip(kurgu.get("salinim", 0.555), 0.5, 0.66))
    hiz = kurgu.get("hizalama", "oto")
    if hiz not in ("oto", "vurus", "yarim", "olcu"):
        raise ValueError(f"hizalama '{hiz}' olamaz; geçerli: oto, vurus, yarim, olcu")
    gran = {"oto": 2, "vurus": 1, "yarim": 2, "olcu": 4}[hiz]
    esik = float(kurgu.get("hizalama_esik", 0.25))
    don_tol = float(kurgu.get("dur_donus_tolerans", 0.12))
    t_d0 = t_giris + gv * spb
    # dur-kalk dönüşünün eşleneceği akorlar: pencerenin hemen ardından gelen `dogru_akor` efektleri
    akor_anlari = sorted(float(e["t"]) for e in (kurgu.get("sfx") or [])
                         if e.get("ad") == "dogru_akor" and "t" in e) if kurgu.get("dur_akora_esle", True) else []

    def hizala(kr: float, capa: int) -> int:
        """Kurgu anına (vuruş cinsinden kr) en yakın ızgara noktası. "oto": yarım ölçü; kurgu anından `esik`
        saniyeden fazla sapıyorsa en yakın vuruş (kesim görüntüyle birlikte dursun, tek sayılı ölçü göze alınır)."""
        k = capa + gran * int(round((kr - capa) / gran))
        if hiz == "oto" and abs(k - kr) * spb > esik:
            k = int(round(kr))
        return k

    kap = dict(kurgu.get("kapanis") or {})
    zd, zg, sa = kap.get("zil_ding"), kap.get("zil_dong"), kap.get("son_akor")
    kap_bolum = [b for b in bolumler if b["ad"] == "kapanis"]
    if kap_bolum:
        t_kap = float(kap_bolum[0]["t"])
    elif zd is not None:
        t_kap = float(zd) - 0.3
    elif sa is not None:
        t_kap = float(sa) - 2.0 * spb
    else:
        t_kap = sure - 4.3
    if zd is not None and zg is None:
        zg = float(zd) + 0.42
    if sa is None:
        sa = (float(zg) + 1.33) if zg is not None else t_kap + 2.0
    sa = float(min(sa, sure - 1.0))

    # Vuruş k'nin zamanı. Dur-kalk dönüşünde ızgara gerekirse yeniden demirlenir (bkz. aşağıda): `k_kayma`
    # [(k'den itibaren, birikimli kayma s)] bunu tutar; `ofs` döngüdeki güncel kaymadır.
    k_kayma = [(-10 ** 9, 0.0)]
    ofs = 0.0

    def kz(k):
        kay = 0.0
        for k_bas, o_ in k_kayma:
            if k >= k_bas:
                kay = o_
        return t_d0 + k * spb + kay

    oluk = [b for b in bolumler if b["ad"] != "kapanis" and float(b["t"]) < t_kap]
    if not oluk:
        oluk = [{"t": t_giris, "ad": "mat"}]
    ilk = oluk[0]
    for b in oluk:
        if float(b["t"]) <= t_giris + 1e-6:
            ilk = b
    olaylar = [(float(b["t"]), 0, "bolum", b) for b in oluk if float(b["t"]) > t_giris + 1e-6]
    for d in kurgu.get("muzik_dur", []) or []:
        if float(d["t1"]) <= float(d["t0"]):
            raise ValueError(f"muzik_dur: t1, t0'dan büyük olmalı: {d}")
        olaylar.append((float(d["t0"]), 1, "dur", d))
    olaylar.append((t_kap, 2, "son", None))
    olaylar.sort(key=lambda e: (e[0], e[1]))

    segler = []
    capa, seg_k0, seg_b = 0, 0, ilk
    k_son = 0
    for t, _, tur, veri in olaylar:
        kr = (t - t_d0 - ofs) / spb
        if tur == "bolum":
            k = hizala(kr, capa)
            if k - seg_k0 < 2:
                seg_b = veri
                continue
            segler.append(dict(k0=seg_k0, k1=k, b=seg_b, bitis="bolum"))
            seg_k0, capa, seg_b = k, k, veri
        elif tur == "dur":
            t0, t1 = float(veri["t0"]), float(veri["t1"])
            if t0 >= t_kap:
                continue
            # Dönüş: t1'den sonraki ilk vuruş. O vuruş t1'den `dur_donus_tolerans`tan (0,12 s) fazla gecikecekse ızgara
            # yeniden demirlenir: sessizlik nabzı zaten kesmiştir, orkestra tam t1'de (yeni "bir"de) girer.
            # Pencerenin hemen ardında (t1 … t1 + 0,15 s) bir `dogru_akor` efekti varsa dönüş o akorun anına eşlenir:
            # öğretmenin doğru akoru ile orkestranın "bir"i aynı anda duyulur (en çok 30 ms fark).
            esli = [ta for ta in akor_anlari if t1 - 1e-6 <= ta <= t1 + 0.15]
            t_don = esli[0] if esli else t1
            k_re = int(np.ceil((t_don - t_d0 - ofs) / spb - 1e-9))
            gec = (t_d0 + ofs + k_re * spb) - t_don
            if gec > (0.03 if esli else don_tol):
                ofs -= gec
                k_kayma.append((k_re, ofs))
            if t0 <= kz(seg_k0) + 0.08:
                seg_k0 = max(seg_k0, k_re)
                capa = seg_k0
                continue
            segler.append(dict(k0=seg_k0, k1=None, t_kes=t0, k_re=k_re, b=seg_b, bitis="dur", esli=bool(esli)))
            seg_k0 = capa = max(k_re, seg_k0)
        else:
            k = hizala(kr, capa)
            if zd is not None:
                # kapanış akoru zilin "ding"inden belirgin biçimde sonraya kalmaz
                k = min(k, int(np.floor((float(zd) + 0.05 - t_d0 - ofs) / spb)))
            k = max(k, seg_k0)
            if k > seg_k0:
                segler.append(dict(k0=seg_k0, k1=k, b=seg_b, bitis="son"))
            k_son = k
            break
    t_son = kz(k_son)
    # Zilin "ding"i kapanış akorunun vuruşuna çok yakınsa (vuruştan 50 ms önce … 150 ms sonra) ikisi ayrı ayrı
    # duyulup çarpışmasın: akor tam "ding" anına çekilir (zil, akorun tepe notası gibi gelir).
    zille = zd is not None and -0.05 <= float(zd) - t_son <= 0.15 and float(zd) > t_giris
    if zille:
        t_son = float(zd)

    # ölçüler
    olculer: list[Olcu] = []
    sayac: dict[int, int] = {}
    bolum_sira = {id(b): i for i, b in enumerate(oluk)}
    durlar = []
    for si, s in enumerate(segler):
        stil_ad, stil = _stil_sec(s["b"], bolum_sira.get(id(s["b"]), si), uyar)
        if s["bitis"] == "dur":
            kk = (s["t_kes"] - kz(s["k0"])) / spb + s["k0"]
            nvs = [4] * max(int(np.ceil((kk - s["k0"]) / 4.0 - 1e-9)), 1)
            durlar.append((float(s["t_kes"]), kz(s["k_re"])))
        else:
            q, r = divmod(s["k1"] - s["k0"], 4)
            nvs = [4] * q
            if r == 1 and q >= 1:
                nvs[-1] = 5
            elif r >= 1:
                nvs.append(r)
        k = s["k0"]
        anahtar = id(s["b"])
        for bi, nv in enumerate(nvs):
            ib = sayac.get(anahtar, 0)
            sayac[anahtar] = ib + 1
            dongu = stil["dongu"]
            olculer.append(Olcu(t0=kz(k), k0=k, nv=nv, seg=si, stil_ad=stil_ad, stil=stil, i=bi, ib=ib,
                                ilk=bi == 0, son=bi == len(nvs) - 1, bitis=s["bitis"],
                                akorlar=[(0, dongu[bi % len(dongu)])]))
            k += nv
    # sonraki akor, dönüş akoru, dolgu
    for j, ol in enumerate(olculer):
        sonraki = olculer[j + 1] if j + 1 < len(olculer) else None
        if ol.son and ol.bitis == "dur":
            ol.sonraki_akor = None
        elif sonraki is not None:
            ol.sonraki_akor = sonraki.akorlar[0][1]
        else:
            ol.sonraki_akor = "Fmaj7"            # kapanış kadansının ilk akoru
        if ol.son and ol.bitis in ("bolum", "son"):
            hedef = "Em7" if ol.bitis == "son" else ("E7#9" if ol.sonraki_akor == "Am9" else None)
            if hedef and hedef != ol.akorlar[0][1]:
                if ol.nv <= 3:
                    ol.akorlar = [(0, hedef)]
                else:
                    ol.akorlar.append(((ol.nv - 2) * 4, hedef))
            if ol.bitis == "son":
                ol.dolgu = "son"
            else:
                snr = sonraki.stil["davul"] if sonraki is not None else "A"
                ol.dolgu = {"B": "tom", "C": "hafif"}.get(snr, ("trampet", "acik")[ol.seg % 2])
            ol.dolgu_bas = ol.adim_sayisi - 4
    # dur-kalk vuruşu: t_kes'ten en az 70 ms önceki son sekizlik
    h = Harita(sure=sure, bpm=bpm, spb=spb, sw=sw, t_giris=t_giris, gv=gv, t_d0=t_d0, olculer=olculer,
               durlar=durlar, kaymalar=[(kz(k_bas), o_) for k_bas, o_ in k_kayma[1:]], t_son=t_son, kap={},
               bolum_bilgi=[], tohum=int(kurgu.get("tohum", TOHUM)))
    for si, s in enumerate(segler):
        if s["bitis"] != "dur":
            continue
        aday = None
        for ol in (x for x in olculer if x.seg == si):
            for adim in range(0, ol.adim_sayisi, 2):
                if h.zaman(ol, adim) <= s["t_kes"] - 0.07:
                    aday = (ol, adim)
        if aday is None:
            ol0 = next(x for x in olculer if x.seg == si)
            aday = (ol0, 0)
        gecti = False
        for ol in (x for x in olculer if x.seg == si):
            if gecti:
                ol.sessiz = True
            if ol is aday[0]:
                ol.dur_adim = aday[1]
                gecti = True
    # kapanış zamanları
    aralik = (float(zg) - float(zd)) if (zd is not None and zg is not None) else 0.42
    t_y = sa - aralik if zd is not None else sa - spb
    yanit = t_y >= t_son + 0.3 and (zg is None or t_y >= float(zg) + 0.2)
    h.kap = dict(zil_ding=None if zd is None else float(zd), zil_dong=None if zg is None else float(zg),
                 son_akor=sa, yanit=t_y if yanit else None, aralik=aralik,
                 zil_siddet=float(kap.get("zil_siddet", 0.8)))
    # rapor için bölüm özeti (sapma: bölümün müzikte başladığı an − kurgudaki an; dur-kalk sonrası devamda None)
    for si, s in enumerate(segler):
        ols = [x for x in olculer if x.seg == si]
        if si == 0:
            sapma = 0.0                            # müzik tam muzik_giris'te başlar; ilk güçlü vuruş giriş dolgusundan sonra
        elif segler[si - 1]["b"] is s["b"]:
            sapma = None
        else:
            sapma = round(kz(s["k0"]) - float(s["b"]["t"]), 4)
            if abs(sapma) > 0.3:
                uyar(f"UYARI: '{s['b']['ad']}' bölümü müzikte {kz(s['k0']):.2f} s'de başlıyor; kurgudaki {float(s['b']['t']):.2f} s'den "
                     f"{sapma:+.2f} s sapıyor (hizalama='{hiz}'; daha sıkı için hizalama='vurus' ya da bpm'i `--bpm-tara` ile seçin)")
        h.bolum_bilgi.append(dict(
            ad=s["b"]["ad"], stil=ols[0].stil_ad if ols else None, t_kurgu=float(s["b"]["t"]),
            t_hizali=round(kz(s["k0"]), 4), sapma=sapma, bitis=s["bitis"],
            t_bitis=round(float(s["t_kes"]) if s["bitis"] == "dur" else (t_son if s["bitis"] == "son" else kz(s["k1"])), 4),
            olculer=[dict(t=round(x.t0, 4), vurus=x.nv, akorlar=[a for _, a in x.akorlar],
                          dolgu=x.dolgu, sessiz=x.sessiz) for x in ols]))
    h.kap["t_kurgu"] = float(t_kap)
    h.kap["sapma"] = round(t_son - float(t_kap), 4)
    h.kap["ilk_akor_zille_birlikte"] = bool(zille)
    h.dur_esli = [bool(s.get("esli")) for s in segler if s["bitis"] == "dur"]
    return h


def bpm_tara(kurgu: dict, alt: float, ust: float, adim: float = 0.5) -> list[dict]:
    """Verilen aralıktaki her tempo için bölüm başlarının kurgu anlarından sapmasını ölçer (kurguya en iyi oturan
    tempoyu seçmek için). → [{bpm, en_buyuk_sapma, ortalama_sapma, tek_olcu, donus_gecikmesi}]"""
    cik = []
    for bpm in np.arange(float(alt), float(ust) + 1e-9, float(adim)):
        h = harita_kur(dict(kurgu, bpm=float(bpm)), uyar=lambda _m: None)
        sap = [abs(b["sapma"]) for b in h.bolum_bilgi if b["sapma"] is not None] + [abs(h.kap["sapma"])]
        donus = [td - float(d["t1"]) for (_, td), d in zip(h.durlar, sorted(kurgu.get("muzik_dur", []) or [], key=lambda d: float(d["t0"])))]
        cik.append(dict(bpm=round(float(bpm), 3), en_buyuk_sapma=round(max(sap), 3), ortalama_sapma=round(float(np.mean(sap)), 3),
                        tek_olcu=int(sum(1 for o_ in h.olculer if o_.nv != 4)),
                        donus_gecikmesi=round(max(donus), 3) if donus else 0.0))
    return cik


# ----------------------------------------------------------------------------- olay üretimi


class _Olaylar:
    def __init__(self, h: Harita):
        self.h = h
        self.davul: list[dict] = []
        self.bas: list[list] = []
        self.gitar: list[dict] = []
        self.piyano: list[dict] = []
        self.kanca: list[dict] = []
        self.cift: list[dict] = []        # kapanışta orkestranın yumuşak zil çiftlemesi
        self.g = {ad: o.rastgele(h.tohum, ad) for ad in ("davul", "bas", "gitar", "piyano", "kanca")}
        self.taban = h.t_giris            # olaylar bundan önceye kayamaz (kesit başı, müzik girişi)

    def insan(self, ad: str, tn: float, sigma: float, kayma: float = 0.0, taban: float | None = None) -> float:
        t = tn + kayma + float(np.clip(self.g[ad].normal(0.0, sigma), -2.5 * sigma, 2.5 * sigma))
        return max(t, self.taban if taban is None else taban)

    def dv(self, tn: float, ses: str, vel: float, taban: float | None = None) -> None:
        kayma = 0.003 if ses in ("trampet", "alkis", "rim") else 0.0
        self.davul.append(dict(tn=tn, t=self.insan("davul", tn, 0.0022, kayma, taban), ses=ses,
                               vel=float(np.clip(vel * self.g["davul"].uniform(0.93, 1.06), 0.05, 1.0))))

    def bs(self, tn: float, midi: int, sure: float, vel: float, olu: bool = False, taban: float | None = None) -> None:
        self.bas.append([self.insan("bas", tn, 0.003, 0.0015, taban), tn, int(midi), float(sure),
                         float(np.clip(vel * self.g["bas"].uniform(0.94, 1.05), 0.1, 1.0)), bool(olu)])

    def gt(self, tn: float, akor: str, tip: str, yon: int, vel: float, sure: float, taban: float | None = None) -> None:
        self.gitar.append(dict(tn=tn, t=self.insan("gitar", tn, 0.0035, 0.0, taban), akor=akor, tip=tip, yon=yon,
                               vel=float(vel), sure=float(sure)))

    def ep(self, tn: float, notalar, sure: float, vel: float, taban: float | None = None) -> None:
        self.piyano.append(dict(tn=tn, t=self.insan("piyano", tn, 0.004, 0.002, taban), notalar=tuple(notalar),
                                sure=float(sure), vel=float(np.clip(vel * self.g["piyano"].uniform(0.93, 1.06), 0.1, 1.0))))

    def kn(self, tn: float, midi: int, vel: float) -> None:
        self.kanca.append(dict(tn=tn, t=self.insan("kanca", tn, 0.003, 0.002), midi=int(midi), vel=float(vel)))


def _olcu_olaylari(h: Harita, ol: Olcu, c: _Olaylar, kanca_sayac: list) -> None:
    if ol.sessiz:
        return
    c.taban = ol.t0 if ol.ilk else h.t_giris
    stil = ol.stil
    N = ol.adim_sayisi
    son_adim = N if ol.dur_adim is None else ol.dur_adim
    a16 = h.spb / 4.0
    # kesitin bittiği an (notalar bunun ötesine taşmaz)
    if ol.dur_adim is not None:
        t_sinir = h.zaman(ol, ol.dur_adim) - 0.012
    else:
        t_sinir = None
    gd = c.g["davul"]

    # ---- davul
    dk = DAVUL[stil["davul"]]
    v = dk[ol.ib % len(dk)]
    hafif = stil["davul"] == "C"
    for s in range(min(N, son_adim)):
        if s >= ol.dolgu_bas:
            break
        s16, alt = s % 16, s % 4
        tn = h.zaman(ol, s)
        if s16 in v["k"]:
            c.dv(tn, "kick", 0.96 if s16 == 0 else 0.8)
        if s16 in v["t"]:
            if hafif:
                c.dv(tn, "rim", 0.8)
            else:
                c.dv(tn, "trampet", 0.9)
                if stil["alkis"]:
                    c.dv(tn, "alkis", 0.6)
        elif s16 in v["h"] and not hafif:
            c.dv(tn, "hayalet", gd.uniform(0.17, 0.27))
        if hafif:
            if alt in (0, 2):
                c.dv(tn, "hat", (0.5 if alt == 0 else 0.36) * stil["hat"])
            elif s16 in (7, 15):
                c.dv(tn, "hat", 0.17 * stil["hat"])
        elif s16 in v["acik"]:
            c.dv(tn, "acik", 0.55)
        else:
            c.dv(tn, "hat", (0.8, 0.30, 0.55, 0.36)[alt] * stil["hat"] * gd.uniform(0.9, 1.08))
    if ol.dolgu and ol.dur_adim is None:
        for ds, ses, vel in DOLGU[ol.dolgu]:
            c.dv(h.zaman(ol, ol.dolgu_bas + ds), ses, vel)
        if ol.dolgu in ("trampet", "tom"):           # dolgunun altında sekizlik hat sürsün
            c.dv(h.zaman(ol, ol.dolgu_bas + 2), "hat", 0.4)
    if ol.ilk and stil["carpma"] > 0 and son_adim > 0:
        c.dv(ol.t0, "crash", stil["carpma"] if ol.i == 0 else 0.3)

    # ---- bas
    bk = BAS[stil["davul"]]
    desen = bk[ol.ib % len(bk)]
    degisim = [s for s, _ in ol.akorlar if s > 0]
    notalar = []
    for tekrar in range(0, N, 16):
        for olay in desen:
            s = olay[0] + tekrar
            if s >= N or s >= son_adim:
                continue
            if any(abs(s - sc) <= 1 for sc in degisim):
                continue
            ak = h.akor(ol, s)
            der = olay[1]
            if der == "yak":
                if ol.sonraki_akor and AKOR[ol.sonraki_akor]["kok"] != AKOR[ak]["kok"] and s >= N - 2:
                    m = bas_yaklasim(bas_nota(ol.sonraki_akor, "R"))
                else:
                    m = bas_nota(ak, "5")
            else:
                m = bas_nota(ak, der)
            notalar.append((s, m, olay[2], olay[3], len(olay) > 4))
    for sc in degisim:
        if sc < son_adim:
            notalar.append((sc, bas_nota(h.akor(ol, sc), "R"), 1.8, 0.92, False))
    for s, m, uz, vel, olu in sorted(notalar):
        tn = h.zaman(ol, s)
        sure_n = uz * a16
        if t_sinir is not None:
            sure_n = min(sure_n, t_sinir - tn)
        if sure_n > 0.03:
            c.bs(tn, m, sure_n, vel, olu)

    # ---- gitar
    if stil["gitar"]:
        gg = c.g["gitar"]
        gdesen = GITAR[stil["gitar"][ol.ib % len(stil["gitar"])]]
        for s in range(min(N, son_adim)):
            ch = gdesen[s % 16]
            if ch == "." or (ch == "x" and gg.random() < 0.08):
                continue
            ak = h.akor(ol, s + 1 if s % 2 else s)
            vel = {"S": 0.95, "s": 0.7, "x": 0.5}[ch] * gg.uniform(0.88, 1.08) * stil["gitar_kazanc"]
            c.gt(h.zaman(ol, s), ak, "S" if ch in "Ss" else "x", 1 if s % 2 == 0 else -1, vel,
                 0.085 if ch == "S" else 0.07)

    # ---- elektrikli piyano
    pk = PIYANO[stil["piyano"]]
    for tekrar in range(0, N, 16):
        for s0, uz, vel in pk[ol.ib % len(pk)]:
            s = s0 + tekrar
            if s >= N or s >= son_adim:
                continue
            ak = h.akor(ol, s + 1 if s % 2 else s)
            tn = h.zaman(ol, s)
            bitis = tn + uz * a16
            for sc in degisim + [N]:                 # sonraki akora taşma (önceden vurulan akor hariç)
                tc = h.zaman(ol, sc)
                if tn < tc - a16 * 1.5 and bitis > tc and h.akor(ol, sc) != ak:
                    bitis = tc - 0.01
            if t_sinir is not None:
                bitis = min(bitis, t_sinir)
            if bitis - tn > 0.04:
                c.ep(tn, AKOR[ak]["ep"], bitis - tn, vel * stil["piyano_kazanc"])

    # ---- çan motifi
    if ol.ib in stil["kanca"] and ol.dur_adim is None:
        adimlar = (0, 3, 6) if degisim else (8, 11, 14)
        adet = 2 if kanca_sayac[0] % 2 == 0 else 3
        kanca_sayac[0] += 1
        for j in range(adet):
            s = adimlar[j]
            if s >= min(N, ol.dolgu_bas):
                continue
            c.kn(h.zaman(ol, s), o.nota_midi(KANCA[h.akor(ol, s)][j]), (0.9, 0.78, 0.6)[j])

    # ---- dur-kalk: ortak kısa vuruş
    if ol.dur_adim is not None:
        tn = h.zaman(ol, ol.dur_adim)
        ak = h.akor(ol, ol.dur_adim)
        c.dv(tn, "kick", 0.95)
        c.dv(tn, "trampet", 0.92)
        c.bs(tn, bas_nota(ak, "R"), 0.6 * a16, 1.0)
        if stil["gitar"]:
            c.gt(tn, ak, "S", 1, 1.0, 0.06)
        c.ep(tn, AKOR[ak]["ep"], 0.6 * a16, 0.82)


def _giris_olaylari(h: Harita, c: _Olaylar) -> None:
    """Müzik girişindeki kısa dolgu: ilk güçlü vuruştan önceki `gv` vuruş."""
    if not h.olculer or h.gv <= 0:
        return
    ol = h.olculer[0]
    n = 4 * h.gv
    kalip = {-8: (("hat", .4),), -7: (("hayalet", .2),), -6: (("hat", .45), ("hayalet", .26)), -5: (("hayalet", .3),),
             -4: (("trampet", .5), ("kick", .7)), -3: (("tom1", .5),), -2: (("tom2", .62),),
             -1: (("trampet", .8), ("kick", .6))}
    for s in range(-n, 0):
        tn = h.zaman(ol, s)
        if s >= -8:
            for ses, vel in kalip[s]:
                c.dv(tn, ses, vel)
        elif s % 2 == 0:
            c.dv(tn, "hat", 0.38 if s % 4 == 0 else 0.26)
    ak = ol.akorlar[0][1]
    kok = bas_nota(ak, "R")
    a16 = h.spb / 4.0
    if n > 4:
        # girişin ilk anı: müziğin tam `muzik_giris`te başladığı duyulsun — orkestranın kısa, ortak vuruşu
        # (tek vuruşluk girişte bunu zaten dolgunun trampet + kick'i yapar)
        tg = h.zaman(ol, -n)
        c.dv(tg, "kick", 0.84)
        c.bs(tg, kok, 1.5 * a16, 0.8)
        c.ep(tg, AKOR[ak]["ep"], 1.2 * a16, 0.66)
        if ol.stil["gitar"]:
            c.gt(tg, ak, "S", 1, 0.8, 0.07)
    if n >= 4:
        c.bs(h.zaman(ol, -4), bas_nota(ak, "5"), 1.6 * a16, 0.66)
        c.bs(h.zaman(ol, -2), bas_yaklasim(kok + 12), 0.9 * a16, 0.72)
        c.bs(h.zaman(ol, -1), bas_yaklasim(kok), 0.8 * a16, 0.78)
    if ol.stil["gitar"]:
        for s, vel in ((-4, .5), (-3, .56), (-2, .64), (-1, .74)):
            if s >= -n:
                c.gt(h.zaman(ol, s), ak, "x", 1 if s % 2 == 0 else -1, vel, 0.07)


def _kapanis_olaylari(h: Harita, c: _Olaylar) -> None:
    """Final kadansı: Fmaj7 (kapı zilinin E ve C'si altında) → G13 (orkestranın E'si) → C6/9 (C)."""
    k = h.kap
    th, sa, ty = h.t_son, k["son_akor"], k["yanit"]
    if sa <= th + 0.2:
        th = max(sa - 0.6, h.t_giris)
    ilk_bitis = ty if ty is not None else sa
    zd = k.get("zil_ding")
    if zd is not None and zd - th < 0.12:
        c.dv(th, "kick", 0.6, taban=th)          # akor zilin "ding"iyle aynı vuruşta: zilin atağı örtülmesin (crash yok)
    else:
        c.dv(th, "kick", 0.8, taban=th)
        c.dv(th, "crash", 0.38, taban=th)
    c.ep(th, (53, 57, 60, 64), ilk_bitis - th - 0.02, 0.62, taban=th)
    c.bs(th, 41, ilk_bitis - th - 0.03, 0.82, taban=th)
    if ty is not None:
        c.dv(ty, "kick", 0.5, taban=ty)
        c.ep(ty, (53, 59, 64, 69, 76), sa - ty - 0.02, 0.66, taban=ty)
        c.bs(ty, 43, sa - ty - 0.03, 0.8, taban=ty)
        c.kanca.append(dict(tn=ty, t=ty, midi=88, vel=0.8))
        c.cift.append(dict(t=ty, midi=76, vel=0.8))
    kuyruk = h.sure - sa
    c.dv(sa, "kick", 0.78, taban=sa)
    c.dv(sa, "crash", 0.5, taban=sa)
    c.ep(sa, (48, 55, 57, 62, 64, 67, 72), kuyruk, 0.7, taban=sa)
    c.bs(sa, 36, kuyruk, 0.86, taban=sa)
    c.kanca.append(dict(tn=sa, t=sa, midi=84, vel=0.9))
    c.kanca.append(dict(tn=sa, t=sa + 0.012, midi=91, vel=0.4))
    c.cift.append(dict(t=sa, midi=72, vel=0.9))


def olaylari_kur(h: Harita) -> _Olaylar:
    c = _Olaylar(h)
    c.taban = h.t_giris
    _giris_olaylari(h, c)
    sayac = [0]
    for ol in h.olculer:
        _olcu_olaylari(h, ol, c, sayac)
    # kesit sonlarında taşan notaları kırp (kapanış kadansından ve dur-kalktan önce)
    sinirlar = sorted([h.t_son] + [tk for tk, _ in h.durlar])
    for n in c.bas:
        for s in sinirlar:
            if n[0] < s - 0.02 and n[0] + n[3] > s - 0.012:
                n[3] = s - 0.012 - n[0]
    for p in c.piyano:
        for s in sinirlar:
            if p["t"] < s - 0.02 and p["t"] + p["sure"] > s - 0.012:
                p["sure"] = s - 0.012 - p["t"]
    c.taban = h.t_giris
    _kapanis_olaylari(h, c)
    # bas tek sesli: bir nota, sonraki başlamadan biter
    c.bas.sort(key=lambda n: n[0])
    for a, b in zip(c.bas, c.bas[1:]):
        if a[0] + a[3] > b[0] - 0.006:
            a[3] = max(b[0] - 0.006 - a[0], 0.02)
    return c


# ----------------------------------------------------------------------------- davul sesleri


def _sus(y: np.ndarray, son: float = 0.02) -> np.ndarray:
    y = o.kenar(y, 0.0, son)
    y.setflags(write=False)
    return y


@functools.lru_cache(maxsize=None)
def _ses(ad: str, varyant: int = 0) -> np.ndarray:
    g = o.rastgele(77, "davul", ad, varyant)
    if ad == "kick":
        n = int(0.30 * SR)
        t = np.arange(n) / SR
        f = 57.0 + 110.0 * np.exp(-t / 0.015) + 26.0 * np.exp(-t / 0.06)
        govde = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.10)
        govde = np.tanh(govde * 1.6) / np.tanh(1.6)
        tik = o.bant(o.beyaz(n, g), 1500.0, 6500.0, 2) * np.exp(-t / 0.004) * 0.3
        # küçük hoparlörler 300 Hz'in altını vermez: vuruşu orada taşıyan kısa "tok" (≈ 480→330 Hz)
        tok = np.sin(2 * np.pi * np.cumsum(340.0 + 180.0 * np.exp(-t / 0.008)) / SR) * np.exp(-t / 0.018) * 0.42
        return _sus((govde + tok + tik) * (1.0 - np.exp(-t / 0.0006)), 0.04)
    if ad in ("trampet", "hayalet"):
        hy = ad == "hayalet"
        n = int((0.2 if hy else 0.3) * SR)
        t = np.arange(n) / SR
        f1 = 186.0 + 70.0 * np.exp(-t / 0.012)
        f2 = 332.0 + 90.0 * np.exp(-t / 0.010)
        govde = (np.sin(2 * np.pi * np.cumsum(f1) / SR) * 0.75 + np.sin(2 * np.pi * np.cumsum(f2) / SR) * 0.4)
        govde *= np.exp(-t / (0.04 if hy else 0.065))
        teller = o.alcak(o.yuksek(o.beyaz(n, g), 1100.0, 2), 6500.0 if hy else 9000.0, 2)
        teller *= np.exp(-t / (0.045 if hy else 0.085)) * (1.0 - np.exp(-t / 0.001))
        catirti = o.yuksek(o.beyaz(n, g), 4000.0, 2) * np.exp(-t / 0.005)
        y = govde * (0.6 if hy else 0.9) + teller * 0.55 + catirti * (0.15 if hy else 0.45)
        return _sus(y / np.max(np.abs(y)), 0.03)
    if ad in ("hat", "hat_yumusak", "acik"):
        n = int((0.7 if ad == "acik" else 0.13) * SR)
        t = np.arange(n) / SR
        met = np.zeros(n)
        for f0 in np.array([205.3, 304.4, 369.6, 522.7, 540.0, 800.0]) * (1.42 + 0.012 * varyant):
            for kk in range(1, 200, 2):
                if kk * f0 > 17000.0:
                    break
                met += np.sin(2 * np.pi * kk * f0 * t + g.uniform(0, 6.28)) / kk
        met = o.yuksek(met, 6800.0, 4)
        gur = o.yuksek(o.beyaz(n, g), 7200.0, 2)
        y = met / (np.sqrt(np.mean(met ** 2)) + 1e-9) * 0.55 + gur / (np.sqrt(np.mean(gur ** 2)) + 1e-9) * 0.6
        tau = {"hat": 0.026, "hat_yumusak": 0.016, "acik": 0.20}[ad]
        y *= np.exp(-t / tau) * (1.0 - np.exp(-t / 0.0004))
        if ad == "hat_yumusak":
            y = o.alcak(y, 11000.0, 2)
        return _sus(y / np.max(np.abs(y)), 0.02)
    if ad == "alkis":
        n = int(0.28 * SR)
        t = np.arange(n) / SR
        zarf = np.zeros(n)
        for d, a in ((0.0, 0.7), (0.011, 0.8), (0.022, 0.9)):
            zarf += a * np.where(t >= d, np.exp(-(t - d) / 0.004), 0.0)
        zarf += np.where(t >= 0.031, np.exp(-(t - 0.031) / 0.07), 0.0)
        y = o.tepe_eq(o.bant(o.beyaz(n, g), 800.0, 3600.0, 2), 1500.0, 4.0, 1.2) * zarf
        return _sus(y / np.max(np.abs(y)), 0.03)
    if ad == "rim":
        n = int(0.12 * SR)
        t = np.arange(n) / SR
        y = (np.sin(2 * np.pi * 510.0 * t) * np.exp(-t / 0.024) * 0.8 + np.sin(2 * np.pi * 1740.0 * t) * np.exp(-t / 0.011) * 0.6
             + np.sin(2 * np.pi * 3180.0 * t) * np.exp(-t / 0.005) * 0.3
             + o.yuksek(o.beyaz(n, g), 2500.0, 2) * np.exp(-t / 0.002) * 0.5)
        return _sus(y / np.max(np.abs(y)), 0.02)
    if ad.startswith("tom"):
        f0 = {"tom1": 196.0, "tom2": 146.8, "tom3": 110.0}[ad]
        n = int(0.42 * SR)
        t = np.arange(n) / SR
        faz = 2 * np.pi * np.cumsum(f0 * (1.0 + 0.40 * np.exp(-t / 0.03))) / SR
        y = np.sin(faz) * np.exp(-t / 0.13)
        y += np.sin(1.59 * faz) * np.exp(-t / 0.055) * 0.42 + np.sin(2.30 * faz) * np.exp(-t / 0.03) * 0.26   # zar kipleri
        y += o.bant(o.beyaz(n, g), 600.0, 4000.0, 2) * np.exp(-t / 0.008) * 0.4                              # baget
        return _sus(y / np.max(np.abs(y)), 0.05)
    if ad == "crash":
        n = int(1.9 * SR)
        t = np.arange(n) / SR
        met = np.zeros(n)
        for f0 in g.uniform(210.0, 930.0, 14):          # çok sayıda kare dalga → sık, madenî doku
            met += np.sign(np.sin(2 * np.pi * f0 * t + g.uniform(0, 6.28)))
        met = o.yuksek(met, 3800.0, 4)
        met /= np.sqrt(np.mean(met ** 2)) + 1e-9
        gur = o.beyaz(n, g)
        y = (o.bant(gur, 3500.0, 8000.0, 2) * np.exp(-t / 0.42) + o.yuksek(gur, 8000.0, 2) * np.exp(-t / 0.24) * 0.8)
        y += met * np.exp(-t / 0.35) * 0.35
        y *= 1.0 - np.exp(-t / 0.002)
        return _sus(y / np.max(np.abs(y)), 0.3)
    raise ValueError(ad)


_DAVUL_PAN = dict(kick=0.0, trampet=-0.04, hayalet=-0.04, hat=0.22, acik=0.22, alkis=0.0, rim=-0.15,
                  tom1=-0.35, tom2=0.0, tom3=0.35, crash=-0.25)
_DAVUL_KAZANC = dict(kick=0.80, trampet=0.80, hayalet=0.60, hat=0.25, acik=0.25, alkis=0.30, rim=0.36,
                     tom1=0.50, tom2=0.55, tom3=0.60, crash=0.20)
_DAVUL_ODA = dict(kick=0.0, trampet=1.0, hayalet=0.8, hat=0.2, acik=0.25, alkis=1.2, rim=0.8,
                  tom1=0.8, tom2=0.8, tom3=0.8, crash=0.3)


def _davul_izi(olaylar: list[dict], n: int) -> np.ndarray:
    kuru = np.zeros((n, 2))
    oda = np.zeros(n)
    hatlar = sorted(e["t"] for e in olaylar if e["ses"] in ("hat", "acik"))
    g = o.rastgele(TOHUM, "davul_varyant")
    for e in sorted(olaylar, key=lambda e: e["t"]):
        ses, vel = e["ses"], e["vel"]
        if ses == "hat":
            x = _ses("hat" if vel >= 0.42 else "hat_yumusak", int(g.integers(0, 4)))
        elif ses in ("trampet", "hayalet"):
            x = _ses(ses, int(g.integers(0, 3)))
        else:
            x = _ses(ses, 0)
        genlik = _DAVUL_KAZANC[ses] * (vel ** (1.0 if ses == "kick" else 1.5))
        if ses == "acik":           # açık hat bir sonraki hat vuruşunda kapanır
            i = np.searchsorted(hatlar, e["t"] + 0.02)
            if i < len(hatlar):
                uz = int((hatlar[i] - e["t"]) * SR)
                if 0 < uz < len(x):
                    x = o.kenar(x[:uz + int(0.012 * SR)], 0.0, 0.012)
        o.ekle(kuru, o.pan(x * genlik, _DAVUL_PAN[ses]), e["t"])
        if _DAVUL_ODA[ses] > 0:
            o.ekle(oda, x, e["t"], genlik * _DAVUL_ODA[ses])
    kuru = np.tanh(kuru * 1.15) / 1.15
    islak = o.yanki(oda, o.yanki_ir(0.26, 5, 0.0, 0.5, 0.9, 250.0, 9000.0), kuyruk=False)
    return kuru + islak * float(o.db2lin(-16.0))


# ----------------------------------------------------------------------------- bas


def _bas_izi(notalar: list, kickler: list[float], n: int) -> np.ndarray:
    osc = np.zeros(n)
    alt = np.zeros(n)
    kes = np.full(n, 300.0)
    for t0, _, midi, sure, vel, olu in notalar:
        i0 = int(round(t0 * SR))
        m = min(int((sure + 0.04) * SR), n - i0)
        if m < 64:
            continue
        tt = np.arange(m) / SR
        f0 = float(o.midi_hz(midi))
        f = f0 * 2.0 ** (-(0.35 if vel > 0.85 else 0.12) * np.exp(-tt / 0.018) / 12.0)
        faz = np.cumsum(f) / SR
        p = faz % 1.0
        dt = f / SR
        testere = 2.0 * p - 1.0
        m1 = p < dt
        x1 = p[m1] / dt[m1]
        testere[m1] -= x1 + x1 - x1 * x1 - 1.0
        m2 = p > 1.0 - dt
        x2 = (p[m2] - 1.0) / dt[m2]
        testere[m2] -= x2 * x2 + x2 + x2 + 1.0
        zarf = 0.72 + 0.28 * np.exp(-tt / 0.16)
        zarf *= np.exp(-np.maximum(tt - 0.35, 0.0) / 2.4)       # uzun notalar (son akor) telli çalgı gibi yavaşça söner
        a = int(0.004 * SR)
        zarf[:a] *= o.kosinus_gecis(a, True)
        b = min(int(0.04 * SR), m)
        zarf[m - b:] *= o.kosinus_gecis(b, False)
        if olu:
            zarf *= np.exp(-tt / 0.022)
            fk = 200.0 + 500.0 * np.exp(-tt / 0.03)
        else:
            fk = (380.0 + 260.0 * vel) + (400.0 + 1800.0 * vel ** 2) * np.exp(-tt / 0.075)
        g = vel ** 1.3
        osc[i0:i0 + m] += testere * zarf * g
        alt[i0:i0 + m] -= np.sin(2 * np.pi * faz) * zarf * g * (0.0 if olu else 1.0)   # testerenin temeliyle aynı fazda
        kes[i0:i0 + m] = np.maximum(fk, 160.0)
    k1 = float(np.exp(-1.0 / (0.0015 * SR)))            # kesim sıçramaları tıkırtı yapmasın
    kes = np.exp(o.signal.lfilter([1.0 - k1], [1.0, -k1], np.log(kes), zi=[np.log(kes[0]) * k1])[0])
    y = o.tarama_suzgec(osc, kes, "lp", 1.25, 160.0, 3400.0) * 0.62 + alt * 0.15
    y = np.tanh(y * 1.3) / 1.3
    # kick'e yer aç: her kick'te kısa, hafif bir çekilme
    egri = np.ones(n)
    uz = int(0.16 * SR)
    cuk = 1.0 - 0.3 * np.exp(-np.arange(uz) / (0.05 * SR)) * (1.0 - np.exp(-np.arange(uz) / (0.002 * SR)))
    for tk in kickler:
        i0 = int(tk * SR)
        if 0 <= i0 < n:
            mm = min(uz, n - i0)
            egri[i0:i0 + mm] = np.minimum(egri[i0:i0 + mm], cuk[:mm])
    return o.yuksek(y * egri, 30.0, 2)


# ----------------------------------------------------------------------------- gitar


@functools.lru_cache(maxsize=None)
def _gitar_tel(midi: int, tip: str, varyant: int) -> np.ndarray:
    f = float(o.midi_hz(midi))
    if tip == "S":
        y = o.tel(f, 0.34, t60=1.2, parlaklik=0.72, vurus=0.7, konum=0.16, tohum=100 + varyant)
    else:
        y = o.tel(f, 0.12, t60=0.04, parlaklik=0.9, vurus=0.85, konum=0.14, tohum=200 + varyant)
    y.setflags(write=False)
    return y


@functools.lru_cache(maxsize=None)
def _gitar_tirmalama(varyant: int) -> np.ndarray:
    g = o.rastgele(55, "tirmalama", varyant)
    n = int(0.07 * SR)
    t = np.arange(n) / SR
    y = o.bant(o.beyaz(n, g), 700.0, 4200.0, 2) * np.exp(-t / 0.012) * (1.0 - np.exp(-t / 0.0008))
    y.setflags(write=False)
    return y


def _gitar_izi(vuruslar: list[dict], h: Harita, n: int) -> np.ndarray:
    iz = np.zeros(n)
    g = o.rastgele(TOHUM, "gitar_tel")
    for e in vuruslar:
        dz = AKOR[e["akor"]]["gt"]
        teller = dz if e["yon"] > 0 else tuple(reversed(dz))[:3]
        if e["tip"] == "x":
            teller = teller[:3]
        for j, midi in enumerate(teller):
            y = _gitar_tel(int(midi), e["tip"], int(g.integers(0, 3)))
            uz = min(len(y), int((e["sure"] + 0.05) * SR))
            tt = np.arange(uz) / SR
            zarf = np.where(tt < e["sure"], 1.0, np.exp(-(tt - e["sure"]) / 0.011))
            o.ekle(iz, y[:uz] * zarf, e["t"] + j * 0.0042 * g.uniform(0.7, 1.3),
                   e["vel"] * (1.0 - 0.07 * j) * g.uniform(0.88, 1.08))
        if e["tip"] == "x":
            o.ekle(iz, _gitar_tirmalama(int(g.integers(0, 4))), e["t"], e["vel"] * 0.55)
    x = o.yuksek(iz, 190.0, 2)
    t = np.arange(n) / SR
    fc = 760.0 * 2.0 ** (0.55 * np.sin(2 * np.pi * (t - h.t_d0) / (8.0 * h.spb) + 0.6))
    wah = o.tarama_suzgec(x, fc, "bp", 2.2, 380.0, 1700.0)
    y = 0.45 * x + 1.25 * wah
    y = np.tanh(y * 1.4) / 1.4
    return o.alcak(y, 4800.0, 2)


# ----------------------------------------------------------------------------- elektrikli piyano (FM)


def _ep_nota(midi: int, sure: float, vel: float) -> np.ndarray:
    f = float(o.midi_hz(midi))
    m = int((sure + 0.3) * SR)
    t = np.arange(m) / SR
    olcek = (261.63 / f) ** 0.35
    ft = 2 * np.pi * f * t
    ind1 = (0.25 + 1.5 * vel ** 2) * (0.25 + 0.75 * np.exp(-t / (0.30 * olcek)))
    govde = np.sin(ft + ind1 * np.sin(ft))
    ind2 = (0.3 + 0.9 * vel) * np.exp(-t / 0.045)
    cubuk = np.sin(ft + ind2 * np.sin(14.0 * ft)) * np.exp(-t / 0.25)
    zarf = (1.0 - np.exp(-t / 0.002)) * (0.45 * np.exp(-t / (0.35 * olcek)) + 0.55 * np.exp(-t / (1.9 * olcek)))
    zarf = zarf * np.where(t < sure, 1.0, np.exp(-(t - sure) / 0.07))
    return zarf * (govde * 0.85 + cubuk * 0.22) * vel ** 1.2


def _piyano_izi(akorlar: list[dict], n: int) -> np.ndarray:
    iz = np.zeros(n)
    for e in akorlar:
        k = len(e["notalar"])
        for j, midi in enumerate(e["notalar"]):
            o.ekle(iz, _ep_nota(int(midi), e["sure"], e["vel"] * (0.92 if 0 < j < k - 1 else 1.0)),
                   e["t"] + 0.0025 * j, 1.0 / np.sqrt(max(k, 1)) * 1.9)
    iz = o.yuksek(np.tanh(iz * 0.9) / 0.9, 150.0, 2)
    iz = o.tepe_eq(iz, 260.0, -3.0, 0.8)
    t = np.arange(n) / SR
    lfo = 0.22 * np.sin(2 * np.pi * 4.8 * t)
    return np.stack([iz * (1.0 + lfo), iz * (1.0 - lfo)], axis=1)


# ----------------------------------------------------------------------------- çan (glokenşpil benzeri)


def _glok(midi: int, vel: float) -> np.ndarray:
    f = float(o.midi_hz(midi))
    n = int(1.1 * SR)
    t = np.arange(n) / SR
    olcek = (1046.5 / f) ** 0.5
    y = np.sin(2 * np.pi * f * t) * np.exp(-t / (0.30 * olcek))
    if 2.756 * f < 20000:
        y += 0.22 * vel * np.sin(2 * np.pi * 2.756 * f * t) * np.exp(-t / (0.10 * olcek))
    if 5.404 * f < 20000:
        y += 0.07 * vel * np.sin(2 * np.pi * 5.404 * f * t) * np.exp(-t / (0.035 * olcek))
    y *= 1.0 - np.exp(-t / 0.0008)
    return o.kenar(y * vel, 0.0, 0.1)


def _kanca_izi(notalar: list[dict], n: int) -> np.ndarray:
    iz = np.zeros(n)
    for e in notalar:
        o.ekle(iz, _glok(e["midi"], e["vel"]), e["t"])
    return iz


# ----------------------------------------------------------------------------- birleştirme


@dataclass
class Sonuc:
    muzik: np.ndarray                 # (n, 2) müzik (kapanıştaki kapı zili hariç)
    zil: np.ndarray                   # (n, 2) kapanıştaki kapı zili — efekt yoluna eklenir
    harita: Harita
    olaylar: _Olaylar
    katmanlar: dict


def mono_alt(x: np.ndarray, fc: float = 150.0) -> np.ndarray:
    """fc'nin altını mono yapar (yan sinyalin pesleri sıfır fazlı süzgeçle atılır)."""
    orta = x.mean(axis=1)
    yan = (x[:, 0] - x[:, 1]) / 2.0
    yan = yan - o.alcak(yan, fc, 4, sifir_faz=True)
    return np.stack([orta + yan, orta - yan], axis=1)


def kapi(h: Harita, n: int, son_inis: bool = True) -> np.ndarray:
    """Müzik yolunun açık olduğu anlar: girişten önce ve dur-kalk pencerelerinde tam sessizlik.
    son_inis=False: sondaki yavaş iniş yerine yalnız kısa bir kapanış (süzgeç çınlamasını kesmek için)."""
    t = np.arange(n) / SR
    g = np.ones(n)
    g[t < h.t_giris] = 0.0
    for t_kes, t_don in h.durlar:
        in_ = (t >= t_kes) & (t < t_kes + 0.07)
        g[in_] = 0.5 + 0.5 * np.cos(np.pi * (t[in_] - t_kes) / 0.07)
        g[(t >= t_kes + 0.07) & (t < t_don - 0.003)] = 0.0
        ac = (t >= t_don - 0.003) & (t < t_don)
        g[ac] = (t[ac] - (t_don - 0.003)) / 0.003
    # kapanış: son akor doğal sönerken yumuşak bitiş (son ~1 s); son 150 ms mutlak sessizlik
    t1 = h.sure - 0.15
    t0 = max(h.kap["son_akor"] + 0.5, h.sure - 1.1) if son_inis else t1 - 0.03
    if t1 > t0:
        son = (t >= t0) & (t < t1)
        g[son] *= 0.5 + 0.5 * np.cos(np.pi * (t[son] - t0) / (t1 - t0))
    g[t >= t1] = 0.0
    return g


def uret(kurgu: dict, uyar=print) -> Sonuc:
    h = harita_kur(kurgu, uyar)
    c = olaylari_kur(h)
    n = int(round(h.sure * SR))
    plaka = o.yanki_ir(1.3, 7, 0.015, 0.6, 0.2, 300.0, 9000.0)
    oda = o.yanki_ir(0.3, 9, 0.0, 0.5, 0.8, 250.0, 8000.0)

    davul = _davul_izi(c.davul, n) * KAZANC["davul"]
    kickler = [e["t"] for e in c.davul if e["ses"] == "kick"]
    bas = o.stereo(_bas_izi(c.bas, kickler, n)) * KAZANC["bas"]
    gt = _gitar_izi(c.gitar, h, n)
    gitar = (o.pan(gt, 0.38) + o.yanki(gt, oda, kuyruk=False) * float(o.db2lin(-17.0))) * KAZANC["gitar"]
    ep = _piyano_izi(c.piyano, n)
    piyano = (ep + o.yanki(ep, plaka, kuyruk=False) * float(o.db2lin(-15.0))) * KAZANC["piyano"]
    kn = _kanca_izi(c.kanca, n)
    kanca = (o.pan(kn, -0.3) + o.yanki(kn, plaka, kuyruk=False) * float(o.db2lin(-9.0))) * KAZANC["kanca"]
    # kapanış: orkestranın yumuşak zil çiftlemesi (kapı ziliyle aynı tını)
    cift = np.zeros(n)
    for e in c.cift:
        o.ekle(cift, efektler.zil_notasi(float(o.midi_hz(e["midi"])), 2.4, tokmak=0.5, tohum=3), e["t"], e["vel"])
    cift_st = (o.stereo(cift) + o.yanki(cift, plaka, kuyruk=False) * float(o.db2lin(-12.0))) * KAZANC["zil_cift"]

    g = kapi(h, n)[:, None]
    katmanlar = dict(davul=davul * g, bas=bas * g, gitar=gitar * g, piyano=piyano * g, kanca=(kanca + cift_st) * g)
    muzik = sum(katmanlar.values())
    muzik = mono_alt(o.yuksek(muzik, 28.0, 2))
    muzik *= kapi(h, n, son_inis=False)[:, None]  # süzgeç çınlaması da kapının dışında kalmasın (son iniş bir kez uygulanır)

    # kapanıştaki kapı zili: açılıştakiyle aynı üreteç, aynı tını
    zil = np.zeros((n, 2))
    if h.kap["zil_ding"] is not None:
        z = efektler.uret("kapi_zili", siddet=h.kap["zil_siddet"], aralik=h.kap["aralik"])
        o.ekle(zil, z, h.kap["zil_ding"])
        son = np.arange(n) / SR
        zil *= np.clip((h.sure - 0.15 - son) / 0.6, 0.0, 1.0)[:, None]
    return Sonuc(muzik=muzik, zil=zil, harita=h, olaylar=c, katmanlar=katmanlar)


def harita_ozeti(h: Harita) -> dict:
    return dict(bpm=h.bpm, vurus_suresi=round(h.spb, 5), salinim=h.sw, muzik_giris=h.t_giris,
                giris_vurus=h.gv, ilk_guclu_vurus=round(h.t_d0, 4), bolumler=h.bolum_bilgi,
                dur_kalk=[dict(t_kes=round(a, 4), t_donus=round(b, 4),
                               izgara_kaymasi_s=round(next((o_ - ([0.0] + [x[1] for x in h.kaymalar])[i]
                                                            for i, (tb, o_) in enumerate(h.kaymalar) if abs(tb - b) < 1e-6), 0.0), 4),
                               donus_dogru_akorla=bool(h.dur_esli[j]) if j < len(h.dur_esli) else False)
                          for j, (a, b) in enumerate(h.durlar)],
                kapanis=dict(ilk_akor=round(h.t_son, 4),
                             **{k: (v if (v is None or isinstance(v, bool)) else round(float(v), 4)) for k, v in h.kap.items()}))


def main(argv=None) -> int:
    import argparse
    import os
    import time
    ap = argparse.ArgumentParser(description="Rango reklamı müziği (tamamı sentez).")
    ap.add_argument("--kurgu", required=True)
    ap.add_argument("--cikti", help="yazılacak WAV (kapanış kapı zili dahil)")
    ap.add_argument("--katmanlar", help="çalgı katmanlarını ayrı WAV'lar olarak bu klasöre yaz")
    ap.add_argument("--bpm-tara", nargs=2, type=float, metavar=("ALT", "UST"),
                    help="ses üretmeden: bu aralıktaki tempolarda bölüm başlarının kurgudan sapmasını listele")
    a = ap.parse_args(argv)
    with open(a.kurgu, encoding="utf-8") as f:
        kurgu = json.load(f)
    if a.bpm_tara:
        satirlar = bpm_tara(kurgu, a.bpm_tara[0], a.bpm_tara[1])
        print(f"{'bpm':>6s} {'en büyük sapma':>15s} {'ortalama':>9s} {'4/4 olmayan ölçü':>17s} {'dur-kalk dönüş gecikmesi':>25s}")
        for r in sorted(satirlar, key=lambda r: (r["en_buyuk_sapma"], r["tek_olcu"])):
            print(f"{r['bpm']:6.1f} {r['en_buyuk_sapma']:13.3f} s {r['ortalama_sapma']:7.3f} s {r['tek_olcu']:17d} {r['donus_gecikmesi']:23.3f} s")
        return 0
    if not a.cikti:
        ap.error("--cikti gerekli (ya da --bpm-tara)")
    t0 = time.time()
    s = uret(kurgu)
    o.wav_yaz(a.cikti, s.muzik + s.zil)
    if a.katmanlar:
        os.makedirs(a.katmanlar, exist_ok=True)
        for ad, x in s.katmanlar.items():
            o.wav_yaz(os.path.join(a.katmanlar, f"{ad}.wav"), x)
    print(json.dumps(harita_ozeti(s.harita), ensure_ascii=False, indent=1))
    print(f"yazıldı: {a.cikti}  ({time.time() - t0:.1f} s'de üretildi, {o.lufs(s.muzik):.1f} LUFS)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
