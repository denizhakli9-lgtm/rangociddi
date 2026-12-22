// Arayüz ekranları: takvim kartı, telefon ekranları, panel kartları. Hepsi bir Cizim üzerine, kendi tasarım
// ölçüsünde çizilir; nereye ve hangi ölçekte konacağına planlar karar verir. Renkler Rango'nun siyah-altın paleti.
import { R } from './arayuz.js';
import { clamp, lerp, E, oran } from './arac.js';

const yumusak = (u) => E.cik(clamp(u));
const geri = (u) => E.geriHafif(clamp(u));

/** Kart zemini. */
export function kart(c, x, y, w, h, o = {}) {
  c.kutu(x, y, w, h, o.r ?? 28, { dolgu: o.dolgu ?? R.komur, cizgi: o.cizgi ?? R.cizgi, kalinlik: o.kalinlik ?? 1.5, golge: o.golge ?? 0.45, golgeYay: o.golgeYay ?? 50, golgeY: o.golgeY ?? 18 });
}

/**
 * Boş haftalık takvim kartı (950 × 700). p: { hucre: 0..1 hücrelerin belirmesi, vurgu: 0..1 "0 randevu" vurgusu }
 */
export function takvimKarti(c, w, h, p = {}) {
  const hucre = p.hucre ?? 1, vurgu = p.vurgu ?? 0;
  kart(c, 0, 0, w, h, { r: 34 });
  // üst altın çizgi: matın pembe çizgisinin dönüştüğü yer
  c.ile({ kirp: [0, 0, w, h, 34] }, () => c.kutu(0, 0, w, 10, 0, { dolgu: p.ust ?? R.altin }));
  c.rozet('takvim', 78, 86, 34);
  c.yazi('Takvim', 130, 102, { boyut: 46, agirlik: 800 });
  c.yazi('Bu hafta', w - 48, 100, { boyut: 30, agirlik: 600, renk: R.sis2, hiza: 'sag' });
  const gunler = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'], saatler = ['10.00', '12.00', '14.00', '16.00'];
  const gx = 150, gw = (w - gx - 44) / 7, gy = 214, gh = 88;
  gunler.forEach((g, i) => c.yazi(g, gx + gw * (i + 0.5), 186, { boyut: 27, agirlik: 700, renk: i === 2 ? R.altin : R.sis, hiza: 'orta' }));
  saatler.forEach((s, j) => c.yazi(s, 44, gy + gh * j + 56, { boyut: 26, agirlik: 600, renk: R.sis2 }));
  for (let j = 0; j < 4; j++) for (let i = 0; i < 7; i++) {
    const u = geri((hucre * 1.9) - (i + j * 1.4) * 0.085);
    if (u <= 0) continue;
    const x = gx + gw * i + 5, y = gy + gh * j + 6, cw = gw - 10, ch = gh - 12;
    c.ile({ alfa: Math.min(1, u * 1.4), olcek: lerp(0.6, 1, u), merkez: [x + cw / 2, y + ch / 2] }, () => {
      c.kutu(x, y, cw, ch, 14, { dolgu: '#1C1C1C', cizgi: 'rgba(255,255,255,0.075)', kalinlik: 1.5 });
      c.cizgi(x + cw * 0.36, y + ch / 2, x + cw * 0.64, y + ch / 2, { renk: 'rgba(255,255,255,0.13)', kalinlik: 3 });
    });
  }
  // alt satır
  const ay = h - 64;
  c.ile({ olcek: 1 + 0.07 * Math.sin(Math.PI * clamp(vurgu)), merkez: [150, ay] }, () => {
    c.hap('0 randevu', 44, ay, { boyut: 30, zemin: 'rgba(212,175,55,0.16)', cizgi: 'rgba(212,175,55,0.55)' });
  });
  c.yazi('Takvim bomboş', w - 48, ay + 11, { boyut: 30, agirlik: 600, renk: R.sis2, hiza: 'sag' });
}

/** Telefonun durum çubuğu (360 birimlik ekran). */
export function durumCubugu(c, w, renk = R.beyaz) {
  c.yazi('09.41', 26, 30, { boyut: 14.5, agirlik: 700, renk });
  for (let i = 0; i < 4; i++) c.kutu(w - 76 + i * 5.5, 27 - i * 2.2, 3.6, 4 + i * 2.2, 1, { dolgu: renk });
  c.kutu(w - 46, 19, 24, 11.5, 3.5, { cizgi: renk, kalinlik: 1.2 }); c.kutu(w - 44, 21, 17, 7.5, 2, { dolgu: renk });
}

/** Uygulama başlığı: logo + bölüm adı. */
export function uygulamaBasligi(c, w, y, baslik) {
  c.marka(22, y - 19, 38);
  c.yaziMarka(70, y + 9, 27);
  if (baslik) c.hap(baslik, w - 22, y - 1, { boyut: 13, hiza: 'sag', zemin: 'rgba(255,255,255,0.07)', renk: R.sis, agirlik: 600 });
}

/**
 * "İşletme hesabın ücretsiz" ekranı (telefon, 360 birim genişlik).
 * p: { gir: 0..1 içerik girişi, damga: 0..1 "Ücretsiz" vurgusu, takvim: 0..1 küçük takvim kutucuğu }
 */
export function hesapEkrani(c, w, h, p = {}) {
  const gir = p.gir ?? 1, damga = p.damga ?? 1;
  c.kutu(0, 0, w, h, 0, { dolgu: R.murekkep });
  durumCubugu(c, w);
  uygulamaBasligi(c, w, 78, 'İşletme');
  c.ile({ alfa: yumusak(gir * 1.5), y: (1 - yumusak(gir)) * 18 }, () => {
    kart(c, 18, 122, w - 36, 262, { r: 24, golge: 0 });
    c.yazi('İşletme hesabın', 40, 170, { boyut: 25, agirlik: 700, renk: R.sis });
    const d = geri(damga);
    // önce başka programlardaki gibi bir aylık ücret görünür; üstü çizilir ve "Ücretsiz"e döner
    c.ile({ alfa: 1 - clamp(damga * 4), merkez: [40, 232] }, () => {
      const gw = c.yazi('₺₺₺', 38, 250, { boyut: 64, agirlik: 800, renk: R.sis3 });
      c.yazi('/ ay', 38 + gw + 10, 250, { boyut: 26, agirlik: 600, renk: R.sis3 });
      const ciz = clamp(p.ciz ?? 0); if (ciz > 0) c.cizgi(32, 229, 32 + (gw + 70) * ciz, 229, { renk: R.altin, kalinlik: 5 });
    });
    c.ile({ olcek: lerp(0.7, 1, d), alfa: clamp(damga * 3), merkez: [40, 232] }, () => {
      c.yazi('Ücretsiz', 38, 250, { boyut: 67, agirlik: 900, renk: R.altin, aralik: -0.02 });
    });
    c.ile({ olcek: geri(damga * 1.4 - 0.3), merkez: [w - 62, 164] }, () => c.rozet('onay', w - 62, 164, 22, { zemin: R.altin, renk: R.murekkep, kalinlik: 3 }));
    c.cizgi(40, 286, w - 40, 286, { renk: R.cizgi });
    c.yazi('Aylık abonelik', 40, 332, { boyut: 21, agirlik: 600, renk: R.sis });
    c.ile({ alfa: clamp(damga * 2 - 0.6) }, () => c.hap('Yok', w - 40, 325, { boyut: 19, hiza: 'sag', zemin: 'rgba(212,175,55,0.16)', cizgi: 'rgba(212,175,55,0.5)' }));
  });
  // alt bölüm (altyazının arkasında kalır): takvim kutucuğu
  c.ile({ alfa: yumusak(gir * 1.5 - 0.3) }, () => {
    kart(c, 18, 402, w - 36, 150, { r: 24, golge: 0 });
    c.rozet('takvim', 52, 440, 16);
    c.yazi('Takvim', 78, 447, { boyut: 19, agirlik: 700 });
    for (let j = 0; j < 2; j++) for (let i = 0; i < 7; i++) c.kutu(34 + i * 42.5, 472 + j * 34, 36, 26, 7, { dolgu: '#1C1C1C', cizgi: 'rgba(255,255,255,0.07)' });
  });
}

// ————————————————————————————————————————————————————————————————————————————————
// Ortak küçük parçalar
// ————————————————————————————————————————————————————————————————————————————————
export const para = (n) => '₺' + Math.round(n).toLocaleString('tr-TR');

/** Dokunma halkası (u: 0..1). */
export function dokunus(c, x, y, u, r = 46) {
  if (u <= 0 || u >= 1) return;
  const e = E.cik(u);
  c.ile({ alfa: 1 - e }, () => { c.daire(x, y, r * (0.35 + 0.65 * e), { dolgu: 'rgba(255,255,255,0.22)', cizgi: 'rgba(255,255,255,0.7)', kalinlik: 3 }); });
}

/** Altın daire içinde çizilen onay işareti (u: 0..1). */
export function tik(c, cx, cy, r, u, o = {}) {
  if (u <= 0) return;
  const s = geri(u * 1.5);
  c.ile({ olcek: s, merkez: [cx, cy] }, () => {
    c.daire(cx, cy, r, { dolgu: o.zemin ?? R.altin });
    const g = c.g, ciz = clamp(u * 2 - 0.5), k = r / 12;
    g.save(); g.translate(cx - 12 * k, cy - 12 * k); g.scale(k, k); g.strokeStyle = o.renk ?? R.murekkep; g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round';
    g.setLineDash([22 * ciz, 40]); g.stroke(new Path2D('M6.5 12.5l3.8 3.8L17.5 8.5')); g.restore();
  });
}

/** Açılıştaki stüdyonun küçük resmi: adaçayı yeşili camekân, pembe mat. */
function studyoResmi(c, x, y, w, h, r = 20) {
  c.ile({ kirp: [x, y, w, h, r] }, () => {
    c.kutu(x, y, w, h, 0, { dolgu: '#F4EADD' });
    c.kutu(x, y + h * 0.7, w, h * 0.3, 0, { dolgu: '#D9B48A' });
    const px = x + w * 0.06, pw = w * 0.42, py = y + h * 0.12, ph = h * 0.58;
    c.kutu(px, py, pw, ph, 6, { dolgu: '#CFE2E4', cizgi: '#3E524C', kalinlik: 5 });
    c.cizgi(px + pw / 2, py, px + pw / 2, py + ph, { renk: '#3E524C', kalinlik: 4 });
    c.yazi('PİLATES', px + pw / 2, py + ph * 0.56, { boyut: h * 0.14, agirlik: 800, renk: '#FFFDF7', hiza: 'orta', aralik: 0.08 });
    c.kutu(x + w * 0.54, y + h * 0.78, w * 0.4, h * 0.11, h * 0.05, { dolgu: '#F7A8C4' });
    c.kutu(x + w * 0.88, y + h * 0.78, w * 0.022, h * 0.11, 0, { dolgu: '#E8457F' });
    c.daire(x + w * 0.62, y + h * 0.56, h * 0.15, { dolgu: '#F9C49A' }); c.daire(x + w * 0.76, y + h * 0.6, h * 0.11, { dolgu: '#A9CFF5' });
  });
}

// ————————————————————————————————————————————————————————————————————————————————
// 3. bölüm — keşif
// ————————————————————————————————————————————————————————————————————————————————
/**
 * Müşterinin telefonundaki arama (480 × 620).
 * p: { yazi: 0..1 arama metni, cip: [pilates, gitar, tırnak] 0..1 vurgular, sonuc: 0..1, saat: 0..1 (15.00 seçildi),
 *      tamam: 0..1 ("Randevu alındı"), dok: [[x, y, u], …] dokunuşlar }
 */
export const ARAMA = { w: 480, h: 620, saat: [240, 502], dugme: [240, 570] };
export function aramaKarti(c, w, h, p = {}) {
  kart(c, 0, 0, w, h, { r: 40, dolgu: R.murekkep, cizgi: 'rgba(212,175,55,0.4)', kalinlik: 2, golge: 0.55 });
  const ax = 22, aw = w - 44;
  // arama alanı
  c.kutu(ax, 22, aw, 74, 37, { dolgu: R.kart2, cizgi: R.cizgi });
  c.simge('ara', ax + 20, 43, 32, R.altin, 2.4);
  const tam = 'pilates dersi', n = Math.round(clamp(p.yazi ?? 1) * tam.length);
  const yw = c.yazi(n ? tam.slice(0, n) : 'Yakınında ara', ax + 64, 71, { boyut: 34, agirlik: 600, renk: n ? R.beyaz : R.sis3 });
  if (n > 0 && n < tam.length) c.kutu(ax + 68 + yw, 41, 3, 38, 1.5, { dolgu: R.altin });
  // kategori çipleri
  let cx = ax; const cy = 136;
  ['Pilates', 'Gitar', 'Tırnak'].forEach((m, i) => {
    const v = clamp(p.cip?.[i] ?? 0), cw = c.olc(m, { boyut: 28, agirlik: 700 }) + 44;
    c.ile({ olcek: 1 + 0.07 * Math.sin(Math.PI * Math.min(1, v * 1.2)), merkez: [cx + cw / 2, cy] }, () => {
      c.hap(m, cx, cy, { boyut: 28, ic: 22, yuk: 54, zemin: 'rgba(255,255,255,0.07)', renk: R.sis });
      if (v > 0.01) c.ile({ alfa: v }, () => c.hap(m, cx, cy, { boyut: 28, ic: 22, yuk: 54, zemin: R.altin, renk: R.murekkep }));
    });
    cx += cw + 12;
  });
  // sonuç: açılıştaki stüdyo
  const s = yumusak(p.sonuc ?? 1);
  c.ile({ alfa: clamp((p.sonuc ?? 1) * 1.6), y: (1 - s) * 26 }, () => {
    kart(c, ax, 180, aw, 252, { r: 26, golge: 0, dolgu: R.komur });
    studyoResmi(c, ax + 12, 192, aw - 24, 124, 18);
    c.yazi('Pilates Stüdyosu', ax + 22, 366, { boyut: 35, agirlik: 800 });
    c.simge('konum', ax + 20, 384, 26, R.sis2, 2.2);
    c.yazi('350 m · Mahallende', ax + 52, 406, { boyut: 25, agirlik: 600, renk: R.sis });
    c.hap('Yeni', ax + aw - 18, 356, { boyut: 22, hiza: 'sag', cizgi: 'rgba(212,175,55,0.5)' });
    // saatler
    const sw = (aw - 24) / 3, sy = 470;
    [['14.00', 0], ['15.00', 1], ['16.30', 2]].forEach(([m, i]) => {
      const x = ax + i * (sw + 12), dolu = i === 0, sec = i === 1 ? clamp(p.saat ?? 0) : 0;
      c.kutu(x, sy, sw, 64, 20, { dolgu: sec > 0.5 ? R.altin : R.kart2, cizgi: dolu ? null : sec > 0.5 ? null : 'rgba(255,255,255,0.14)' });
      c.yazi(m, x + sw / 2, sy + 43, { boyut: 30, agirlik: 700, hiza: 'orta', renk: dolu ? R.sis3 : sec > 0.5 ? R.murekkep : R.beyaz });
      if (dolu) c.cizgi(x + sw * 0.24, sy + 33, x + sw * 0.76, sy + 33, { renk: R.sis3, kalinlik: 2.5 });
    });
    c.yazi('Bugün', ax + 4, 458, { boyut: 22, agirlik: 600, renk: R.sis2 });
  });
  // düğme
  const t = clamp(p.tamam ?? 0), hazir = clamp(p.saat ?? 0);
  c.ile({ alfa: clamp((p.sonuc ?? 1) * 1.6) * lerp(0.45, 1, hazir), olcek: 1 + 0.05 * Math.sin(Math.PI * t), merkez: [w / 2, 572] }, () => {
    c.kutu(ax, 544, aw, 58, 29, { dolgu: R.altin });
    if (t < 0.5) c.yazi('Randevu al', w / 2, 583, { boyut: 29, agirlik: 800, hiza: 'orta', renk: R.murekkep });
    else { const tw = c.olc('Randevu alındı', { boyut: 29, agirlik: 800 }); c.yazi('Randevu alındı', w / 2 + 18, 583, { boyut: 29, agirlik: 800, hiza: 'orta', renk: R.murekkep }); c.simge('onay', w / 2 - tw / 2 - 22, 558, 30, R.murekkep, 3); }
  });
  for (const [x, y, u] of p.dok || []) dokunus(c, x, y, u);
}

/** Eğitmenin telefonuna düşen bildirim (820 × 190). p: { gir: 0..1 } */
export function bildirimKarti(c, w, h, p = {}) {
  kart(c, 0, 0, w, h, { r: 40, dolgu: 'rgba(16,16,16,0.96)', cizgi: 'rgba(212,175,55,0.45)', kalinlik: 2, golge: 0.55 });
  c.marka(30, h / 2 - 50, 100);
  c.yazi('Yeni randevu', 158, 72, { boyut: 30, agirlik: 700, renk: R.altin });
  c.yazi('Deniz · Bugün 15.00', 158, 132, { boyut: 48, agirlik: 800 });
  c.hap(p.etiket ?? 'Rango’dan', w - 30, 62, { boyut: 26, hiza: 'sag', zemin: R.altin, renk: R.murekkep });
}

/** Üst başlık yazısı: “Rango’da ücretsiz listelen.” (ortalanmış; cx, cy merkez). */
export function listelenYazisi(c, cx, cy, u = 1) {
  const o = { boyut: 50, agirlik: 800 }, parcalar = [['Rango’da ', {}], ['ücretsiz', { renk: R.altin }], [' listelen.', {}]];
  let tw = 0; for (const [m] of parcalar) tw += c.olc(m, o);
  const w = tw + 76 + 66, h = 104, s = geri(u * 1.25);
  c.ile({ alfa: clamp(u * 2.2), olcek: lerp(0.86, 1, s), merkez: [cx, cy] }, () => {
    c.kutu(cx - w / 2, cy - h / 2, w, h, h / 2, { dolgu: 'rgba(8,8,8,0.86)', cizgi: 'rgba(212,175,55,0.45)', kalinlik: 2, golge: 0.4 });
    c.marka(cx - w / 2 + 20, cy - 32, 64);
    c.parcali(parcalar, cx - w / 2 + 100, cy + 18, o);
  });
}

// ————————————————————————————————————————————————————————————————————————————————
// 4. bölüm — işletme paneli (kartlar 950 × 470; altında eğitmenin yüzü görünür)
// ————————————————————————————————————————————————————————————————————————————————
export const PANEL = { w: 950, h: 470 };

function panelUst(c, w, baslik, sag) {
  kart(c, 0, 0, w, PANEL.h, { r: 40, dolgu: R.murekkep, cizgi: 'rgba(212,175,55,0.34)', kalinlik: 2, golge: 0.6 });
  c.marka(30, 24, 56);
  c.yazi(baslik, 104, 68, { boyut: 46, agirlik: 800 });
  if (sag) c.yazi(sag, w - 38, 66, { boyut: 30, agirlik: 600, renk: R.sis2, hiza: 'sag' });
}

function randevuSatiri(c, x, y, w, h, parcalar, alt, harf, o = {}) {
  const v = clamp(o.vurgu ?? 0);
  c.kutu(x, y, w, h, 26, { dolgu: R.komur, cizgi: v > 0.02 ? `rgba(212,175,55,${0.25 + 0.75 * v})` : R.cizgi, kalinlik: 1.5 + 2.5 * v });
  c.avatar(harf, x + 58, y + h / 2, 34, o.altin ? { zemin: 'rgba(212,175,55,0.16)', renk: R.altin, cizgi: 'rgba(212,175,55,0.5)' } : {});
  c.parcali(parcalar, x + 112, y + h / 2 - 2, { boyut: 43, agirlik: 800 });
  c.yazi(alt, x + 112, y + h / 2 + 35, { boyut: 25, agirlik: 600, renk: R.sis2 });
}

/**
 * Takvim: önce “Elif · 14.00”, sonra “Deniz · 15.00 · Rango’dan”; ikinci derse ekip arkadaşı atanır.
 * p: { elif, deniz, ayni, menu, sec, atandi: 0..1, dok: [[x, y, u]] }
 */
export const TAKVIM = { ata: [862, 304], zeynep: [640, 150] };
export function panelTakvim(c, w, h, p = {}) {
  const ayni = clamp(p.ayni ?? 0), nab = Math.sin(Math.PI * Math.min(1, ayni * 1.15)), menu = clamp(p.menu ?? 0);
  panelUst(c, w, 'Takvim', ayni > 0.01 || menu > 0.3 ? null : 'Bugün');
  if (ayni > 0.01 && menu < 0.3) c.ile({ alfa: clamp(ayni * 3), olcek: lerp(0.8, 1, geri(ayni * 1.6)), merkez: [w - 140, 54] }, () => c.hap('Aynı takvim', w - 34, 54, { boyut: 28, hiza: 'sag', zemin: R.altin, renk: R.murekkep }));
  const sx = 30, sw = w - 60, sh = 120;
  const satir = (u, y, fn) => { if (u <= 0) return; c.ile({ alfa: clamp(u * 2.5), x: (1 - yumusak(u)) * 70, olcek: lerp(0.94, 1, geri(u)), merkez: [w / 2, y + sh / 2] }, fn); };
  satir(p.elif ?? 1, 112, () => randevuSatiri(c, sx, 112, sw, sh, [['Elif · 14.00', {}]], 'Sen ekledin', 'E', { vurgu: nab * 0.9 }));
  const at = clamp(p.atandi ?? 0), [ax, ay] = TAKVIM.ata;
  satir(p.deniz ?? 1, 244, () => {
    randevuSatiri(c, sx, 244, sw, sh, [['Deniz · 15.00 · ', {}], ['Rango’dan', { renk: R.altin }]], 'Yeni müşteri', 'D', { vurgu: nab * 0.9, altin: true });
    if (at < 0.5) { c.daire(ax, ay, 32, { cizgi: 'rgba(255,255,255,0.4)', kalinlik: 2.5, dolgu: 'rgba(255,255,255,0.05)' }); c.simge('ekip', ax - 17, ay - 17, 34, R.sis, 2.3); }
    else c.ile({ olcek: geri((at - 0.5) * 2.4), merkez: [ax, ay] }, () => { c.avatar('Z', ax, ay - 12, 27, { zemin: R.altin, renk: R.murekkep, cizgi: null }); c.yazi('Zeynep', ax, ay + 44, { boyut: 24, agirlik: 700, hiza: 'orta', renk: R.altin }); });
  });
  // boş saat
  c.ile({ alfa: 0.6 * clamp((p.deniz ?? 1) * 2) }, () => { c.kutu(sx, 376, sw, 70, 24, { cizgi: 'rgba(255,255,255,0.1)', kalinlik: 1.5 }); c.yazi('16.30', sx + 34, 423, { boyut: 32, agirlik: 700, renk: R.sis3 }); c.yazi('Boş', sx + sw - 34, 422, { boyut: 27, agirlik: 600, renk: R.sis3, hiza: 'sag' }); });
  // atama menüsü: düğmenin üstünde açılır
  if (menu > 0.01) c.ile({ alfa: clamp(menu * 2.4), olcek: lerp(0.8, 1, geri(menu * 1.3)), merkez: [ax, ay - 40] }, () => {
    const mw = 400, mh = 208, mx = w - 30 - mw, my = 28, g = c.g;
    g.beginPath(); g.moveTo(ax - 18, my + mh - 2); g.lineTo(ax, my + mh + 18); g.lineTo(ax + 18, my + mh - 2); g.closePath(); g.fillStyle = R.kart2; g.fill();
    kart(c, mx, my, mw, mh, { r: 28, dolgu: R.kart2, cizgi: 'rgba(212,175,55,0.45)', golge: 0.6 });
    c.yazi('Dersi kim verecek?', mx + 28, my + 48, { boyut: 27, agirlik: 600, renk: R.sis });
    const sec = clamp(p.sec ?? 0);
    [['Zeynep', 'Z', 0], ['Mert', 'M', 1]].forEach(([ad, hf, i]) => {
      const yy = my + 68 + i * 66;
      if (i === 0 && sec > 0.02) c.kutu(mx + 14, yy, mw - 28, 60, 18, { dolgu: `rgba(212,175,55,${0.24 * sec})` });
      c.avatar(hf, mx + 54, yy + 30, 23, i === 0 ? { zemin: 'rgba(212,175,55,0.18)', renk: R.altin } : {});
      c.yazi(ad, mx + 94, yy + 42, { boyut: 33, agirlik: 700 });
      if (i === 0 && sec > 0.5) c.simge('onay', mx + mw - 66, yy + 13, 34, R.altin, 3);
    });
  });
  for (const [x, y, u] of p.dok || []) dokunus(c, x, y, u);
}

/** Günlük gelir – gider. p: { gir: 0..1, say: 0..1 } */
export function panelGelir(c, w, h, p = {}) {
  panelUst(c, w, 'Gelir – gider', 'Bugün');
  const say = E.cik(clamp(p.say ?? 1)), gir = p.gir ?? 1;
  const kutucuk = (i, baslik, tutar, renk, simge) => {
    const x = 30 + i * 300, u = clamp(gir * 2.2 - i * 0.35);
    if (u <= 0) return;
    c.ile({ alfa: clamp(u * 2), y: (1 - yumusak(u)) * 30 }, () => {
      kart(c, x, 112, 290, 172, { r: 26, golge: 0, cizgi: i === 2 ? 'rgba(212,175,55,0.5)' : R.cizgi });
      c.rozet(simge, x + 46, 158, 23, { zemin: renk + '26', renk });
      c.yazi(baslik, x + 82, 169, { boyut: 30, agirlik: 600, renk: R.sis });
      c.yazi(para(tutar * say), x + 24, 250, { boyut: 58, agirlik: 800, renk: i === 2 ? R.altin : R.beyaz, aralik: -0.02 });
    });
  };
  kutucuk(0, 'Gelir', 2400, R.yesil, 'yukari'); kutucuk(1, 'Gider', 650, R.kirmizi, 'asagi'); kutucuk(2, 'Net', 1750, R.altin, 'onay');
  // haftalık çubuklar
  const gun = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'], gel = [0.55, 0.7, 0.62, 0.85, 1.0, 0.0, 0.0], gid = [0.2, 0.16, 0.3, 0.22, 0.27, 0, 0];
  kart(c, 30, 298, w - 60, 150, { r: 26, golge: 0 });
  gun.forEach((g_, i) => {
    const x = 84 + i * 118, taban = 408, u = E.cik(clamp(gir * 2.4 - 0.5 - i * 0.1));
    c.kutu(x, taban - 86 * gel[i] * u, 30, Math.max(2, 86 * gel[i] * u), 8, { dolgu: i === 4 ? R.altin : 'rgba(212,175,55,0.38)' });
    c.kutu(x + 36, taban - 86 * gid[i] * u, 30, Math.max(2, 86 * gid[i] * u), 8, { dolgu: 'rgba(255,255,255,0.2)' });
    c.yazi(g_, x + 33, 437, { boyut: 21, agirlik: 600, renk: i === 4 ? R.beyaz : R.sis2, hiza: 'orta' });
  });
}

/** Müşterilere bildirim. p: { yazi: 0..1, bas: 0..1, gitti: 0..1, dok } */
export const BILDIRIM = { dugme: [770, 398], metin: 'Cumartesi sabah grubu açıldı' };
export function panelBildirim(c, w, h, p = {}) {
  panelUst(c, w, 'Bildirim gönder', null);
  c.hap('Tüm müşteriler · 48', w - 34, 54, { boyut: 26, simge: 'ekip', yuk: 52, hiza: 'sag' });
  kart(c, 30, 112, w - 60, 218, { r: 26, golge: 0 });
  const tam = BILDIRIM.metin, n = Math.round(clamp(p.yazi ?? 1) * tam.length);
  c.rozet('zil', 80, 166, 27);
  c.yazi('Pilates Stüdyosu', 124, 177, { boyut: 29, agirlik: 600, renk: R.sis });
  const yw = c.yazi(tam.slice(0, n), 56, 270, { boyut: 58, agirlik: 800, aralik: -0.012 });
  if (n < tam.length) c.kutu(60 + yw, 222, 4, 58, 2, { dolgu: R.altin });
  const g = clamp(p.gitti ?? 0), [dx, dy] = BILDIRIM.dugme, bas = Math.sin(Math.PI * clamp(p.bas ?? 0));
  c.ile({ olcek: 1 - 0.07 * bas + 0.05 * Math.sin(Math.PI * g), merkez: [dx, dy], alfa: lerp(0.5, 1, clamp((p.yazi ?? 1) * 6 - 5)) }, () => {
    c.kutu(dx - 150, dy - 44, 300, 88, 44, { dolgu: R.altin });
    if (g < 0.4) { c.yazi('Gönder', dx - 22, dy + 15, { boyut: 40, agirlik: 800, hiza: 'orta', renk: R.murekkep }); c.simge('gonder', dx + 56, dy - 20, 38, R.murekkep, 2.8); }
    else { c.yazi('Gönderildi', dx + 22, dy + 14, { boyut: 37, agirlik: 800, hiza: 'orta', renk: R.murekkep }); c.simge('onay', dx - 116, dy - 19, 38, R.murekkep, 3.2); }
  });
  if (g > 0.3) c.ile({ alfa: clamp((g - 0.3) * 3) }, () => { tik(c, 62, dy, 20, 1); c.yazi('48 müşteriye ulaştı', 98, dy + 12, { boyut: 32, agirlik: 600, renk: R.sis }); });
  for (const [x, y, u] of p.dok || []) dokunus(c, x, y, u);
}

/** Müşteri telefonuna düşen küçük bildirim baloncuğu (560 × 132). */
export function musteriBildirimi(c, w, h) {
  kart(c, 0, 0, w, h, { r: 32, dolgu: 'rgba(24,24,24,0.97)', cizgi: 'rgba(255,255,255,0.16)', golge: 0.5 });
  c.marka(22, h / 2 - 36, 72);
  c.yazi('Pilates Stüdyosu', 112, 52, { boyut: 25, agirlik: 600, renk: R.sis });
  c.yazi(BILDIRIM.metin, 112, 96, { boyut: 31, agirlik: 800 });
}

/** Panel özeti: dört bölüm tek yerde; altta "Aylık abonelik · Yok". p: { kutu: 0..1, abone: 0..1, yok: 0..1 } */
export function panelOzet(c, w, h, p = {}) {
  panelUst(c, w, 'İşletme paneli', null);
  const ogeler = [['takvim', 'Takvim'], ['ekip', 'Ekip'], ['kart', 'Gelir – gider'], ['zil', 'Bildirim']];
  ogeler.forEach(([sm, ad], i) => {
    const u = clamp((p.kutu ?? 1) * 2.6 - i * 0.42);
    if (u <= 0) return;
    const x = 30 + (i % 2) * 449, y = 112 + Math.floor(i / 2) * 116;
    c.ile({ alfa: clamp(u * 2.2), olcek: lerp(0.8, 1, geri(u)), merkez: [x + 220, y + 51] }, () => {
      kart(c, x, y, 441, 102, { r: 26, golge: 0 });
      c.rozet(sm, x + 56, y + 51, 31);
      c.yazi(ad, x + 104, y + 65, { boyut: 39, agirlik: 800 });
      tik(c, x + 400, y + 51, 16, clamp(u * 2 - 1));
    });
  });
  const a = clamp(p.abone ?? 1), yok = clamp(p.yok ?? 1);
  if (a > 0) c.ile({ alfa: clamp(a * 2.4), y: (1 - yumusak(a)) * 40 }, () => {
    c.kutu(30, 348, w - 60, 100, 30, { dolgu: 'rgba(212,175,55,0.1)', cizgi: 'rgba(212,175,55,0.6)', kalinlik: 2.5 });
    c.yazi('Aylık abonelik', 64, 415, { boyut: 48, agirlik: 700 });
    c.ile({ olcek: lerp(0.5, 1, geri(yok * 1.2)) + 0.08 * Math.sin(Math.PI * clamp(yok * 1.6 - 0.6)), alfa: clamp(yok * 4), merkez: [w - 150, 398] }, () => {
      c.kutu(w - 250, 360, 200, 76, 38, { dolgu: R.altin });
      c.yazi('Yok', w - 150, 416, { boyut: 50, agirlik: 900, hiza: 'orta', renk: R.murekkep });
    });
  });
}

// ————————————————————————————————————————————————————————————————————————————————
// 5. bölüm — reklam ve güven
// ————————————————————————————————————————————————————————————————————————————————
/**
 * Telefon çerçevesi: (x, y, w, h) ekranın dış sınırı; içi saydam bırakılır (3B görüntü oradan görünür).
 * zemin: çerçevenin dışını karartma oranı. Önce `telefonZemini`, sonra içerik, en son `telefonCercevesi` çizilir.
 */
export function telefonZemini(c, W, H, x, y, w, h, r, koyuluk = 0.6) {
  const g = c.g; g.save(); g.beginPath(); g.rect(0, 0, W, H); g.roundRect(x, y, w, h, r); g.fillStyle = `rgba(8,8,8,${koyuluk})`; g.fill('evenodd'); g.restore();
}
export function telefonCercevesi(c, x, y, w, h, r) {
  const g = c.g; g.save();
  g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 50; g.shadowOffsetY = 20;
  g.beginPath(); g.roundRect(x - 13, y - 13, w + 26, h + 26, r + 13); g.roundRect(x, y, w, h, r); g.fillStyle = '#111113'; g.fill('evenodd'); g.restore();
  g.save(); g.beginPath(); g.roundRect(x - 13, y - 13, w + 26, h + 26, r + 13); g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 2; g.stroke();
  g.beginPath(); g.roundRect(x + w / 2 - 54, y + 16, 108, 28, 14); g.fillStyle = '#050505'; g.fill(); g.restore();
}

/**
 * İşletme reklamının üstündeki arayüz (telefon ekranının içinde; x, y, w, h ekran alanı).
 * p: { gir: 0..1, kalp: 0..1, r, alt: alttaki gezinme çubuğunun payı (düğme bu kadar yukarıda durur) }
 */
export function reklamArayuzu(c, x, y, w, h, p = {}) {
  const gir = clamp(p.gir ?? 1), g = c.g, alt = p.alt ?? 0, yb = y + h - alt;
  g.save(); g.beginPath(); g.roundRect(x, y, w, h, p.r ?? 40); g.clip();
  const gr = g.createLinearGradient(0, yb - h * 0.34, 0, yb); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.8)'); g.fillStyle = gr; g.fillRect(x, yb - h * 0.34, w, h * 0.34);
  const gu = g.createLinearGradient(0, y, 0, y + h * 0.2); gu.addColorStop(0, 'rgba(0,0,0,0.5)'); gu.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gu; g.fillRect(x, y, w, h * 0.2);
  if (alt > 0) { // gezinme çubuğu
    g.fillStyle = `rgba(8,8,8,${0.94 * gir})`; g.fillRect(x, yb, w, alt);
    for (let i = 0; i < 4; i++) { g.beginPath(); g.roundRect(x + w * (0.14 + i * 0.24) - 17, yb + alt * 0.42 - 17, 34, 34, 11); g.fillStyle = `rgba(255,255,255,${(i === 1 ? 0.75 : 0.28) * gir})`; g.fill(); }
  }
  g.restore();
  c.ile({ alfa: clamp(gir * 2) }, () => {
    c.hap('Reklam', x + 26, y + (p.ust ?? 86), { boyut: 25, zemin: 'rgba(8,8,8,0.72)', renk: R.beyaz, cizgi: 'rgba(255,255,255,0.3)' });
    c.marka(x + 26, yb - 196, 62);
    c.yazi('Gitar Atölyesi', x + 102, yb - 168, { boyut: 36, agirlik: 800, golge: 0.5 });
    c.yazi('Mahallende · Rango’da', x + 102, yb - 133, { boyut: 24, agirlik: 600, renk: 'rgba(255,255,255,0.86)', golge: 0.5 });
    c.kutu(x + 26, yb - 104, w - 52, 72, 36, { dolgu: R.altin });
    c.yazi('Randevu al', x + w / 2, yb - 57, { boyut: 32, agirlik: 800, hiza: 'orta', renk: R.murekkep });
    const kalp = clamp(p.kalp ?? 0);
    c.ile({ olcek: 1 + 0.35 * Math.sin(Math.PI * kalp), merkez: [x + w - 56, yb - 270] }, () => {
      const gg = c.g; gg.save(); gg.translate(x + w - 82, yb - 296); gg.scale(2.2, 2.2); gg.fillStyle = kalp > 0.3 ? '#F0679D' : 'rgba(255,255,255,0.92)';
      gg.fill(new Path2D('M12 20s-7-4.4-7-9.8A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7 2.600C19 15.600 12 20 12 20z')); gg.restore();
    });
  });
}
/** reklamArayuzu içindeki “Randevu al” düğmesinin merkezi. */
export const reklamDugmesi = (x, y, w, h, alt = 0) => [x + w / 2, y + h - alt - 68];

/** Rezervasyon ekranı + kalkan (820 × 560). p: { gir, odeme, kalkan: 0..1 } */
export function rezervasyonKarti(c, w, h, p = {}) {
  kart(c, 0, 0, w, h, { r: 40, dolgu: R.murekkep, cizgi: 'rgba(212,175,55,0.32)', kalinlik: 2, golge: 0.6 });
  c.marka(32, 28, 56); c.yazi('Randevu', 104, 67, { boyut: 30, agirlik: 600, renk: R.sis });
  c.cizgi(32, 108, w - 32, 108, { renk: R.cizgi });
  c.yazi('Gitar dersi', 40, 186, { boyut: 56, agirlik: 800 });
  c.simge('takvim', 40, 214, 34, R.sis, 2.2); c.yazi('Cumartesi · 11.00', 88, 242, { boyut: 34, agirlik: 600, renk: R.sis });
  c.simge('konum', 40, 266, 34, R.sis, 2.2); c.yazi('Gitar Atölyesi', 88, 294, { boyut: 34, agirlik: 600, renk: R.sis });
  const satir = (i, m, u) => { const y = 360 + i * 84; c.kutu(32, y, w - 320, 70, 22, { dolgu: R.komur, cizgi: R.cizgi });
    c.yazi(m, 60, y + 46, { boyut: 31, agirlik: 700, renk: u > 0.3 ? R.beyaz : R.sis2 }); tik(c, w - 330, y + 35, 21, u); };
  satir(0, 'Ödeme alındı', clamp(p.odeme ?? 1)); satir(1, 'Randevu onaylandı', clamp((p.odeme ?? 1) * 1.6 - 0.6));
  // kalkan
  const k = clamp(p.kalkan ?? 1), cx = w - 144, cy = 404, g = c.g;
  if (k > 0) {
    c.ile({ olcek: lerp(0.7, 1, geri(k * 1.15)), merkez: [cx, cy] }, () => {
      c.daire(cx, cy, 118, { dolgu: `rgba(212,175,55,${0.1 * clamp(k * 2)})` });
      g.save(); g.translate(cx - 96, cy - 96); g.scale(8, 8); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = R.altin; g.lineWidth = 1.45;
      const yol = new Path2D('M12 3l7.5 3v5.5c0 4.6-3.1 8.2-7.5 9.5-4.400-1.3-7.5-4.9-7.500-9.5V6z');
      g.setLineDash([70 * clamp(k * 1.5), 100]); g.stroke(yol);
      g.setLineDash([14 * clamp(k * 2.4 - 1.2), 40]); g.lineWidth = 1.75; g.stroke(new Path2D('M8.3 12.1l2.6 2.6 4.9-5.2')); g.restore();
    });
  }
}

// ————————————————————————————————————————————————————————————————————————————————
// 6. bölüm — bölünmüş ekran
// ————————————————————————————————————————————————————————————————————————————————
/** Açıklama kutusu: çok satırlı, vurgu satırı altın. satirlar: [[metin, altın mı], …]; ok: kutunun altındaki işaretin x'i. */
export function aciklama(c, x, y, w, satirlar, u = 1, o = {}) {
  const b = o.boyut ?? 40, sy = b * 1.28, h = satirlar.length * sy + 44;
  c.ile({ alfa: clamp(u * 2.4), olcek: lerp(0.88, 1, geri(u * 1.2)), merkez: [o.ok ?? x + w / 2, y + h] }, () => {
    const g = c.g;
    if (o.ok != null) { g.beginPath(); g.moveTo(o.ok - 20, y + h - 2); g.lineTo(o.ok, y + h + 22); g.lineTo(o.ok + 20, y + h - 2); g.closePath(); g.fillStyle = 'rgba(8,8,8,0.9)'; g.fill(); }
    c.kutu(x, y, w, h, 30, { dolgu: 'rgba(8,8,8,0.9)', cizgi: 'rgba(212,175,55,0.5)', kalinlik: 2, golge: 0.45 });
    satirlar.forEach(([m, altin], i) => {
      const ty = y + 22 + (i + 0.5) * sy + b * 0.35, ak = o.altinKelime;
      if (ak && m.includes(ak)) { const k = m.indexOf(ak); c.parcali([[m.slice(0, k), {}], [ak, { renk: R.altin, agirlik: 800 }], [m.slice(k + ak.length), {}]], x + w / 2, ty, { boyut: b, agirlik: 700, hiza: 'orta' }); }
      else c.yazi(m, x + w / 2, ty, { boyut: b, agirlik: altin ? 800 : 700, hiza: 'orta', renk: altin ? R.altin : R.beyaz });
    });
  });
  return h;
}

/** Solda: eğitmenin elle eklediği randevu (440 × 210). p: { cal: 0..1 telefon çalıyor, eklendi: 0..1, dok } */
export const EKLE = { w: 440, h: 210, dugme: [220, 163] };
export function elleEkleKarti(c, w, h, p = {}) {
  kart(c, 0, 0, w, h, { r: 30, dolgu: 'rgba(12,12,12,0.96)', cizgi: 'rgba(255,255,255,0.16)', golge: 0.5 });
  const e = clamp(p.eklendi ?? 0), cal = clamp(p.cal ?? 0);
  c.ile({ donme: 0.22 * Math.sin(cal * Math.PI * 10) * (cal < 1 ? 1 : 0), merkez: [46, 44] }, () => c.rozet('telefon', 46, 44, 24));
  c.yazi('Elif arıyor', 84, 54, { boyut: 29, agirlik: 700, renk: R.sis });
  c.yazi('Elif · Perşembe 10.00', 24, 111, { boyut: 35, agirlik: 800 });
  const [dx, dy] = EKLE.dugme;
  c.ile({ olcek: 1 + 0.06 * Math.sin(Math.PI * e), merkez: [dx, dy] }, () => {
    c.kutu(22, dy - 30, w - 44, 60, 30, { dolgu: e > 0.4 ? 'rgba(212,175,55,0.16)' : R.altin, cizgi: e > 0.4 ? 'rgba(212,175,55,0.6)' : null, kalinlik: 2 });
    if (e > 0.4) { c.yazi('Takvime eklendi', w / 2 + 20, dy + 10, { boyut: 28, agirlik: 800, hiza: 'orta', renk: R.altin }); c.simge('onay', w / 2 - 134, dy - 16, 32, R.altin, 3); }
    else { c.yazi('Randevu ekle', w / 2 + 16, dy + 10, { boyut: 28, agirlik: 800, hiza: 'orta', renk: R.murekkep }); c.simge('arti', w / 2 - 108, dy - 15, 30, R.murekkep, 3); }
  });
  for (const [x, y, u] of p.dok || []) dokunus(c, x, y, u, 40);
}

/**
 * Sağda: Rango'dan gelen müşteri (440 × 210). Önce işletmeyi bulur, sonra öder.
 * p: { asama: 0 keşif … 1 ödeme özeti, bedel: 0..1 (hizmet bedeli satırının vurgusu), odendi: 0..1, dok }
 */
export const ODEME = { w: 440, h: 210, dugme: [220, 168] };
export function odemeKarti(c, w, h, p = {}) {
  kart(c, 0, 0, w, h, { r: 30, dolgu: 'rgba(12,12,12,0.96)', cizgi: 'rgba(212,175,55,0.45)', golge: 0.5 });
  c.marka(18, 12, 42); c.yazi('Pilates Stüdyosu', 72, 43, { boyut: 28, agirlik: 800 });
  const a = clamp(p.asama ?? 1), b = clamp(p.bedel ?? 0), o = clamp(p.odendi ?? 0), [dx, dy] = ODEME.dugme;
  if (a < 1) c.ile({ alfa: 1 - a }, () => {
    c.simge('konum', 20, 66, 24, R.sis2, 2.2); c.yazi('350 m · Mahallende', 50, 86, { boyut: 24, agirlik: 600, renk: R.sis });
    c.yazi('Bugün · 16.30', 22, 124, { boyut: 29, agirlik: 700 }); c.hap('Yeni', w - 22, 114, { boyut: 21, hiza: 'sag', cizgi: 'rgba(212,175,55,0.5)' });
  });
  if (a > 0) c.ile({ alfa: a }, () => {
    c.yazi('Ders ücreti', 22, 86, { boyut: 25, agirlik: 600, renk: R.sis }); c.yazi(para(400), w - 22, 86, { boyut: 27, agirlik: 700, hiza: 'sag' });
    c.ile({ olcek: 1 + 0.05 * Math.sin(Math.PI * Math.min(1, b * 1.2)), merkez: [w / 2, 114] }, () => {
      if (b > 0.03) c.kutu(10, 95, w - 20, 39, 13, { dolgu: `rgba(212,175,55,${0.2 * b})`, cizgi: `rgba(212,175,55,${0.8 * b})`, kalinlik: 2 });
      c.yazi('Hizmet bedeli · %10', 22, 123, { boyut: 25, agirlik: 700, renk: b > 0.5 ? R.altin : R.sis }); c.yazi(para(40), w - 22, 123, { boyut: 27, agirlik: 800, hiza: 'sag', renk: b > 0.5 ? R.altin : R.beyaz });
    });
  });
  c.ile({ olcek: 1 + 0.06 * Math.sin(Math.PI * o), merkez: [dx, dy] }, () => {
    c.kutu(22, dy - 28, w - 44, 56, 28, { dolgu: R.altin });
    if (a < 0.5) c.yazi('Randevu al', w / 2, dy + 10, { boyut: 28, agirlik: 800, hiza: 'orta', renk: R.murekkep });
    else if (o > 0.4) { c.yazi('Ödendi', w / 2 + 20, dy + 10, { boyut: 28, agirlik: 800, hiza: 'orta', renk: R.murekkep }); c.simge('onay', w / 2 - 72, dy - 17, 34, R.murekkep, 3.2); }
    else c.yazi(para(440) + ' öde', w / 2, dy + 10, { boyut: 28, agirlik: 800, hiza: 'orta', renk: R.murekkep });
  });
  for (const [x, y, u] of p.dok || []) dokunus(c, x, y, u, 40);
}

// ————————————————————————————————————————————————————————————————————————————————
// 7. bölüm — kapanış kartı
// ————————————————————————————————————————————————————————————————————————————————
/**
 * Son kare: siyah zemin, özgün Rango logosu, “İşletmeni ücretsiz ekle” ve adres. Tam kare tasarım ölçüsünde (1080 × 1920).
 * p: { zemin: 0..1, logo: 0..1, cizim: 0..1 (R harfinin çizilmesi), dugme: 0..1, adres: 0..1 }
 */
export function kapanisKarti(c, p = {}) {
  const g = c.g, z = clamp(p.zemin ?? 1);
  if (z > 0) {
    g.save(); g.globalAlpha = z; g.fillStyle = R.murekkep; g.fillRect(0, 0, 1080, 1920);
    const gr = g.createRadialGradient(540, 820, 60, 540, 820, 900); gr.addColorStop(0, 'rgba(212,175,55,0.10)'); gr.addColorStop(0.5, 'rgba(212,175,55,0.03)'); gr.addColorStop(1, 'rgba(212,175,55,0)'); g.fillStyle = gr; g.fillRect(0, 0, 1080, 1920);
    g.restore();
  }
  const l = clamp(p.logo ?? 1);
  if (l > 0) c.ile({ alfa: clamp(l * 2), olcek: lerp(0.9, 1, yumusak(l)), merkez: [540, 720] }, () => c.logo(540, 720, 150, { cizim: clamp(p.cizim ?? 1) }));
  const d = clamp(p.dugme ?? 1);
  if (d > 0) c.ile({ alfa: clamp(d * 2.2), olcek: lerp(0.84, 1, geri(d * 1.15)), merkez: [540, 968] }, () => {
    c.kutu(540 - 390, 968 - 68, 780, 136, 68, { dolgu: R.altin, golge: 0.5 });
    c.yazi('İşletmeni ücretsiz ekle', 540, 968 + 21, { boyut: 60, agirlik: 800, hiza: 'orta', renk: R.murekkep, aralik: -0.01 });
  });
  const a = clamp(p.adres ?? 1);
  if (a > 0) c.ile({ alfa: clamp(a * 2), y: (1 - yumusak(a)) * 16 }, () => c.yazi('rango.com.tr/isletmeler-icin', 540, 1128, { boyut: 46, agirlik: 600, hiza: 'orta', renk: R.beyaz }));
}
