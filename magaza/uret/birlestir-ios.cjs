// App Store görselleri, 2. adım: yakala.cjs'nin ham ekranlarına başlık, iPhone çerçevesi ve büyüteç ekler.
// Çıktı: magaza/ios/ekran-goruntuleri/*.png, 1320 × 2868 (iPhone 6,9"), saydamlıksız PNG.
//
//   node magaza/uret/birlestir-ios.cjs          (hepsi)
//   node magaza/uret/birlestir-ios.cjs 03       (yalnızca adı 03 ile başlayan)
//
// Playwright gerekir; kurulum ve çalıştırma yakala.cjs'nin başında.
//
// Renkler ve metinler Google Play görselleriyle (magaza/android/ekran-goruntuleri) aynı, iki fark dışında:
// 02-mahallende ("Mahallende neler var?") yalnızca burada, Play'in 02-isletmeler görseli burada yok (ikisi de yakındaki
// işletmeleri ve ilk boş saati anlatıyor; App Store'da yeni bölüm öne alındı). 01'in sloganı ("Hayat yoğun, randevu
// kolay") tek bir sektörün adını anmıyor; alt yazısı yalnızca bugün randevu alınabilen kategorileri sayıyor.
//
// DİKKAT: büyüteçlerin `crop` (uygulama pt'si, boşluk dahil), `dy` (dikey kaydırma, poster px'i), `kMax` ve
// `extraBottom` değerleri 21 Aralık 2026 çekimine (İzmir / Göztepe) göre elle ayarlandı. Betik her görselde şunları
// denetler ve UYARI yazar: büyüteç kenarının telefondaki bir yazıyı kesmesi ya da ona yapışması, büyütülen kırpıntının
// kenarının bir yazıyı kesmesi ya da yazının kenara yapışması (2,5 poster px'inden yakın). Bunun için yakala.cjs'nin
// meta.json'a yazdığı satır kutuları gerekir. Yeni bir çekimden sonra (başka saatler, fiyatlar, işletme sırası)
// uyarıları gider, her görseli açıp büyüteçlerin doğru öğeyi gösterdiğini de kontrol et. `crop` verilmeyen görselde
// yakala.cjs'nin ölçtüğü kutu kullanılır.
const { chromium } = require('playwright');
const { pathToFileURL } = require('url');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = process.env.RAW || path.join(os.tmpdir(), 'rango-ios-ham');
const OUT = process.env.OUT || path.join(__dirname, '..', 'ios', 'ekran-goruntuleri');
const FONTS = path.join(__dirname, '..', '..', 'node_modules', '@fontsource-variable', 'figtree', 'files');
const meta = JSON.parse(fs.readFileSync(path.join(DIR, 'meta.json'), 'utf8'));
// A file:// URL, so a project folder whose path has spaces still loads the font.
const fontUrl = (file) => pathToFileURL(path.join(FONTS, file)).href;

const SHOTS = [
  { name: '01-kesfet', accent: '#be1e5a', bg: '#fce9f0', eyebrow: 'Keşfet', title: 'Hayat yoğun,<br>randevu kolay', sub: 'Kuaförden masaja, manikürden kişisel&nbsp;gelişime: Boş saati gör, randevunu al.', crop: { x: 6, y: 437, w: 376, h: 94 }, dy: 8 },
  // App Store only: the "Mahallende neler var?" list; the callout is its first row.
  { name: '02-mahallende', accent: '#2450d6', bg: '#e6edff', eyebrow: 'Çevrende', title: 'Hem yakın<br>hem müsait', sub: 'Hangi işletme kaç km ötede,<br>bugün saat kaçta boş: hepsi bir bakışta.', crop: { x: 22, y: 268, w: 396, h: 96 }, dy: -15.5 },
  { name: '03-arama', accent: '#0b7772', bg: '#dcf3ef', eyebrow: 'Ara', title: 'Aradığın hizmeti<br>hemen bul', sub: 'Fiyatları ve ilk müsait saatleri yan yana karşılaştır.', crop: { x: 18, y: 627, w: 404, h: 157 }, dy: -20, softShadow: true },
  { name: '04-isletme', accent: '#c2410c', bg: '#ffeadb', eyebrow: 'İşletme sayfası', title: 'Gitmeden önce<br>her şeyi bil', sub: 'Adres, yol tarifi, uzmanlar ve ilk müsait saat tek sayfada.', crop: { x: 9, y: 700, w: 274, h: 35 }, kMax: 1.35, dy: -19 },
  { name: '05-hizmetler', accent: '#1a7f45', bg: '#e1f4e7', eyebrow: 'Hizmetler', title: 'Fiyatlar<br>baştan belli', sub: 'Her hizmetin süresi, fiyatı ve kaporası net. Sürpriz yok.', crop: { x: 18, y: 168, w: 404, h: 127 }, dy: -26 },
  { name: '06-saat-sec', accent: '#131519', bg: '#f5f5f2', eyebrow: 'Randevu', title: 'Boş saati seç,<br>randevun hazır', sub: 'Yalnızca gerçekten boş olan saatler gösterilir.', crop: { x: 8, y: 357, w: 424, h: 60 }, dy: -14.5 },
  { name: '07-arama-koyu', accent: '#f58db4', bg: '#131519', eyebrow: 'Koyu tema', title: 'Gece de<br>göz yormaz', sub: 'Koyu temayla aynı kolaylık, daha rahat bir görünüm.', dark: true },
  // For service providers. "Katılmak ücretsiz" is true (no membership or monthly fee); do not say providing services is
  // free: Rango takes a commission on completed bookings (see the "İşletmeler için" page).
  { name: '08-isletme-ol', accent: '#8f6a0c', bg: '#faf1d9', eyebrow: 'Hizmet verenler için', title: 'İşinde iyiysen,<br>yerin Rango’da', sub: 'Kuaförden özel ders hocasına, 81 ilde herkes başvurabilir. Katılmak ücretsiz.', crop: { x: 22, y: 356, w: 374, h: 176 }, dy: 34 },
];

// Poster in CSS px (rendered at DPR 3 → 1320×2868). The phone screen is drawn in iPhone points
// (440×956: 62 pt status bar, 860 pt app capture, 34 pt home indicator area) and zoomed by S.
const W = 440, H = 956;
const S = 0.665;              // screen zoom
const BEZEL = 10;
const SCREEN_W = 440 * S, SCREEN_H = 956 * S;
const PHONE_W = SCREEN_W + 2 * BEZEL, PHONE_H = SCREEN_H + 2 * BEZEL;
const PHONE_LEFT = (W - PHONE_W) / 2;
const PHONE_TOP = H - PHONE_H - 22;
const SCREEN_RADIUS = 55 * S;

const statusIcons = (c) => `
  <svg width="19" height="12" viewBox="0 0 19 12" fill="${c}"><rect x="0" y="7.5" width="3.2" height="4.5" rx="1"/><rect x="5.1" y="5.2" width="3.2" height="6.8" rx="1"/><rect x="10.2" y="2.7" width="3.2" height="9.3" rx="1"/><rect x="15.3" y="0" width="3.2" height="12" rx="1"/></svg>
  <svg width="17" height="12" viewBox="0 0 17 12" fill="${c}"><path d="M8.5 2.3c2.4 0 4.6.9 6.3 2.5.1.1.3.1.4 0l1.2-1.2c.1-.1.1-.3 0-.4C14.3 1.2 11.5 0 8.5 0S2.7 1.2.6 3.2c-.1.1-.1.3 0 .4l1.2 1.2c.1.1.3.1.4 0C3.9 3.2 6.1 2.3 8.5 2.3Z"/><path d="M8.5 6.1c1.3 0 2.6.5 3.6 1.4.1.1.3.1.4 0l1.2-1.2c.1-.1.1-.3 0-.4C12.4 4.7 10.5 3.9 8.5 3.9s-3.9.8-5.2 2c-.1.1-.1.3 0 .4l1.2 1.2c.1.1.3.1.4 0 1-.9 2.3-1.4 3.6-1.4Z"/><path d="M11 9.2c.1-.1.1-.3 0-.4-.7-.6-1.6-.9-2.5-.9s-1.8.3-2.5.9c-.1.1-.1.3 0 .4l2.3 2.3c.1.1.3.1.4 0L11 9.2Z"/></svg>
  <svg width="28" height="13" viewBox="0 0 28 13"><rect x="0.5" y="0.5" width="24" height="12" rx="3.8" fill="none" stroke="${c}" stroke-opacity="0.4"/><rect x="2" y="2" width="21" height="9" rx="2.5" fill="${c}"/><path d="M26 4.4v4.2c.8-.3 1.4-1.2 1.4-2.1s-.6-1.8-1.4-2.1Z" fill="${c}" fill-opacity="0.45"/></svg>`;

// The callout's crop (app pt), zoom k (poster px per app pt) and box (poster px), or null for a shot without one.
function geometry(shot, m) {
  if (!m.callout) return null;
  // The crop: the element's box from the capture plus padding, or a hand-set crop (padding included).
  const PAD = m.callout.h < 40 ? 12 : 10;
  const c = shot.crop || { x: m.callout.x - PAD, y: m.callout.y - PAD, w: m.callout.w + 2 * PAD, h: m.callout.h + 2 * PAD };
  const k = Math.min(shot.kMax || 1.25, 392 / c.w);
  const B = 2.5, EB = shot.extraBottom || 0;           // border width, extra space under the crop
  const cw = c.w * k, ch = c.h * k;
  const ow = cw + 2 * B, oh = ch + 2 * B + EB;
  const centerY = PHONE_TOP + BEZEL + (62 + c.y + c.h / 2) * S + (shot.dy || 0);
  const topY = Math.max(PHONE_TOP + 70, Math.min(H - 70 - oh, centerY - oh / 2));
  return { c, k, B, EB, cw, ch, ow, oh, topY, left: (W - ow) / 2 };
}

// What a reader would see as a flaw: a callout edge cutting a line of text (or a small control), or a line or a card's
// edge sitting glued to an edge (closer than GLUE poster px: the rule's 3 px plus about half a pixel, as the drawn gap
// comes out a little narrower than the computed one). Lines and boxes come from yakala.cjs (meta.json), in app pt.
const GLUE = 3.5;
function problems(shot, m) {
  const g = geometry(shot, m);
  if (!g) return [];
  if (!m.lines) return ['meta.json satır kutularını içermiyor: yakala.cjs ile yeniden çek'];
  const out = [];
  const fmt = (v) => v.toFixed(1);
  // 1. The callout's outer top and bottom edges over the phone screen (its sides lie outside the screen).
  const appY = (py) => (py - PHONE_TOP - BEZEL) / S - 62;
  const top = appY(g.topY), bottom = appY(g.topY + g.oh);
  for (const [, t, , b] of m.lines) {
    if (b <= 0 || t >= 860) continue;
    for (const [e, side] of [[top, 'üst'], [bottom, 'alt']]) {
      if (t < e && b > e) out.push(`büyütecin ${side} kenarı telefondaki bir satırı kesiyor (satır ${fmt(t)}–${fmt(b)} pt, kenar ${fmt(e)})`);
    }
    if (b <= top && (top - b) * S < GLUE) out.push(`telefondaki bir satır büyütecin üst kenarına yapışık (${fmt((top - b) * S)} px)`);
    if (t >= bottom && (t - bottom) * S < GLUE) out.push(`telefondaki bir satır büyütecin alt kenarına yapışık (${fmt((t - bottom) * S)} px)`);
  }
  // 2. Inside the callout: the crop's edges.
  const { c, k } = g;
  const r = c.x + c.w, d = c.y + c.h;
  for (const [l, t, rr, b] of m.lines) {
    const xs = l < r && rr > c.x, ys = t < d && b > c.y;
    if (!xs || !ys) continue;
    if (t < c.y) out.push(`kırpıntının üst kenarı bir satırı kesiyor (${fmt(t)}–${fmt(b)} pt)`);
    else if ((t - c.y) * k < GLUE) out.push(`bir satır kırpıntının üst kenarına yapışık (${fmt((t - c.y) * k)} px)`);
    if (b > d) out.push(`kırpıntının alt kenarı bir satırı kesiyor (${fmt(t)}–${fmt(b)} pt)`);
    else if ((d - b) * k + g.EB < GLUE) out.push(`bir satır kırpıntının alt kenarına yapışık (${fmt((d - b) * k + g.EB)} px)`);
    if (l < c.x) out.push(`kırpıntının sol kenarı bir satırı kesiyor (x ${fmt(l)}–${fmt(rr)} pt)`);
    else if ((l - c.x) * k < GLUE) out.push(`bir satır kırpıntının sol kenarına yapışık (${fmt((l - c.x) * k)} px)`);
    if (rr > r) out.push(`kırpıntının sağ kenarı bir satırı kesiyor (x ${fmt(l)}–${fmt(rr)} pt)`);
    else if ((r - rr) * k < GLUE) out.push(`bir satır kırpıntının sağ kenarına yapışık (${fmt((r - rr) * k)} px)`);
  }
  // 3. Card and row edges: a sliver of a neighbouring card inside the callout, or an edge just outside it.
  for (const [l, t, rr, b] of m.boxes || []) {
    const xs = l < r && rr > c.x, ys = t < d && b > c.y;
    if (xs) {
      for (const y of [t, b]) {
        if (y > c.y && y < d && Math.min(y - c.y, d - y) * k < GLUE) out.push(`bir kartın kenarı kırpıntının ${y - c.y < d - y ? 'üst' : 'alt'} kenarına yapışık (${fmt(Math.min(y - c.y, d - y) * k)} px)`);
      }
    }
    if (ys) {
      for (const x of [l, rr]) {
        if (x > c.x && x < r && Math.min(x - c.x, r - x) * k < GLUE) out.push(`bir kartın kenarı kırpıntının ${x - c.x < r - x ? 'sol' : 'sağ'} kenarına yapışık (${fmt(Math.min(x - c.x, r - x) * k)} px)`);
      }
    }
    if (t >= bottom && (t - bottom) * S < GLUE && b < 860) out.push(`telefondaki bir kartın üst kenarı büyütecin alt kenarına yapışık (${fmt((t - bottom) * S)} px)`);
    if (b <= top && (top - b) * S < GLUE && t > 0) out.push(`telefondaki bir kartın alt kenarı büyütecin üst kenarına yapışık (${fmt((top - b) * S)} px)`);
  }
  return [...new Set(out)];
}

function html(shot) {
  const m = meta[shot.name];
  const dark = !!shot.dark;
  const ink = dark ? '#ffffff' : '#000000';
  const top = m.top || (dark ? '#0d0f13' : '#ffffff'), bottom = dark ? '#0d0f13' : '#ffffff';
  const raw = `${shot.name}.png`;

  let callout = '';
  const g = geometry(shot, m);
  if (g) {
    const { c, k, cw, ch, ow, oh, topY, left } = g;
    callout = `
      <div class="callout" style="left:${left}px;top:${topY}px;width:${ow}px;height:${oh}px;border-color:${shot.accent}${shot.softShadow ? ';box-shadow:0 6px 14px -6px rgba(15,20,30,.22)' : ''}">
        <div style="position:absolute;left:0;top:0;width:${cw}px;height:${ch}px;background:url(${raw}) no-repeat;background-size:${440 * k}px auto;background-position:${-c.x * k}px ${-c.y * k}px"></div>
      </div>`;
  }

  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>
  @font-face{font-family:Figtree;font-weight:300 900;src:url("${fontUrl('figtree-latin-wght-normal.woff2')}") format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
  @font-face{font-family:Figtree;font-weight:300 900;src:url("${fontUrl('figtree-latin-ext-wght-normal.woff2')}") format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
  *{margin:0;padding:0;box-sizing:border-box}
  html,body{width:${W}px;height:${H}px;overflow:hidden}
  body{background:${shot.bg};font-family:Figtree,sans-serif;position:relative;-webkit-font-smoothing:antialiased}
  .text{position:absolute;left:30px;right:30px;top:58px}
  .eyebrow{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;letter-spacing:.14em;color:${shot.accent}}
  .eyebrow i{width:7px;height:7px;border-radius:50%;background:${shot.accent}}
  h1{margin-top:14px;font-size:45px;line-height:1.06;font-weight:800;letter-spacing:-.025em;color:${dark ? '#ffffff' : '#131519'}}
  p{margin-top:16px;font-size:17px;line-height:1.45;font-weight:500;text-wrap:balance;color:${dark ? '#b8bcc4' : '#4a4f57'};max-width:372px}
  .phone{position:absolute;left:${PHONE_LEFT}px;top:${PHONE_TOP}px;width:${PHONE_W}px;height:${PHONE_H}px;border-radius:${SCREEN_RADIUS + BEZEL}px;background:#1b1c1f;
    box-shadow:0 0 0 1.5px ${dark ? '#4a4d55' : '#5b5e66'} inset, 0 0 0 3px #0b0b0d inset, 0 30px 60px -20px rgba(15,20,30,${dark ? '.6' : '.35'}), 0 12px 24px -12px rgba(15,20,30,.25)}
  .btn{position:absolute;background:#2a2b30;border-radius:2px}
  .screen{position:absolute;left:${BEZEL}px;top:${BEZEL}px;width:${SCREEN_W}px;height:${SCREEN_H}px;border-radius:${SCREEN_RADIUS}px;overflow:hidden;background:${top}}
  .pt{position:absolute;left:0;top:0;width:440px;height:956px;zoom:${S}}
  .status{position:absolute;left:0;top:0;width:440px;height:62px;background:${top}}
  .time{position:absolute;left:0;width:150px;top:18px;text-align:center;font-size:18px;font-weight:650;letter-spacing:-.01em;color:${ink}}
  .icons{position:absolute;right:30px;top:23px;display:flex;align-items:center;gap:7px}
  .island{position:absolute;left:157px;top:11px;width:126px;height:37px;border-radius:19px;background:#000}
  .app{position:absolute;left:0;top:62px;width:440px;height:860px;display:block}
  .home{position:absolute;left:0;top:922px;width:440px;height:34px;background:${bottom}}
  /* The see-through tab bar shows page content under its labels: fade it out into the solid band below. */
  .fade{position:absolute;left:0;top:910px;width:440px;height:12px;background:linear-gradient(to bottom,${bottom}00,${bottom} 80%)}
  .home i{position:absolute;left:153px;bottom:8px;width:134px;height:5px;border-radius:3px;background:${ink}}
  .callout{position:absolute;border:2.5px solid;border-radius:18px;overflow:hidden;background:${dark ? '#0d0f13' : '#fff'};
    box-shadow:0 18px 40px -12px rgba(15,20,30,.35),0 4px 10px -4px rgba(15,20,30,.18)}
  </style></head><body>
  <div class="text"><div class="eyebrow"><i></i>${shot.eyebrow.toLocaleUpperCase('tr-TR')}</div><h1>${shot.title}</h1><p>${shot.sub}</p></div>
  <div class="phone">
    <div class="btn" style="left:-2.5px;top:${PHONE_H * 0.17}px;width:3px;height:20px"></div>
    <div class="btn" style="left:-2.5px;top:${PHONE_H * 0.235}px;width:3px;height:38px"></div>
    <div class="btn" style="left:-2.5px;top:${PHONE_H * 0.305}px;width:3px;height:38px"></div>
    <div class="btn" style="right:-2.5px;top:${PHONE_H * 0.26}px;width:3px;height:60px"></div>
    <div class="screen"><div class="pt">
      <div class="status"><div class="time">9:41</div><div class="icons">${statusIcons(ink)}</div></div>
      <img class="app" src="${raw}">
      <div class="fade"></div>
      <div class="home"><i></i></div>
      <div class="island"></div>
    </div></div>
  </div>
  ${callout}
  </body></html>`;
}

const summary = (shot) => { const x = geometry(shot, meta[shot.name]); return x ? `k ${x.k.toFixed(3)}, büyüteç ${x.ow.toFixed(0)}×${x.oh.toFixed(0)} px` : ''; };

(async () => {
  const chosen = SHOTS.filter((shot) => !process.argv[2] || shot.name.startsWith(process.argv[2]));
  // Every input first, so a missing one cannot leave a mix of new and old posters behind.
  for (const shot of chosen) {
    if (!meta[shot.name] || !fs.existsSync(path.join(DIR, `${shot.name}.png`))) throw new Error(`${shot.name}: ham ekran ya da meta.json kaydı yok (${DIR}); önce yakala.cjs ios`);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 3 });
  for (const shot of chosen) {
    const file = path.join(DIR, `_${shot.name}.html`);
    fs.writeFileSync(file, html(shot));
    await page.goto('file://' + file);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    await page.waitForTimeout(200);
    const fam = await page.evaluate(() => document.fonts.check('800 45px Figtree') && document.fonts.check('700 13px Figtree'));
    await page.screenshot({ path: path.join(OUT, `${shot.name}.png`) });
    if (!fam) throw new Error(`${shot.name}: Figtree yazı tipi yüklenmedi (npm ci yapıldı mı?)`);
    const issues = problems(shot, meta[shot.name]);
    console.log(shot.name, 'tamam', summary(shot));
    for (const i of issues) console.log('  UYARI', i);
    if (issues.length) process.exitCode = 1;
  }
  await browser.close();
})();
