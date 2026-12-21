// Mağaza görselleri, 1. adım: uygulamanın ham ekranlarını alır (App Store için `ios`, Google Play için `android`).
// Uygulamayı mobil uygulama gibi açar (CapacitorCustomPlatform), durum çubuğu ve alt çizgi hariç, 4x.
// Konum: İzmir / Göztepe (listeden seçilmiş semt). "Mahallende neler var?" seçili semtin 2 km'sinde üçten az işletme
// varsa 5 km'ye bakar; 21 Aralık 2026'da Göztepe'nin 5 km'sinde 5 işletme vardı, Alsancak'ın yalnızca 1. İki mağazanın
// görselleri de bu tarihte Göztepe ile alındı. Konumu değiştirirsen mesafeler ve sıralama da değişir.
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
    // What picking İzmir → Göztepe from the list stores (src/lib/cities.ts).
    localStorage.setItem('veyra.location', JSON.stringify({ label: 'Göztepe', lat: 38.3969, lng: 27.0848, city: 'İzmir', precise: true }));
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

// Measures the screen as it will be shot, in app pt, [left, top, right, bottom]:
//   lines: every visible line of text and painted control (button, chip, field, icon, picture up to 64 pt tall),
//   boxes: painted boxes of any size (cards, rows, chips), whose edges must not show as a sliver inside a callout,
//   cuts:  lines that an edge of the visible screen cuts through, printed as KESİLEN (a good shot prints none),
//   free:  the page's own lines (not the header's or a bar's), with the edges, so a composer can tell which lines
//          are hidden behind a bar and a scroll range that cuts nothing can be computed.
// The edges are the header's bottom edge; the top edge of the bars along the bottom (tab bar, "Randevu al" /
// "Devam et"), or the screen's bottom edge less `fade` pt where there is none (birlestir-ios.cjs fades the last 12 pt
// into the home indicator band); and the screen's sides, except in rows that scroll sideways (a chip cut there shows
// that the row scrolls). Visually hidden text (sr-only) and invisible touch areas are left out.
const inspect = (page) => page.evaluate((fade) => {
  const W = innerWidth, H = innerHeight;
  const round = (r) => [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v * 10) / 10);
  const hidden = (el) => {
    for (let e = el, i = 0; e && i < 4; e = e.parentElement, i++) {
      const cs = getComputedStyle(e);
      if (cs.clip !== 'auto' || cs.clipPath !== 'none') return true;
      const r = e.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return true;
    }
    return !el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  // A control counts by the box one sees (a border or a background), not its larger invisible touch area.
  const paint = (c) => c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c);
  const boxed = (el) => {
    const cs = getComputedStyle(el);
    return ['img', 'svg'].includes(el.tagName.toLowerCase()) || paint(cs.backgroundColor) || cs.backgroundImage !== 'none'
      || ['Top', 'Bottom', 'Left', 'Right'].some((s) => parseFloat(cs[`border${s}Width`]) > 0 && paint(cs[`border${s}Color`]));
  };
  const scrollsSideways = (el) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const o = getComputedStyle(e).overflowX;
      if ((o === 'auto' || o === 'scroll') && e.scrollWidth > e.clientWidth) return true;
    }
    return false;
  };

  const header = document.querySelector('header');
  const top = header ? header.getBoundingClientRect().bottom : 0;
  // Bars stack (the "Randevu al" bar sits on the tab bar): walk up from the screen's bottom edge.
  const low = [...document.querySelectorAll('body *')].filter((el) => {
    const pos = getComputedStyle(el).position;
    const r = el.getBoundingClientRect();
    return (pos === 'fixed' || pos === 'sticky') && r.height > 0 && r.top >= H / 2 && el.checkVisibility();
  });
  let bottom = H;
  const bars = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const el of low) {
      const r = el.getBoundingClientRect();
      if (bars.includes(el) || r.bottom < bottom - 2) continue;
      bars.push(el);
      if (r.top < bottom) { bottom = r.top; grew = true; }
    }
  }
  bottom = Math.min(bottom, H - fade);
  const inBar = (n) => (header && header.contains(n)) || bars.some((b) => b.contains(n));

  const lines = [], free = [], cuts = new Set();
  const take = (r, what, node) => {
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) return;
    lines.push(round(r));
    if (inBar(node)) return;
    free.push(round(r));
    for (const [line, where] of [[top, 'üst'], [bottom, 'alt']]) {
      if (r.top < line - 0.5 && r.bottom > line + 0.5) cuts.add(`${where} ${Math.round(line)}: ${what} (${Math.round(r.top)}–${Math.round(r.bottom)})`);
    }
    if ((r.left < -0.5 || r.right > W + 0.5) && !scrollsSideways(node)) cuts.add(`yan: ${what} (x ${Math.round(r.left)}–${Math.round(r.right)})`);
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const t = n.textContent.trim();
    if (!t || hidden(n.parentElement)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) take(r, JSON.stringify(t.slice(0, 32)), n.parentElement);
  }
  for (const el of document.querySelectorAll('button, a, img, input, select, svg')) {
    const r = el.getBoundingClientRect();
    if (r.height <= 64 && boxed(el) && !hidden(el)) take(r, el.tagName.toLowerCase() + (el.textContent.trim() ? ' ' + JSON.stringify(el.textContent.trim().slice(0, 24)) : ''), el);
  }
  const boxes = [];
  for (const el of document.querySelectorAll('main *, [role="dialog"] *')) {
    const r = el.getBoundingClientRect();
    if (r.width * r.height > 0.8 * W * H || r.width < 8 || r.height < 8 || r.bottom <= 0 || r.top >= H || !boxed(el) || hidden(el)) continue;
    boxes.push(round(r));
  }
  return { top: Math.round(top), bottom: Math.round(bottom), cuts: [...cuts], lines, free, boxes };
}, PLATFORM === 'ios' ? 12 : 0);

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
      // The tab bar's top edge between the "Mahallende neler var?" chips and its first row (and the row's
      // "Yeni" badge), so neither is cut.
      const hb = await headerBottom(p);
      await scrollToText(p, 'Randevunun', hb + 28);
    }, prepAndroid: async (p) => {
      // A shorter screen: start at the intro text so the search box and the chips are in view.
      const hb = await headerBottom(p);
      await scrollToText(p, 'Kuaför, berber', hb + 14);
    }, callout: (p) => boxOf(p, 'Bugün müsait olanlar', ['Kuaför']) },  // the category chips
  // "Mahallende neler var?" on the Keşfet page: the section's top just under the header; the callout is its first row.
  { name: '02-mahallende', theme: 'light', url: '/kesfet', prep: async (p) => {
      const hb = await headerBottom(p);
      // The section's own top edge goes under the header; its last button ends 13 pt above the tab bar.
      await scrollToText(p, 'Mahallende neler var?', hb + 50);
    }, prepAndroid: async (p) => {
      // The "Göztepe · 5 km içinde" line under the header and the third row's text above the tab bar.
      const hb = await headerBottom(p);
      await scrollToText(p, 'Mahallende neler var?', hb + 42);
    }, callout: (p) => p.evaluate(() => {
      const sec = document.getElementById('hood-title')?.closest('section');
      const row = sec && sec.querySelector('a[href^="/i/"]');
      if (!row) return null;
      const r = row.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    }) },
  { name: '03-arama', theme: 'light', url: '/ara?q=' + encodeURIComponent('Saç kesimi'), prep: async (p) => {
      // The first card's service and price 10 pt above the tab bar; the title goes wholly under the header.
      const dy = await p.evaluate(() => {
        const card = document.querySelector('main a[href^="/i/"]');
        const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tabbar-h')) || 61;
        return card.getBoundingClientRect().bottom - (window.innerHeight - bar) + 10;
      });
      await scrollDown(p, dy);
    },
    prepAndroid: async (p) => {
      // The first card down to its service and price above the tab bar, with the result count and sort box
      // whole under the header (the only scroll range where neither edge cuts a line).
      const hb = await headerBottom(p);
      await p.evaluate((hb) => {
        const card = document.querySelector('main a[href^="/i/"]');
        window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - hb - 66);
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
      // The address card ends at the header's edge and the "Randevu al" bar's top edge falls in the fifth service's
      // top padding, so no service name is cut.
      const hb = await headerBottom(p);
      await scrollToText(p, 'Uzmanlar', hb + 37);
    }, prepAndroid: async (p) => {
      // The tabs under the header and two whole services above the bottom bar; the third one's name goes
      // wholly under the bar.
      const hb = await headerBottom(p);
      await scrollToText(p, 'Uzmanlar', hb + 37);
    }, callout: (p) => boxOf(p, 'Saç Kesimi', ['Ekle', 'Kapora']) },
  { name: '06-saat-sec', theme: 'light', url: `/i/sosa-barber-club/randevu?hizmet=${SAC}`, prep: pickTime,
    prepAndroid: async (p) => {
      // Lower, so the first row of evening times ends above the "Devam et" bar instead of being cut through.
      await pickTime(p);
      await scrollDown(p, 49);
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
    }, prepAndroid: async (p) => {
      // As 03 on Android: the only scroll range where neither edge cuts a line.
      const hb = await headerBottom(p);
      await p.evaluate((hb) => {
        const card = document.querySelector('main a[href^="/i/"]');
        window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - hb - 66);
      }, hb);
      await p.waitForTimeout(800);
    }, callout: async () => null },
  // For service providers: the sign-up screen with "İşletme" chosen; the callout is its three steps. On iOS 30 pt lower,
  // so both lines of the hint under the phone field end above the composer's fade (the logo row stays whole at the top).
  { name: '08-isletme-ol', theme: 'light', url: '/kayit?tip=isletme', prep: async (p) => { await scrollDown(p, 30); },
    prepAndroid: async () => {},
    callout: (p) => boxOf(p, 'Hesabınızı oluşturun', ['Onay ve yayın']) },
];

(async () => {
  const browser = await chromium.launch();
  // With a name filter, the other shots' boxes stay in meta.json (their raw images are left as they are).
  const metaFile = `${OUT}/meta.json`;
  const meta = ONLY.length && fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};
  // `only`: a shot that only one store's set uses (none at the moment).
  const shots = SHOTS.filter((s) => (!s.only || s.only === PLATFORM) && (!ONLY.length || ONLY.some((o) => s.name.startsWith(o))));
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
      const { top, bottom, cuts, lines, free, boxes } = await inspect(page);
      await page.screenshot({ path: `${OUT}/${s.name}.png` });
      meta[s.name] = { callout, theme: s.theme, lines, boxes, edges: [top, bottom], free };
      console.log(s.name, 'kb-open was', kb, JSON.stringify(callout), `kenarlar ${top}/${bottom}`);
      for (const c of cuts) console.log('  KESİLEN', c);
      if (cuts.length) process.exitCode = 1;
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
