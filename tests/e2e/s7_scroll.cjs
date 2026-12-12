// Scenario 7: where a page opens. A new address opens at its top and is never drawn at the old
// scroll position first; a sector link in the footer opens the categories page at that sector; a
// link to the page that is already open (the same sector again, "Kategoriler" on the categories
// page, the logo on the home page) goes to its place instead of doing nothing.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks } = require('./harness.cjs');

const log = (...a) => console.log('[s7]', ...a);

const CATEGORIES = ['Kuaför', 'Berber', 'Nail Art', 'Güzellik Merkezi', 'Cilt Bakımı', 'Masaj', 'Manikür', 'Pedikür'].map((name, i) => ({
  id: `c${i}`,
  name,
  slug: name.toLowerCase().replace(/ç/g, 'c').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/\s+/g, '-'),
  icon: 'sparkles',
  description: '',
  is_active: true,
  sort_order: i,
}));

// The sector whose heading is at the top of the window (under the sticky header), "top" above the first one.
const where = (page) =>
  page.evaluate(() => {
    const sections = [...document.querySelectorAll('section[data-sector]')].map((s) => ({ id: s.id, top: s.getBoundingClientRect().top }));
    const at = sections.filter((s) => s.top <= 140).pop();
    return { path: location.pathname + location.hash, y: Math.round(scrollY), at: at ? at.id : 'top', top: at ? Math.round(at.top) : null };
  });

async function run(browser, name, options) {
  const context = await browser.newContext({ ...options, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const state = { user: null, db: { businesses: [], categories: CATEGORIES, notifications: [] }, rpc: { search_businesses: () => [] } };
  await installMocks(page, state);

  // The first-visit city question (CityPrompt) would cover the page under a phone user agent; this
  // scenario is about scroll positions, so the question counts as already answered with "later".
  await page.addInitScript(() => { try { sessionStorage.setItem('rango.cityPromptDismissed', '1'); } catch { /* ignore */ } });
  // Every frame that is painted is recorded: the page must never be shown at a wrong place in between.
  await page.addInitScript(() => {
    window.__frames = [];
    const tick = () => {
      const first = document.querySelector('section[data-sector]');
      window.__frames.push({ path: location.pathname, sectors: Boolean(first), y: Math.round(scrollY) });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const framesOn = (path) => page.evaluate((p) => window.__frames.filter((f) => f.path === p && f.sectors), path);
  const press = async (text) => {
    const link = page.locator('footer a', { hasText: text }).first();
    await link.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await link.click();
    await page.waitForTimeout(700);
    return where(page);
  };
  const toFoot = () => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

  await page.goto(`${BASE}/`);
  await page.locator('footer a', { hasText: 'Kategoriler' }).first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);

  // 1. From the foot of the home page to the categories page: at the top, in every painted frame.
  let at = await press('Kategoriler');
  assert.deepEqual({ path: at.path, y: at.y }, { path: '/kategoriler', y: 0 });
  let frames = await framesOn('/kategoriler');
  assert.ok(frames.length > 0, 'the categories page was painted');
  assert.deepEqual(frames.filter((f) => f.y !== 0), [], 'the categories page is never painted away from its top');
  log(name, '1 new page opens at the top, no frame elsewhere PASS');

  // 2. The same link at the foot of the page it points to: back to the top.
  await toFoot();
  assert.ok((await where(page)).y > 300);
  at = await press('Kategoriler');
  assert.equal(at.y, 0);
  log(name, '2 link to the open page goes to its top PASS');

  // 3. A sector opens at its heading, just under the sticky header.
  at = await press('Eğitim ve Dersler');
  assert.equal(at.path, '/kategoriler#egitim');
  assert.equal(at.at, 'egitim');
  assert.ok(at.top >= 60 && at.top <= 140, `the heading is under the header (top ${at.top})`);
  at = await press('Güzellik ve Bakım');
  assert.equal(at.path, '/kategoriler#guzellik');
  assert.equal(at.at, 'guzellik');
  log(name, '3 sector links open at the sector PASS');

  // 4. The reported case: the same sector again from the foot of the page (the address does not change).
  await toFoot();
  assert.notEqual((await where(page)).at, 'guzellik');
  at = await press('Güzellik ve Bakım');
  assert.equal(at.path, '/kategoriler#guzellik');
  assert.equal(at.at, 'guzellik');
  log(name, '4 the same sector again opens it PASS');

  // 5. "Kategoriler" while a sector is in the address: the top of the page.
  await toFoot();
  at = await press('Kategoriler');
  assert.deepEqual({ path: at.path, y: at.y }, { path: '/kategoriler', y: 0 });
  log(name, '5 from a sector back to the top PASS');

  // 6. From another page straight to a sector: never painted anywhere but at that sector or the top.
  await page.goto(`${BASE}/`);
  await page.locator('footer a', { hasText: 'Kategoriler' }).first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  at = await press('Güzellik ve Bakım');
  assert.equal(at.at, 'guzellik');
  frames = await framesOn('/kategoriler');
  assert.deepEqual(frames.filter((f) => f.y !== at.y && f.y !== 0), [], 'no frame at another place');
  log(name, '6 home page to a sector, no frame elsewhere PASS');

  // 7. Back goes to the page before, forward returns to the sector; the logo on the home page goes to its top.
  await page.goBack();
  await page.waitForTimeout(700);
  assert.equal((await where(page)).path, '/');
  await page.goForward();
  await page.waitForTimeout(700);
  assert.equal((await where(page)).at, 'guzellik');
  await page.goto(`${BASE}/`);
  await page.locator('footer a', { hasText: 'Kategoriler' }).first().waitFor({ timeout: 20000 });
  await toFoot();
  assert.ok((await where(page)).y > 300);
  await page.evaluate(() => document.querySelector('header a[href="/"]').click());
  await page.waitForTimeout(400);
  assert.equal((await where(page)).y, 0);
  log(name, '7 back/forward and the logo PASS');

  // 8. The header's "Sektörler" menu (desktop): "Tüm kategoriler" on the categories page itself goes
  //    to the top and closes the menu; from far down another page the categories page opens at its top.
  const menuButton = page.getByRole('button', { name: 'Sektörler' });
  if (await menuButton.isVisible()) {
    const viaMenu = async () => {
      await menuButton.click();
      await page.getByRole('link', { name: /Tüm kategoriler/ }).click();
      await page.waitForTimeout(700);
      return where(page);
    };
    await toFoot();
    at = await viaMenu();
    assert.deepEqual({ path: at.path, y: at.y }, { path: '/kategoriler', y: 0 });
    await toFoot();
    at = await viaMenu();
    assert.equal(at.y, 0, 'the same page again: back to its top');
    assert.equal(await menuButton.getAttribute('aria-expanded'), 'false', 'the menu closes after a choice');
    assert.equal(await page.getByRole('link', { name: /Tüm kategoriler/ }).count(), 0);
    log(name, '8 header menu to the categories page PASS');
  }

  // 9. A hash that cannot be read does not break the page.
  await page.goto(`${BASE}/kategoriler#%E0%A4%A`);
  await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 20000 });
  assert.equal((await where(page)).y, 0);

  assert.deepEqual(errors, [], 'no page errors');
  assert.deepEqual(state.unknown ?? [], [], 'no unknown requests');
  log(name, '9 unreadable hash, no page errors PASS');
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await run(browser, 'desktop', { viewport: { width: 1280, height: 720 } });
    await run(browser, 'phone', { ...devices['iPhone 13'], deviceScaleFactor: 1 });
    log('PASS');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s7] FAIL', e);
  process.exit(1);
});
