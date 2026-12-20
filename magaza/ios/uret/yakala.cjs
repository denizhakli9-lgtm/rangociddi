// App Store görselleri, 1. adım: uygulamanın 7 ham ekranını alır.
// Uygulamayı iOS uygulaması gibi açar (CapacitorCustomPlatform), iPhone 17 Pro Max boyutunda, güvenli alanlar
// hariç (440 × 956 pt'den 62 pt durum çubuğu ve 34 pt ana ekran çizgisi düşülmüş), 4x. Konum: İzmir / Alsancak.
// Ham ekranları ve öne çıkarılacak öğelerin kutularını (meta.json) RAW klasörüne yazar; sonra birlestir.cjs.
//
// Bir kere (Playwright projenin bağımlılığı değil, genel kurulur; e2e testleri de böyle kullanır):
//   npm ci && npm i -g playwright && npx playwright install chromium
// Sonra proje klasöründe:
//   npm run build && npx vite preview --port 4174               (ayrı bir terminalde: kendi derlemenden almak için)
//   NODE_PATH=$(npm root -g) node magaza/ios/uret/yakala.cjs     (ya da başına SITE=https://rango.com.tr ekleyip canlı siteden)
//   NODE_PATH=$(npm root -g) node magaza/ios/uret/birlestir.cjs
//
// Veriler canlı veritabanından gelir: saatler ve fiyatlar o günkü duruma göre değişir. Büyütülecek öğe
// bulunamazsa o görselin kutusu null olur; bir ekran hiç alınamazsa hata yazılır ve diğerlerine geçilir.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const OUT = process.env.RAW || path.join(os.tmpdir(), 'rango-ios-ham');
fs.mkdirSync(OUT, { recursive: true });
const W = 440, H = 956 - 62 - 34;
const SITE = process.env.SITE || 'http://localhost:4174';
const SAC = '98f6e859-f0c1-4f01-93f8-9816d6d4f495';

async function newPage(browser, theme) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 4, isMobile: true, hasTouch: true, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  await ctx.addInitScript((t) => {
    window.CapacitorCustomPlatform = { name: 'ios', plugins: {} };
    localStorage.setItem('veyra.location', JSON.stringify({ label: 'Alsancak', lat: 38.4370, lng: 27.1430, city: 'İzmir', precise: true }));
    localStorage.setItem('veyra.onboarded', '1');
    localStorage.setItem('rango-theme', t);
  }, theme);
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

const SHOTS = [
  { name: '01-kesfet', theme: 'light', url: '/kesfet', prep: async (p) => {
      const hb = await headerBottom(p);
      await scrollToText(p, 'Randevunun', hb + 14);
    }, callout: (p) => boxOf(p, 'Bugün müsait olanlar', ['Kuaför']) },  // the category chips
  { name: '02-isletmeler', theme: 'light', url: '/kesfet', prep: async (p) => {
      const hb = await headerBottom(p);
      await scrollToText(p, 'alabileceğiniz işletmeler', hb + 20);
    }, callout: (p) => boxOf(p, 'İlk müsait', ['₺']) },
  { name: '03-arama', theme: 'light', url: '/ara?q=' + encodeURIComponent('Saç kesimi'), prep: async () => {},
    callout: (p) => boxOf(p, 'İlk müsait', ['Saç Kesimi', '₺'], 'main') },
  { name: '04-isletme', theme: 'light', url: '/i/sosa-barber-club', prep: async () => {},
    callout: (p) => boxOf(p, 'İlk müsait saat', ['Saç Kesimi']) },
  { name: '05-hizmetler', theme: 'light', url: '/i/sosa-barber-club', prep: async (p) => {
      const hb = await headerBottom(p);
      await scrollToText(p, 'Uzmanlar', hb + 16);
    }, callout: (p) => boxOf(p, 'Saç Kesimi', ['Ekle', 'Kapora']) },
  { name: '06-saat-sec', theme: 'light', url: `/i/sosa-barber-club/randevu?hizmet=${SAC}`, prep: async (p) => {
      await p.getByText('Fark etmez', { exact: true }).first().click();
      await p.waitForTimeout(3500);
      const times = p.locator('main button').filter({ hasText: /^\s*\d\d:\d\d\s*$/ });
      console.log('  times:', await times.count());
      await times.nth(2).click();
      await p.waitForTimeout(1200);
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
];

(async () => {
  const browser = await chromium.launch();
  const meta = {};
  for (const s of SHOTS) {
    const page = await newPage(browser, s.theme);
    try {
      await page.goto(SITE + s.url, { waitUntil: 'networkidle' });
      await page.waitForTimeout(2500);
      await s.prep(page);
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
  fs.writeFileSync(`${OUT}/meta.json`, JSON.stringify(meta, null, 2));
  console.log('Ham ekranlar:', OUT);
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
