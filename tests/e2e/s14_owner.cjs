// Scenario 14: owner panel. Package services: the owner marks “Saç ve Sakal Tıraşı” as a package of
// Saç Kesimi + Sakal Kesimi (live comparison, 2–6 rule, server rule, card, delete warning, a service
// inside a package cannot be one, the “Paket mi?” suggestion never saves by itself). Real photos:
// the dashboard no longer counts a picked ready-made cover as a photo and suggests work photos; the
// profile preview follows the customer rule and keeps the ready-made covers folded away.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { BASE, SUPA, installMocks, signIn } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s14]', ...a);
const nbsp = (s) => s.replace(/[  ]/g, ' ');
const desktop = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const PICTURE = path.join(__dirname, '..', '..', 'public', 'icon-512.png');

const id = (n) => `55555555-5555-4555-8555-5555555556${String(n).padStart(2, '0')}`;
const HAIR = id(1);
const BEARD = id(2);
const PKG = id(3);
const BLOW = id(4);
const COMBO = id(5);
const KERATIN = id(6);
const CARE = id(7);
const PACKAGE_ERROR = { __status: 400, __body: { code: 'P0001', message: 'VEYRA_INVALID_INPUT_PACKAGE', details: null, hint: null } };
const ownMedia = (name) => `${SUPA}/storage/v1/object/public/business-media/${F.IDS.business}/${name}`;

function services() {
  return [
    F.service(HAIR, 'Saç Kesimi', 550, null, 0, { duration_minutes: 45 }),
    F.service(BEARD, 'Sakal Kesimi', 350, null, 1, { duration_minutes: 45 }),
    F.service(PKG, 'Saç ve Sakal Tıraşı', 700, null, 2, { duration_minutes: 45 }),
    F.service(BLOW, 'Fön', 250, null, 3, { duration_minutes: 30 }),
    F.service(COMBO, 'Saç Kesimi & Fön', 700, null, 4),
    F.service(KERATIN, 'Keratin Bakımı', 1500, null, 5, { is_active: false }),
    // A package with a switched-off service: listed, but not suggested to customers.
    F.service(CARE, 'Bakım Paketi', 1600, null, 6, { package_items: [KERATIN, BLOW] }),
  ];
}

// A hairdresser: its ready-made covers are the "hair" set (sector:hair-3 … hair-8).
const KUAFOR = { id: F.IDS.platformCategory, slug: 'kuafor', name: 'Kuaför', description: '', icon: 'scissors', image_url: null, sort_order: 0, is_active: true, sector: 'guzellik' };

function ownerState({ business = {}, works = [], employees = [F.employee([HAIR])] } = {}) {
  const owner = { id: F.IDS.owner, email: 'owner@example.com' };
  const db = { services: services() };
  const writes = [];
  const s = { failNext: false };
  const state = {
    user: owner,
    db: {
      profiles: [F.profile(F.IDS.owner, 'business')],
      businesses: [F.business({ categories: { name: KUAFOR.name, slug: KUAFOR.slug, icon: KUAFOR.icon, sector: KUAFOR.sector }, ...business })],
      services: () => db.services,
      service_categories: [],
      employees,
      working_hours: F.hours(),
      commission_records: [],
      business_works: works,
      categories: [KUAFOR],
      notifications: [], appointments: [], appointment_messages: [], platform_settings: [F.platformSettings()],
    },
    rpc: {
      unread_message_counts: () => [],
      business_customer_contacts: () => [],
      business_private_contact: () => [{ phone: F.BUSINESS_PHONE, email: 'salon@example.com' }],
    },
    writes: {
      services: ({ method, body, url }) => {
        const target = (url.searchParams.get('id') ?? '').replace(/^eq\./, '');
        writes.push({ method, body, id: target });
        if (s.failNext) {
          s.failNext = false;
          return PACKAGE_ERROR;
        }
        if (method === 'PATCH') {
          db.services = db.services.map((x) => (x.id === target ? { ...x, ...body } : x));
          return [{ id: target }];
        }
        return [];
      },
    },
  };
  return { owner, state, db, writes, s };
}

/** Storage files are served as a small real picture. Registered after installMocks, so it wins. */
async function mockStorage(page) {
  const picture = fs.readFileSync(PICTURE);
  await page.route(`${SUPA}/storage/v1/object/**`, (route) =>
    route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: picture }),
  );
}

async function open(browser, state, device = desktop) {
  const context = await browser.newContext(device);
  await signIn(context, state.user);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installMocks(page, state);
  await mockStorage(page);
  return { context, page, errors };
}

const serviceCard = (page, name) => page.locator('.card').filter({ has: page.locator('p.font-medium', { hasText: new RegExp(`^${name}$`) }) });
const pickRow = (dialog, name) => dialog.getByRole('checkbox').filter({ has: dialog.page().getByText(name, { exact: true }) });
/** The cookie notice covers part of the screen in screenshots. */
async function dismissCookies(page) {
  const ok = page.getByRole('button', { name: 'Anladım' });
  if (await ok.isVisible()) await ok.click();
}
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

async function packageEditor(browser) {
  const { state, db, writes, s } = ownerState();
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/isletme/hizmetler`);
  const pkgCard = serviceCard(page, 'Saç ve Sakal Tıraşı');
  await pkgCard.waitFor({ timeout: 20000 });
  await dismissCookies(page);

  // The existing package: badge, contents, and the warning about its switched-off service.
  const care = serviceCard(page, 'Bakım Paketi');
  await care.getByText('Paket', { exact: true }).waitFor();
  await care.getByText('İçerik: Keratin Bakımı + Fön').waitFor();
  await care.getByText('İçeriğinde pasif ya da silinmiş hizmet var; paket müşterilere önerilmez.').waitFor();
  assert.equal(await pkgCard.getByText('Paket', { exact: true }).count(), 0, 'not a package yet');

  await pkgCard.getByRole('button', { name: 'Düzenle' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Hizmeti düzenle').waitFor();
  const toggle = dialog.getByRole('switch', { name: /^Bu hizmet bir paket/ });
  assert.equal(await toggle.getAttribute('aria-checked'), 'false');
  await dialog.getByText('Müşteri bu hizmetleri ayrı ayrı sepete eklediğinde, paket daha uygunsa ona otomatik önerilir.', { exact: false }).waitFor();
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-checked'), 'true');

  // Candidates: the other services that are not packages (the switched-off one marked Pasif).
  const rows = dialog.getByRole('checkbox');
  assert.equal(await rows.count(), 5, 'every other non-package service is offered');
  assert.equal(await pickRow(dialog, 'Bakım Paketi').count(), 0, 'a package cannot go into a package');
  assert.equal(await pickRow(dialog, 'Saç ve Sakal Tıraşı').count(), 0, 'nor into itself');
  await pickRow(dialog, 'Keratin Bakımı').getByText('Pasif').waitFor();
  await dialog.getByText('Paketi yapan uzmanları Çalışanlar sayfasında seçmeyi unutmayın.').waitFor();

  // One service is not a package.
  await pickRow(dialog, 'Saç Kesimi').click();
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await dialog.getByText('Paket için en az 2, en fazla 6 hizmet seçin.').waitFor();
  assert.equal(writes.length, 0, 'nothing saved with one service');

  await pickRow(dialog, 'Sakal Kesimi').click();
  const compare = dialog.getByRole('status').filter({ hasText: 'Ayrı ayrı toplam' });
  await compare.waitFor();
  assert.equal(nbsp(await compare.innerText()), 'Ayrı ayrı toplam: ₺900 · Paket fiyatı: ₺700 · Müşteri ₺200 kazanır.');

  // A package that is not cheaper is allowed, with a warning.
  const price = dialog.getByLabel('Fiyat (₺, KDV dahil)');
  await price.fill('950');
  const warning = dialog.getByRole('status').filter({ hasText: 'düşük değil' });
  await warning.waitFor();
  assert.equal(nbsp(await warning.innerText()), 'Paket fiyatı içerdiği hizmetlerin toplamından (₺900) düşük değil; müşterilere öneri gösterilmez.');
  await price.fill('700');
  await compare.waitFor();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/s14-paket-modal-masaustu.png` });

  // The server refuses (its own package rule): a Turkish message, the form stays open.
  s.failNext = true;
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await page.getByText('Paket, bu işletmenin paket olmayan 2–6 hizmetini içerebilir.').waitFor();
  assert.equal(await dialog.isVisible(), true, 'the form stays open after a server error');

  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await page.getByText('Hizmet güncellendi.').waitFor();
  const saved = writes.filter((w) => w.method === 'PATCH');
  assert.equal(saved.length, 2);
  assert.equal(saved[1].id, PKG);
  assert.deepEqual(saved[1].body.package_items, [HAIR, BEARD], 'the package contents, in menu order');
  assert.equal(saved[1].body.price, 700);
  assert.deepEqual(db.services.find((x) => x.id === PKG).package_items, [HAIR, BEARD]);

  await pkgCard.getByText('Paket', { exact: true }).waitFor();
  await pkgCard.getByText('İçerik: Saç Kesimi + Sakal Kesimi').waitFor();
  assert.equal(await pkgCard.getByText('İçeriğinde pasif').count(), 0, 'a healthy package has no warning');
  assert.equal(await pkgCard.getByRole('button', { name: 'Paket mi? İçeriğini seçin' }).count(), 0, 'no suggestion on a package');
  await page.screenshot({ path: `${OUT}/s14-paket-kart-masaustu.png` });
  log('package saved:', JSON.stringify(saved[1].body.package_items));

  // Deleting a service that a package includes: the package is named.
  await serviceCard(page, 'Saç Kesimi').getByRole('button', { name: 'Sil' }).click();
  await page.getByText('Hizmet silinsin mi?').waitFor();
  await page.getByText('Bu hizmet “Saç ve Sakal Tıraşı” paketinin içeriğindedir; silinirse paket müşterilere önerilmez.').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Vazgeç' }).click();
  await page.getByText('Hizmet silinsin mi?').waitFor({ state: 'hidden' });
  // A service without a package says nothing about packages.
  await serviceCard(page, 'Saç Kesimi & Fön').getByRole('button', { name: 'Sil' }).click();
  await page.getByText('Hizmet silinsin mi?').waitFor();
  assert.equal(await page.getByText('içeriğindedir').count(), 0);
  await page.getByRole('dialog').getByRole('button', { name: 'Vazgeç' }).click();
  await page.getByText('Hizmet silinsin mi?').waitFor({ state: 'hidden' });

  // A service inside a package cannot become a package.
  await serviceCard(page, 'Saç Kesimi').getByRole('button', { name: 'Düzenle' }).click();
  const locked = page.getByRole('dialog').getByRole('switch', { name: /^Bu hizmet bir paket/ });
  await locked.waitFor();
  assert.equal(await locked.isDisabled(), true, 'the package switch is locked');
  await page.getByRole('dialog').getByText('Bu hizmet “Saç ve Sakal Tıraşı” paketinin içinde olduğu için paket yapılamaz.').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Vazgeç' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });

  // “Paket mi?”: a name that reads like a package opens the editor with a guess, saved only on Kaydet.
  const combo = serviceCard(page, 'Saç Kesimi & Fön');
  await combo.getByRole('button', { name: 'Paket mi? İçeriğini seçin' }).click();
  const guess = page.getByRole('dialog');
  assert.equal(await guess.getByRole('switch', { name: /^Bu hizmet bir paket/ }).getAttribute('aria-checked'), 'true');
  assert.equal(await pickRow(guess, 'Saç Kesimi').getAttribute('aria-checked'), 'true', 'a part of the name is ticked');
  assert.equal(await pickRow(guess, 'Fön').getAttribute('aria-checked'), 'true', 'the other part too');
  assert.equal(await pickRow(guess, 'Sakal Kesimi').getAttribute('aria-checked'), 'false');
  const comboCompare = guess.getByRole('status').filter({ hasText: 'Ayrı ayrı toplam' });
  assert.equal(nbsp(await comboCompare.innerText()), 'Ayrı ayrı toplam: ₺800 · Paket fiyatı: ₺700 · Müşteri ₺100 kazanır.');
  await guess.getByRole('button', { name: 'Vazgeç' }).click();
  await guess.waitFor({ state: 'detached' });
  assert.equal(writes.filter((w) => w.method === 'PATCH').length, 2, 'the suggestion is never saved by itself');
  // Only names that read like a package get the link.
  assert.equal(await serviceCard(page, 'Fön').getByRole('button', { name: 'Paket mi? İçeriğini seçin' }).count(), 0);

  assert.equal(await noSideways(page), false, 'no sideways scroll');
  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  log('package editor ok');
}

/** Switching a package back to a normal service sends an empty list; renaming a normal service sends no package_items. */
async function packageOffAndPlainSave(browser) {
  const { state, writes } = ownerState();
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/isletme/hizmetler`);
  await serviceCard(page, 'Bakım Paketi').getByRole('button', { name: 'Düzenle' }).click();
  const dialog = page.getByRole('dialog');
  // The switched-off service is still listed and ticked.
  assert.equal(await pickRow(dialog, 'Keratin Bakımı').getAttribute('aria-checked'), 'true');
  await dialog.getByRole('switch', { name: /^Bu hizmet bir paket/ }).click();
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await page.getByText('Hizmet güncellendi.').waitFor();
  assert.deepEqual(writes.at(-1).body.package_items, [], 'a former package is cleared');
  await dialog.waitFor({ state: 'detached' });

  await serviceCard(page, 'Fön').getByRole('button', { name: 'Düzenle' }).click();
  await page.getByRole('dialog').getByLabel('Hizmet adı').fill('Fön Çekimi');
  await page.getByRole('dialog').getByRole('button', { name: 'Kaydet' }).click();
  await page.getByText('Hizmet güncellendi.').last().waitFor();
  await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
  assert.equal(writes.at(-1).body.name, 'Fön Çekimi');
  assert.equal('package_items' in writes.at(-1).body, false, 'a plain service is saved as before');
  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  log('package off + plain save ok');
}

/** An admin (like a field agent) sends only what changed; the same contents in another order are no change. */
async function orphanPackage(browser) {
  // Every service of the package was deleted: it is still a package in the database. The editor starts with
  // the toggle on, and switching it off saves an empty list (the package can be cleared).
  const { state, writes } = ownerState();
  const base = state.db.services;
  state.db.services = () => base().map((x) => (x.id === PKG ? { ...x, package_items: [id(98), id(99)] } : x));
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/isletme/hizmetler`);
  const card = serviceCard(page, 'Saç ve Sakal Tıraşı');
  await card.getByText('İçeriğinde pasif ya da silinmiş hizmet var; paket müşterilere önerilmez.').waitFor();
  await card.getByRole('button', { name: 'Düzenle' }).click();
  const dialog = page.getByRole('dialog');
  const toggle = dialog.getByRole('switch', { name: /^Bu hizmet bir paket/ });
  assert.equal(await toggle.getAttribute('aria-checked'), 'true', 'still a package: the toggle starts on');
  await toggle.click();
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await page.getByText('Hizmet güncellendi.').waitFor();
  assert.deepEqual(writes.at(-1).body.package_items, [], 'switching it off clears the package');
  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  log('package with deleted contents can be cleared ok');
}

async function adminSendsOnlyChanges(browser) {
  const { state, writes } = ownerState();
  const admin = { id: '22222222-2222-4222-8222-2222222222ad', email: 'admin@example.com' };
  state.user = admin;
  state.db.profiles = [F.profile(admin.id, 'admin', { full_name: 'Yönetici' })];
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/yonetim/isletmeler/${F.IDS.business}`);
  const care = serviceCard(page, 'Bakım Paketi');
  await care.waitFor({ timeout: 20000 });
  await dismissCookies(page);

  // Saved as [Keratin, Fön], shown in menu order [Fön, Keratin]: only the price is sent.
  await care.getByRole('button', { name: 'Düzenle' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Fiyat (₺, KDV dahil)').fill('1500');
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await page.getByText('Hizmet güncellendi.').waitFor();
  await dialog.waitFor({ state: 'detached' });
  assert.deepEqual(writes.at(-1).body, { price: 1500 }, 'only the changed field');

  // Changing the contents sends only them.
  await care.getByRole('button', { name: 'Düzenle' }).click();
  await pickRow(dialog, 'Keratin Bakımı').click();
  await pickRow(dialog, 'Saç Kesimi').click();
  await dialog.getByRole('button', { name: 'Kaydet' }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.deepEqual(writes.at(-1).body, { package_items: [HAIR, BLOW] }, 'only the new contents, in menu order');
  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  log('admin diff ok');
}

async function packageEditorPhone(browser) {
  const { state } = ownerState();
  const { context, page, errors } = await open(browser, state, iphone);
  await page.goto(`${BASE}/isletme/hizmetler`);
  const pkgCard = serviceCard(page, 'Saç ve Sakal Tıraşı');
  await pkgCard.waitFor({ timeout: 20000 });
  await dismissCookies(page);
  await pkgCard.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/s14-hizmetler-telefon.png` });
  await pkgCard.getByRole('button', { name: 'Düzenle' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('switch', { name: /^Bu hizmet bir paket/ }).click();
  await pickRow(dialog, 'Saç Kesimi').click();
  await pickRow(dialog, 'Sakal Kesimi').click();
  const compare = dialog.getByRole('status').filter({ hasText: 'Ayrı ayrı toplam' });
  await compare.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/s14-paket-modal-telefon.png` });
  assert.equal(await noSideways(page), false, 'no sideways scroll');
  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  log('phone editor ok');
}

async function overview(browser, device, name) {
  // Approved, a picked ready-made cover, no gallery, no work photos.
  const { state } = ownerState({ business: { cover_url: 'sector:hair-5', gallery: [] } });
  const { context, page, errors } = await open(browser, state, device);
  await page.goto(`${BASE}/isletme`);
  const checklist = page.locator('section.card-gold');
  await checklist.getByRole('heading', { name: 'Profilinizi tamamlamanıza 1 adım kaldı' }).waitFor({ timeout: 20000 });
  const photoItem = checklist.getByRole('link', { name: 'İşletmenizin kendi fotoğrafını yükleyin' });
  assert.equal(await photoItem.getAttribute('href'), '/isletme/profil');
  assert.equal(await photoItem.locator('span.line-through').count(), 0, 'a ready-made cover is not a photo of the business');
  const tip = page.locator('section').filter({ hasText: 'Yaptığınız işleri gösterin' });
  await tip.getByText('Çalışma fotoğraflarınız işletme sayfanızdaki “Çalışmalar” sekmesinde görünür; müşteriler randevu almadan önce işinizi görebilir.').waitFor();
  await dismissCookies(page);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/s14-panel-${name}.png`, fullPage: true });
  assert.equal(await noSideways(page), false, 'no sideways scroll');
  const link = tip.getByRole('link', { name: 'Çalışma fotoğrafı ekle' });
  assert.equal(await link.getAttribute('href'), '/isletme/calismalar');
  await link.click();
  await page.getByRole('heading', { name: 'Çalışmalarımız' }).waitFor();
  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  log(name, 'overview ok');
}

async function overviewWithPhotos(browser) {
  // Pending, an uploaded gallery photo, one work photo, no staff yet.
  const work = { id: 'a6000000-0000-4000-8000-000000000001', business_id: F.IDS.business, image_url: ownMedia('work-1-abc.jpg'), caption: '', created_at: '2026-12-01T10:00:00Z' };
  const { state } = ownerState({ business: { status: 'pending', cover_url: null, gallery: [ownMedia('gallery-1.jpg')] }, works: [work], employees: [] });
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/isletme`);
  const checklist = page.locator('section.card-gold');
  await checklist.getByRole('heading', { name: 'Yayına hazır olmanıza 1 adım kaldı' }).waitFor({ timeout: 20000 });
  const photoItem = checklist.getByRole('link', { name: 'İşletmenizin kendi fotoğrafını yükleyin' });
  assert.equal(await photoItem.locator('span.line-through').count(), 1, 'an uploaded gallery photo counts');
  assert.equal(await page.getByText('Yaptığınız işleri gösterin').count(), 0, 'no tip once there is a work photo');
  assert.deepEqual(errors, [], 'no page errors');
  await context.close();

  // The work-photo count cannot be read (table not there yet): the dashboard works, without the tip.
  const missing = ownerState({ business: { cover_url: 'sector:hair-5' } });
  missing.state.db.business_works = () => ({ __status: 404, __body: { code: 'PGRST205', message: "Could not find the table 'public.business_works' in the schema cache" } });
  const second = await open(browser, missing.state);
  await second.page.goto(`${BASE}/isletme`);
  await second.page.getByRole('heading', { name: 'Profilinizi tamamlamanıza 1 adım kaldı' }).waitFor({ timeout: 20000 });
  assert.equal(await second.page.getByText('Yaptığınız işleri gösterin').count(), 0, 'no tip when the count is unknown');
  assert.deepEqual(second.errors, [], 'no page errors');
  await second.context.close();
  log('overview with photos / unknown works ok');
}

async function profilePhotos(browser, device, name) {
  // No cover at all: the hint, and the ready-made covers folded away.
  {
    const { state } = ownerState({ business: { cover_url: null, gallery: [] } });
    const { context, page, errors } = await open(browser, state, device);
    await page.goto(`${BASE}/isletme/profil`);
    await page.getByText('Henüz kendi fotoğrafınız yok.', { exact: false }).waitFor({ timeout: 20000 });
    await page.getByText('“Temsili görsel” etiketiyle görür', { exact: false }).waitFor();
    const summary = page.getByText('Şimdilik hazır bir görsel seç');
    await summary.waitFor();
    const picker = page.getByRole('radiogroup', { name: 'Hazır kapak görselleri' });
    assert.equal(await picker.isVisible(), false, 'the ready-made covers are folded away');
    const sub = page.locator('p', { hasText: 'Yaptığınız işler için' }).getByRole('link', { name: 'Çalışmalarımız' });
    assert.equal(await sub.getAttribute('href'), '/isletme/calismalar');
    await dismissCookies(page);
    await page.waitForTimeout(300);
    await page.locator('section.card').filter({ hasText: 'Görseller' }).screenshot({ path: `${OUT}/s14-profil-gorseller-${name}.png` });
    await summary.click();
    await picker.waitFor();
    assert.equal(await noSideways(page), false, 'no sideways scroll');
    assert.deepEqual(errors, [], 'no page errors');
    await context.close();
  }
  // A ready-made cover picked earlier: the picker is open with it chosen.
  {
    const { state } = ownerState({ business: { cover_url: 'sector:hair-5', gallery: [] } });
    const { context, page, errors } = await open(browser, state, device);
    await page.goto(`${BASE}/isletme/profil`);
    const picker = page.getByRole('radiogroup', { name: 'Hazır kapak görselleri' });
    await picker.waitFor({ timeout: 20000 });
    // The choices are the business's sector's own (they appear once the categories have loaded).
    await picker.locator('[role=radio][aria-checked=true]').waitFor();
    assert.equal(await picker.getByRole('radio', { name: 'Hazır görsel 3' }).getAttribute('aria-checked'), 'true');
    assert.match(await picker.getByRole('radio', { name: 'Hazır görsel 3' }).locator('img').getAttribute('src'), /sector-hair-5\.webp$/);
    assert.deepEqual(errors, [], 'no page errors');
    await context.close();
  }
  // Only gallery photos: the first one is the cover, as customers see it.
  {
    const { state } = ownerState({ business: { cover_url: 'sector:hair-5', gallery: [ownMedia('gallery-1.jpg'), ownMedia('gallery-2.jpg')] } });
    const { context, page, errors } = await open(browser, state, device);
    await page.goto(`${BASE}/isletme/profil`);
    const cover = page.getByRole('img', { name: 'Kapak' });
    await cover.waitFor({ timeout: 20000 });
    assert.equal(await cover.getAttribute('src'), ownMedia('gallery-1.jpg'));
    await page.getByText('Kapak fotoğrafı yüklemediğiniz için galerinizdeki ilk fotoğraf kapak olarak gösteriliyor.').waitFor();
    assert.equal(await page.getByText('Henüz kendi fotoğrafınız yok.', { exact: false }).count(), 0, 'no hint with own photos');
    assert.equal(await page.getByText('Temsili görsel', { exact: true }).count(), 0, 'no ready-made label');
    await dismissCookies(page);
    await cover.evaluate((img) => img.decode());
    await page.locator('section.card').filter({ hasText: 'Görseller' }).screenshot({ path: `${OUT}/s14-profil-galeri-${name}.png` });
    assert.deepEqual(errors, [], 'no page errors');
    await context.close();
  }
  log(name, 'profile photos ok');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await packageEditor(browser);
    await packageOffAndPlainSave(browser);
    await orphanPackage(browser);
    await adminSendsOnlyChanges(browser);
    await packageEditorPhone(browser);
    await overview(browser, desktop, 'masaustu');
    await overview(browser, iphone, 'telefon');
    await overviewWithPhotos(browser);
    await profilePhotos(browser, desktop, 'masaustu');
    await profilePhotos(browser, iphone, 'telefon');
    console.log('[s14] PASS');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s14] FAIL', e);
  process.exit(1);
});
