// Scenario 5: the look and the light/dark theme. Every visit gets the one look (data-skin="v2"),
// light by default; the old ?skin= preview switch is gone and a choice it stored is forgotten; the
// theme toggle switches to dark, is remembered, and the sector colours follow it.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks } = require('./harness.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s5]', ...a);

const read = (page) =>
  page.evaluate(() => ({
    skin: document.documentElement.dataset.skin,
    theme: document.documentElement.dataset.theme,
    page: getComputedStyle(document.body).backgroundColor,
    toolbar: document.querySelector('meta[name="theme-color"]').getAttribute('content'),
    stored: localStorage.getItem('rango-skin'),
  }));

// Switching the theme cross-fades for a moment (src/lib/theme.ts); colours are read after it.
const settled = (page) => page.waitForFunction(() => !document.documentElement.classList.contains('theme-transition'));
const colorOf = (locator) => locator.evaluate((el) => getComputedStyle(el).color);

const LIGHT = { skin: 'v2', theme: 'light', page: 'rgb(255, 255, 255)', toolbar: '#ffffff', stored: null };

(async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
    const page = await context.newPage();
    const state = { user: null, db: { businesses: [], categories: [], notifications: [] }, rpc: { search_businesses: () => [] } };
    await installMocks(page, state);

    // 1. A normal visit: the new look, light, one type family, sector colours on the sector headings.
    await page.goto(`${BASE}/kategoriler`);
    const title = page.getByRole('heading', { level: 1 }).first();
    await title.waitFor({ timeout: 20000 });
    assert.deepEqual(await read(page), LIGHT);
    assert.match(await title.evaluate((el) => getComputedStyle(el).fontFamily), /^Figtree/);
    const health = page.getByRole('heading', { name: 'Sağlık', exact: true });
    assert.equal(await colorOf(health), 'rgb(11, 119, 114)');
    await page.screenshot({ path: `${OUT}/s5_light.png`, fullPage: true });
    log('1 default visit PASS');

    // 2. The preview switch no longer exists: ?skin=classic changes nothing, and a choice an earlier
    //    version stored on this device is removed.
    await page.evaluate(() => localStorage.setItem('rango-skin', 'classic'));
    await page.goto(`${BASE}/kategoriler?skin=classic`);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    assert.deepEqual(await read(page), LIGHT);
    log('2 ?skin= is ignored PASS');

    // 3. Dark theme: its own page and toolbar colour, the sector colour turns light, and the choice
    //    survives a reload.
    await page.getByRole('switch', { name: 'Karanlık mod' }).click();
    await settled(page);
    const dark = await read(page);
    assert.deepEqual([dark.skin, dark.theme, dark.page, dark.toolbar], ['v2', 'dark', 'rgb(14, 16, 19)', '#0e1013']);
    assert.equal(await colorOf(page.getByRole('heading', { name: 'Sağlık', exact: true })), 'rgb(95, 207, 201)');
    await page.reload();
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    assert.equal((await read(page)).theme, 'dark');
    await page.screenshot({ path: `${OUT}/s5_dark.png`, fullPage: true });
    log('3 dark theme PASS');

    // 4. Back to light.
    await page.getByRole('switch', { name: 'Karanlık mod' }).click();
    await settled(page);
    assert.deepEqual(await read(page), LIGHT);
    log('4 back to light PASS');
    log('unknown endpoints:', [...new Set(state.unknown)].join(', '));
    await context.close();
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s5] FAIL', e);
  process.exit(1);
});
