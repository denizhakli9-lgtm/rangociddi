// Google Play görselleri, 2. adım: `yakala.cjs android`'in ham ekranlarından üç çıktı üretir:
//   magaza/android/ekran-goruntuleri/*.png  1080 × 1920: başlık, Android telefon çerçevesi ve büyüteç
//   magaza/android/sade-ekranlar/*.png      1080 × 1920: aynı ekranlar başlıksız, çerçevesiz (durum çubuğu dahil)
//   magaza/android/one-cikan-grafik.png     1024 × 500: öne çıkan grafik (başlık, iki telefon, büyüteç)
//
//   node magaza/uret/birlestir-android.cjs          (hepsi)
//   node magaza/uret/birlestir-android.cjs 03       (yalnızca adı 03 ile başlayan ekran görüntüsü ve sade ekran)
//
// Playwright gerekir; kurulum ve çalıştırma yakala.cjs'nin başında. Metinler App Store görselleriyle
// (birlestir-ios.cjs) aynı. Slogan ("Hayat yoğun, randevu kolay") bilerek
// tek bir sektörün adını anmıyor; 01'in alt yazısı ve öne çıkan grafiğin düğmeleri yalnızca bugün uygulamada
// gerçekten randevu alınabilen kategorileri sayıyor (örnek işletmeler ve hizmeti olmayan işletmeler sayılmaz;
// sağlık, spor, eğitim ve evcil hayvanda henüz yok).
//
// DİKKAT: büyüteçlerin `crop` (uygulama dp'si, boşluk dahil), `kMax` (en çok büyütme) ve `dy` (dikey kaydırma,
// poster px'i) değerleri 21 Aralık 2026 çekimine (İzmir / Göztepe) göre ayarlandı: her olası değer yakala.cjs'nin
// ölçtüğü satırlara karşı denendi ve hiçbir uyarı vermeyen, boşlukları en dengeli olan seçildi. Betik her posterde
// birlestir-ios.cjs'deki gibi UYARI yazar (büyüteç kenarının telefondaki bir yazıyı kesmesi ya da ona yapışması,
// kırpıntı kenarının bir yazıyı kesmesi, bir kart kenarının kırpıntının içinde ince bir şerit olarak görünmesi) ve
// hata koduyla biter; DRY=1 ile görsel çizmeden yalnızca uyarıları yazar. Öne çıkan grafiğin kesiti ve telefonlarının
// konumu feature() içinde aynı çekime göre ayarlı. Yeni bir çekimden sonra uyarıları gider, her görseli (öne çıkan
// grafik dahil) açıp kontrol et. `crop` verilmeyen görselde yakala.cjs'nin ölçtüğü kutu kullanılır.
const { chromium } = require('playwright');
const { pathToFileURL } = require('url');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = process.env.RAW || path.join(os.tmpdir(), 'rango-android-ham');
const ROOT = path.join(__dirname, '..', 'android');
const OUT = process.env.OUT || ROOT;
const FONTS = path.join(__dirname, '..', '..', 'node_modules', '@fontsource-variable', 'figtree', 'files');
const metaFile = path.join(DIR, 'meta.json');
if (!fs.existsSync(metaFile)) throw new Error(`${metaFile} yok: önce yakala.cjs android'i çalıştır (RAW aynı klasör olmalı)`);
const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
// A file:// URL, so a project folder whose path has spaces still loads the font.
const fontUrl = (file) => pathToFileURL(path.join(FONTS, file)).href;

const SHOTS = [
  { name: '01-kesfet', accent: '#be1e5a', bg: '#fce9f0', eyebrow: 'Keşfet', title: 'Hayat yoğun,<br>randevu kolay', sub: 'Kuaförden masaja, manikürden kişisel&nbsp;gelişime: Boş saati gör, randevunu al.',
    crop: { x: 12, y: 332, w: 336, h: 156 }, kMax: 0.88, dy: 0 },
  // The "Mahallende neler var?" list; the callout is its first row (same text as the App Store set).
  { name: '02-mahallende', accent: '#2450d6', bg: '#e6edff', eyebrow: 'Çevrende', title: 'Hem yakın<br>hem müsait', sub: 'Hangi işletme kaç km ötede,<br>bugün saat kaçta boş: hepsi bir bakışta.',
    crop: { x: 18, y: 259, w: 324, h: 95 }, dy: -12.5 },
  { name: '03-arama', accent: '#0b7772', bg: '#dcf3ef', eyebrow: 'Ara', title: 'Aradığın hizmeti<br>hemen bul', sub: 'Fiyatları ve ilk müsait saatleri yan yana karşılaştır.',
    crop: { x: 8, y: 387, w: 344, h: 146 }, dy: -24.5, softShadow: true },
  { name: '04-isletme', accent: '#c2410c', bg: '#ffeadb', eyebrow: 'İşletme sayfası', title: 'Gitmeden önce<br>her şeyi bil', sub: 'Adres, yol tarifi, uzmanlar ve ilk müsait saat tek sayfada.',
    crop: { x: 10, y: 434, w: 340, h: 92 }, kMax: 0.74, dy: 0 },
  { name: '05-hizmetler', accent: '#1a7f45', bg: '#e1f4e7', eyebrow: 'Hizmetler', title: 'Fiyatlar<br>baştan belli', sub: 'Her hizmetin süresi, fiyatı ve kaporası net. Sürpriz yok.',
    crop: { x: 21, y: 173, w: 318, h: 117 }, kMax: 0.8, dy: 0 },
  { name: '06-saat-sec', accent: '#131519', bg: '#f5f5f2', eyebrow: 'Randevu', title: 'Boş saati seç,<br>randevun hazır', sub: 'Yalnızca gerçekten boş olan saatler gösterilir.',
    crop: { x: 2, y: 310, w: 356, h: 56 }, kMax: 0.9, dy: -3.5 },
  { name: '07-arama-koyu', accent: '#f58db4', bg: '#131519', eyebrow: 'Koyu tema', title: 'Gece de<br>göz yormaz', sub: 'Koyu temayla aynı kolaylık, daha rahat bir görünüm.', dark: true },
  // For service providers (the only one that is not for customers): the business sign-up screen and its three steps.
  // "Katılmak ücretsiz" is true (no membership or monthly fee); do not say providing services is free: Rango takes a
  // commission on completed bookings (see the "İşletmeler için" page).
  { name: '08-isletme-ol', accent: '#8f6a0c', bg: '#faf1d9', eyebrow: 'Hizmet verenler için', title: 'İşinde iyiysen,<br>yerin Rango’da', sub: 'Kuaförden özel ders hocasına, 81 ilde herkes başvurabilir. Katılmak ücretsiz.',
    crop: { x: 20, y: 403, w: 320, h: 174 }, kMax: 0.8, dy: -7.5 },
];

// The phone screen is drawn in dp (360 × 640: 24 dp status bar, 592 dp app capture, 24 dp gesture bar).
const DEV_W = 360, DEV_H = 640, STATUS = 24, APP_H = 592, NAV = 24;

const fontFaces = `
  @font-face{font-family:Figtree;font-weight:300 900;src:url("${fontUrl('figtree-latin-wght-normal.woff2')}") format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
  @font-face{font-family:Figtree;font-weight:300 900;src:url("${fontUrl('figtree-latin-ext-wght-normal.woff2')}") format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:Figtree,sans-serif;position:relative;overflow:hidden;-webkit-font-smoothing:antialiased}`;

// Android status bar icons: Wi-Fi, mobile signal, battery.
const statusIcons = (c) => `
  <svg width="15" height="12" viewBox="0 0 15 12" fill="${c}"><path d="M7.5 12 0 2.6C2 1 4.6 0 7.5 0S13 1 15 2.6L7.5 12Z"/></svg>
  <svg width="12" height="12" viewBox="0 0 12 12" fill="${c}"><path d="M12 0v12H0L12 0Z"/></svg>
  <svg width="8" height="13" viewBox="0 0 8 13" fill="${c}"><rect x="2.5" y="0" width="3" height="1.6" rx=".5"/><rect x="0" y="1.4" width="8" height="11.6" rx="1.4"/></svg>`;

/** The phone's screen in dp: status bar, app capture, gesture bar. Used inside the frame and for the plain screens. */
function screen(shot) {
  const dark = !!shot.dark;
  const ink = dark ? '#ffffff' : '#1b1b1f';
  // The app paints the status bar in the page colour (src/lib/native.ts).
  const top = dark ? '#0d0f13' : '#ffffff', bottom = top;
  return `
    <div style="position:absolute;left:0;top:0;width:${DEV_W}px;height:${STATUS}px;background:${top}">
      <div style="position:absolute;left:16px;top:5px;font-size:12.5px;font-weight:600;letter-spacing:.01em;color:${ink}">14:27</div>
      <div style="position:absolute;right:14px;top:6px;display:flex;align-items:center;gap:6px">${statusIcons(ink)}</div>
    </div>
    <img src="${shot.name}.png" style="position:absolute;left:0;top:${STATUS}px;width:${DEV_W}px;height:${APP_H}px;display:block">
    <!-- The see-through tab bar shows page content under its labels: fade it out into the solid gesture bar. -->
    <div style="position:absolute;left:0;top:${STATUS + APP_H - 12}px;width:${DEV_W}px;height:12px;background:linear-gradient(to bottom,${bottom}00,${bottom} 80%)"></div>
    <div style="position:absolute;left:0;top:${STATUS + APP_H}px;width:${DEV_W}px;height:${NAV}px;background:${bottom}">
      <i style="position:absolute;left:${(DEV_W - 108) / 2}px;bottom:9px;width:108px;height:4px;border-radius:2px;background:${ink};opacity:.85"></i>
    </div>`;
}

/** An Android phone (black frame, punch-hole camera) at `left`/`top`, its screen zoomed by `s`. */
function phone(shot, m, { left, top, s, bezel }) {
  const dark = !!shot.dark;
  const sw = DEV_W * s, sh = DEV_H * s, radius = 26 * s;
  return `
  <div style="position:absolute;left:${left}px;top:${top}px;width:${sw + 2 * bezel}px;height:${sh + 2 * bezel}px;border-radius:${radius + bezel}px;background:#121316;
    box-shadow:0 0 0 1.2px ${dark ? '#4a4d55' : '#4b4e55'} inset, 0 24px 48px -18px rgba(15,20,30,${dark ? '.6' : '.35'}), 0 10px 20px -10px rgba(15,20,30,.25)">
    <div style="position:absolute;right:-2px;top:${(sh + 2 * bezel) * 0.2}px;width:2.5px;height:${46 * s}px;border-radius:2px;background:#26272c"></div>
    <div style="position:absolute;right:-2px;top:${(sh + 2 * bezel) * 0.34}px;width:2.5px;height:${26 * s}px;border-radius:2px;background:#26272c"></div>
    <div style="position:absolute;left:${bezel}px;top:${bezel}px;width:${sw}px;height:${sh}px;border-radius:${radius}px;overflow:hidden">
      <div style="position:absolute;left:0;top:0;width:${DEV_W}px;height:${DEV_H}px;zoom:${s}">
        ${screen(shot)}
        <div style="position:absolute;left:${DEV_W / 2 - 5}px;top:7px;width:10px;height:10px;border-radius:50%;background:#050506"></div>
      </div>
    </div>
  </div>`;
}

// The poster callout's crop (app dp), zoom k (poster px per dp) and box (poster px), as callout() draws it.
function geometry(shot, m) {
  if (!m.callout && !shot.crop) return null;
  const PAD = m.callout && m.callout.h < 40 ? 10 : 8;
  const c = shot.crop || { x: m.callout.x - PAD, y: m.callout.y - PAD, w: m.callout.w + 2 * PAD, h: m.callout.h + 2 * PAD };
  const B = 2, EB = shot.extraBottom || 0;
  const k = Math.min(shot.kMax || 1.25, 316 / c.w);
  const ow = c.w * k + 2 * B, oh = c.h * k + 2 * B + EB;
  const centerY = P.PHONE_TOP + P.BEZEL + (STATUS + c.y + c.h / 2) * P.S + (shot.dy || 0);
  const topY = Math.max(P.PHONE_TOP + 40, Math.min(P.H - 10 - oh, centerY - oh / 2));
  return { c, k, B, EB, ow, oh, topY };
}

// What a reader would see as a flaw (as in birlestir-ios.cjs): a callout edge cutting a line of text or a small control
// on the phone, a line glued to an edge (closer than GLUE poster px), the crop's edge cutting a line, or a card's edge
// showing as a sliver just inside the crop or glued just outside the callout. Lines and boxes come from yakala.cjs.
const GLUE = 3;
function problems(shot, m) {
  const g = geometry(shot, m);
  if (!g) return [];
  if (!m.lines || !m.free) return ['meta.json satır kutularını içermiyor: yakala.cjs android ile yeniden çek'];
  // What one sees: the header's and bars' own lines, and the page's lines between the header and the bars (the
  // page scrolls under them, so a line or card wholly behind a bar is not visible).
  const [eTop, eBottom] = m.edges;
  const key = (x) => x.join();
  const page = new Set(m.free.map(key));
  const lines = m.lines.filter((x) => !page.has(key(x)) || (x[1] >= eTop && x[3] <= eBottom));
  const boxes = (m.boxes || []).filter((x) => x[1] < eBottom + 1 && x[3] > eTop - 1);
  const out = [];
  const fmt = (v) => v.toFixed(1);
  const S = P.S;
  const appY = (py) => (py - P.PHONE_TOP - P.BEZEL) / S - STATUS;
  const top = appY(g.topY), bottom = appY(g.topY + g.oh);
  for (const [, t, , b] of lines) {
    if (b <= 0 || t >= APP_H) continue;
    for (const [e, side] of [[top, 'üst'], [bottom, 'alt']]) {
      if (t < e && b > e) out.push(`büyütecin ${side} kenarı telefondaki bir satırı kesiyor (satır ${fmt(t)}–${fmt(b)} dp, kenar ${fmt(e)})`);
    }
    if (b <= top && (top - b) * S < GLUE) out.push(`telefondaki bir satır büyütecin üst kenarına yapışık (${fmt((top - b) * S)} px)`);
    if (t >= bottom && (t - bottom) * S < GLUE) out.push(`telefondaki bir satır büyütecin alt kenarına yapışık (${fmt((t - bottom) * S)} px)`);
  }
  const { c, k } = g;
  const r = c.x + c.w, d = c.y + c.h;
  for (const [l, t, rr, b] of lines) {
    if (!(l < r && rr > c.x && t < d && b > c.y)) continue;
    if (t < c.y) out.push(`kırpıntının üst kenarı bir satırı kesiyor (${fmt(t)}–${fmt(b)} dp)`);
    else if ((t - c.y) * k < GLUE) out.push(`bir satır kırpıntının üst kenarına yapışık (${fmt((t - c.y) * k)} px)`);
    if (b > d) out.push(`kırpıntının alt kenarı bir satırı kesiyor (${fmt(t)}–${fmt(b)} dp)`);
    else if ((d - b) * k + g.EB < GLUE) out.push(`bir satır kırpıntının alt kenarına yapışık (${fmt((d - b) * k + g.EB)} px)`);
    if (l < c.x) out.push(`kırpıntının sol kenarı bir satırı kesiyor (x ${fmt(l)}–${fmt(rr)} dp)`);
    else if ((l - c.x) * k < GLUE) out.push(`bir satır kırpıntının sol kenarına yapışık (${fmt((l - c.x) * k)} px)`);
    if (rr > r) out.push(`kırpıntının sağ kenarı bir satırı kesiyor (x ${fmt(l)}–${fmt(rr)} dp)`);
    else if ((r - rr) * k < GLUE) out.push(`bir satır kırpıntının sağ kenarına yapışık (${fmt((r - rr) * k)} px)`);
  }
  for (const [l, t, rr, b] of boxes) {
    const xs = l < r && rr > c.x, ys = t < d && b > c.y;
    if (xs) for (const y of [t, b]) {
      if (y > c.y && y < d && Math.min(y - c.y, d - y) * k < GLUE) out.push(`bir kartın kenarı kırpıntının ${y - c.y < d - y ? 'üst' : 'alt'} kenarına yapışık (${fmt(Math.min(y - c.y, d - y) * k)} px)`);
    }
    if (ys) for (const x of [l, rr]) {
      if (x > c.x && x < r && Math.min(x - c.x, r - x) * k < GLUE) out.push(`bir kartın kenarı kırpıntının ${x - c.x < r - x ? 'sol' : 'sağ'} kenarına yapışık (${fmt(Math.min(x - c.x, r - x) * k)} px)`);
    }
    if (t >= bottom && (t - bottom) * S < GLUE && b < APP_H) out.push(`telefondaki bir kartın üst kenarı büyütecin alt kenarına yapışık (${fmt((t - bottom) * S)} px)`);
    if (b <= top && (top - b) * S < GLUE && t > 0) out.push(`telefondaki bir kartın alt kenarı büyütecin üst kenarına yapışık (${fmt((top - b) * S)} px)`);
  }
  return [...new Set(out)];
}
const summary = (shot, m) => {
  const g = geometry(shot, m);
  return g ? `k ${g.k.toFixed(3)}, büyüteç ${g.ow.toFixed(0)}×${g.oh.toFixed(0)} px, telefon dp ${((g.topY - P.PHONE_TOP - P.BEZEL) / P.S - STATUS).toFixed(1)}–${((g.topY + g.oh - P.PHONE_TOP - P.BEZEL) / P.S - STATUS).toFixed(1)}` : 'büyüteç yok';
};

/** The enlarged copy of one element, placed over the phone where that element is. */
// `width` and `top` (canvas px) place it exactly instead (the feature graphic).
function callout(shot, m, { phoneTop, bezel, s, canvasW, canvasH, maxW, kMax = 1.25, left: fixedLeft, width, top }) {
  if (!m.callout && !shot.crop) return '';
  const PAD = m.callout && m.callout.h < 40 ? 10 : 8;
  const c = shot.crop || { x: m.callout.x - PAD, y: m.callout.y - PAD, w: m.callout.w + 2 * PAD, h: m.callout.h + 2 * PAD };
  const B = 2, EB = shot.extraBottom || 0;
  const k = width ? (width - 2 * B) / c.w : Math.min(shot.kMax || kMax, maxW / c.w);    // canvas px per app dp
  const cw = c.w * k, ch = c.h * k, ow = cw + 2 * B, oh = ch + 2 * B + EB;
  const centerY = phoneTop + bezel + (STATUS + c.y + c.h / 2) * s + (shot.dy || 0);
  const topY = top ?? Math.max(phoneTop + 40, Math.min(canvasH - 10 - oh, centerY - oh / 2));
  const left = fixedLeft ?? (canvasW - ow) / 2;
  const dark = !!shot.dark;
  return `
  <div style="position:absolute;left:${left}px;top:${topY}px;width:${ow}px;height:${oh}px;border:${B}px solid ${shot.accent};border-radius:14px;overflow:hidden;background:${dark ? '#0d0f13' : '#fff'};
    box-shadow:${shot.softShadow ? '0 5px 12px -5px rgba(15,20,30,.22)' : '0 14px 32px -10px rgba(15,20,30,.35),0 3px 8px -3px rgba(15,20,30,.18)'}">
    <div style="position:absolute;left:0;top:0;width:${cw}px;height:${ch}px;background:url(${shot.name}.png) no-repeat;background-size:${DEV_W * k}px auto;background-position:${-c.x * k}px ${-c.y * k}px"></div>
  </div>`;
}

const textBlock = (shot, { eyebrow, h1, p, gap1, gap2, maxW }) => {
  const dark = !!shot.dark;
  return `
    <div style="display:flex;align-items:center;gap:7px;font-size:${eyebrow}px;font-weight:700;letter-spacing:.14em;color:${shot.accent}">
      <i style="width:${eyebrow * 0.55}px;height:${eyebrow * 0.55}px;border-radius:50%;background:${shot.accent}"></i>${shot.eyebrow.toLocaleUpperCase('tr-TR')}</div>
    <h1 style="margin-top:${gap1}px;font-size:${h1}px;line-height:1.06;font-weight:800;letter-spacing:-.025em;color:${dark ? '#ffffff' : '#131519'}">${shot.title}</h1>
    ${p ? `<p style="margin-top:${gap2}px;font-size:${p}px;line-height:1.45;font-weight:500;text-wrap:balance;max-width:${maxW}px;color:${dark ? '#b8bcc4' : '#4a4f57'}">${shot.sub}</p>` : ''}`;
};

// Store screenshot: 360 × 640 CSS px at DPR 3 → 1080 × 1920.
const P = { W: 360, H: 640, S: 0.63, BEZEL: 7 };
P.PHONE_W = DEV_W * P.S + 2 * P.BEZEL;
P.PHONE_H = DEV_H * P.S + 2 * P.BEZEL;
P.PHONE_LEFT = (P.W - P.PHONE_W) / 2;
P.PHONE_TOP = P.H - P.PHONE_H - 14;

function poster(shot) {
  const m = meta[shot.name];
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${fontFaces}
  html,body{width:${P.W}px;height:${P.H}px}
  body{background:${shot.bg}}
  </style></head><body>
  <div style="position:absolute;left:24px;right:24px;top:40px">${textBlock(shot, { eyebrow: 10.5, h1: 31, p: 13, gap1: 10, gap2: 11, maxW: 300 })}</div>
  ${phone(shot, m, { left: P.PHONE_LEFT, top: P.PHONE_TOP, s: P.S, bezel: P.BEZEL })}
  ${callout(shot, m, { phoneTop: P.PHONE_TOP, bezel: P.BEZEL, s: P.S, canvasW: P.W, canvasH: P.H, maxW: 316 })}
  </body></html>`;
}

// Plain screen: the phone's screen alone, 360 × 640 dp at DPR 3 → 1080 × 1920.
function plain(shot) {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${fontFaces}
  html,body{width:${DEV_W}px;height:${DEV_H}px}
  </style></head><body>${screen(shot)}</body></html>`;
}

// Feature graphic: 512 × 250 CSS px at DPR 2 → 1024 × 500. Title on the left; on the right the time picker on the
// back phone and "Mahallende neler var?" on the front one, with its first row (distance, today's free time) enlarged.
const FEATURE = { accent: '#be1e5a', bg: '#fce9f0', eyebrow: 'Semtindeki hizmetler', title: 'Hayat yoğun,<br>randevu kolay' };
const CHIPS = ['Kuaför', 'Berber', 'Manikür', 'Masaj', 'Kişisel Gelişim'];   // only categories bookable in the app today
function feature() {
  const back = SHOTS.find((x) => x.name === '06-saat-sec');
  const front = SHOTS.find((x) => x.name === '02-mahallende');
  const s = 0.29, bezel = 5, phoneW = DEV_W * s + 2 * bezel;
  // Side by side: the front phone covers only the back phone's right bezel, so no phone edge crosses any content.
  const frontLeft = 512 - 24 - phoneW;
  const backLeft = frontLeft - phoneW + bezel;
  // The enlarged row spans both phones (its crop is the row card with its padding). Both phones are whole on the
  // canvas. Where its top edge falls, in app dp (21 Dec 2026 capture, found by searching every position against the
  // lines yakala.cjs measured, at least 4 dp clear of any line):
  //   front phone: dp 192, between the section's intro text and the filter chips; its bottom edge (~444) falls
  //                between the second and third rows, and the box hides the original row.
  //   back phone:  dp 120, between the step bar and the dates; its bottom edge (~372) falls between the
  //                afternoon times and the "AKŞAM" heading.
  const crop = { x: 16, y: 255, w: 328, h: 103 };
  const cTop = 91.5;
  const frontPos = { left: frontLeft, top: cTop - bezel - (STATUS + 192) * s, s, bezel };
  const backPos = { left: backLeft, top: cTop - bezel - (STATUS + 120) * s, s, bezel };
  const chip = (t) => `<span style="display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 9px;border-radius:10px;background:#fff;font-size:8.5px;font-weight:600;color:#131519;box-shadow:0 1px 2px rgba(15,20,30,.06)"><i style="width:4.5px;height:4.5px;border-radius:50%;background:${FEATURE.accent}"></i>${t}</span>`;
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${fontFaces}
  html,body{width:512px;height:250px}
  body{background:${FEATURE.bg}}
  </style></head><body>
  <div style="position:absolute;left:34px;top:40px;width:250px">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:22px">
      <svg width="24" height="24" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#131519"/><path d="M22 47V17h11.5a8.5 8.5 0 0 1 0 17H22m11 0l10 13" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <span style="font-size:17px;font-weight:700;letter-spacing:-.01em;color:#131519">Rango</span>
    </div>
    ${textBlock(FEATURE, { eyebrow: 8, h1: 27, gap1: 7 })}
    <div style="margin-top:13px;display:flex;flex-wrap:wrap;gap:5px;width:215px">${CHIPS.map(chip).join('')}<span style="display:inline-flex;align-items:center;height:20px;padding:0 4px;font-size:8.5px;font-weight:600;color:#4a4f57">ve daha fazlası</span></div>
  </div>
  ${phone(back, meta[back.name], backPos)}
  ${phone(front, meta[front.name], frontPos)}
  ${callout({ ...front, crop, accent: FEATURE.accent }, meta[front.name], { phoneTop: frontPos.top, bezel, s, canvasW: 512, canvasH: 250, left: backPos.left, width: frontPos.left + phoneW - backPos.left, top: cTop })}
  </body></html>`;
}

async function render(page, file, html, out, size) {
  fs.writeFileSync(file, html);
  await page.setViewportSize(size);
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await page.waitForTimeout(200);
  const ok = await page.evaluate(() => document.fonts.check('800 20px Figtree') && document.fonts.check('600 12px Figtree'));
  if (!ok) throw new Error(`${path.basename(out)}: Figtree yazı tipi yüklenmedi (npm ci yapıldı mı?)`);
  await page.screenshot({ path: out });
  console.log(path.relative(process.cwd(), out), 'tamam');
}

(async () => {
  const only = process.argv[2];
  const shots = SHOTS.filter((x) => !only || x.name.startsWith(only));
  if (!shots.length) throw new Error(`Bu adla görsel yok: ${only} (olanlar: ${SHOTS.map((x) => x.name).join(', ')})`);
  // Check every input before writing anything, so a failed capture never leaves a mix of new and old images.
  const needed = only ? shots : SHOTS;   // a full run also draws the feature graphic from 02 and 06
  const missing = needed.filter((x) => !meta[x.name] || !fs.existsSync(path.join(DIR, `${x.name}.png`))).map((x) => x.name);
  if (missing.length) throw new Error(`Ham ekranı eksik: ${missing.join(', ')}. Önce yakala.cjs android ${missing.join(',')} ile yeniden al.`);
  for (const d of ['ekran-goruntuleri', 'sade-ekranlar']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
  const browser = await chromium.launch();
  const p3 = await browser.newPage({ deviceScaleFactor: 3 });
  for (const shot of shots) {
    const warn = problems(shot, meta[shot.name]);
    console.log(shot.name + ':', summary(shot, meta[shot.name]));
    for (const w of warn) console.log('  UYARI', w);
    if (warn.length) process.exitCode = 1;
    if (process.env.DRY) continue;   // DRY=1: only the warnings, no images
    await render(p3, path.join(DIR, `_${shot.name}.html`), poster(shot), path.join(OUT, 'ekran-goruntuleri', `${shot.name}.png`), { width: P.W, height: P.H });
    await render(p3, path.join(DIR, `_sade-${shot.name}.html`), plain(shot), path.join(OUT, 'sade-ekranlar', `${shot.name}.png`), { width: DEV_W, height: DEV_H });
  }
  if (!only) {
    const p2 = await browser.newPage({ deviceScaleFactor: 2 });
    await render(p2, path.join(DIR, '_one-cikan.html'), feature(), path.join(OUT, 'one-cikan-grafik.png'), { width: 512, height: 250 });
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
