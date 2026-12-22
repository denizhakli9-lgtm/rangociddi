// Scenario 12: the business page after the customer feedback round (Sosa Barber Club case).
// 12a package: hair ₺550 + beard ₺350 = ₺900 in the cart → "“Saç ve Sakal Tıraşı” paketi ₺700 — ₺200 daha uygun";
//     "Paketle değiştir" leaves only the package (₺700), a toast says so, "Randevu al" books the package
// 12b no offer when a campaign makes the separate services cheaper, when nobody does the package, or when the
//     package includes a service that is not offered; "Pakete dahil" lists only offered services
// 12c a closed offer stays closed; 12d the package in the cart plus one of its services → "Sepetten çıkar"
// 12e iPhone 13: compact offer inside the booking bar, "İlk müsait saat" line, cookie notice above the bar
// 12f booking steps: offer on the service step only; accepting clears the specialist and the time
// 12g first free time: header line, aside link straight to the summary at that time, a taken time goes back
//     to the time step, "Bugün dolu · ilk boş: Yarın 10:00", working-hours text when first_free_slots is unknown
// 12h time step: a full first day moves on to the first day with free times (single service and cart), with a note;
//     a click on the full day afterwards shows it as it is
// 12i header photos: stock (Pexels) photos are not shown (labelled sector cover, no request to Pexels); work
//     photos stay in the "Çalışmalar" tab (the header matches the static page); an own gallery photo has no tag
// 12j English spot check
// 12k distance from the visitor: "Size 3,8 km uzaklıkta" (decimal comma), English "3.8 km away"
// The browser clock is fixed at 12:00 İstanbul today (hours 09–21), so "today", "tomorrow" and "open" are stable.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { BASE, SUPA, installMocks, rpcCalls } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s12]', ...a);
const flat = (s) => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
const desktop = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };

const dayKey = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + offset * 86400000));
const TODAY = dayKey(0);
const TOMORROW = dayKey(1);
const at = (key, hhmm) => `${key}T${hhmm}:00+03:00`;
const NOON = new Date(at(TODAY, '12:00'));

const HAIR = F.IDS.svcHair;
const BEARD = F.IDS.svcNails;
const PKG = '55555555-5555-4555-8555-555555555503';
const GHOST = '55555555-5555-4555-8555-555555555504';
const PEXELS = (n) => `https://images.pexels.com/photos/${n}/pexels-photo-${n}.jpeg?auto=compress&w=1200`;
const PICTURE = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'icon-192.png'));

function workRow(n) {
  return {
    id: `a6000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    business_id: F.IDS.business,
    image_url: `${SUPA}/storage/v1/object/public/business-media/${F.IDS.business}/work-${1000 + n}-abc123.jpg`,
    caption: `Kesim ${n}`,
    created_at: new Date(Date.UTC(2026, 11, 1, 10, n)).toISOString(),
  };
}

/**
 * opts: campaign (hair −50%), staff (services the specialist offers), items (package_items), firstSlot (row or
 * null = not mocked), slots (date → times for get_available_slots / get_cart_slots), business (overrides), works.
 */
function build(opts = {}) {
  const hair = F.service(HAIR, 'Saç Kesimi', 550, null, 0, { duration_minutes: 45 });
  const beard = F.service(BEARD, 'Sakal Kesimi', 350, null, 1, { duration_minutes: 45 });
  const pkg = F.service(PKG, 'Saç ve Sakal Tıraşı', 700, null, 2, { duration_minutes: 45, package_items: opts.items ?? [HAIR, BEARD] });
  const ghost = F.service(GHOST, 'Ense Tıraşı', 100, null, 3, { duration_minutes: 15, is_active: false });
  const ps = F.platformSettings();
  const b = F.business({
    name: 'Sosa Barber Club', slug: 'sosa-barber-club', district: 'Konak', city: 'İzmir', min_price: 350,
    categories: { name: 'Berber', slug: 'berber', icon: 'scissors', sector: 'barber' }, ...opts.business,
  });
  const slots = opts.slots ?? { [TODAY]: ['18:30', '19:00'], [TOMORROW]: ['10:00'] };
  const times = (a) => (slots[a.p_date] ?? []).map((t) => ({ slot_start: at(a.p_date, t), slot_employee_id: F.IDS.employee }));
  const state = {
    user: null,
    db: {
      businesses: [b], services: [hair, beard, pkg, ghost], employees: [F.employee(opts.staff ?? [HAIR, BEARD, PKG])], working_hours: F.hours(),
      service_categories: [], reviews: [], categories: [], favorites: [], notifications: [], business_works: opts.works ?? [], platform_settings: [ps],
    },
    rpc: {
      business_service_prices: () => [F.priceRow(hair, opts.campaign ? { name: 'Kış İndirimi', type: 'percentage', value: 50 } : null), F.priceRow(beard, null), F.priceRow(pkg, null)],
      public_booking_settings: () => F.bookingSettings(ps),
      get_available_slots: times,
      get_cart_slots: times,
      unread_message_counts: () => [],
    },
  };
  if (opts.firstSlot) state.rpc.first_free_slots = () => [{ business_id: b.id, duration_minutes: 45, ...opts.firstSlot }];
  return { state, b, hair, beard, pkg };
}

const firstToday = { slot_start: at(TODAY, '18:30'), slots: [at(TODAY, '18:30'), at(TODAY, '19:00')], service_id: HAIR, service_name: 'Saç Kesimi', price: 550 };

async function open(browser, state, device = desktop) {
  const context = await browser.newContext(device);
  await context.clock.setFixedTime(NOON);
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => requests.push(r.url()));
  await installMocks(page, state);
  // Storage files (work photos) are served as a small real picture.
  await page.route(`${SUPA}/storage/v1/object/**`, (route) => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' }, body: PICTURE }));
  return { context, page, errors, requests };
}

const addButton = (page, name) => page.getByRole('button', { name: `${name}: ekle` });
const offerBox = (page) => page.locator('[data-package-offer]:visible');
const cartBox = (page) => page.locator('[data-cart-summary]:visible');
const OFFER_TITLE = '“Saç ve Sakal Tıraşı” paketi ₺700 — ₺200 daha uygun';

async function addHairAndBeard(page) {
  await addButton(page, 'Saç Kesimi').waitFor({ timeout: 20000 });
  await addButton(page, 'Saç Kesimi').click();
  await addButton(page, 'Sakal Kesimi').click();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-cart-summary]')].some((el) => el.textContent.includes('2 hizmet')));
}

async function packageSwap(browser) {
  const { state, b } = build();
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/i/${b.slug}`);
  await addHairAndBeard(page);
  assert.match(flat(await cartBox(page).innerText()), /2 hizmet · 1 sa 30 dk ₺900/, 'separately: ₺900');
  const offer = offerBox(page);
  await offer.waitFor();
  const text = flat(await offer.innerText());
  assert.ok(text.includes(OFFER_TITLE), `offer title: ${text}`);
  assert.ok(text.includes('Saç Kesimi ve Sakal Kesimi hizmetlerini tek pakette içerir.'), 'what the package includes');
  assert.ok(text.includes('Süre: 45 dk (şu an 1 sa 30 dk)'), 'the duration changes, so it is said');
  assert.equal(await offer.getAttribute('role'), 'status');
  await page.screenshot({ path: `${OUT}/s12_offer_desktop.png` });

  await offer.getByRole('button', { name: 'Paketle değiştir' }).click();
  await page.getByText('Sepetiniz “Saç ve Sakal Tıraşı” ile güncellendi.').waitFor();
  const cart = flat(await cartBox(page).innerText());
  assert.match(cart, /1 hizmet · 45 dk ₺700/, `cart after the swap: ${cart}`);
  assert.ok(cart.includes('Saç ve Sakal Tıraşı') && !cart.includes('Saç Kesimi') && !cart.includes('Sakal Kesimi'), 'only the package is left');
  assert.equal(await offerBox(page).count(), 0, 'no offer once swapped');
  assert.equal(await page.getByRole('button', { name: /^Saç ve Sakal Tıraşı: eklendi/ }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'Randevu al' }).click();
  await page.waitForURL(/\/randevu\?hizmet=/);
  assert.equal(new URL(page.url()).searchParams.get('hizmet'), PKG, 'the booking is for the package');
  await page.getByText('Fark etmez').waitFor({ timeout: 10000 });
  assert.deepEqual(errors, []);
  log('12a hair + beard ₺900 → package ₺700, toast, booking link with the package PASS');
  await context.close();
}

async function noOffer(browser) {
  for (const [label, opts, total] of [
    ['campaign makes the separate services cheaper (₺275 + ₺350 = ₺625)', { campaign: true }, '₺625'],
    ['the specialist does not do the package', { staff: [HAIR, BEARD] }, '₺900'],
    ['the package includes a service that is not offered', { items: [HAIR, BEARD, GHOST] }, '₺900'],
  ]) {
    const { state, b } = build(opts);
    const { context, page } = await open(browser, state);
    await page.goto(`${BASE}/i/${b.slug}`);
    await addHairAndBeard(page);
    assert.ok(flat(await cartBox(page).innerText()).includes(total), `${label}: total ${total}`);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-package-offer]').count(), 0, `${label}: no offer`);
    if (opts.items) {
      // One of its services is not on the page: no incomplete "Pakete dahil" line (it would understate the price).
      assert.equal(await page.locator('[data-package-items]').count(), 0, `${label}: no incomplete contents line`);
    }
    await context.close();
  }
  log('12b no offer: cheaper with a campaign, nobody does the package, package item not offered PASS');
}

async function dismissAndDuplicate(browser) {
  const { state, b } = build();
  const { context, page } = await open(browser, state);
  await page.goto(`${BASE}/i/${b.slug}`);
  await addButton(page, 'Saç Kesimi').waitFor({ timeout: 20000 });
  // The package row says what it includes.
  assert.equal(flat(await page.locator('[data-package-items]').innerText()), 'Pakete dahil: Saç Kesimi, Sakal Kesimi');
  await addHairAndBeard(page);
  await offerBox(page).waitFor();
  await offerBox(page).getByRole('button', { name: 'Öneriyi kapat' }).click();
  assert.equal(await offerBox(page).count(), 0, 'closed');
  await page.getByRole('button', { name: 'Sakal Kesimi: sepetten çıkar' }).click();
  await addButton(page, 'Sakal Kesimi').click();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-cart-summary]')].some((el) => el.textContent.includes('2 hizmet')));
  await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-package-offer]').count(), 0, 'a closed offer stays closed during the visit');
  log('12c dismissed offer stays dismissed PASS');

  // The package and one of its services: offered to take the duplicate out.
  await page.reload();
  await addButton(page, 'Saç ve Sakal Tıraşı').waitFor({ timeout: 20000 });
  await addButton(page, 'Saç ve Sakal Tıraşı').click();
  await addButton(page, 'Saç Kesimi').click();
  const offer = offerBox(page);
  await offer.waitFor();
  assert.ok(flat(await offer.innerText()).includes('Saç Kesimi zaten “Saç ve Sakal Tıraşı” paketine dahil.'), flat(await offer.innerText()));
  await page.screenshot({ path: `${OUT}/s12_duplicate_desktop.png` });
  await offer.getByRole('button', { name: 'Sepetten çıkar' }).click();
  await page.getByText('Saç Kesimi sepetten çıkarıldı.').waitFor();
  const cart = flat(await cartBox(page).innerText());
  assert.match(cart, /1 hizmet · 45 dk ₺700/);
  assert.ok(!cart.includes('Saç Kesimi'), 'the duplicate is gone');
  log('12d package + one of its services: "Sepetten çıkar" PASS');
  await context.close();
}

/** The cookie notice ends above the booking bar (polled: the bar and the notice follow each other's size). */
async function noticeAboveBar(page, message) {
  const deadline = Date.now() + 3000;
  for (;;) {
    const notice = await page.locator('[data-cookie-notice]').boundingBox();
    const bar = await page.locator('[data-booking-bar]').boundingBox();
    if (notice && bar && notice.y + notice.height <= bar.y) return { notice, bar };
    if (Date.now() > deadline) assert.fail(`${message} (notice ${JSON.stringify(notice)}, bar ${JSON.stringify(bar)})`);
    await page.waitForTimeout(100);
  }
}

async function phone(browser) {
  const { state, b } = build({ firstSlot: firstToday });
  const { context, page } = await open(browser, state, iphone);
  await page.goto(`${BASE}/i/${b.slug}`);
  const bar = page.locator('[data-booking-bar]');
  const line = bar.locator('[data-first-slot]');
  await line.waitFor({ timeout: 20000 });
  assert.equal(flat(await line.innerText()), 'İlk müsait saat: Bugün 18:30 · Saç Kesimi');
  await page.locator('[data-cookie-notice]').waitFor();
  await noticeAboveBar(page, 'cookie notice covers the bar with the first free time');
  await page.screenshot({ path: `${OUT}/s12_phone_first_slot.png` });

  await addHairAndBeard(page);
  const offer = bar.locator('[data-package-offer]');
  await offer.waitFor();
  const text = flat(await offer.innerText());
  assert.ok(text.includes(OFFER_TITLE), text);
  assert.ok(!text.includes('tek pakette'), 'compact: without the "includes" line');
  assert.equal(await bar.locator('[data-first-slot]').count(), 0, 'no first-time line while the cart has services');
  const { notice, bar: box } = await noticeAboveBar(page, 'cookie notice covers the package offer');
  log(`phone: bar ${Math.round(box.height)}px high at y=${Math.round(box.y)}, notice ends at ${Math.round(notice.y + notice.height)}`);
  await page.screenshot({ path: `${OUT}/s12_phone_offer.png` });
  await offer.getByRole('button', { name: 'Paketle değiştir' }).click();
  await bar.getByText('1 hizmet · 45 dk').waitFor();
  assert.ok(flat(await bar.innerText()).includes('₺700'));
  await noticeAboveBar(page, 'cookie notice after the swap');
  log('12e iPhone: first free time line, compact offer in the bar, cookie notice above the bar PASS');
  await context.close();
}

async function wizard(browser) {
  const { state, b } = build();
  const { context, page } = await open(browser, state);
  await page.goto(`${BASE}/i/${b.slug}/randevu?hizmet=${HAIR},${BEARD}&personel=farketmez&adim=0`);
  const bar = page.locator('[data-booking-bar]');
  const offer = bar.locator('[data-package-offer]');
  await offer.waitFor({ timeout: 20000 });
  assert.ok(flat(await offer.innerText()).includes(OFFER_TITLE));
  await page.screenshot({ path: `${OUT}/s12_wizard_offer.png` });
  await offer.getByRole('button', { name: 'Paketle değiştir' }).click();
  await bar.getByText('1 hizmet · 45 dk').waitFor();
  const url = new URL(page.url());
  assert.equal(url.searchParams.get('hizmet'), PKG);
  assert.equal(url.searchParams.get('adim'), '0');
  assert.equal(url.searchParams.get('personel'), null, 'the specialist is chosen again');
  assert.equal(url.searchParams.get('saat'), null);
  assert.equal(await page.locator('button[aria-pressed="true"]').filter({ hasText: 'Saç ve Sakal Tıraşı' }).count(), 1);
  await page.getByRole('button', { name: 'Devam et' }).click();
  await page.getByText('Fark etmez').waitFor();
  assert.equal(await page.locator('[data-package-offer]').count(), 0, 'only on the service step');
  // Back on the specialist step with two services again (a link from elsewhere): still no offer there.
  await page.goto(`${BASE}/i/${b.slug}/randevu?hizmet=${HAIR},${BEARD}`);
  await page.getByText('Fark etmez').waitFor({ timeout: 20000 });
  assert.equal(await page.locator('[data-package-offer]').count(), 0);
  log('12f booking steps: offer on the service step, accepting clears specialist/time PASS');
  await context.close();
}

async function firstFreeTime(browser) {
  // Today 18:30: header line and the aside link straight to the summary.
  {
    const { state, b } = build({ firstSlot: firstToday });
    const { context, page } = await open(browser, state);
    await page.goto(`${BASE}/i/${b.slug}`);
    const status = page.locator('[data-availability]');
    await page.waitForFunction(() => document.querySelector('[data-availability]')?.textContent.includes('İlk müsait'), null, { timeout: 20000 });
    assert.equal(flat(await status.innerText()), 'İlk müsait: Bugün 18:30');
    const link = page.locator('[data-first-slot]:visible');
    assert.equal(flat(await link.innerText()), 'İlk müsait saat Bugün 18:30 · Saç Kesimi');
    assert.equal(rpcCalls(state, 'first_free_slots')[0].args.p_businesses[0], b.id);
    await page.screenshot({ path: `${OUT}/s12_first_slot_desktop.png` });
    await link.click();
    await page.waitForURL(/\/randevu\?/);
    const url = new URL(page.url());
    assert.equal(url.searchParams.get('hizmet'), HAIR);
    assert.equal(url.searchParams.get('personel'), 'farketmez', 'any specialist');
    assert.equal(url.searchParams.get('adim'), '3');
    assert.equal(new Date(url.searchParams.get('saat')).getTime(), new Date(at(TODAY, '18:30')).getTime());
    await page.getByText('Devam etmek için giriş yapın').waitFor({ timeout: 10000 });
    const body = flat(await page.locator('main').innerText());
    // The row labels are upper-cased by CSS.
    assert.match(body, /(HİZMET|Hizmet) Saç Kesimi 45 dk/, 'summary: the service');
    assert.match(body, /(TARİH|Tarih) [^]*?18:30/, 'summary: the time');
    const check = rpcCalls(state, 'get_available_slots').at(-1).args;
    assert.equal(check.p_service, HAIR);
    assert.equal(check.p_employee, null);
    assert.equal(check.p_date, TODAY);
    await page.screenshot({ path: `${OUT}/s12_first_slot_summary.png` });
    await context.close();
  }
  // Taken meanwhile: back to the time step with the existing note.
  {
    const { state, b } = build({ firstSlot: firstToday, slots: { [TODAY]: ['19:00'], [TOMORROW]: ['10:00'] } });
    const { context, page } = await open(browser, state);
    await page.goto(`${BASE}/i/${b.slug}`);
    await page.locator('[data-first-slot]:visible').click({ timeout: 20000 });
    await page.getByText('Seçtiğiniz saat artık müsait değil. Lütfen yeni bir saat seçin.').waitFor({ timeout: 10000 });
    const url = new URL(page.url());
    assert.equal(url.searchParams.get('adim'), '2');
    assert.equal(url.searchParams.get('saat'), null);
    await page.getByRole('button', { name: '19:00' }).waitFor();
    await context.close();
  }
  // Full today, free tomorrow; and an older database without first_free_slots.
  {
    const { state, b } = build({ firstSlot: { ...firstToday, slot_start: at(TOMORROW, '10:00'), slots: [at(TOMORROW, '10:00')] } });
    const { context, page } = await open(browser, state);
    await page.goto(`${BASE}/i/${b.slug}`);
    await page.waitForFunction(() => document.querySelector('[data-availability]')?.textContent.includes('ilk boş'), null, { timeout: 20000 });
    assert.equal(flat(await page.locator('[data-availability]').innerText()), 'Bugün dolu · ilk boş: Yarın 10:00');
    assert.equal(flat(await page.locator('[data-first-slot]:visible').innerText()), 'İlk müsait saat Yarın 10:00 · Saç Kesimi');
    await context.close();
  }
  {
    const { state, b } = build();
    const { context, page, errors } = await open(browser, state);
    await page.goto(`${BASE}/i/${b.slug}`);
    await addButton(page, 'Saç Kesimi').waitFor({ timeout: 20000 });
    // Asked for, answered 404 (PGRST202) by the mock like an older database.
    for (let i = 0; !rpcCalls(state, 'first_free_slots').length && i < 50; i++) await page.waitForTimeout(100);
    assert.ok(rpcCalls(state, 'first_free_slots').length > 0, 'the first free time was asked for');
    await page.waitForTimeout(300);
    assert.equal(flat(await page.locator('[data-availability]').innerText()), 'Şu an açık', 'working-hours text when the first free time is unknown');
    assert.equal(await page.locator('[data-first-slot]').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }
  log('12g first free time: header, link to the summary, taken time, tomorrow, fallback PASS');
}

async function slotPickerLookAhead(browser) {
  const slots = { [TODAY]: [], [TOMORROW]: ['10:00', '10:30'] };
  for (const [label, hizmet, rpc] of [['single service', HAIR, 'get_available_slots'], ['cart', `${HAIR},${BEARD}`, 'get_cart_slots']]) {
    const { state, b } = build({ slots });
    const { context, page } = await open(browser, state, label === 'cart' ? iphone : desktop);
    await page.goto(`${BASE}/i/${b.slug}/randevu?hizmet=${hizmet}&personel=farketmez&adim=2`);
    const note = page.locator('[data-moved-note]');
    await note.waitFor({ timeout: 20000 });
    assert.equal(flat(await note.innerText()), 'Bugün boş saat kalmadı, ilk müsait gün gösteriliyor.');
    const chosen = page.locator('[data-days] button[aria-pressed="true"]');
    // textContent: the weekday label is upper-cased by CSS.
    assert.ok(!(await chosen.textContent()).startsWith('Bugün'), 'tomorrow is chosen');
    await page.getByRole('button', { name: '10:00' }).waitFor();
    const days = rpcCalls(state, rpc).map((c) => c.args.p_date);
    assert.ok(days.includes(TODAY) && days.includes(TOMORROW), `${label}: today, then tomorrow (${days})`);
    assert.ok(days.every((d) => d === TODAY || d === TOMORROW), `${label}: stops at the first day with free times (${days})`);
    if (label === 'cart') await page.screenshot({ path: `${OUT}/s12_phone_slot_note.png` });
    else await page.screenshot({ path: `${OUT}/s12_slot_note_desktop.png` });
    // The customer goes back to today: shown as it is, no moving on.
    await page.locator('[data-days] button').filter({ hasText: 'Bugün' }).click();
    await page.getByText('Bu gün için boş saat kalmadı').waitFor();
    await page.waitForTimeout(400);
    assert.equal(await page.locator('[data-moved-note]').count(), 0);
    assert.ok((await chosen.textContent()).startsWith('Bugün'), `${label}: today stays chosen`);
    await context.close();
  }
  log('12h time step: full today → tomorrow with a note (single and cart), a click on today is kept PASS');
}

async function headerPhotos(browser) {
  // Seed data with Pexels stock photos: a labelled sector cover, nothing is loaded from Pexels.
  {
    const { state, b } = build({ business: { cover_url: PEXELS(9971239), gallery: [PEXELS(9971239), PEXELS(3037244)] } });
    const { context, page, requests } = await open(browser, state);
    await page.goto(`${BASE}/i/${b.slug}`);
    const header = page.locator('[data-business-photos]');
    await header.locator('img').first().waitFor({ timeout: 20000 });
    const srcs = await header.locator('img').evaluateAll((els) => els.map((e) => e.getAttribute('src')));
    assert.equal(srcs.length, 1);
    assert.match(srcs[0], /\/sector-barber[^/]*\.webp$/, `sector cover: ${srcs[0]}`);
    await header.getByText('Temsili görsel').waitFor();
    assert.equal(requests.filter((u) => u.includes('images.pexels.com')).length, 0, 'no request to Pexels');
    await context.close();
  }
  // Only work photos: the header keeps the labelled sector cover, like the static page and the cards, so
  // nothing is swapped once the page has loaded; the photos are in the "Çalışmalar" tab.
  {
    const works = [1, 2, 3].map(workRow);
    const { state, b } = build({ works });
    const { context, page } = await open(browser, state);
    await page.goto(`${BASE}/i/${b.slug}`);
    const header = page.locator('[data-business-photos]');
    await page.getByRole('button', { name: /^Çalışmalar\s*3$/ }).waitFor({ timeout: 20000 });
    const srcs = await header.locator('img').evaluateAll((els) => els.map((e) => e.getAttribute('src')));
    assert.equal(srcs.length, 1, 'one header picture');
    assert.match(srcs[0], /\/sector-barber[^/]*\.webp$/, `sector cover stays: ${srcs[0]}`);
    await header.getByText('Temsili görsel').waitFor();
    await page.screenshot({ path: `${OUT}/s12_work_header.png` });
    await context.close();
  }
  // An own gallery photo (no cover): it is the header, without the tag.
  {
    const own = workRow(9).image_url;
    const { state, b } = build({ business: { cover_url: null, gallery: [own] } });
    const { context, page } = await open(browser, state);
    await page.goto(`${BASE}/i/${b.slug}`);
    const header = page.locator('[data-business-photos]');
    await header.locator('img').first().waitFor({ timeout: 20000 });
    assert.deepEqual(await header.locator('img').evaluateAll((els) => els.map((e) => e.getAttribute('src'))), [own], 'the gallery photo');
    assert.equal(await header.getByText('Temsili görsel').count(), 0, 'real photos are not labelled');
    await context.close();
  }
  log('12i header photos: Pexels → labelled sector cover without a Pexels request; work photos stay in their tab; own gallery photo without the tag PASS');
}

async function english(browser) {
  const { state, b } = build({ firstSlot: firstToday });
  const { context, page } = await open(browser, state, { ...desktop, locale: 'en-US' });
  await page.goto(`${BASE}/i/${b.slug}`);
  await page.waitForFunction(() => document.querySelector('[data-availability]')?.textContent.includes('First available'), null, { timeout: 20000 });
  assert.equal(flat(await page.locator('[data-availability]').innerText()), 'First available: Today 18:30');
  assert.equal(flat(await page.locator('[data-first-slot]:visible').innerText()), 'First available time Today 18:30 · Saç Kesimi');
  assert.equal(flat(await page.locator('[data-package-items]').innerText()), 'Includes: Saç Kesimi, Sakal Kesimi');
  await page.getByRole('button', { name: 'Add Saç Kesimi' }).click();
  await page.getByRole('button', { name: 'Add Sakal Kesimi' }).click();
  const offer = offerBox(page);
  await offer.waitFor();
  const text = flat(await offer.innerText());
  assert.ok(text.includes('“Saç ve Sakal Tıraşı” package ₺700 — save ₺200'), text);
  assert.ok(text.includes('Includes Saç Kesimi and Sakal Kesimi in one package.'), text);
  assert.ok(text.includes('Duration: 45 min (now 1 h 30 min)'), text);
  await offer.getByRole('button', { name: 'Dismiss suggestion' }).waitFor();
  await offer.getByRole('button', { name: 'Switch to package' }).click();
  await page.getByText('Your cart now has “Saç ve Sakal Tıraşı”.').waitFor();
  await page.screenshot({ path: `${OUT}/s12_english.png` });
  log('12j English copy PASS');
  await context.close();
}

async function distance(browser) {
  // The visitor chose Konak, İzmir; the owner's pin is 0.0342° further north: 3.80 km.
  const visitor = { label: 'Konak', city: 'İzmir', lat: 38.4189, lng: 27.1287, precise: true };
  for (const [locale, expected] of [['tr-TR', 'Size 3,8 km uzaklıkta'], ['en-US', '3.8 km away']]) {
    const { state, b } = build({ firstSlot: firstToday, business: { latitude: 38.4531, longitude: 27.1287 } });
    const { context, page, errors } = await open(browser, state, { ...desktop, locale });
    await page.addInitScript((loc) => localStorage.setItem('veyra.location', JSON.stringify(loc)), visitor);
    await page.goto(`${BASE}/i/${b.slug}`);
    const line = page.locator('p', { hasText: locale === 'tr-TR' ? /uzaklıkta$/ : / away$/ });
    await line.waitFor({ timeout: 20000 });
    assert.equal(flat(await line.innerText()), expected, `${locale}: distance with the decimal mark of the language`);
    assert.deepEqual(errors, []);
    await context.close();
  }
  log('12k distance: "Size 3,8 km uzaklıkta", "3.8 km away" PASS');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await packageSwap(browser);
    await noOffer(browser);
    await dismissAndDuplicate(browser);
    await phone(browser);
    await wizard(browser);
    await firstFreeTime(browser);
    await slotPickerLookAhead(browser);
    await headerPhotos(browser);
    await english(browser);
    await distance(browser);
    log('ALL PASS');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s12] FAIL', e);
  process.exit(1);
});
