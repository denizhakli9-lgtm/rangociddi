// Grafik katmanı: altyazı, panel ekranları, yazılar, logo. 2D tuvale çizilir ve son geçişte görüntünün
// üstüne olduğu gibi (renk ve keskinlik bozulmadan) bindirilir. Ölçüler 1080 × 1920 tasarım birimindedir;
// çıktı çözünürlüğüne (2160 × 3840) çizim sırasında ölçeklenir.
import * as THREE from 'three';
import { clamp, lerp, E, oran } from './arac.js';

export const R = {
  murekkep: '#080808', komur: '#151515', kart: '#1B1B1B', kart2: '#222222', cizgi: 'rgba(255,255,255,0.09)',
  altin: '#D4AF37', altinAcik: '#E9CC6A', altinKoyu: '#A8892A', beyaz: '#FFFFFF', sis: '#B4B4B4', sis2: '#8A8A8A', sis3: '#5E5E5E',
  yesil: '#58C58B', kirmizi: '#E5484D', pembe: '#F0679D',
};
const YT = 'Figtree, system-ui, sans-serif', YB = '"Rango Display", Georgia, serif';
const R_YOL = new Path2D('M22 47V17h11.5a8.5 8.5 0 0 1 0 17H22m11 0l10 13');

/** Bir 2D bağlam üzerinde çizim yardımcıları (ekran katmanı ve 3D telefon ekranı dokuları ortak kullanır). */
export class Cizim {
  constructor(g) { this.g = g; }

  yaziTipi(o = {}) { const g = this.g; g.font = `${o.agirlik ?? 600} ${o.boyut ?? 40}px ${o.baslik ? YB : YT}`; g.letterSpacing = `${(o.aralik ?? 0) * (o.boyut ?? 40)}px`; }
  olc(m, o = {}) { this.yaziTipi(o); return this.g.measureText(m).width; }

  /** Tek satır yazı. hiza: 'sol' | 'orta' | 'sag'; y taban çizgisidir. */
  yazi(m, x, y, o = {}) {
    const g = this.g; this.yaziTipi(o);
    g.textAlign = { sol: 'left', orta: 'center', sag: 'right' }[o.hiza || 'sol']; g.textBaseline = o.taban || 'alphabetic';
    g.globalAlpha *= o.alfa ?? 1;
    if (o.golge) { g.shadowColor = `rgba(0,0,0,${o.golge})`; g.shadowBlur = 18; g.shadowOffsetY = 3; }
    if (o.kontur) { g.strokeStyle = o.konturRenk || 'rgba(0,0,0,0.6)'; g.lineWidth = o.kontur; g.lineJoin = 'round'; g.strokeText(m, x, y); }
    g.fillStyle = o.renk || R.beyaz; g.fillText(m, x, y);
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0; g.globalAlpha /= o.alfa ?? 1;
    return g.measureText(m).width;
  }

  /** Parçalı tek satır: [[metin, {renk, agirlik…}], …] yan yana yazılır. Toplam genişliği döner. */
  parcali(parcalar, x, y, o = {}) {
    let w = 0; for (const [m, po] of parcalar) w += this.olc(m, { ...o, ...po });
    let cx = o.hiza === 'orta' ? x - w / 2 : o.hiza === 'sag' ? x - w : x;
    for (const [m, po] of parcalar) { cx += this.yazi(m, cx, y, { ...o, ...po, hiza: 'sol' }); }
    return w;
  }

  /** Metni en çok `gen` genişliğinde satırlara böler. */
  satirla(m, gen, o = {}) {
    this.yaziTipi(o); const g = this.g, out = []; let s = '';
    for (const k of m.split(' ')) { const d = s ? s + ' ' + k : k; if (g.measureText(d).width > gen && s) { out.push(s); s = k; } else s = d; }
    if (s) out.push(s); return out;
  }

  kutu(x, y, w, h, r = 0, o = {}) {
    const g = this.g; g.beginPath(); g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
    g.globalAlpha *= o.alfa ?? 1;
    if (o.golge) { g.shadowColor = `rgba(0,0,0,${o.golge})`; g.shadowBlur = o.golgeYay ?? 40; g.shadowOffsetY = o.golgeY ?? 14; }
    if (o.dolgu) { g.fillStyle = o.dolgu; g.fill(); }
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
    if (o.cizgi) { g.strokeStyle = o.cizgi; g.lineWidth = o.kalinlik ?? 1.5; g.stroke(); }
    g.globalAlpha /= o.alfa ?? 1;
  }

  daire(x, y, r, o = {}) { const g = this.g; g.beginPath(); g.arc(x, y, r, 0, 7); if (o.dolgu) { g.fillStyle = o.dolgu; g.fill(); } if (o.cizgi) { g.strokeStyle = o.cizgi; g.lineWidth = o.kalinlik ?? 2; g.stroke(); } }
  cizgi(x0, y0, x1, y1, o = {}) { const g = this.g; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.strokeStyle = o.renk || R.cizgi; g.lineWidth = o.kalinlik ?? 1.5; g.lineCap = o.uc || 'round'; g.setLineDash(o.kesik || []); g.stroke(); g.setLineDash([]); }

  /** fn'i saydamlık ve dönüşümle çalıştırır: { alfa, x, y, olcek, donme, merkez:[cx,cy] }. */
  ile(o, fn) {
    const g = this.g; g.save();
    if (o.alfa != null) g.globalAlpha *= clamp(o.alfa);
    const [cx, cy] = o.merkez || [0, 0];
    g.translate((o.x || 0) + cx, (o.y || 0) + cy); if (o.donme) g.rotate(o.donme); if (o.olcek != null) g.scale(o.olcek, o.olcekY ?? o.olcek); g.translate(-cx, -cy);
    if (o.kirp) { g.beginPath(); g.roundRect(o.kirp[0], o.kirp[1], o.kirp[2], o.kirp[3], o.kirp[4] || 0); g.clip(); }
    fn(); g.restore();
  }

  /** Rango monogramı (uygulama simgesiyle aynı çizim). boyut: kenar uzunluğu. cizim: R harfinin çizilme oranı. */
  marka(x, y, boyut, { cizim = 1, cerceve = 1, zemin = '#0a0a0a' } = {}) {
    const g = this.g, k = boyut / 64; g.save(); g.translate(x, y); g.scale(k, k);
    g.beginPath(); g.roundRect(0, 0, 64, 64, 15); g.fillStyle = zemin; g.fill();
    g.globalAlpha *= 0.35 * cerceve; g.beginPath(); g.roundRect(4.5, 4.5, 55, 55, 11); g.strokeStyle = R.altin; g.lineWidth = 1.5; g.stroke(); g.globalAlpha /= 0.35 * cerceve || 1;
    g.strokeStyle = R.altin; g.lineWidth = 4.5; g.lineCap = 'round'; g.lineJoin = 'round';
    if (cizim < 1) { g.setLineDash([110 * cizim, 200]); }
    if (cizim > 0) g.stroke(R_YOL); g.setLineDash([]); g.restore();
  }

  /** Yazı markası: "Rango" + altın nokta. boyut: yazı boyutu; (x, y) sol taban çizgisi. Genişliği döner. */
  yaziMarka(x, y, boyut, { renk = R.beyaz, hiza = 'sol', nokta = 1 } = {}) {
    const o = { baslik: true, agirlik: 600, boyut, aralik: -0.01 };
    const w = this.olc('Rango', o) + this.olc('.', o);
    const x0 = hiza === 'orta' ? x - w / 2 : x;
    const a = this.yazi('Rango', x0, y, { ...o, renk });
    this.yazi('.', x0 + a, y, { ...o, renk: R.altin, alfa: nokta });
    return w;
  }

  /** Tam logo (monogram + yazı markası), ortalanmış. boyut: yazı boyutu. */
  logo(cx, cy, boyut, o = {}) {
    const mk = boyut * 56 / 48, bos = boyut * 10 / 48, yo = { baslik: true, agirlik: 600, boyut, aralik: -0.01 };
    const tw = this.olc('Rango', yo) + this.olc('.', yo), w = mk + bos + tw, x0 = cx - w / 2;
    this.marka(x0, cy - mk / 2, mk, o);
    this.yaziMarka(x0 + mk + bos, cy + boyut * 0.33, boyut, o);
    return w;
  }

  // —— küçük simgeler (24 birimlik çizim alanı, çizgi simgeler) ——
  simge(ad, x, y, boyut = 24, renk = R.beyaz, kalinlik = 2) {
    const g = this.g, k = boyut / 24; g.save(); g.translate(x, y); g.scale(k, k); g.strokeStyle = renk; g.fillStyle = renk; g.lineWidth = kalinlik; g.lineCap = 'round'; g.lineJoin = 'round';
    const yol = (d, dolu) => { const p = new Path2D(d); dolu ? g.fill(p) : g.stroke(p); };
    switch (ad) {
      case 'onay': yol('M5 12.5l4.5 4.5L19 7.5'); break;
      case 'kalkan': yol('M12 3l7.5 3v5.5c0 4.6-3.1 8.2-7.5 9.5-4.400-1.3-7.5-4.9-7.500-9.5V6z'); break;
      case 'takvim': yol('M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v10a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.500zM4 10h16M8.500 3v4M15.5 3v4'); break;
      case 'zil': yol('M6.500 10a5.500 5.500 0 0 1 11 0c0 5 2 6 2 6h-15s2-1 2-6M10 19a2 2 0 0 0 4 0'); break;
      case 'kisi': yol('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20c.8-3.400 3.700-5 7.500-5s6.700 1.600 7.500 5'); break;
      case 'ekip': yol('M9 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 19.500c.6-3 3-4.500 6.500-4.500s5.900 1.500 6.500 4.500M16 4.800a3.500 3.500 0 0 1 0 6.500M18.500 15.300c1.700.6 2.700 2 3 4.200'); break;
      case 'ara': yol('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4'); break;
      case 'konum': yol('M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z'); break;
      case 'saat': yol('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.500 2'); break;
      case 'yildiz': yol('M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1.100 5.900L12 16.900l-5.300 2.800 1.100-5.900-4.300-4.100 5.900-.8z', true); break;
      case 'ok': yol('M5 12h14M13 6l6 6-6 6'); break;
      case 'arti': yol('M12 5v14M5 12h14'); break;
      case 'telefon': yol('M6.500 3h3l1.500 4.500-2 1.500a12 12 0 0 0 6 6l1.500-2 4.500 1.500v3a2 2 0 0 1-2 2A16.500 16.500 0 0 1 4.500 5a2 2 0 0 1 2-2z'); break;
      case 'kart': yol('M3 7.500A2.500 2.500 0 0 1 5.500 5h13A2.500 2.500 0 0 1 21 7.500v9a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 3 16.500zM3 10h18M7 15h4'); break;
      case 'yukari': yol('M12 19V5M6 11l6-6 6 6'); break;
      case 'asagi': yol('M12 5v14M6 13l6 6 6-6'); break;
      case 'gonder': yol('M21 3L10 14M21 3l-7 18-4-7-7-4z'); break;
      case 'kamera': yol('M3 8.500A2.500 2.500 0 0 1 5.500 6h8A2.500 2.500 0 0 1 16 8.500v7a2.500 2.500 0 0 1-2.500 2.500h-8A2.500 2.500 0 0 1 3 15.500zM16 10.500l5-3v9l-5-3'); break;
      case 'kalp': yol('M12 20s-7-4.400-7-9.800A4.200 4.200 0 0 1 12 7.600a4.200 4.200 0 0 1 7 2.600C19 15.600 12 20 12 20z'); break;
      case 'oynat': yol('M8 5.500v13l11-6.500z', true); break;
      case 'kilit': yol('M7 11V8a5 5 0 0 1 10 0v3M6.500 11h11A1.500 1.500 0 0 1 19 12.500v6a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 5 18.500v-6A1.500 1.500 0 0 1 6.500 11z'); break;
      case 'carpi': yol('M6 6l12 12M18 6L6 18'); break;
      case 'nota': yol('M9 18V5.500l10-2V16M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM19 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z'); break;
    }
    g.restore();
  }

  /** Yuvarlak rozet içinde simge. */
  rozet(ad, cx, cy, r, { zemin = 'rgba(212,175,55,0.14)', renk = R.altin, cizgi = null, kalinlik = 2 } = {}) {
    this.daire(cx, cy, r, { dolgu: zemin, cizgi });
    this.simge(ad, cx - r * 0.55, cy - r * 0.55, r * 1.1, renk, kalinlik);
  }

  /** Hap etiket. Genişliği döner. */
  hap(m, x, y, o = {}) {
    const b = o.boyut ?? 26, yo = { boyut: b, agirlik: o.agirlik ?? 700 }, pw = o.ic ?? b * 0.62, h = o.yuk ?? b * 1.7;
    const w = this.olc(m, yo) + pw * 2 + (o.simge ? b * 1.15 : 0), x0 = o.hiza === 'orta' ? x - w / 2 : o.hiza === 'sag' ? x - w : x;
    this.kutu(x0, y - h / 2, w, h, h / 2, { dolgu: o.zemin ?? 'rgba(212,175,55,0.14)', cizgi: o.cizgi });
    if (o.simge) this.simge(o.simge, x0 + pw * 0.8, y - b * 0.5, b, o.renk ?? R.altin, 2.2);
    this.yazi(m, x0 + pw + (o.simge ? b * 1.15 : 0), y + b * 0.35, { ...yo, renk: o.renk ?? R.altin });
    return w;
  }

  /** Baş harfli yuvarlak avatar. */
  avatar(harf, cx, cy, r, { zemin = '#2A2A2A', renk = R.beyaz, cizgi = 'rgba(255,255,255,0.12)' } = {}) {
    this.daire(cx, cy, r, { dolgu: zemin, cizgi, kalinlik: 1.5 });
    this.yazi(harf, cx, cy + r * 0.36, { boyut: r * 1.0, agirlik: 700, hiza: 'orta', renk });
  }
}

/** Ekranın tamamını kaplayan grafik katmanı. */
export class Arayuz extends Cizim {
  constructor(W, H) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    super(c.getContext('2d'));
    this.c = c; this.W = W; this.H = H; this.k = W / 1080; this.TW = 1080; this.TH = H / this.k;
    this.doku = new THREE.CanvasTexture(c);
    this.doku.generateMipmaps = false; this.doku.minFilter = THREE.LinearFilter; this.doku.magFilter = THREE.LinearFilter;
    this.doku.premultiplyAlpha = true; this.doku.colorSpace = THREE.NoColorSpace;
    this.bos = true; this._kirli = false;
  }

  basla() {
    const g = this.g; g.setTransform(1, 0, 0, 1, 0, 0);
    if (this._kirli) g.clearRect(0, 0, this.W, this.H);
    g.setTransform(this.k, 0, 0, this.k, 0, 0); g.globalAlpha = 1; this.bos = true;
  }
  /** Çizim yapan her plan çağırır (boş katman GPU'ya hiç yüklenmez). */
  kullan() { this.bos = false; this._kirli = true; return this; }
  bitir() { if (!this.bos) this.doku.needsUpdate = true; }

  /** Dünya noktasının ekran konumu (aygıt pikseli). alan: görünümün ekrandaki payı [x0, y0, x1, y1], sol-alt köken. */
  izdusur(kamera, v, alan = [0, 0, 1, 1]) {
    const q = v.clone().project(kamera);
    return [(alan[0] + (q.x * 0.5 + 0.5) * (alan[2] - alan[0])) * this.W, (1 - (alan[1] + (q.y * 0.5 + 0.5) * (alan[3] - alan[1]))) * this.H];
  }
  /** Ekrandaki üç köşeye (sol-üst, sağ-üst, sol-alt; aygıt pikseli) oturan tw × th'lik çizim alanı açar. */
  uclu(a, b, c, tw, th, fn, o = {}) {
    this.kullan(); const g = this.g; g.save();
    g.setTransform((b[0] - a[0]) / tw, (b[1] - a[1]) / tw, (c[0] - a[0]) / th, (c[1] - a[1]) / th, a[0], a[1]);
    g.globalAlpha = clamp(o.alfa ?? 1);
    if (o.yaricap != null) { g.beginPath(); g.roundRect(0, 0, tw, o.kirpYuk ?? th, o.yaricap); g.clip(); }
    fn(this, tw, th); g.restore();
  }
  /**
   * Dünyadaki bir dikdörtgenin (ör. telefon ekranı) üstüne tam hizalı çizim. Kamera yüzeye dik bakıyorsa
   * eşleşme kusursuzdur; ekran içeriği doku yerine keskin grafik katmanından gelir.
   */
  duzlemde(kamera, koseler, tw, th, fn, o = {}) {
    kamera.updateProjectionMatrix(); kamera.updateMatrixWorld(true);
    const [a, b, c] = koseler.map((v) => this.izdusur(kamera, v, o.alan));
    this.uclu(a, b, c, tw, th, fn, o);
    return [a, b, c];
  }

  /**
   * Altyazı: en çok iki satır, Instagram güvenli alanında (blok merkezi ekranın %60,5'i, alt kenar %65'in üstünde).
   * liste: [{ t0, t1, satirlar: ['…', '…'] }]
   */
  altyazi(liste, t) {
    if (!liste) return;
    const a = liste.find((x) => t >= x.t0 && t < x.t1); if (!a) return;
    this.kullan();
    const g = this.g, boyut = 46, sy = 60, yo = { boyut, agirlik: 600 };
    const n = a.satirlar.length, gir = E.cik(oran(a.t0, a.t0 + 0.1, t)), cik = 1 - oran(a.t1 - 0.07, a.t1, t);
    const alfa = Math.min(gir, cik), cy = 1920 * 0.605 + (1 - gir) * 8;
    let enGenis = 0; for (const s of a.satirlar) enGenis = Math.max(enGenis, this.olc(s, yo));
    const w = enGenis + 64, h = n * sy + 34;
    g.save(); g.globalAlpha = alfa;
    this.kutu(540 - w / 2, cy - h / 2, w, h, 26, { dolgu: 'rgba(8,8,8,0.74)' });
    a.satirlar.forEach((s, i) => this.yazi(s, 540, cy - h / 2 + 17 + (i + 0.5) * sy + boyut * 0.345, { ...yo, hiza: 'orta' }));
    g.restore();
  }
}
