// Scenario 6: work photos ("Çalışmalarımız"). The owner adds photos, captions one and deletes one;
// a customer sees them on the business page and opens one large; a page whose photos cannot be
// loaded (table not there yet) still works.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { BASE, SUPA, installMocks, signIn } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s6]', ...a);
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const desktop = { viewport: { width: 1280, height: 900 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const ROOT = path.join(__dirname, '..', '..');
const PICTURES = ['public/icon-512.png', 'public/icon-192.png', 'public/apple-touch-icon.png'].map((p) => path.join(ROOT, p));
// The database only accepts a file in the business's own folder whose name starts with "work-" (migration 20261210090000).
const DB_URL_RULE = new RegExp(`^https://[A-Za-z0-9.-]+/storage/v1/object/public/business-media/${F.IDS.business}/work-[A-Za-z0-9-]+[.](jpg|png|webp)$`);

/** Storage: uploads succeed, public files are served as a small real picture. Registered after installMocks, so it wins. */
async function mockStorage(page, uploads) {
  const picture = fs.readFileSync(PICTURES[1]);
  await page.route(`${SUPA}/storage/v1/object/**`, async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const file = new URL(req.url()).pathname.replace('/storage/v1/object/', '');
    if (req.method() === 'GET') return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'image/png' }, body: picture });
    uploads.push({ method: req.method(), file });
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ Key: file, Id: 'mock' }) });
  });
}

function workRow(n, caption = '') {
  return {
    id: `a6000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    business_id: F.IDS.business,
    image_url: `${SUPA}/storage/v1/object/public/business-media/${F.IDS.business}/work-${1000 + n}-abc123.jpg`,
    caption,
    created_at: new Date(Date.UTC(2026, 11, 1, 10, n)).toISOString(),
  };
}

function ownerState(works) {
  const owner = { id: F.IDS.owner, email: 'owner@example.com' };
  const writes = [];
  let seq = 100;
  const state = {
    user: owner,
    db: {
      profiles: [F.profile(F.IDS.owner, 'business')],
      businesses: [F.business()],
      business_works: () => works.list,
      notifications: [], categories: [], appointments: [], appointment_messages: [], platform_settings: [F.platformSettings()],
    },
    rpc: {
      unread_message_counts: () => [],
      business_private_contact: () => [{ phone: F.BUSINESS_PHONE, email: 'salon@example.com' }],
    },
    writes: {
      business_works: ({ method, body, url }) => {
        const id = (url.searchParams.get('id') ?? '').replace(/^eq\./, '');
        writes.push({ method, body, id });
        if (method === 'POST') {
          const row = { ...workRow(++seq), ...body };
          works.list = [row, ...works.list];
          return row;
        }
        if (method === 'PATCH') works.list = works.list.map((w) => (w.id === id ? { ...w, ...body } : w));
        if (method === 'DELETE') works.list = works.list.filter((w) => w.id !== id);
        return [];
      },
    },
  };
  return { owner, state, writes };
}

async function ownerAddsPhotos(browser, device, name) {
  const works = { list: [] };
  const { owner, state, writes } = ownerState(works);
  const uploads = [];
  const context = await browser.newContext(device);
  await signIn(context, owner);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installMocks(page, state);
  await mockStorage(page, uploads);
  await page.goto(`${BASE}/isletme/calismalar`);
  await page.getByRole('heading', { name: 'Çalışmalarımız' }).waitFor();
  await page.getByText('Henüz fotoğraf eklenmedi').waitFor();
  await page.screenshot({ path: `${OUT}/s6-${name}-bos.png` });

  // Three photos at once.
  await page.locator('input[type=file]').setInputFiles(PICTURES);
  await page.getByText('3 fotoğraf eklendi.').waitFor();
  const tiles = page.locator('ul > li:has(input[aria-label="Fotoğraf açıklaması"])');
  assert.equal(await tiles.count(), 3, 'three photos listed');
  assert.equal(uploads.length, 3, 'three files uploaded');
  const inserts = writes.filter((w) => w.method === 'POST');
  assert.equal(inserts.length, 3, 'three rows added');
  for (const [i, w] of inserts.entries()) {
    assert.equal(w.body.business_id, F.IDS.business);
    assert.match(w.body.image_url, DB_URL_RULE, 'the address the app saves passes the database rule');
    assert.ok(w.body.image_url.endsWith(uploads[i].file.split('/').pop()), 'the saved address is the uploaded file');
    assert.ok(uploads[i].file.startsWith(`business-media/${F.IDS.business}/work-`), 'uploaded into the business folder');
  }
  await page.getByText('3/30 fotoğraf').waitFor();
  log(name, 'added 3 photos:', uploads.map((u) => u.file.split('/').pop().replace(/-\d+-/, '-…-')).join(', '));

  // Caption: saved when the field loses focus.
  const caption = tiles.first().getByLabel('Fotoğraf açıklaması');
  await caption.fill('Ombre ve fön');
  await caption.press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') !== 'Fotoğraf açıklaması');
  await page.waitForTimeout(300);
  const patch = writes.find((w) => w.method === 'PATCH');
  assert.ok(patch, 'caption saved');
  assert.deepEqual(patch.body, { caption: 'Ombre ve fön' });
  assert.equal(patch.id, works.list[0].id);
  assert.equal(works.list[0].caption, 'Ombre ve fön');

  // Leaving the caption unchanged does not write again.
  await caption.focus();
  await caption.press('Enter');
  await page.waitForTimeout(200);
  assert.equal(writes.filter((w) => w.method === 'PATCH').length, 1, 'no write when nothing changed');
  await page.screenshot({ path: `${OUT}/s6-${name}-liste.png` });

  // Delete the second photo: asks first.
  const victim = works.list[1].id;
  await tiles.nth(1).getByRole('button', { name: 'Fotoğrafı sil' }).click();
  await page.getByText('Fotoğraf silinsin mi?').waitFor();
  await page.getByRole('button', { name: 'Vazgeç' }).click();
  assert.equal(writes.filter((w) => w.method === 'DELETE').length, 0, 'cancel deletes nothing');
  await tiles.nth(1).getByRole('button', { name: 'Fotoğrafı sil' }).click();
  await page.getByRole('button', { name: 'Sil', exact: true }).click();
  await page.getByText('Fotoğraf silindi.').waitFor();
  assert.equal(await tiles.count(), 2, 'two photos left');
  assert.equal(writes.find((w) => w.method === 'DELETE').id, victim);
  assert.ok(uploads.some((u) => u.method === 'DELETE'), 'the file of the deleted photo is removed too');
  await page.getByText('2/30 fotoğraf').waitFor();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, 'no sideways scroll');
  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  log(name, 'owner flow ok');
}

async function ownerAtLimit(browser) {
  const works = { list: Array.from({ length: 30 }, (_, i) => workRow(i + 1)) };
  const { owner, state, writes } = ownerState(works);
  const context = await browser.newContext(desktop);
  await signIn(context, owner);
  const page = await context.newPage();
  await installMocks(page, state);
  await mockStorage(page, []);
  await page.goto(`${BASE}/isletme/calismalar`);
  await page.getByText('30/30 fotoğraf').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Fotoğraf ekle' }).isDisabled(), true, 'no more photos at the limit');
  assert.equal(writes.length, 0);
  await context.close();
  log('limit ok');
}

function customerState(works) {
  const services = [F.service(F.IDS.svcHair, 'Saç Kesimi', 500, null)];
  return {
    user: { id: F.IDS.customer, email: 'customer@example.com' },
    db: {
      profiles: [F.profile(F.IDS.customer, 'customer')],
      businesses: [F.business({ min_price: 500 })],
      services,
      employees: [F.employee(services.map((s) => s.id))],
      working_hours: F.hours(),
      service_categories: [],
      business_works: works,
      reviews: [], categories: [], favorites: [], notifications: [], platform_settings: [F.platformSettings()],
    },
    rpc: {
      business_service_prices: () => services.map((s) => F.priceRow(s, null)),
      public_booking_settings: () => F.bookingSettings(F.platformSettings()),
      unread_message_counts: () => [],
    },
  };
}

async function customerSeesPhotos(browser, device, name) {
  const state = customerState([workRow(3, 'Gelin saçı'), workRow(2), workRow(1, 'Ombre')]);
  const context = await browser.newContext(device);
  await signIn(context, state.user);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installMocks(page, state);
  await mockStorage(page, []);
  await page.goto(`${BASE}/i/${F.business().slug}`);
  const tab = page.getByRole('button', { name: /^Çalışmalar\s*3$/ });
  await tab.waitFor();
  await tab.click();
  const thumbs = page.locator('section:not([hidden]) ul button img');
  assert.equal(await thumbs.count(), 3, 'three photos on the business page');
  await page.getByText('Gelin saçı').first().waitFor();
  await thumbs.first().evaluate((img) => img.decode());
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/s6-${name}-sekme.png` });

  await thumbs.first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('1 / 3').waitFor();
  await dialog.getByText('Gelin saçı').waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/s6-${name}-buyuk.png` });
  await dialog.getByRole('button', { name: 'Sonraki' }).click();
  await dialog.getByText('2 / 3').waitFor();
  await dialog.getByRole('button', { name: 'Önceki' }).click();
  await dialog.getByRole('button', { name: 'Önceki' }).click();
  await dialog.getByText('3 / 3').waitFor();
  await dialog.getByText('Ombre').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, 'no sideways scroll');
  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  log(name, 'customer view ok');
}

/** No photos, or the table cannot be read (code live before the database change): the page works, without the tab. */
async function customerWithoutPhotos(browser, works, label) {
  const state = customerState(works);
  const context = await browser.newContext(iphone);
  await signIn(context, state.user);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installMocks(page, state);
  await page.goto(`${BASE}/i/${F.business().slug}`);
  await page.getByRole('button', { name: /^Hizmetler/ }).waitFor();
  await page.getByText('Saç Kesimi').first().waitFor();
  assert.equal(await page.getByRole('button', { name: /^Çalışmalar/ }).count(), 0, 'no tab without photos');
  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  log(label, 'ok');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await ownerAddsPhotos(browser, desktop, 'masaustu');
    await ownerAddsPhotos(browser, iphone, 'telefon');
    await ownerAtLimit(browser);
    await customerSeesPhotos(browser, desktop, 'masaustu');
    await customerSeesPhotos(browser, iphone, 'telefon');
    await customerWithoutPhotos(browser, [], 'no photos');
    await customerWithoutPhotos(browser, () => ({ __status: 404, __body: { code: 'PGRST205', message: "Could not find the table 'public.business_works' in the schema cache" } }), 'table missing');
    console.log('[s6] PASS');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s6] FAIL', e);
  process.exit(1);
});
