// App Store "Başlık ve Arama Sonuçları" görselleri (Ürün Sayfası Bilgileri; iOS 27'den beri isteğe bağlı iki görsel).
// Çıktı: magaza/ios/baslik-ve-arama/, saydamlıksız RGB PNG (renk türü 2, alfa yok):
//   baslik.png, baslik-en.png                      3840 × 1646 (21:9). Sanat güvenli alanı 1646 × 661, x 1097, y 493.
//   arama-sonuclari.png, arama-sonuclari-en.png    3840 × 2560 (3:2). Sanat güvenli alanı 2168 × 1030, x 836, y 765.
// Apple'ın kuralı: önemli her şey güvenli alanda kalır, dışı yalnızca atmosfer. Cihazlar görseli farklı kırpar ve Apple
// simgeyi, adı ve Al düğmesini belgelemediği bir yere bindirir. Fiyat, indirim, adres (URL), ©, "ücretsiz", ödül ve başka
// platformların adı ya da logosu olmaz. Uygulama arayüzü yalnızca gerçek çekimden gelir. Altın rengi eski marka: yok.
//
// Başlık: koyu zemin (simgenin #131519'u), köşelerde simgedeki beş sektör renginin yumuşak ışığı, ortada seçili "14:00"
// (uygulamanın koyu temadaki SlotPicker'ı), "Boş saati gör, / randevunu al." ve simgedeki beş nokta. Güvenli alanın
// sağında ve solunda günün diğer boş saatleri soluklaşarak karanlığa karışır: soldakiler 14:00'ten önce, sağdakiler
// sonra, her saat bir kez, her satır soldan sağa artar, dolu saatler boş kalır. 3840 × 661'lik geniş kırpım hiçbir
// saati ortadan kesmez, dış sütunlar tuvalin kenarından 80 px içeride biter, kare kırpımda saat yok; üstte ve altta
// yaklaşık 150 CSS px'lik şeritte (gezinme çubuğu; simge, ad ve Al düğmesi) hiç saat yok.
// Arama sonuçları: 02 ekran görüntüsünün mavi ailesi. Solda "ÇEVRENDE / Hem yakın hem müsait" (EN: "AROUND YOU /
// Close by, open today."), sağda gerçek 02-mahallende ekranı ve ilk satırı büyüten büyüteç. Liste üçüncü işletmeden
// sonra tamamen silinir (alttaki satırlarda bir kişinin adı var). Halkalardaki beş nokta simgenin beş rengi. İngilizce
// çekim yok: -en sürümünde yalnızca başlık İngilizce, telefondaki arayüz Türkçe.
//
//   NODE_PATH=$(npm root -g) node magaza/uret/birlestir-baslik.cjs           (hepsi)
//   NODE_PATH=$(npm root -g) node magaza/uret/birlestir-baslik.cjs baslik    (yalnızca adı baslik ile başlayanlar)
//
// Çıktı klasörü: OUT (yoksa magaza/ios/baslik-ve-arama); denemeleri depoya yazmadan görmek için geçici bir klasör ver.
// Ham ekranlar ve meta.json: RAW (yoksa os.tmpdir()/rango-ios-ham), "node magaza/uret/yakala.cjs ios" ile alınır
// (kurulum yakala.cjs'nin başında). Yazı tipi node_modules'tan (npm ci). Kontrol görselleri (güvenli alan ve kırpım
// çerçeveleri, kırpımlar, telefon boyunda önizlemeler: -small, -mini) ve ara HTML'ler depoya değil KONTROL klasörüne
// yazılır (yoksa RAW/baslik-kontrol). Sayfalar yarı boyda çizilir, DPR 2 ile çekilir; Chromium'un PNG'si zlib ile
// yeniden RGB olarak yazılır, geri okunup denetlenir (renk türü 2, yalnız IHDR/IDAT/IEND, aynı pikseller, tam boyut).
// Python gerekmez.
//
// Betik şunları denetler ve UYARI yazar: başlıkta güvenli alanın dışında parlak piksel ya da yazı bloğunun güvenli
// alanın kenarına 48 px'ten yakın olması; aramada yazının ya da büyütecin güvenli alandan veya 1920 × 1280'lik orta
// kırpımın kenarına 60 px'ten yakına taşması, güvenli alanda renkli nokta, başlığın büyütece yapışması; meta.json'a
// göre büyüteç kırpıntısının ya da kenarının bir satırı kesmesi, ilk kartı tam örtmemesi, solmanın bir satırı yarıda
// bırakması. CALLOUT ve FADE_FROM_PT / FADE_TO_PT 21 Aralık 2026 çekimine (İzmir / Göztepe) göre ayarlı. Yeni bir
// çekimden sonra uyarıları gider, sonra kontrol görsellerine bak: büyüteç ilk satırı (işletme, mesafe, "Bugün … boş")
// gösteriyor mu, solan kısımda fiyat ya da kişi adı okunuyor mu, kırpımlarda bir şey yarım kalıyor mu.
const { chromium } = require('playwright');
const { pathToFileURL } = require('url');
const zlib = require('zlib');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = process.env.RAW || path.join(os.tmpdir(), 'rango-ios-ham');
const OUT = process.env.OUT || path.join(__dirname, '..', 'ios', 'baslik-ve-arama');
const KONTROL = process.env.KONTROL || path.join(DIR, 'baslik-kontrol');
const FONTS = path.join(__dirname, '..', '..', 'node_modules', '@fontsource-variable', 'figtree', 'files');
const url = (p) => pathToFileURL(p).href;
const fontUrl = (file) => url(path.join(FONTS, file));
const rawUrl = (name) => url(path.join(DIR, `${name}.png`));

// ---------------------------------------------------------------- brand
const BG = '#131519';          // the icon's near-black
const BG_DEEP = '#0b0d10';
// The five dots under the R on the icon (assets/icon.png), in its order: pink, teal, orange, blue, green.
const DOTS = ['#f58db4', '#5fcfc9', '#f9a56f', '#92b1ff', '#7fd69d'];
// The header's corner lights: each dot colour taken 20% toward its sector's deep accent (the screenshots' accents),
// so the light reads as colour, not grey, on the dark ground.
const DEEPS = ['#be1e5a', '#0b7772', '#c2410c', '#2450d6', '#1a7f45'];
const mixHex = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const LIGHTS = DOTS.map((d, i) => mixHex(d, DEEPS[i], 0.2));
// Bottom right, the orange sector: its deep accent read as brown on the dark ground, so this light is the icon's peach
// itself, rising from the bottom edge: a small lighter core and a wide soft halo leaning a little toward the pink.
const PEACH_CORE = mixHex(DOTS[2], '#ffffff', 0.15), PEACH_HALO = mixHex(DOTS[2], DOTS[0], 0.25);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');

const FONT_CSS = `
  @font-face{font-family:Figtree;font-weight:300 900;src:url("${fontUrl('figtree-latin-wght-normal.woff2')}") format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
  @font-face{font-family:Figtree;font-weight:300 900;src:url("${fontUrl('figtree-latin-ext-wght-normal.woff2')}") format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:Figtree,sans-serif;position:relative;overflow:hidden;-webkit-font-smoothing:antialiased}`;

// ---------------------------------------------------------------- Apple's sizes (device px; pages are drawn at half size, DPR 2)
const SPEC = {
  baslik: { W: 3840, H: 1646, safe: [1097, 493, 1646, 661],
    crops: { safe: [1097, 493, 1646, 661], square: [1097, 0, 1646, 1646], band: [0, 493, 3840, 661] }, small: 1200, mini: 600 },
  arama: { W: 3840, H: 2560, safe: [836, 765, 2168, 1030],
    crops: { safe: [836, 765, 2168, 1030], c1920: [960, 640, 1920, 1280] }, small: 900, mini: 450 },
};
const CROP_COLORS = { safe: '#28e678', square: '#ffc828', band: '#5aaaff', c1920: '#ff5ac8' };

// ---------------------------------------------------------------- helpers
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// Film grain, so the dark gradients do not band in an 8-bit PNG.
const GRAIN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1.2 -0.1"/></filter><rect width="300" height="300" filter="url(#n)"/></svg>')}")`;

// A soft coloured light: an ellipse whose radial gradient fades to nothing at its edge.
const glow = (x, y, w, h, hex, a) =>
  `<div class="glow" style="left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px;background:radial-gradient(closest-side,rgba(${rgb(hex)},${a}),rgba(${rgb(hex)},${(a * 0.45).toFixed(3)}) 45%,rgba(${rgb(hex)},0))"></div>`;

// ---------------------------------------------------------------- header (CSS 1920 × 823)
// EN avoids "free": an "open slot" cannot be read as a price. lh: the title's line height; EN's is taller, as its
// descender ("p" of "open") sits right over an ascender ("k" of "book").
const HEADER_COPY = {
  tr: { lang: 'tr', l1: 'Boş saati gör,', l2: 'randevunu al.', lh: 0.98 },
  en: { lang: 'en', l1: 'See an open slot,', l2: 'book it.', lh: 1.04 },
};
const H_W = 1920, H_H = 823, H_CX = 960, H_CY = 411.75;
const H_SAFE = { x: 548.5, y: 246.5, w: 823, h: 330.5 };
// Slot chip 152 × 70 (about the app's 96 × 44 pt on a phone), row pitch 108: exactly three rows fit the safe band.
const CW = 152, CH = 70, CR = 20, CFS = 25, GY = 38;
const TITLE = 82;
const F_ASC = 0.95, F_DESC = 0.25, F_CAP = 0.70;   // Figtree's ascent, descent and cap height, em
const CHIP_TOP = 273;                     // the selected chip's top, also the top of field row 0
const DOT = 13, DOT_GAP = 10;
const DOT_Y = 542.75;                     // centre of the dot row
// The lockup's top (chip) and bottom (dots) are fixed; the title sits between them with the same gap from the chip to
// its cap height as from its last baseline to the dots. A taller line height takes its room from these two gaps.
function titleTop(lh) {
  const gap = (DOT_Y - DOT / 2 - (CHIP_TOP + CH) - TITLE * (F_CAP + lh)) / 2;
  const capFromTop = (lh - F_ASC - F_DESC) * TITLE / 2 + (F_ASC - F_CAP) * TITLE;   // half-leading + ascent − cap
  return CHIP_TOP + CH + gap - capFromTop;
}

// The day's other free slots, in three columns left and right of the safe area (rows -1..3, row 0 is the selected
// chip's row). Each side reads like the app's picker, left to right and then down, every time once: the left side
// holds the morning up to 13:30, the right side the afternoon from 14:30, so every row rises left to right through the
// hidden 14:00. BOOKED (about 30%) are left empty. FIELD_HX: each column's centre from the canvas centre (inner,
// middle, outer); the outer column ends 80 px (device) inside the canvas edge, the inner one starts just outside the
// safe area. COL_A / COL_BLUR: the middle column brightest, the inner one nearly gone by the title, the outer one soft.
const BOOKED = new Set(['-1,-3', '-1,1', '0,-1', '0,3', '1,-3', '1,2', '2,-2', '2,1', '3,-1', '3,2']);
const FIELD_FROM = { left: 9 * 60, right: 14 * 60 + 30 }, SLOT_STEP = 30;
const FIELD_ROWS = [-1, 0, 1, 2, 3], FIELD_HX = [495, 669, 843];
const COL_A = [0.095, 0.6, 0.33], COL_BLUR = [0, 0, 1.25];
// Columns: -3 -2 -1 (left: outer, middle, inner) and 1 2 3 (right: inner, middle, outer).
const FIELD_COLS = { left: [-3, -2, -1], right: [1, 2, 3] };

function fieldChips() {
  const rand = rng(23);
  const next = { ...FIELD_FROM }, out = [];
  for (const row of FIELD_ROWS) {
    for (const side of ['left', 'right']) {
      for (const col of FIELD_COLS[side]) {
        const jitter = rand();
        if (BOOKED.has(`${row},${col}`)) continue;
        const k = Math.abs(col) - 1, cx = H_CX + Math.sign(col) * FIELD_HX[k], cy = CHIP_TOP + row * (CH + GY) + CH / 2;
        // Calm zones: nothing above y 150 (nav bar) or below y 690 (Apple's icon, name and Get button).
        if (cy < 150 || cy > 690) continue;
        const a = COL_A[k] * Math.exp(-(((cy - H_CY) / 230) ** 2)) * (0.85 + 0.15 * jitter);
        if (a < 0.03) continue;
        const b = COL_BLUR[k] + Math.max(0, (Math.abs(cy - H_CY) - 170) / 70);
        out.push({ row, col, x: cx - CW / 2, y: cy - CH / 2, a, b, m: next[side] });
        next[side] += SLOT_STEP;
      }
    }
  }
  return out;
}

const headerField = () => fieldChips().map((c) =>
  `<div class="chip" style="left:${c.x.toFixed(1)}px;top:${c.y.toFixed(1)}px;opacity:${c.a.toFixed(3)}${c.b > 0.15 ? `;filter:blur(${c.b.toFixed(2)}px)` : ''}">${hhmm(c.m)}</div>`).join('');

function headerHtml(c) {
  const dots = DOTS.map((d) => `<i style="background:${d}"></i>`).join('');
  return `<!doctype html><html lang="${c.lang}"><head><meta charset="utf-8"><style>${FONT_CSS}
  html,body{width:${H_W}px;height:${H_H}px}
  body{background:${BG};color:#fff}
  .layer{position:absolute;inset:0}
  .glow{position:absolute;border-radius:50%}
  .bgfill{background:radial-gradient(120% 140% at 50% 50%, ${BG} 0%, ${BG} 42%, ${BG_DEEP} 100%)}
  .chip{position:absolute;width:${CW}px;height:${CH}px;border-radius:${CR}px;font-size:${CFS}px;display:flex;align-items:center;justify-content:center;
    font-weight:500;letter-spacing:.005em;font-variant-numeric:tabular-nums;
    color:rgba(242,243,245,.82);background:rgba(255,255,255,.035);border:1.5px solid rgba(255,255,255,.14)}
  .chip.sel{left:${H_CX - CW / 2}px;top:${CHIP_TOP}px;opacity:1;color:#0e1013;background:#f2f3f5;border-color:#f2f3f5;font-weight:600;font-size:${CFS + 1}px;
    box-shadow:0 12px 44px -8px rgba(255,255,255,.30),0 0 110px rgba(255,255,255,.10)}
  .halo{position:absolute;left:${H_CX - CW * 1.7}px;top:${CHIP_TOP + CH / 2 - CH * 1.9}px;width:${CW * 3.4}px;height:${CH * 3.8}px;border-radius:50%;
    background:radial-gradient(closest-side,rgba(255,255,255,.14),rgba(255,255,255,.04) 55%,rgba(255,255,255,0))}
  .title{position:absolute;left:${H_CX - 470}px;width:940px;top:${titleTop(c.lh).toFixed(2)}px;text-align:center;font-weight:800;font-size:${TITLE}px;line-height:${c.lh};letter-spacing:-.034em}
  .title span{display:block;white-space:nowrap}
  .dots{position:absolute;left:0;width:${H_W}px;top:${DOT_Y - DOT / 2}px;display:flex;justify-content:center;gap:${DOT_GAP}px}
  .dots i{display:block;width:${DOT}px;height:${DOT}px;border-radius:50%}
  .grain{position:absolute;inset:0;background:${GRAIN};background-size:300px 300px;opacity:.045;mix-blend-mode:soft-light}
  </style></head><body>
  <div class="layer bgfill"></div>
  <div class="layer">
    ${glow(320, 140, 1250, 700, LIGHTS[0], 0.43)}
    ${glow(1600, 130, 1250, 700, LIGHTS[3], 0.41)}
    ${glow(320, 770, 1150, 540, LIGHTS[1], 0.35)}
    ${glow(1600, 820, 760, 360, PEACH_CORE, 0.20)}
    ${glow(1580, 800, 1700, 820, PEACH_HALO, 0.18)}
    ${glow(960, 890, 1100, 340, LIGHTS[4], 0.32)}
    ${glow(H_CX, H_CY + 10, 1250, 560, '#08090c', 0.66)}
  </div>
  <div class="layer">${headerField()}</div>
  <div class="halo"></div>
  <div class="chip sel" data-key="chip">14:00</div>
  <div class="title" data-key="title"><span>${c.l1}</span><span>${c.l2}</span></div>
  <div class="dots" data-key="dots">${dots}</div>
  <div class="grain"></div>
  </body></html>`;
}

// ---------------------------------------------------------------- phone (as in birlestir-ios.cjs)
const statusIcons = (c) => `
  <svg width="19" height="12" viewBox="0 0 19 12" fill="${c}"><rect x="0" y="7.5" width="3.2" height="4.5" rx="1"/><rect x="5.1" y="5.2" width="3.2" height="6.8" rx="1"/><rect x="10.2" y="2.7" width="3.2" height="9.3" rx="1"/><rect x="15.3" y="0" width="3.2" height="12" rx="1"/></svg>
  <svg width="17" height="12" viewBox="0 0 17 12" fill="${c}"><path d="M8.5 2.3c2.4 0 4.6.9 6.3 2.5.1.1.3.1.4 0l1.2-1.2c.1-.1.1-.3 0-.4C14.3 1.2 11.5 0 8.5 0S2.7 1.2.6 3.2c-.1.1-.1.3 0 .4l1.2 1.2c.1.1.3.1.4 0C3.9 3.2 6.1 2.3 8.5 2.3Z"/><path d="M8.5 6.1c1.3 0 2.6.5 3.6 1.4.1.1.3.1.4 0l1.2-1.2c.1-.1.1-.3 0-.4C12.4 4.7 10.5 3.9 8.5 3.9s-3.9.8-5.2 2c-.1.1-.1.3 0 .4l1.2 1.2c.1.1.3.1.4 0 1-.9 2.3-1.4 3.6-1.4Z"/><path d="M11 9.2c.1-.1.1-.3 0-.4-.7-.6-1.6-.9-2.5-.9s-1.8.3-2.5.9c-.1.1-.1.3 0 .4l2.3 2.3c.1.1.3.1.4 0L11 9.2Z"/></svg>
  <svg width="28" height="13" viewBox="0 0 28 13"><rect x="0.5" y="0.5" width="24" height="12" rx="3.8" fill="none" stroke="${c}" stroke-opacity="0.4"/><rect x="2" y="2" width="21" height="9" rx="2.5" fill="${c}"/><path d="M26 4.4v4.2c.8-.3 1.4-1.2 1.4-2.1s-.6-1.8-1.4-2.1Z" fill="${c}" fill-opacity="0.45"/></svg>`;

const PHONE_CSS = `
  .phone{position:absolute;background:#1b1c1f}
  .phone .btn{position:absolute;background:#2a2b30;border-radius:2px}
  .phone .screen{position:absolute;overflow:hidden;background:#fff}
  .phone .pt{position:absolute;left:0;top:0;width:440px;height:956px}
  .phone .status{position:absolute;left:0;top:0;width:440px;height:62px;background:#fff}
  .phone .time{position:absolute;left:0;width:150px;top:18px;text-align:center;font-size:18px;font-weight:650;letter-spacing:-.01em;color:#000}
  .phone .icons{position:absolute;right:30px;top:23px;display:flex;align-items:center;gap:7px}
  .phone .island{position:absolute;left:157px;top:11px;width:126px;height:37px;border-radius:19px;background:#000}
  .phone .app{position:absolute;left:0;top:62px;width:440px;height:860px;display:block}
  .phone .home{position:absolute;left:0;top:922px;width:440px;height:34px;background:#fff}
  .phone .fade{position:absolute;left:0;top:910px;width:440px;height:12px;background:linear-gradient(to bottom,#fff0,#fff 80%)}
  .phone .home i{position:absolute;left:153px;bottom:8px;width:134px;height:5px;border-radius:3px;background:#000}`;

// A black iPhone whose screen is drawn at S CSS px per app pt (birlestir-ios: bezel 10 px at S .665).
const phoneGeom = (S) => ({ B: 15 * S, w: 470 * S, h: 986 * S, r: 55 * S });
// CSS y of app point `pt` (0 = just under the status bar) for a phone whose top is at `top`.
const appY = (top, S, pt) => top + 15 * S + (62 + pt) * S;

function phone(name, S, x, y) {
  const g = phoneGeom(S), k = S / 0.665;
  return `<div class="phone" data-key="phone" style="left:${x}px;top:${y}px;width:${g.w}px;height:${g.h}px;border-radius:${g.r + g.B}px;
     box-shadow:0 0 0 ${1.5 * k}px #5b5e66 inset,0 0 0 ${3 * k}px #0b0b0d inset,0 ${46 * k}px ${80 * k}px -${26 * k}px rgba(30,40,90,.30),0 ${16 * k}px ${30 * k}px -${14 * k}px rgba(30,40,90,.2)">
    <div class="btn" style="left:${-2.5 * k}px;top:${g.h * 0.17}px;width:${3 * k}px;height:${20 * k}px"></div>
    <div class="btn" style="left:${-2.5 * k}px;top:${g.h * 0.235}px;width:${3 * k}px;height:${38 * k}px"></div>
    <div class="btn" style="left:${-2.5 * k}px;top:${g.h * 0.305}px;width:${3 * k}px;height:${38 * k}px"></div>
    <div class="btn" style="right:${-2.5 * k}px;top:${g.h * 0.26}px;width:${3 * k}px;height:${60 * k}px"></div>
    <div class="screen" style="left:${g.B}px;top:${g.B}px;width:${440 * S}px;height:${956 * S}px;border-radius:${g.r}px"><div class="pt" style="zoom:${S}">
      <div class="status"><div class="time">9:41</div><div class="icons">${statusIcons('#000')}</div></div>
      <img class="app" src="${rawUrl(name)}">
      <div class="fade"></div>
      <div class="home"><i></i></div>
      <div class="island"></div>
    </div></div>
  </div>`;
}

// ---------------------------------------------------------------- search results (CSS 1920 × 1280)
// size: the headline's font size; EN's second line is the widest, a touch smaller so it keeps 40 px from the callout.
const SEARCH_COPY = {
  tr: { lang: 'tr', locale: 'tr-TR', eyebrow: 'Çevrende', title: 'Hem yakın<br>hem müsait', size: 78 },
  en: { lang: 'en', locale: 'en-US', eyebrow: 'Around you', title: 'Close by,<br>open today.', size: 76 },
};
const S_W = 1920, S_H = 1280;
const S_SAFE = { x: 418, y: 382.5, w: 1084, h: 515 };
const S_INNER = { x: 480, y: 320, w: 960, h: 640 };      // the centred 1920 × 1280 px crop
const ACCENT = '#2450d6';
const PS = 0.8;                                           // phone screen zoom
const P_TOP = S_SAFE.y + 26;                              // the phone's top is inside the safe area
// The callout magnifies the first row of "Mahallende neler var?" (app pt; card 274–358, filter chips 218–258, second
// card from 366). It covers the chips and the row itself: its top edge in the gap under the subtitle, its bottom edge
// on the first card's bottom, so the 8 pt gap between the cards is all left as room above the second card (the most
// there is: lower, the edge would cut the second card's photo and name; higher, the first card would show under it).
// k: CSS px per app pt (about 1.4 × the phone's zoom).
const CALLOUT = { name: '02-mahallende', crop: { x: 24, y: 267, w: 392, h: 97.2 }, k: 1.14, topPt: 213.5 };
// The list fades out from here (app pt) and is fully gone by FADE_TO_PT, at the safe area's bottom edge: the third row
// (Ponny Beauty) dissolves, nothing after it is drawn (the fourth and fifth rows carry a person's name).
const FADE_FROM_PT = 430, FADE_TO_PT = 534;
// 64 px from the sides of the centred 1920 × 1280 crop.
const TEXT_LEFT = S_INNER.x + 32, CALLOUT_RIGHT = S_INNER.x + S_INNER.w - 32;

function searchGeom() {
  const { crop, k, topPt } = CALLOUT;
  const B = 2.5 * k / 1.04;
  const cw = crop.w * k + 2 * B, ch = crop.h * k + 2 * B;
  const cx = CALLOUT_RIGHT - cw, cy = appY(P_TOP, PS, topPt);
  const pcx = cx + cw / 2;
  return { B, cw, ch, cx, cy, pcx, px: pcx - phoneGeom(PS).w / 2, rx: pcx, ry: cy + ch / 2 };
}

function searchHtml(t) {
  const g = searchGeom(), { crop, k } = CALLOUT;
  const rings = [620, 980, 1340, 1700, 2060, 2420].map((d, i) => `<i style="width:${d}px;height:${d}px;left:${g.rx}px;top:${g.ry}px;opacity:${(0.95 - i * 0.14).toFixed(2)}"></i>`).join('');
  // The icon's five dots on the rings, in its order clockwise from the top left: three above, two below, all outside
  // the safe area.
  const dot = (d, deg, c) => { const a = deg * Math.PI / 180; return `<b data-key="dot" style="left:${g.rx + Math.cos(a) * d / 2}px;top:${g.ry + Math.sin(a) * d / 2}px;background:${c}"></b>`; };
  const dots = [dot(1340, -141, DOTS[0]), dot(980, -84, DOTS[1]), dot(1340, -27, DOTS[2]), dot(1340, 41, DOTS[3]), dot(1700, 151, DOTS[4])].join('');
  const f0 = appY(P_TOP, PS, FADE_FROM_PT), f1 = appY(P_TOP, PS, FADE_TO_PT);
  // Smoothstep-shaped fade.
  const mask = `linear-gradient(180deg,#000 ${f0}px,${[0.25, 0.5, 0.75].map((u) => `rgba(0,0,0,${(1 - u * u * (3 - 2 * u)).toFixed(3)}) ${(f0 + u * (f1 - f0)).toFixed(1)}px`).join(',')},rgba(0,0,0,0) ${f1}px)`;
  return `<!doctype html><html lang="${t.lang}"><head><meta charset="utf-8"><style>${FONT_CSS}${PHONE_CSS}
  html,body{width:${S_W}px;height:${S_H}px}
  body{background:#e8eeff}
  .bg{position:absolute;inset:0;background:
     radial-gradient(34% 46% at ${(g.rx / 19.2).toFixed(2)}% ${(g.ry / 12.8).toFixed(2)}%, #f7f9ffd0 0%, #f7f9ff00 100%),
     radial-gradient(36% 48% at 92% 100%, #fad5e3 0%, #fad5e300 100%),
     radial-gradient(30% 44% at 4% 100%, #d4efe8 0%, #d4efe800 100%),
     radial-gradient(34% 44% at 0% 0%, #f3f6ff 0%, #f3f6ff00 100%),
     linear-gradient(165deg,#edf2ff 0%,#e2e9ff 100%)}
  .rings i{position:absolute;border-radius:50%;border:2px solid rgba(255,255,255,.85);transform:translate(-50%,-50%)}
  .rings b{position:absolute;width:18px;height:18px;border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 0 7px rgba(255,255,255,.75),0 6px 14px rgba(30,40,90,.12)}
  .text{position:absolute;left:${TEXT_LEFT}px;top:0;width:max-content}
  .eyebrow{display:flex;align-items:center;gap:18px;font-size:36px;font-weight:700;letter-spacing:.14em;color:${ACCENT}}
  .eyebrow i{width:18px;height:18px;border-radius:50%;background:${ACCENT}}
  h1{margin-top:24px;font-size:${t.size}px;line-height:1.05;font-weight:800;letter-spacing:-.028em;color:#131519}
  .stage{position:absolute;inset:0;-webkit-mask-image:${mask};mask-image:${mask}}
  .callout{position:absolute;left:${g.cx}px;top:${g.cy}px;width:${g.cw}px;height:${g.ch}px;border:${g.B}px solid ${ACCENT};border-radius:${18 * k / 1.04}px;overflow:hidden;background:#fff;
    box-shadow:0 ${26 * k}px ${54 * k}px -${16 * k}px rgba(20,30,70,.36),0 ${6 * k}px ${14 * k}px -${5 * k}px rgba(20,30,70,.2)}
  .callout div{position:absolute;left:0;top:0;width:${crop.w * k}px;height:${crop.h * k}px;background:url(${rawUrl(CALLOUT.name)}) no-repeat;background-size:${440 * k}px auto;background-position:${-crop.x * k}px ${-crop.y * k}px}
  </style></head><body>
  <div class="bg"></div>
  <div class="rings">${rings}${dots}</div>
  <div class="stage">${phone(CALLOUT.name, PS, g.px, P_TOP)}</div>
  <div class="callout" data-key="callout"><div></div></div>
  <div class="text" data-key="text"><div class="eyebrow"><i></i>${t.eyebrow.toLocaleUpperCase(t.locale)}</div><h1>${t.title}</h1></div>
  <script>
    // The text block is centred on the safe area's height.
    const el = document.querySelector('.text');
    el.style.top = (${S_SAFE.y + S_SAFE.h / 2} - el.getBoundingClientRect().height / 2 - 6) + 'px';
  </script>
  </body></html>`;
}

// Problems with the callout or the fade for this capture (meta.json line and card boxes, app pt).
function searchProblems() {
  const m = JSON.parse(fs.readFileSync(path.join(DIR, 'meta.json'), 'utf8'))[CALLOUT.name];
  if (!m || !m.lines) return ['meta.json satır kutularını içermiyor: yakala.cjs ios ile yeniden çek'];
  const out = [], f = (v) => v.toFixed(1);
  const { crop: c, k, topPt } = CALLOUT, g = searchGeom();
  const r = c.x + c.w, d = c.y + c.h;
  const top = topPt, bottom = topPt + g.ch / PS;        // the callout's outer edges over the phone, app pt
  const GLUE = 3.5;                                     // CSS px: closer than this reads as touching
  for (const [l, t, rr, b] of m.lines) {
    // Inside the callout: no line cut by, or touching, the crop's edges.
    if (l < r && rr > c.x && t < d && b > c.y) {
      if (t < c.y || b > d || l < c.x || rr > r) out.push(`kırpıntının kenarı bir satırı kesiyor (${f(l)},${f(t)}–${f(rr)},${f(b)} pt)`);
      else if (Math.min(t - c.y, d - b, l - c.x, r - rr) * k < GLUE) out.push(`bir satır kırpıntının kenarına yapışık (${f(t)}–${f(b)} pt)`);
    }
    // On the phone: no line cut by the callout's top or bottom edge, nor touching it from outside.
    for (const e of [top, bottom]) if (t < e && b > e) out.push(`büyütecin kenarı telefondaki bir satırı kesiyor (satır ${f(t)}–${f(b)} pt, kenar ${f(e)})`);
    if ((b <= top && (top - b) * PS < GLUE) || (t >= bottom && (t - bottom) * PS < GLUE)) out.push(`telefondaki bir satır büyütecin kenarına yapışık (${f(t)}–${f(b)} pt)`);
    // The fade: no line half gone at its end.
    if (t < FADE_TO_PT && b > FADE_TO_PT) out.push(`solmanın sonu bir satırı kesiyor (${f(t)}–${f(b)} pt)`);
  }
  for (const [l, t, rr, b] of m.boxes || []) {
    // A card edge inside the callout too close to the crop's edge, or a card edge on the phone touching the callout.
    if (l < r && rr > c.x) for (const y of [t, b]) if (y > c.y && y < d && Math.min(y - c.y, d - y) * k < GLUE) out.push(`bir kartın kenarı kırpıntının kenarına yapışık (${f(y)} pt)`);
    for (const y of [t, b]) if ((y <= top && (top - y) * PS < GLUE) || (y >= bottom && (y - bottom) * PS < GLUE)) out.push(`telefondaki bir kartın kenarı büyütecin kenarına yapışık (${f(y)} pt)`);
  }
  // The callout must hide the filter chips and the whole first card.
  const card = (m.boxes || []).find(([l, t, rr, b]) => l <= c.x + 10 && rr >= r - 10 && t >= c.y && b <= d);
  if (!card) out.push('büyütülen kırpıntıda tam bir kart yok');
  else if (top > card[1] || bottom < card[3]) out.push('büyüteç telefondaki ilk kartı tam örtmüyor');
  return [...new Set(out)];
}

// ---------------------------------------------------------------- PNG (zlib only): read, write as RGB, check
function readPng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('PNG değil');
  let o = 8, w, h, bd, ct, il;
  const idat = [], chunks = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o), type = buf.toString('latin1', o + 4, o + 8), data = buf.subarray(o + 8, o + 8 + len);
    chunks.push(type);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; il = data[12]; }
    if (type === 'IDAT') idat.push(data);
    if (type === 'IEND') break;
    o += 12 + len;
  }
  if (bd !== 8 || il !== 0 || (ct !== 2 && ct !== 6)) throw new Error(`desteklenmeyen PNG (bit ${bd}, renk türü ${ct}, interlace ${il})`);
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat)), px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)], s = y * (stride + 1) + 1, cur = y * stride, prev = cur - stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? px[cur + i - bpp] : 0, b = y ? px[prev + i] : 0, c = i >= bpp && y ? px[prev + i - bpp] : 0;
      let v = raw[s + i];
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[cur + i] = v & 255;
    }
  }
  return { w, h, ct, bpp, px, chunks };
}

// RGB from a decoded PNG; an alpha channel (never expected: the pages are opaque) is flattened onto black.
function toRgb(png) {
  if (png.bpp === 3) return { px: png.px, translucent: 0 };
  const n = png.w * png.h, out = Buffer.alloc(n * 3);
  let translucent = 0;
  for (let i = 0; i < n; i++) {
    const a = png.px[i * 4 + 3];
    if (a !== 255) translucent++;
    for (let ch = 0; ch < 3; ch++) out[i * 3 + ch] = Math.round(png.px[i * 4 + ch] * a / 255);
  }
  return { px: out, translucent };
}

function chunk(type, data) {
  const head = Buffer.alloc(8), tail = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1');
  tail.writeUInt32BE(zlib.crc32(td) >>> 0, 0);
  return Buffer.concat([head, data, tail]);
}

// 8-bit RGB PNG (colour type 2): IHDR, IDAT, IEND only. Each row gets the filter with the smallest sum of residuals.
function writeRgbPng(w, h, px) {
  const stride = w * 3, out = Buffer.alloc(h * (stride + 1)), cand = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < h; y++) {
    const cur = y * stride, prev = cur - stride;
    const sums = [0, 0, 0, 0, 0];
    for (let i = 0; i < stride; i++) {
      const x = px[cur + i], a = i >= 3 ? px[cur + i - 3] : 0, b = y ? px[prev + i] : 0, c = i >= 3 && y ? px[prev + i - 3] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const vals = [x, x - a, x - b, x - ((a + b) >> 1), x - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)];
      for (let f = 0; f < 5; f++) { const v = vals[f] & 255; cand[f][i] = v; sums[f] += v < 128 ? v : 256 - v; }
    }
    const best = sums.indexOf(Math.min(...sums));
    out[y * (stride + 1)] = best;
    cand[best].copy(out, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(out, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------- pixel checks
const lum = (px, i) => 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
const inside = ([x, y, w, h], X, Y) => X >= x && X < x + w && Y >= y && Y < y + h;

// Header: brightness outside the safe area, and the bright lockup's bounding box inside it.
function headerPixels(w, h, px) {
  const safe = SPEC.baslik.safe;
  const hist = new Uint32Array(256);
  let n = 0, ink = [w, h, -1, -1];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const L = lum(px, (y * w + x) * 3);
    if (!inside(safe, x, y)) { hist[Math.round(L)]++; n++; } else if (L > 150) {
      ink = [Math.min(ink[0], x), Math.min(ink[1], y), Math.max(ink[2], x), Math.max(ink[3], y)];
    }
  }
  let max = 255; while (max && !hist[max]) max--;
  let acc = 0, p999 = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * 0.999) { p999 = v; break; } }
  return { max, p999, ink };
}

// ---------------------------------------------------------------- review aids (drawn in a page, written to KONTROL)
async function aids(browser, file, kind) {
  const spec = SPEC[kind], name = path.basename(file, '.png'), src = url(file);
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const shot = async (w, h, body, out) => {
    await page.setViewportSize({ width: w, height: h });
    // A file page (not setContent's about:blank), so it may load the file:// image.
    const tmp = path.join(KONTROL, '_kontrol.html');
    fs.writeFileSync(tmp, `<!doctype html><html><head><meta charset="utf-8"><style>${FONT_CSS} html,body{width:${w}px;height:${h}px;background:#000}</style></head><body>${body}</body></html>`);
    await page.goto(url(tmp));
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
    await page.screenshot({ path: path.join(KONTROL, `${name}-${out}.png`) });
  };
  // Safe area and crop frames, 1920 wide.
  const s = 1920 / spec.W;
  const frames = Object.entries(spec.crops).map(([key, [x, y, w, h]]) =>
    `<div style="position:absolute;left:${x * s}px;top:${y * s}px;width:${w * s}px;height:${h * s}px;border:${key === 'safe' ? 4 : 3}px solid ${CROP_COLORS[key]}">
      <span style="position:absolute;left:8px;top:6px;font:700 14px Figtree;color:${CROP_COLORS[key]}">${key}</span></div>`).join('');
  await shot(1920, Math.round(spec.H * s), `<img src="${src}" style="position:absolute;left:0;top:0;width:1920px">${frames}`, 'safe');
  for (const [key, [x, y, w, h]] of Object.entries(spec.crops)) {
    const z = Math.min(1, 1200 / w);
    await shot(Math.round(w * z), Math.round(h * z), `<img src="${src}" style="position:absolute;left:${-x * z}px;top:${-y * z}px;width:${spec.W * z}px">`, `crop-${key}`);
  }
  for (const key of ['small', 'mini']) {
    const z = spec[key] / spec.W;
    await shot(spec[key], Math.round(spec.H * z), `<img src="${src}" style="width:${spec[key]}px">`, key);
  }
  await page.close();
  fs.rmSync(path.join(KONTROL, '_kontrol.html'), { force: true });
}

// ---------------------------------------------------------------- render
const JOBS = [
  { file: 'baslik.png', kind: 'baslik', w: H_W, h: H_H, html: () => headerHtml(HEADER_COPY.tr) },
  { file: 'baslik-en.png', kind: 'baslik', w: H_W, h: H_H, html: () => headerHtml(HEADER_COPY.en) },
  { file: 'arama-sonuclari.png', kind: 'arama', w: S_W, h: S_H, html: () => searchHtml(SEARCH_COPY.tr) },
  { file: 'arama-sonuclari-en.png', kind: 'arama', w: S_W, h: S_H, html: () => searchHtml(SEARCH_COPY.en) },
];

(async () => {
  for (const f of [path.join(DIR, `${CALLOUT.name}.png`), path.join(DIR, 'meta.json'), path.join(FONTS, 'figtree-latin-wght-normal.woff2')]) {
    if (!fs.existsSync(f)) throw new Error(`${f} yok: önce yakala.cjs ios (ham ekranlar) ve npm ci (yazı tipi)`);
  }
  // The field rows must line up with the safe band: three whole rows inside it, the rows above and below wholly outside.
  const bandTop = H_SAFE.y, bandBottom = H_SAFE.y + H_SAFE.h;
  if (!(CHIP_TOP >= bandTop && CHIP_TOP + 2 * (CH + GY) + CH <= bandBottom && CHIP_TOP - GY <= bandTop && CHIP_TOP + 3 * (CH + GY) >= bandBottom)) {
    throw new Error('saat satırları güvenli bantla hizalı değil (CHIP_TOP)');
  }
  // The field: no chip in the square crop (the safe area's columns), every time once, before 14:00 left of the centre
  // and after it right of it, every row rising left to right.
  const field = fieldChips();
  if (field.some((c) => c.x < H_SAFE.x + H_SAFE.w && c.x + CW > H_SAFE.x)) throw new Error('kare kırpımda saat var');
  if (field.some((c) => c.x < 40 || c.x + CW > H_W - 40)) throw new Error('bir saat tuvalin kenarına 80 px\'ten yakın');
  if (new Set(field.map((c) => c.m)).size !== field.length) throw new Error('bir saat iki kez geçiyor');
  if (field.some((c) => (c.col < 0 ? c.m >= 14 * 60 : c.m <= 14 * 60))) throw new Error('14:00\'ün iki yanında yanlış saat');
  for (const row of FIELD_ROWS) {
    const ms = field.filter((c) => c.row === row).sort((p, q) => p.col - q.col).map((c) => c.m);
    if (ms.some((m, i) => i && m <= ms[i - 1])) throw new Error(`satır ${row} soldan sağa artmıyor`);
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(KONTROL, { recursive: true });
  const warnings = searchProblems().map((p) => `arama-sonuclari: ${p}`);
  const browser = await chromium.launch();
  for (const job of JOBS.filter((j) => !process.argv[2] || j.file.startsWith(process.argv[2]))) {
    const spec = SPEC[job.kind], dpr = spec.W / job.w;
    const page = await browser.newPage({ viewport: { width: job.w, height: job.h }, deviceScaleFactor: dpr });
    const html = path.join(KONTROL, `_${path.basename(job.file, '.png')}.html`);
    fs.writeFileSync(html, job.html());
    await page.goto(url(html));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
    await page.waitForTimeout(250);
    // Checked with the page's own text: a face for characters the page does not use is never loaded.
    const fontsOk = await page.evaluate(() => ['800 80px Figtree', '700 36px Figtree', '500 25px Figtree', '650 18px Figtree'].every((f) => document.fonts.check(f, document.body.innerText)));
    if (!fontsOk) throw new Error(`${job.file}: Figtree yüklenmedi (npm ci yapıldı mı?)`);
    const boxes = await page.evaluate(() => [...document.querySelectorAll('[data-key]')].map((e) => { const r = e.getBoundingClientRect(); return { key: e.dataset.key, x: r.x, y: r.y, w: r.width, h: r.height }; }));
    const shot = await page.screenshot({ type: 'png' });
    await page.close();

    // Always written by our own encoder as 8-bit RGB (colour type 2), then read back and checked.
    const png = readPng(shot);
    if (png.w !== spec.W || png.h !== spec.H) throw new Error(`${job.file}: ${png.w}×${png.h}, ${spec.W}×${spec.H} olmalı`);
    const { px, translucent } = toRgb(png);
    if (translucent) warnings.push(`${job.file}: ekran görüntüsünde ${translucent} yarı saydam piksel vardı (siyaha düzleştirildi)`);
    const out = path.join(OUT, job.file);
    fs.writeFileSync(out, writeRgbPng(png.w, png.h, px));
    const back = readPng(fs.readFileSync(out));
    if (back.ct !== 2 || back.w !== spec.W || back.h !== spec.H || back.chunks.join() !== 'IHDR,IDAT,IEND' || !back.px.equals(px)) throw new Error(`${job.file}: RGB PNG doğrulanamadı`);

    // Layout checks, device px.
    const [sx, sy, sw, sh] = spec.safe;
    const dev = (b) => [b.x * dpr, b.y * dpr, (b.x + b.w) * dpr, (b.y + b.h) * dpr];
    const fmt = (a) => a.map((v) => Math.round(v)).join(',');
    let info = '';
    if (job.kind === 'baslik') {
      const p = headerPixels(png.w, png.h, px);
      const [l, t, r, b] = p.ink;
      info = `parlaklık dışarıda en çok ${p.max} (p99.9 ${p.p999}); yazı bloğu x ${l}–${r}, y ${t}–${b} (üstte ${t - sy}, altta ${sy + sh - 1 - b} px boşluk)`;
      if (p.max > 140) warnings.push(`${job.file}: güvenli alanın dışında parlak piksel (${p.max})`);
      if (t - sy < 48 || sy + sh - 1 - b < 48 || l - sx < 48 || sx + sw - 1 - r < 48) warnings.push(`${job.file}: yazı bloğu güvenli alanın kenarına 48 px'ten yakın`);
    } else {
      const [ix, , iw] = spec.crops.c1920;
      for (const b of boxes) {
        const [x0, y0, x1, y1] = dev(b);
        const inSafe = x0 >= sx && x1 <= sx + sw && y0 >= sy && y1 <= sy + sh;
        if ((b.key === 'text' || b.key === 'callout') && !inSafe) warnings.push(`${job.file}: ${b.key} güvenli alanın dışına taşıyor (${fmt([x0, y0, x1, y1])})`);
        if ((b.key === 'text' || b.key === 'callout') && (x0 - ix < 60 || ix + iw - x1 < 60)) warnings.push(`${job.file}: ${b.key} 1920'lik orta kırpımın kenarına 60 px'ten yakın (${fmt([x0, x1])})`);
        if (b.key === 'dot' && x1 > sx && x0 < sx + sw && y1 > sy && y0 < sy + sh) warnings.push(`${job.file}: bir renkli nokta güvenli alanda (${fmt([x0, y0])})`);
      }
      const text = boxes.find((b) => b.key === 'text'), call = boxes.find((b) => b.key === 'callout');
      const gap = call.x - (text.x + text.w);
      // The h1 is width:max-content inside .text, so the block's width is the widest line.
      info = `yazı x ${fmt(dev(text).filter((_, i) => i % 2 === 0))}, büyüteç x ${fmt(dev(call).filter((_, i) => i % 2 === 0))}, arada ${Math.round(gap * dpr)} px`;
      if (gap < 40) warnings.push(`${job.file}: başlık büyütece çok yakın (${gap.toFixed(0)} CSS px)`);
    }
    console.log(`${job.file}: ${png.w}×${png.h} RGB, ${(fs.statSync(out).size / 1e6).toFixed(1)} MB; ${info}`);
    await aids(browser, out, job.kind);
  }
  await browser.close();
  for (const w of warnings) console.log('  UYARI', w);
  if (warnings.length) process.exitCode = 1;
  console.log(`kontrol görselleri: ${KONTROL}`);
})().catch((e) => { console.error(e); process.exit(1); });
