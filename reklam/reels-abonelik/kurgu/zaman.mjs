// Zaman çizelgesi üreticisi. Seslendirme kliplerinin gerçek sürelerinden (ses/cikti/vo/vo.json) filmin
// bütün zamanlamasını türetir: kesme noktaları, kelimeye bağlı işaretler, altyazılar, ses efektleri ve müzik
// bölümleri. Çıktılar: kurgu/kurgu.json (sahne bunu okur), kurgu/miks.json (ses/muzik/miks.py bunu okur),
// cikti/rango-reels.srt. Seslendirme yeniden üretilirse bu betik tekrar çalıştırılır; film kendini yeniden zamanlar.
//
//   node kurgu/zaman.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SURE = 50.0, FPS = 60;
const kareye = (t) => Math.round(t * FPS) / FPS;

// —— Metinler (değiştirilemez) ve altyazı bölümleri. '|' satır sonu; her öğe bir altyazı kartı. ——
const REPLIK = {
  egitmen_01: { metin: 'İlk dersiniz mi?', kart: ['İlk dersiniz mi?'], yedek: 1.0 },
  fatura_01: { metin: 'Aylık abonelik ücretinizim. Ben hiç ders kaçırmam.', kart: ['Aylık abonelik ücretinizim.', 'Ben hiç ders kaçırmam.'], yedek: 3.2 },
  anlatici_01: { metin: 'Bazı randevu programlarında takvimin bomboşken bile aylık ücret ödersin. Rango’da işletme hesabın ücretsiz.',
    kart: ['Bazı randevu programlarında|takvimin bomboşken bile', 'aylık ücret ödersin.', 'Rango’da işletme hesabın ücretsiz.'], yedek: 5.5 },
  anlatici_02: { metin: 'Yakınında pilates dersi, gitar dersi ya da tırnak bakımı arayan biri, seni henüz tanımasa bile Rango’da bulup randevu alabilir.',
    kart: ['Yakınında pilates dersi,|gitar dersi', 'ya da tırnak bakımı|arayan biri,', 'seni henüz tanımasa bile', 'Rango’da bulup randevu alabilir.'], yedek: 6.9 },
  anlatici_03: { metin: 'Kendi randevuların da Rango’dan gelenler de aynı takvimde. Ekibini yönet, gelir giderini takip et, müşterilerine bildirim gönder. Hepsi işletme panelinde, aylık abonelik yok.',
    kart: ['Kendi randevuların da|Rango’dan gelenler de', 'aynı takvimde.', 'Ekibini yönet,', 'gelir giderini takip et,', 'müşterilerine bildirim gönder.', 'Hepsi işletme panelinde,', 'aylık abonelik yok.'], yedek: 9.3 },
  anlatici_04: { metin: 'Anlaştığımız işletmelerle reklam çekiyor, ücretsiz reklam desteği sunuyoruz. Sahte randevu riskini azaltmak için de önlem alıyoruz.',
    kart: ['Anlaştığımız işletmelerle|reklam çekiyor,', 'ücretsiz reklam desteği sunuyoruz.', 'Sahte randevu riskini|azaltmak için de', 'önlem alıyoruz.'], yedek: 7.0 },
  anlatici_05: { metin: 'Kendi eklediğin randevular komisyonsuz. Yalnızca sana kazandırdığımız müşteri Rango’dan randevu alıp ödeme yaptığında, müşteriden yüzde on hizmet bedeli alıyoruz.',
    kart: ['Kendi eklediğin|randevular komisyonsuz.', 'Yalnızca sana|kazandırdığımız müşteri', 'Rango’dan randevu alıp|ödeme yaptığında,', 'müşteriden yüzde on|hizmet bedeli alıyoruz.'], yedek: 9.7 },
  anlatici_06: { metin: 'Size randevu yoksa bize de kazanç yok. İşletmeni Rango’ya ücretsiz ekle.',
    kart: ['Size randevu yoksa', 'bize de kazanç yok.', 'İşletmeni Rango’ya|ücretsiz ekle.'], yedek: 4.1 },
};
const SIRA = Object.keys(REPLIK);

const sade = (s) => s.toLocaleLowerCase('tr').replace(/[^a-zçğıöşü0-9 ]/g, '').trim();
const kelimeler = (s) => s.replace(/\|/g, ' ').split(/\s+/).filter(Boolean);

// —— Seslendirme verisi ——
const voYol = path.join(KOK, 'ses/cikti/vo/vo.json');
let voVeri = null;
if (fs.existsSync(voYol)) { try { voVeri = JSON.parse(fs.readFileSync(voYol, 'utf8')); } catch (e) { console.warn('vo.json okunamadı:', e.message); } }
const voKlip = (id) => { if (!voVeri) return null; const l = voVeri.klipler || voVeri.clips || voVeri.replikler || voVeri; return Array.isArray(l) ? l.find((k) => k.id === id) : l[id]; };

/** Klibin süresi ve kelime zamanları (klip başına göre). Gerçek veri yoksa harf sayısına oranlı tahmin. */
function klip(id) {
  const r = REPLIK[id], k = voKlip(id), ks = kelimeler(r.metin);
  const sure = k ? (k.sure ?? k.duration ?? k.dur) : r.yedek;
  let zaman = null;
  const kw = k && (k.kelimeler || k.words);
  if (kw && kw.length) {
    // model çıktısındaki kelimeleri metindeki kelimelerle sırayla eşle
    const hedef = ks.map(sade); let j = 0; zaman = [];
    for (let i = 0; i < hedef.length; i++) {
      let bulundu = -1;
      for (let q = j; q < Math.min(kw.length, j + 4); q++) { const w = sade(kw[q].w ?? kw[q].word ?? kw[q].kelime ?? ''); if (w === hedef[i] || w.startsWith(hedef[i].slice(0, 4)) || hedef[i].startsWith(w.slice(0, 4))) { bulundu = q; break; } }
      if (bulundu >= 0) { zaman.push([kw[bulundu].t0 ?? kw[bulundu].start, kw[bulundu].t1 ?? kw[bulundu].end]); j = bulundu + 1; } else zaman.push(null);
    }
    if (zaman.filter(Boolean).length < hedef.length * 0.6) zaman = null;
  }
  if (!zaman) zaman = ks.map(() => null);
  // boşlukları harf sayısına oranlı doldur
  const agirlik = ks.map((w) => sade(w).length + 1.5 + (/[.,?!]$/.test(w) ? 3 : 0));
  const dolu = zaman.map((z) => !!z);
  let i = 0;
  while (i < ks.length) {
    if (dolu[i]) { i++; continue; }
    let a = i; while (i < ks.length && !dolu[i]) i++;
    const t0 = a > 0 ? zaman[a - 1][1] : 0.04, t1 = i < ks.length ? zaman[i][0] : sure - 0.06;
    const top = agirlik.slice(a, i).reduce((x, y) => x + y, 0); let c = t0;
    for (let q = a; q < i; q++) { const d = (t1 - t0) * agirlik[q] / top; zaman[q] = [c, c + d * (/[.,?!]$/.test(ks[q]) ? 0.72 : 0.94)]; c += d; }
  }
  return { id, sure, kelime: ks.map((w, q) => ({ w, t0: zaman[q][0], t1: zaman[q][1] })), gercek: !!k };
}
const K = Object.fromEntries(SIRA.map((id) => [id, klip(id)]));

// —— Yerleşim ——
// Açılış: zil, eğitmen, fatura, yarım saniye sessizlik, mat açılır (müzik girer).
const T = {};
T.zil1 = 0.04; T.zil2 = 0.36;
T.egitmen_01 = 0.50;
T.fatura_01 = kareye(T.egitmen_01 + K.egitmen_01.sure + 0.10);
const faturaBitis = T.fatura_01 + K.fatura_01.sure;
T.matAc = kareye(faturaBitis + 0.5);
// Anlatıcı: son klip 49,6'da biter; kalan boşluk kliplerin arasına eşit dağıtılır.
const SON = 49.6, anl = SIRA.filter((x) => x.startsWith('anlatici'));
const toplam = anl.reduce((s, id) => s + K[id].sure, 0);
const ilk = T.matAc + 0.22;
let ara = (SON - ilk - toplam) / (anl.length - 1);
if (ara < 0.1) console.warn(`UYARI: seslendirme sığmıyor, klip arası ${ara.toFixed(3)} sn (anlatıcı toplamı ${toplam.toFixed(2)} sn).`);
ara = Math.max(ara, 0.05);
let c = ilk;
for (const id of anl) { T[id] = kareye(c); c += K[id].sure + Math.min(ara, 0.45); }
// fazla boşluk kaldıysa son klibi sona yasla (kapanış kartı sabit kalırken söylenir)
const bitis = (id) => T[id] + K[id].sure;
if (bitis('anlatici_06') < SON - 0.01) { const kay = SON - bitis('anlatici_06'); const pay = kay / anl.length; anl.forEach((id, i) => { T[id] = kareye(T[id] + pay * (i + 1)); }); }

/** Kelimenin film zamanındaki başlangıcı. n: aynı kelimenin kaçıncı geçişi (0'dan). */
function soz(id, kelime, n = 0, uc = 't0') {
  const h = sade(kelime); let say = 0;
  for (const k of K[id].kelime) if (sade(k.w) === h || sade(k.w).startsWith(h)) { if (say === n) return T[id] + k[uc]; say++; }
  throw new Error(`kelime bulunamadı: ${id} / ${kelime}`);
}
const sozSon = (id, kelime, n = 0) => soz(id, kelime, n, 't1');

// —— İşaretler (sahnelerin kullandığı adlandırılmış anlar) ——
const an = {
  zil1: T.zil1, zil2: T.zil2,
  egitmen: T.egitmen_01, egitmenSon: bitis('egitmen_01'),
  fatura: T.fatura_01, faturaBen: soz('fatura_01', 'Ben'), faturaHic: soz('fatura_01', 'hiç'), faturaSon: faturaBitis,
  matAc: T.matAc,
  // 2. bölüm
  a1: T.anlatici_01, a1Takvim: soz('anlatici_01', 'takvimin'), a1Aylik: soz('anlatici_01', 'aylık'), a1Rango: soz('anlatici_01', 'Rango’da'), a1Ucretsiz: soz('anlatici_01', 'ücretsiz'), a1Son: bitis('anlatici_01'),
  // 3. bölüm
  a2: T.anlatici_02, a2Pilates: soz('anlatici_02', 'pilates'), a2Gitar: soz('anlatici_02', 'gitar'), a2Tirnak: soz('anlatici_02', 'tırnak'), a2Arayan: soz('anlatici_02', 'arayan'),
  a2Seni: soz('anlatici_02', 'seni'), a2Rango: soz('anlatici_02', 'Rango’da'), a2Randevu: soz('anlatici_02', 'randevu'), a2Son: bitis('anlatici_02'),
  // 4. bölüm
  a3: T.anlatici_03, a3Rangodan: soz('anlatici_03', 'Rango’dan'), a3Ayni: soz('anlatici_03', 'aynı'), a3Ekip: soz('anlatici_03', 'Ekibini'), a3Gelir: soz('anlatici_03', 'gelir'),
  a3Musteri: soz('anlatici_03', 'müşterilerine'), a3Bildirim: soz('anlatici_03', 'bildirim'), a3Gonder: sozSon('anlatici_03', 'gönder'), a3Hepsi: soz('anlatici_03', 'Hepsi'), a3Aylik: soz('anlatici_03', 'aylık'), a3Yok: soz('anlatici_03', 'yok'), a3Son: bitis('anlatici_03'),
  // 5. bölüm
  a4: T.anlatici_04, a4Reklam: soz('anlatici_04', 'reklam'), a4Ucretsiz: soz('anlatici_04', 'ücretsiz'), a4Sunuyoruz: sozSon('anlatici_04', 'sunuyoruz'), a4Sahte: soz('anlatici_04', 'Sahte'), a4Onlem: soz('anlatici_04', 'önlem'), a4Son: bitis('anlatici_04'),
  // 6. bölüm
  a5: T.anlatici_05, a5Komisyonsuz: soz('anlatici_05', 'komisyonsuz'), a5KomisyonsuzSon: sozSon('anlatici_05', 'komisyonsuz'), a5Yalnizca: soz('anlatici_05', 'Yalnızca'), a5Musteri: soz('anlatici_05', 'müşteri'),
  a5Rangodan: soz('anlatici_05', 'Rango’dan'), a5Odeme: soz('anlatici_05', 'ödeme'), a5Musteriden: soz('anlatici_05', 'müşteriden'), a5Yuzde: soz('anlatici_05', 'yüzde'), a5Son: bitis('anlatici_05'),
  // 7. bölüm
  a6: T.anlatici_06, a6Bize: soz('anlatici_06', 'bize'), a6Kazanc: soz('anlatici_06', 'kazanç'), a6Isletmeni: soz('anlatici_06', 'İşletmeni'), a6Son: bitis('anlatici_06'),
};

// —— Kesme noktaları ——
const kes = {};
kes.acilis = [0, kareye(an.matAc + 0.52)];              // mat kameranın altından geçince kesilir
kes.mat = [kes.acilis[1], kareye(T.anlatici_02 - 0.16)];
kes.kesif = [kes.mat[1], kareye(T.anlatici_03 - 0.16)];
kes.panel = [kes.kesif[1], kareye(T.anlatici_04 - 0.16)];
kes.reklam = [kes.panel[1], kareye(T.anlatici_05 - 0.16)];
kes.bolme = [kes.reklam[1], kareye(T.anlatici_06 - 0.14)];
kes.kapanis = [kes.bolme[1], SURE];
// 5. bölüm: çekim (yanlış akor → doğru akor → gülüş) → telefondaki reklam → rezervasyon ekranı
an.rkTelefon = kareye(an.a4Ucretsiz + 0.12);
an.rkGul = an.rkTelefon - 0.58; an.rkDogru = an.rkGul - 0.25; an.rkYanlis = Math.min(kes.reklam[0] + 0.7, an.rkDogru - 0.9);
an.rkRezerv = kareye(an.a4Sahte - 0.12);
// kapanış kartı: en geç 47,85'te tam oturur, sonra tek kare bile değişmez
an.kartGir = kareye(Math.min(an.a6Isletmeni - 0.25, 47.2));
an.kartSabit = kareye(Math.min(an.kartGir + 0.62, 47.85));

// —— Altyazılar ——
const altyazi = [], srt = [];
for (const id of SIRA) {
  const r = REPLIK[id], kl = K[id]; let ki = 0;
  r.kart.forEach((kart, n) => {
    const adet = kelimeler(kart).length, ilkK = kl.kelime[ki], sonK = kl.kelime[ki + adet - 1]; ki += adet;
    altyazi.push({ id, t0: T[id] + ilkK.t0 - 0.06, t1: T[id] + sonK.t1 + 0.16, satirlar: kart.split('|') });
  });
}
altyazi.sort((a, b) => a.t0 - b.t0);
for (let i = 0; i < altyazi.length; i++) {
  const a = altyazi[i], b = altyazi[i + 1];
  a.t0 = Math.max(0, a.t0);
  if (b && a.t1 > b.t0 - 0.02) a.t1 = b.t0 - 0.02;          // kartlar üst üste binmez
  if (b && b.t0 - a.t1 < 0.28 && b.id === a.id) a.t1 = b.t0 - 0.02; // aynı cümlede boşluk bırakma
  a.t0 = kareye(a.t0); a.t1 = kareye(a.t1);
}
// Görüntüdeki altyazı kesmeyi aşmaz: bir kesmenin hemen ardında biten kart, kesmeden bir kare önce biter.
const kesmeler = Object.values(kes).map((k) => k[1]).filter((c) => c < SURE);
for (const a of altyazi) for (const c of kesmeler) if (a.t0 < c - 0.5 && a.t1 > c - 0.02 && a.t1 < c + 0.3) a.t1 = kareye(c - 1 / FPS);
// Kapanış kartı sabit kalmalı: kart oturduktan sonra görüntüye altyazı basılmaz (SRT'de durur). Kart gelirken
// süren son söz (“bize de kazanç yok.”), adres satırı belirmeden hemen önce çekilir.
const gorunen = altyazi.filter((a) => a.t0 < an.kartGir - 0.05).map((a) => ({ ...a, t1: Math.min(a.t1, an.kartGir + 0.44) }));
const sa = (t) => { const ms = Math.round(t * 1000); const p = (n, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
altyazi.forEach((a, i) => srt.push(`${i + 1}\n${sa(a.t0)} --> ${sa(a.t1)}\n${a.satirlar.join('\n')}\n`));

// —— Ses: efektler ve müzik ——
const BPM = 100, vurus = 60 / BPM;
const sfx = [
  { ad: 'ambiyans_studyo', t: 0, sure: an.matAc + 0.5, siddet: 0.5 },
  { ad: 'kapi_zili', t: T.zil1, siddet: 0.9 },
  // faturanın küçük, hızlı adımları (p1: yürüyüş 0–0,92 sn, yavaşlayarak)
  { ad: 'adim', t: 0.15, siddet: 0.3, tohum: 1 }, { ad: 'adim', t: 0.27, siddet: 0.3, tohum: 2 }, { ad: 'adim', t: 0.40, siddet: 0.28, tohum: 3 }, { ad: 'adim', t: 0.59, siddet: 0.26, tohum: 4 },
  { ad: 'kagit', t: 0.10, sure: 0.55, siddet: 0.4, tohum: 1 },
  { ad: 'kagit', t: an.fatura - 0.46, sure: 0.4, siddet: 0.45, tohum: 2 },          // matı indirirken
  { ad: 'mat_indir', t: an.fatura - 0.13, siddet: 0.65 },                            // mat yere değer
  { ad: 'kagit', t: an.faturaSon + 0.12, sure: 0.22, siddet: 0.22, tohum: 3 },       // sessizlikte küçük bir hışırtı
  { ad: 'mat_acil', t: an.matAc - 0.02, sure: 1.75, siddet: 0.95, pan: 0 },
];
const ekle = (ad, t, o = {}) => sfx.push({ ad, t: +t.toFixed(3), ...o });

const kurgu = {
  sure: SURE, fps: FPS, bpm: BPM,
  vo: Object.fromEntries(SIRA.map((id) => [id, { t: T[id], sure: K[id].sure, gercek: K[id].gercek, kelime: K[id].kelime.map((k) => ({ w: k.w, t0: +(T[id] + k.t0).toFixed(3), t1: +(T[id] + k.t1).toFixed(3) })) }])),
  an: Object.fromEntries(Object.entries(an).map(([k, v]) => [k, +v.toFixed(4)])),
  kes, altyazi: gorunen,
};

// Efekt anları sahne dosyalarındaki eylem anlarıyla aynı formüllerden gelir (p2…p7'deki t* sabitleri).
const A = kurgu.an, lerp = (x, y, u) => x + (y - x) * u;
// 2. bölüm — mat, takvim, fatura, telefon
ekle('vis', kes.acilis[1] - 0.05, { siddet: 0.35 });
ekle('parilti', Math.max(A.matAc + 1.72 + 0.02, A.a1Takvim - 0.32), { siddet: 0.4 });   // çizgi takvime dönüşür
ekle('kagit', A.a1Aylik - 0.2, { sure: 0.3, siddet: 0.42, tohum: 4 });                   // fatura takvimin yanına düşer
ekle('mat_indir', A.a1Aylik, { siddet: 0.3, sure: 0.25 });
ekle('dokun', A.a1Rango - 0.54, { siddet: 0.35 });                                       // parmak faturaya dokunur
ekle('kaydir', A.a1Rango - 0.31, { siddet: 0.7 });                                       // kenara iter
ekle('vis', A.a1Rango - 0.08, { siddet: 0.22, sure: 0.35 });                             // telefon yükselir
ekle('onay', A.a1Ucretsiz + 0.02, { siddet: 0.5 });                                      // “Ücretsiz”
// 3. bölüm — keşif
const tB = Math.min(A.a2Arayan + 0.45, kes.kesif[1] - 3.3), tC = lerp(tB, kes.kesif[1], 0.3), tD = lerp(tB, kes.kesif[1], 0.65);
const tSaat = Math.min(A.a2Tirnak + 0.38, tB - 0.75);
ekle('vis', kes.mat[1] - 0.06, { siddet: 0.3 });
for (let i = 0; i < 4; i++) ekle('dokun', A.a2Pilates - 0.38 + i * 0.17, { siddet: 0.2, frekans: 880 + 60 * (i % 2) });   // arama yazılır
ekle('dokun', tSaat, { siddet: 0.35 });                                                  // saat seçilir
ekle('dokun', tSaat + 0.3, { siddet: 0.38 });                                            // “Randevu al”
ekle('onay', tSaat + 0.36, { siddet: 0.45 });
ekle('bildirim', tB + 0.14, { siddet: 0.7 });                                            // eğitmenin telefonu
ekle('sandalye', tC + 0.12, { siddet: 0.5 });                                            // ikinci sandalye
ekle('sise', tD + (kes.kesif[1] - tD) * 0.58 - 0.04, { siddet: 0.32 });                  // renk seçilir
// 4. bölüm — işletme paneli
ekle('vis', kes.kesif[1] - 0.06, { siddet: 0.3 });
ekle('dokun', kes.kesif[1] + 0.1, { siddet: 0.3 });
ekle('bildirim', A.a3Rangodan - 0.04, { siddet: 0.42 });                                 // “Deniz · 15.00 · Rango’dan”
ekle('dokun', A.a3Ekip - 0.2, { siddet: 0.36 });                                         // ekip menüsü
ekle('dokun', A.a3Ekip + 0.18, { siddet: 0.36 });                                        // Zeynep seçilir
ekle('onay', A.a3Ekip + 0.36, { siddet: 0.38 });
ekle('kasa', A.a3Gelir + 0.02, { siddet: 0.45 });                                        // gelir – gider
ekle('gonder', A.a3Gonder - 0.3, { siddet: 0.6 });                                       // bildirim gönderilir
ekle('onay', A.a3Yok - 0.06, { siddet: 0.45 });                                          // “Aylık abonelik · Yok”
// 5. bölüm — reklam çekimi, telefon, kalkan
ekle('vis', kes.panel[1] - 0.06, { siddet: 0.3 });
ekle('kamera_bip', kes.panel[1] + 0.16, { siddet: 0.5 });
ekle('yanlis_akor', A.rkYanlis, { siddet: 0.8 });
ekle('dogru_akor', A.rkDogru, { siddet: 0.7 });
ekle('vis', A.rkTelefon + 0.12, { siddet: 0.25, sure: 0.4 });                            // görüntü telefona küçülür
ekle('dokun', A.rkRezerv - 0.15, { siddet: 0.36 });                                      // “Randevu al”
ekle('onay', A.a4Sahte + 0.75, { siddet: 0.3 });
ekle('kalkan', A.a4Onlem - 0.14, { siddet: 0.6 });
// 6. bölüm — bölünmüş ekran (sol: −, sağ: +)
ekle('bolme', kes.reklam[1], { siddet: 0.5 });
ekle('dokun', A.a5 + 1.0, { siddet: 0.36, pan: -0.5 });                                  // “Randevu ekle”
ekle('onay', A.a5 + 1.14, { siddet: 0.42, pan: -0.5 });
ekle('dokun', A.a5Rangodan + 0.3, { siddet: 0.36, pan: 0.5 });                           // “Randevu al”
ekle('odeme', A.a5Odeme + 0.32, { siddet: 0.6, pan: 0.5 });                              // ödeme
ekle('parilti', A.a5Yuzde - 0.03, { siddet: 0.35, pan: 0.4 });                           // %10 satırı
// 7. bölüm — kapanış
ekle('kapi', kes.bolme[1] - 0.02, { siddet: 0.4 });
for (const [i, dt] of [0.2, 0.5, 0.8, 1.15].entries()) ekle('adim', kes.bolme[1] + dt, { siddet: 0.22, tohum: 5 + i });
sfx.sort((a, b) => a.t - b.t);

const zilDing = kareye(kes.bolme[1] + 0.22), zilDong = kareye(zilDing + 0.42);
const miks = {
  sure: SURE, bpm: BPM, muzik_giris: +A.matAc.toFixed(3),
  bolumler: [
    { t: A.matAc, ad: 'mat' }, { t: kes.mat[1], ad: 'kesif' }, { t: kes.kesif[1], ad: 'panel' },
    { t: kes.panel[1], ad: 'reklam' }, { t: kes.reklam[1], ad: 'kazanc' }, { t: kes.bolme[1], ad: 'kapanis' },
  ],
  muzik_dur: [{ t0: +(A.rkYanlis - 0.07).toFixed(3), t1: +(A.rkDogru - 0.05).toFixed(3) }],
  kapanis: { zil_ding: zilDing, zil_dong: zilDong, son_akor: kareye(Math.max(A.kartGir + 0.1, zilDong + 0.5)) },
  vo: SIRA.map((id) => ({ id, t: T[id] })),
  sfx,
};
kurgu.an.zilDing = zilDing; kurgu.an.zilDong = zilDong;

fs.writeFileSync(path.join(KOK, 'kurgu/kurgu.json'), JSON.stringify(kurgu, null, 1));
fs.writeFileSync(path.join(KOK, 'kurgu/miks.json'), JSON.stringify(miks, null, 1));
fs.mkdirSync(path.join(KOK, 'cikti'), { recursive: true });
fs.writeFileSync(path.join(KOK, 'cikti/rango-reels.srt'), srt.join('\n'));

const gercek = SIRA.filter((id) => K[id].gercek).length;
console.log(`Seslendirme: ${gercek}/${SIRA.length} klip gerçek süreyle${gercek < SIRA.length ? ' (kalanı tahmin)' : ''}; klip arası ${Math.min(ara, 0.45).toFixed(2)} sn`);
for (const id of SIRA) console.log(`  ${id.padEnd(12)} ${T[id].toFixed(2).padStart(6)} → ${bitis(id).toFixed(2).padStart(6)}  (${K[id].sure.toFixed(2)} sn)`);
console.log('Kesmeler:', Object.entries(kes).map(([k, v]) => `${k} ${v[0].toFixed(2)}–${v[1].toFixed(2)}`).join(' | '));
console.log(`Mat açılır: ${A.matAc.toFixed(2)} · kapanış kartı: ${A.kartGir.toFixed(2)} → sabit ${A.kartSabit.toFixed(2)} (${(SURE - A.kartSabit).toFixed(2)} sn durağan)`);
