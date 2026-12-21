// Mağaza görselleri, 1. adım: uygulamanın ham ekranlarını alır (App Store için `ios`, Google Play için `android`;
// 08, hizmet verenlere seslenen kayıt ekranı, şimdilik yalnızca Play görsellerinde kullanılıyor).
// Uygulamayı mobil uygulama gibi açar (CapacitorCustomPlatform), durum çubuğu ve alt çizgi hariç, 4x. Konum: İzmir / Alsancak.
//   ios:     iPhone 17 Pro Max, 440 × 956 pt'den 62 pt durum çubuğu ve 34 pt ana ekran çizgisi düşülmüş (440 × 860)
//   android: 360 × 640 dp telefon, 24 dp durum çubuğu ve 24 dp hareket çubuğu düşülmüş (360 × 592)
// Ham ekranları ve öne çıkarılacak öğelerin kutularını (meta.json) RAW klasörüne yazar; sonra birlestir-<platform>.cjs.
//
// Bir kere (Playwright projenin bağımlılığı değil, genel kurulur; e2e testleri de böyle kullanır):
//   npm ci && npm i -g playwright && npx playwright install chromium
// Sonra proje klasöründe:
//   npm run build && npx vite preview --port 4174                 (ayrı bir terminalde: kendi derlemenden almak için)
//   NODE_PATH=$(npm root -g) node magaza/uret/yakala.cjs ios       (ya da başına SITE=https://rango.com.tr ekleyip canlı siteden)
//   NODE_PATH=$(npm root -g) node magaza/uret/birlestir-ios.cjs
//   NODE_PATH=$(npm root -g) node magaza/uret/yakala.cjs android
//   NODE_PATH=$(npm root -g) node magaza/uret/birlestir-android.cjs
// Yalnızca bazı ekranları yeniden almak için adlarının başını virgülle ver; diğerleri ve meta.json'daki kutuları korunur:
//   NODE_PATH=$(npm root -g) node magaza/uret/yakala.cjs android 03,05
//
// Veriler canlı veritabanından gelir: saatler ve fiyatlar o günkü duruma göre değişir. Büyütülecek öğe
// bulunamazsa o görselin kutusu null olur; bir ekran hiç alınamazsa hata yazılır ve diğerlerine geçilir.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const PLATFORM = process.argv[2] || 'ios';
const ONLY = (process.argv[3] || '').split(',').filter(Boolean);
const DEVICE = { ios: { w: 440, h: 956 - 62 - 34 }, android: { w: 360, h: 640 - 24 - 24 } }[PLATFORM];
if (!DEVICE) throw new Error(`Platform ios ya da android olmalı: ${PLATFORM}`);
const OUT = process.env.RAW || path.join(os.tmpdir(), `rango-${PLATFORM}-ham`);
fs.mkdirSync(OUT, { recursive: true });
const W = DEVICE.w, H = DEVICE.h;
const SITE = process.env.SITE || 'http://localhost:4174';
const SAC = '98f6e859-f0c1-4f01-93f8-9816d6d4f495';

async function newPage(browser, theme) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 4, isMobile: true, hasTouch: true, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  await ctx.addInitScript(([t, platform]) => {
    window.CapacitorCustomPlatform = { name: platform, plugins: {} };
    localStorage.setItem('veyra.location', JSON.stringify({ label: 'Alsancak', lat: 38.4370, lng: 27.1430, city: 'İzmir', precise: true }));
    localStorage.setItem('veyra.onboarded', '1');
    localStorage.setItem('rango-theme', t);
  }, [theme, PLATFORM]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('  pageerror', e.message));
  return page;
}

// Smallest ancestor of the first element whose own text contains `start` that also contains all `also`.
const boxOf = (page, start, also, within) => page.evaluate(([start, also, within]) => {
  const root = within ? document.querySelector(within) : document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (!n.textContent.includes(start)) continue;
    let el = n.parentElement;
    while (el && !also.every((a) => el.textContent.includes(a))) el = el.parentElement;
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.bottom < 0) continue;
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  return null;
}, [start, also, within || null]);

// Scrolls further down by `dy`, then back, so the tab bar (hidden while scrolling down) is shown again.
const scrollDown = async (page, dy) => {
  await page.evaluate((dy) => { window.__target = window.scrollY + dy; window.scrollTo(0, window.__target + 80); }, dy);
  await page.waitForTimeout(500);
  await page.evaluate(() => window.scrollTo(0, window.__target));
  await page.waitForTimeout(900);
};

const scrollToText = async (page, text, offset) => {
  await page.evaluate(([text, offset]) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (n.textContent.includes(text)) {
        const r = n.parentElement.getBoundingClientRect();
        const y = window.scrollY + r.top - offset;
        window.scrollTo(0, y + 80);
        window.__target = y;
        return;
      }
    }
    throw new Error('text not found: ' + text);
  }, [text, offset]);
  await page.waitForTimeout(500);
  // Scrolling back up a little brings the tab bar back (it hides while scrolling down).
  await page.evaluate(() => window.scrollTo(0, window.__target));
  await page.waitForTimeout(900);
};

const headerBottom = (page) => page.evaluate(() => {
  const h = document.querySelector('header');
  return h ? h.getBoundingClientRect().bottom : 70;
});

// The booking wizard: any specialist, then the third free time.
const pickTime = async (p) => {
  await p.getByText('Fark etmez', { exact: true }).first().click();
  await p.waitForTimeout(3500);
  const times = p.locator('main button').filter({ hasText: /^\s*\d\d:\d\d\s*$/ });
  console.log('  times:', await times.count());
  await times.nth(2).click();
  await p.waitForTimeout(1200);
};

const SHOTS = [
  { name: '01-kesfet', theme: 'light', url: '/kesfet', prep: async (p) => {
      const hb = await headerBottom(p);
      await scrollToText(p, 'Randevunun', hb + 14);
    }, prepAndroid: async (p) => {
      // A shorter screen: start at the intro text so the search box and the chips are in view.
      const hb = await headerBottom(p);
      await scrollToText(p, 'Kuaför, berber', hb + 14);
    }, callout: (p) => boxOf(p, 'Bugün müsait olanlar', ['Kuaför']) },  // the category chips
  { name: '02-isletmeler', theme: 'light', url: '/kesfet', prep: async (p) => {
      const hb = await headerBottom(p);
      await scrollToText(p, 'alabileceğiniz işletmeler', hb + 20);
    }, prepAndroid: async (p) => {
      // The whole first card must clear the tab bar: the heading goes under the header, "Tümünü gör" stays.
      const hb = await headerBottom(p);
      await scrollToText(p, 'alabileceğiniz işletmeler', hb - 60);
    }, callout: (p) => boxOf(p, 'İlk müsait', ['₺']) },
  { name: '03-arama', theme: 'light', url: '/ara?q=' + encodeURIComponent('Saç kesimi'), prep: async () => {},
    prepAndroid: async (p) => {
      // The first card's name, first free time and price must be in view, with the result count above it:
      // the sort box's top edge 16 dp under the header, and the next card starting under the tab bar.
      const hb = await headerBottom(p);
      await p.evaluate((hb) => {
        const card = document.querySelector('main a[href^="/i/"]');
        window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - hb - 78);
      }, hb);
      await p.waitForTimeout(800);
    },
    callout: (p) => boxOf(p, 'İlk müsait', ['Saç Kesimi', '₺'], 'main') },
  { name: '04-isletme', theme: 'light', url: '/i/sosa-barber-club', prep: async () => {},
    prepAndroid: async (p) => {
      // Name, first free time, address, directions and the whole tab row above the bottom bar: the breadcrumb
      // goes under the header and the services start under the bar, so neither edge cuts anything.
      const hb = await headerBottom(p);
      await scrollToText(p, 'İzmir', hb - 23);
    },
    callout: (p) => boxOf(p, 'İlk müsait saat', ['Saç Kesimi']) },
  { name: '05-hizmetler', theme: 'light', url: '/i/sosa-barber-club', prep: async (p) => {
      const hb = await headerBottom(p);
      await scrollToText(p, 'Uzmanlar', hb + 16);
    }, prepAndroid: async (p) => {
      // The tabs just under the header and four whole services above the bottom bar: no line of text is cut by
      // the bar's top edge, and no empty card edge peeks out under the header.
      const hb = await headerBottom(p);
      await scrollToText(p, 'Uzmanlar', hb + 7);
    }, callout: (p) => boxOf(p, 'Saç Kesimi', ['Ekle', 'Kapora']) },
  { name: '06-saat-sec', theme: 'light', url: `/i/sosa-barber-club/randevu?hizmet=${SAC}`, prep: pickTime,
    prepAndroid: async (p) => {
      // A little lower, so the evening times end above the tab bar instead of being cut through.
      await pickTime(p);
      await scrollDown(p, 22);
    }, callout: async (p) => p.evaluate(() => {
      const btn = [...document.querySelectorAll('main button')].find((b) => /^\s*\d\d:\d\d\s*$/.test(b.textContent) && (b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' || b.getAttribute('data-state') === 'on'));
      const any = btn || [...document.querySelectorAll('main button')].filter((b) => /^\s*\d\d:\d\d\s*$/.test(b.textContent))[2];
      if (!any) return null;
      const row = any.parentElement; const r = row.getBoundingClientRect(); const b = any.getBoundingClientRect();
      // one line of chips: the row's width, the chip's line
      return { x: r.left, y: b.top - 10, w: r.width, h: b.height + 20, selected: !!btn };
    }) },
  { name: '07-arama-koyu', theme: 'dark', url: '/ara?q=' + encodeURIComponent('Saç kesimi'), prep: async (p) => {
      const hb = await headerBottom(p);
      await p.evaluate((hb) => {
        const card = document.querySelector('main a[href^="/i/"]');
        window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - hb - 16);
      }, hb);
      await p.waitForTimeout(800);
    }, callout: async () => null },
  // For service providers: the sign-up screen with "İşletme" chosen; the callout is its three steps.
  { name: '08-isletme-ol', theme: 'light', url: '/kayit?tip=isletme', prep: async () => {},
    callout: (p) => boxOf(p, 'Hesabınızı oluşturun', ['Onay ve yayın']) },
];

(async () => {
  const browser = await chromium.launch();
  // With a name filter, the other shots' boxes stay in meta.json (their raw images are left as they are).
  const metaFile = `${OUT}/meta.json`;
  const meta = ONLY.length && fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};
  const shots = SHOTS.filter((s) => !ONLY.length || ONLY.some((o) => s.name.startsWith(o)));
  if (!shots.length) throw new Error(`Bu adla ekran yok: ${ONLY.join(',')} (olanlar: ${SHOTS.map((s) => s.name).join(', ')})`);
  for (const s of shots) {
    const page = await newPage(browser, s.theme);
    try {
      await page.goto(SITE + s.url, { waitUntil: 'networkidle' });
      await page.waitForTimeout(2500);
      await (PLATFORM === 'android' && s.prepAndroid ? s.prepAndroid : s.prep)(page);
      await page.waitForTimeout(1500);
      // No on-screen keyboard in these shots: a focused field makes the iOS app hide the tab bar (kb-open).
      const kb = await page.evaluate(() => { const was = document.documentElement.classList.contains('kb-open'); document.activeElement && document.activeElement.blur(); document.documentElement.classList.remove('kb-open'); return was; });
      await page.waitForTimeout(600);
      const callout = await s.callout(page);
      await page.screenshot({ path: `${OUT}/${s.name}.png` });
      meta[s.name] = { callout, theme: s.theme };
      console.log(s.name, 'kb-open was', kb, JSON.stringify(callout));
    } catch (e) {
      console.log(s.name, 'ALINAMADI:', e.message.split('\n')[0]);
      process.exitCode = 1;
    }
    await page.context().close();
  }
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
  console.log('Ham ekranlar:', OUT);
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
