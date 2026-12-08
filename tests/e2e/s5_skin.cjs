// Scenario 5: the look ("skin") switch. The default visit keeps the classic design; ?skin=v2 previews
// the new one on this device only, survives navigation, and ?skin=classic or the preview page undoes it.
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

// Switching the theme or the look cross-fades for a moment (src/lib/theme.ts); colours are read after it.
const settled = (page) => page.waitForFunction(() => !document.documentElement.classList.contains('theme-transition'));

(async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
    const page = await context.newPage();
    const state = { user: null, db: { businesses: [], categories: [], notifications: [] }, rpc: { search_businesses: () => [] } };
    await installMocks(page, state);

    // 1. A normal visit: classic, light.
    await page.goto(`${BASE}/kategoriler`);
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 20000 });
    assert.deepEqual(await read(page), { skin: 'classic', theme: 'light', page: 'rgb(249, 248, 245)', toolbar: '#f9f8f5', stored: null });
    log('1 default visit is classic PASS');

    // 2. ?skin=v2 switches this device and is remembered on the next page.
    await page.goto(`${BASE}/kategoriler?skin=v2`);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    assert.deepEqual(await read(page), { skin: 'v2', theme: 'light', page: 'rgb(255, 255, 255)', toolbar: '#ffffff', stored: 'v2' });
    await page.goto(`${BASE}/tema-onizleme`);
    await page.getByRole('heading', { name: 'Sektörler' }).waitFor();
    assert.equal((await read(page)).skin, 'v2');
    // Headings use the single family, and a sector scope colours its own text.
    assert.match(await page.getByRole('heading', { level: 1 }).evaluate((el) => getComputedStyle(el).fontFamily), /^Figtree/);
    assert.equal(await page.getByRole('heading', { name: 'Sağlık', exact: true }).evaluate((el) => getComputedStyle(el).color), 'rgb(11, 119, 114)');
    await page.screenshot({ path: `${OUT}/s5_v2_light.png`, fullPage: true });
    log('2 ?skin=v2 preview PASS');

    // 3. Dark theme in the new look: its own page colour, and the sector colour turns light.
    await page.getByRole('switch', { name: 'Karanlık mod' }).click();
    await settled(page);
    const dark = await read(page);
    assert.deepEqual([dark.skin, dark.theme, dark.toolbar], ['v2', 'dark', '#0e1013']);
    assert.equal(await page.getByRole('heading', { name: 'Sağlık', exact: true }).evaluate((el) => getComputedStyle(el).color), 'rgb(95, 207, 201)');
    await page.getByRole('switch', { name: 'Karanlık mod' }).click();
    await settled(page);
    log('3 dark theme PASS');

    // 4. The preview page's own switch goes back to classic and forgets the choice.
    await page.getByRole('button', { name: 'Klasik' }).click();
    await settled(page);
    assert.deepEqual(await read(page), { skin: 'classic', theme: 'light', page: 'rgb(249, 248, 245)', toolbar: '#f9f8f5', stored: null });
    assert.match(await page.getByRole('heading', { level: 1 }).evaluate((el) => getComputedStyle(el).fontFamily), /Rango Display/);
    await page.getByRole('button', { name: 'Yeni' }).click();
    assert.equal((await read(page)).stored, 'v2');
    log('4 preview switch PASS');

    // 5. ?skin=classic undoes the preview from any page.
    await page.goto(`${BASE}/kategoriler?skin=classic`);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    assert.deepEqual(await read(page), { skin: 'classic', theme: 'light', page: 'rgb(249, 248, 245)', toolbar: '#f9f8f5', stored: null });
    log('5 ?skin=classic PASS');
    log('unknown endpoints:', [...new Set(state.unknown)].join(', '));
    await context.close();
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s5] FAIL', e);
  process.exit(1);
});
