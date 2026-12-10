// Scenario 8: the cart. Several services of one business booked as one appointment:
// business page (add / remove, total, services no specialist offers together), booking steps
// (specialists who offer everything, cart times, summary, create_cart_appointment), the service
// step's own multi-select, a price change while booking, and rescheduling a cart booking.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks, signIn, rpcCalls } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s8]', ...a);
const nbsp = (s) => s.replace(/ /g, ' ');
const desktop = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };

const SKIN = '55555555-5555-4555-8555-555555555503';
const ELIF = '66666666-6666-4666-8666-666666666602';
const PRICE_CHANGED = { __status: 400, __body: { code: 'P0001', message: 'VEYRA_INVALID_STATE_PRICE_CHANGED', details: null, hint: null } };

function build() {
  const hair = F.service(F.IDS.svcHair, 'Saç Boyama (Tek Renk)', 1000, F.IDS.catHair, 0);
  const nails = F.service(F.IDS.svcNails, 'Klasik Manikür', 400, F.IDS.catNails, 1, { duration_minutes: 30 });
  const skin = F.service(SKIN, 'Cilt Bakımı', 600, null, 2, { duration_minutes: 45 });
  const ps = F.platformSettings();
  const b = F.business();
  // Ayşe: hair + nails. Elif: nails + skin. Nobody offers hair and skin together.
  const ayse = F.employee([hair.id, nails.id]);
  const elif = { ...F.employee([nails.id, skin.id]), id: ELIF, full_name: 'Elif Kaya', title: 'Güzellik Uzmanı', sort_order: 1 };
  const s = { campaignLive: true };
  const state = {
    user: { id: F.IDS.customer, email: 'customer@example.com' },
    db: {
      profiles: [F.profile(F.IDS.customer, 'customer')], businesses: [b], services: [hair, nails, skin], employees: [ayse, elif], working_hours: F.hours(),
      service_categories: [F.category(F.IDS.catHair, 'Saç Boyama', 0), F.category(F.IDS.catNails, 'Manikür', 1)], reviews: [], categories: [], favorites: [], notifications: [],
      business_works: [], platform_settings: [ps], appointments: [], appointment_messages: [], appointment_services: [],
    },
    rpc: {
      business_service_prices: () => [F.priceRow(hair, s.campaignLive ? { name: 'Kış İndirimi', type: 'percentage', value: 20 } : null), F.priceRow(nails, null), F.priceRow(skin, null)],
      public_booking_settings: () => F.bookingSettings(ps),
      get_available_slots: (a) => [{ slot_start: `${a.p_date}T18:00:00+03:00`, slot_employee_id: F.IDS.employee }],
      get_cart_slots: (a) => [{ slot_start: `${a.p_date}T18:00:00+03:00`, slot_employee_id: a.p_employee ?? F.IDS.employee }],
      prepare_payment: () => ({ changed: false }),
      record_sale_consent: () => null,
      unread_message_counts: () => [],
    },
  };
  return { state, s, hair, nails, skin, b };
}

async function open(browser, state, device = desktop) {
  const context = await browser.newContext(device);
  await signIn(context, state.user);
  const page = await context.newPage();
  await installMocks(page, state);
  return { context, page };
}

const addButton = (page, name) => page.getByRole('button', { name: `${name}: ekle` });
const addedButton = (page, name) => page.getByRole('button', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}: eklendi`) });

async function profileToPayment(browser) {
  const { state, hair, nails, skin, b } = build();
  state.rpc.create_cart_appointment = () => F.IDS.appt;
  const { context, page } = await open(browser, state);
  await page.goto(`${BASE}/i/${b.slug}`);
  await addButton(page, hair.name).waitFor({ timeout: 20000 });
  assert.equal(await page.getByRole('button', { name: /: ekle$/ }).count(), 3, 'every service row has an add button');
  assert.equal(await page.locator('[data-cart-summary]').count(), 0, 'no cart before anything is added');

  await addButton(page, hair.name).click();
  const cart = page.locator('[data-cart-summary]:visible');
  await cart.waitFor();
  assert.match(nbsp(await cart.innerText()), /1 hizmet · 1 sa[\s\S]*₺800/, 'one service: its duration and campaign price');
  assert.equal(await addedButton(page, hair.name).getAttribute('aria-pressed'), 'true');
  // Nobody offers hair and skin together: the skin row says so and cannot be added.
  assert.ok(await addButton(page, skin.name).isDisabled(), 'a service no specialist offers together is blocked');
  await page.getByText('Seçtiğiniz hizmetlerle aynı uzmanda yapılamıyor').waitFor();

  await addButton(page, nails.name).click();
  assert.match(nbsp(await cart.innerText()), /2 hizmet · 1 sa 30 dk[\s\S]*₺1\.200/, 'two services: durations and prices are added up');
  // Out of the cart from the summary, and back in from the row.
  await page.getByRole('button', { name: `${nails.name}: sepetten çıkar` }).click();
  assert.match(nbsp(await cart.innerText()), /1 hizmet · 1 sa[\s\S]*₺800/);
  await addButton(page, nails.name).click();
  await page.screenshot({ path: `${OUT}/s8_profile_cart.png`, fullPage: false });
  log('8a business page: add, blocked service, remove, totals PASS');

  await page.getByRole('button', { name: 'Randevu al' }).click();
  await page.waitForURL(/\/randevu\?hizmet=/);
  assert.ok(decodeURIComponent(page.url()).includes(`hizmet=${hair.id},${nails.id}`), 'the cart travels in the link, in the order it was filled');
  // Specialist step: only the one who offers both.
  await page.getByText('Fark etmez').waitFor({ timeout: 10000 });
  await page.getByText('Ayşe Yılmaz').waitFor();
  assert.equal(await page.getByText('Elif Kaya').count(), 0, 'a specialist who does not offer every service is not listed');
  assert.match(nbsp(await page.locator('[data-cart-line]').innerText()), /Saç Boyama \(Tek Renk\) \+ Klasik Manikür · 2 hizmet · 1 sa 30 dk · ₺1\.200/);
  await page.getByText('Ayşe Yılmaz').click();
  await page.getByRole('button', { name: '18:00' }).first().click();
  const slotCalls = rpcCalls(state, 'get_cart_slots');
  assert.ok(slotCalls.length > 0, 'times for a cart come from get_cart_slots');
  assert.deepEqual(slotCalls[0].args.p_services, [hair.id, nails.id]);
  assert.equal(slotCalls[0].args.p_employee, F.IDS.employee);
  assert.equal(rpcCalls(state, 'get_available_slots').length, 0, 'the single-service call is not used for a cart');
  await page.getByRole('button', { name: 'Devam et' }).click();
  await page.getByText('Hizmet bedeli').first().waitFor();
  const body = nbsp(await page.locator('main').innerText());
  assert.match(body, /Saç Boyama \(Tek Renk\) · 1 sa · ₺800/, 'summary lists each service with its own price');
  assert.match(body, /Klasik Manikür · 30 dk · ₺400/);
  assert.match(body, /Toplam süre 1 sa 30 dk/);
  assert.match(body, /18:00 – 19:30/, 'the appointment runs for the total duration');
  const summary = nbsp(await page.locator('div.space-y-1\\.5.text-sm').first().innerText());
  log('cart summary:', JSON.stringify(summary));
  assert.match(summary, /Hizmet bedeli\s*₺1\.400/);
  assert.match(summary, /İndirim \(Kış İndirimi\)\s*−₺200/);
  assert.match(summary, /Toplam\s*₺1\.200/);
  assert.match(summary, /Şimdi ödenecek kapora\s*₺240/);
  assert.match(summary, /İşletmede ödenecek\s*₺960/);
  await page.screenshot({ path: `${OUT}/s8_wizard_summary.png`, fullPage: true });

  await page.getByRole('button', { name: /Kaporayı Öde · ₺240/ }).click();
  await page.waitForURL(/\/odeme\//, { timeout: 15000 });
  const created = rpcCalls(state, 'create_cart_appointment');
  assert.equal(created.length, 1, 'one booking for the whole cart');
  assert.deepEqual(created[0].args.p_services, [hair.id, nails.id]);
  assert.equal(created[0].args.p_expected_total, 1200, 'carries the total the customer saw');
  assert.equal(created[0].args.p_employee, F.IDS.employee);
  assert.equal(rpcCalls(state, 'create_appointment').length, 0);
  log('8b booking steps: specialist, cart times, summary, create_cart_appointment(1200) PASS');
  await context.close();
}

async function serviceStep(browser) {
  const { state, hair, nails, skin, b } = build();
  const { context, page } = await open(browser, state);
  await page.goto(`${BASE}/i/${b.slug}/randevu`);
  const row = (name) => page.locator('button[aria-pressed]').filter({ hasText: name });
  await row(nails.name).waitFor({ timeout: 20000 });
  const next = page.getByRole('button', { name: 'Devam et' });
  assert.ok(await next.isDisabled(), 'nothing chosen: cannot continue');
  await page.getByText('Devam etmek için hizmet seçin').waitFor();

  await row(nails.name).click();
  await page.getByText('1 hizmet · 30 dk').waitFor();
  assert.equal(await row(nails.name).getAttribute('aria-pressed'), 'true');
  assert.ok(await row(skin.name).isEnabled(), 'Elif offers nails and skin');
  await row(skin.name).click();
  await page.getByText('2 hizmet · 1 sa 15 dk').waitFor();
  assert.ok(await row(hair.name).isDisabled(), 'hair cannot join nails + skin');
  await page.screenshot({ path: `${OUT}/s8_service_step.png`, fullPage: false });
  await next.click();
  await page.getByText('Elif Kaya').waitFor();
  assert.equal(await page.getByText('Ayşe Yılmaz').count(), 0, 'only the specialist who offers both');
  assert.ok(decodeURIComponent(page.url()).includes(`hizmet=${nails.id},${skin.id}`));

  // Back to one service: the booking is the plain single-service one again.
  await page.getByRole('button', { name: 'Geri' }).click();
  await row(skin.name).click();
  await page.getByText('1 hizmet · 30 dk').waitFor();
  await next.click();
  await page.getByText('Fark etmez').click();
  await page.getByRole('button', { name: '18:00' }).first().waitFor();
  const single = rpcCalls(state, 'get_available_slots');
  assert.ok(single.length > 0 && single[0].args.p_service === nails.id, 'one service uses the call every app version knows');
  assert.equal(rpcCalls(state, 'get_cart_slots').length, 0);
  log('8c service step: multi-select, blocked service, back to a single service PASS');

  // A link with services nobody offers together lands on the service step with an explanation.
  await page.goto(`${BASE}/i/${b.slug}/randevu?hizmet=${hair.id},${skin.id}`);
  await page.getByText('Seçtiğiniz hizmetlerin hepsini yapan tek bir uzman yok').waitFor({ timeout: 20000 });
  assert.ok(await page.getByRole('button', { name: 'Devam et' }).isDisabled());
  log('8d cart without a common specialist: explained, cannot continue PASS');
  await context.close();
}

async function priceChanged(browser) {
  const { state, s, hair, nails, b } = build();
  let first = true;
  state.rpc.create_cart_appointment = (args) => {
    if (first) {
      first = false;
      s.campaignLive = false;
      return PRICE_CHANGED;
    }
    return args.p_expected_total === 1400 ? F.IDS.appt : PRICE_CHANGED;
  };
  const { context, page } = await open(browser, state);
  await page.goto(`${BASE}/i/${b.slug}/randevu?hizmet=${hair.id},${nails.id}`);
  await page.getByText('Fark etmez').click({ timeout: 20000 });
  await page.getByRole('button', { name: '18:00' }).click();
  await page.getByRole('button', { name: 'Devam et' }).click();
  await page.getByRole('button', { name: /Kaporayı Öde · ₺240/ }).click();
  const alert = page.locator('[role=alert]').filter({ hasText: 'Fiyat güncellendi' });
  await alert.waitFor({ timeout: 10000 });
  assert.match(nbsp(await alert.innerText()), /₺1\.200 → ₺1\.400/);
  assert.ok(page.url().includes('/randevu'), 'still on the booking steps, nothing created');
  await page.getByRole('button', { name: /Yeni fiyatı onayla · ₺1\.400/ }).click();
  await page.waitForURL(/\/odeme\//, { timeout: 10000 });
  const calls = rpcCalls(state, 'create_cart_appointment');
  assert.deepEqual(calls.map((c) => c.args.p_expected_total), [1200, 1400], 'second attempt carries the approved new total');
  log('8e campaign ends while booking a cart: new total approved first PASS');
  await context.close();
}

async function reschedule(browser) {
  const { state, hair, nails, b } = build();
  const appt = {
    id: F.IDS.appt, booking_code: 'RNG-4K7Q', customer_id: F.IDS.customer, business_id: F.IDS.business, service_id: hair.id, employee_id: F.IDS.employee,
    starts_at: F.dayAfterTomorrow(18), ends_at: F.dayAfterTomorrow(19).replace('T19:00', 'T19:30'), status: 'confirmed',
    service_name: `${hair.name} + ${nails.name}`, employee_name: 'Ayşe Yılmaz', duration_minutes: 90,
    list_price: 1400, discount_amount: 200, total_price: 1200, deposit_amount: 240, remaining_amount: 960, service_fee: 0,
    campaign_id: F.IDS.campaign, campaign_name: 'Kış İndirimi', campaign_funded_by: 'business',
    customer_note: '', cancelled_by: null, cancellation_reason: null, cancelled_at: null, reschedule_count: 0, cancellation_hours: 24, approved_at: null, created_at: new Date().toISOString(),
    businesses: { id: b.id, name: b.name, slug: b.slug, cover_url: null, address: b.address, district: b.district, city: b.city, latitude: null, longitude: null, cancellation_hours: 24, auto_confirm: true, categories: b.categories },
    payments: [{ id: 'p1', amount: 240, status: 'paid', payment_type: 'deposit', provider: 'paytr' }],
  };
  state.db.appointments = [appt];
  state.db.appointment_services = [
    { appointment_id: appt.id, sort_order: 1, service_id: hair.id },
    { appointment_id: appt.id, sort_order: 2, service_id: nails.id },
  ];
  state.rpc.reschedule_appointment = () => null;
  const { context, page } = await open(browser, state);
  await page.goto(`${BASE}/randevularim`);
  await page.getByText(appt.service_name).first().waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Ertele' }).first().click();
  await page.getByRole('button', { name: '18:00' }).first().waitFor({ timeout: 10000 });
  const calls = rpcCalls(state, 'get_cart_slots');
  assert.ok(calls.length > 0, 'a cart booking is rescheduled with cart times');
  assert.deepEqual(calls[0].args.p_services, [hair.id, nails.id]);
  assert.equal(calls[0].args.p_exclude, appt.id, 'its own time does not count as taken');
  assert.equal(rpcCalls(state, 'get_available_slots').length, 0);
  await page.screenshot({ path: `${OUT}/s8_reschedule.png`, fullPage: false });
  log('8f rescheduling a cart booking uses all of its services PASS');
  await context.close();
}

/** The bar has to end above the tab bar; polled, because the step fades in with a short slide. */
async function aboveTabBar(page, bar, message) {
  const deadline = Date.now() + 3000;
  for (;;) {
    const box = await bar.boundingBox();
    const tab = await page.locator('[data-tabbar]').boundingBox();
    const limit = (tab ? tab.y : page.viewportSize().height) + 1;
    if (box && box.y + box.height <= limit) return;
    if (Date.now() > deadline) assert.fail(`${message} (bar ends at ${box && box.y + box.height}, limit ${limit})`);
    await page.waitForTimeout(100);
  }
}

async function phone(browser) {
  const { state, hair, nails, b } = build();
  const { context, page } = await open(browser, state, iphone);
  await page.goto(`${BASE}/i/${b.slug}`);
  await addButton(page, hair.name).waitFor({ timeout: 20000 });
  await addButton(page, hair.name).click();
  await addButton(page, nails.name).click();
  const bar = page.locator('[data-booking-bar]');
  assert.match(nbsp(await bar.innerText()), /2 hizmet · 1 sa 30 dk[\s\S]*₺1\.200/, 'the bottom bar carries the cart');
  await aboveTabBar(page, bar, 'cart bar is covered by the tab bar');
  await page.screenshot({ path: `${OUT}/s8_phone_profile.png`, fullPage: false });
  await bar.getByRole('button', { name: 'Randevu al' }).click();
  await page.waitForURL(/\/randevu\?hizmet=/);
  await page.getByText('Fark etmez').waitFor({ timeout: 10000 });
  // Service step on a phone: the summary bar stays reachable above the tab bar.
  await page.getByRole('button', { name: 'Geri' }).click();
  const stepBar = page.locator('[data-booking-bar]');
  await stepBar.getByText('2 hizmet · 1 sa 30 dk').waitFor();
  await aboveTabBar(page, stepBar, 'service step bar is covered by the tab bar');
  await page.screenshot({ path: `${OUT}/s8_phone_service_step.png`, fullPage: false });
  log('8g phone: cart bar on the business page and on the service step PASS');
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await profileToPayment(browser);
    await serviceStep(browser);
    await priceChanged(browser);
    await reschedule(browser);
    await phone(browser);
    log('ALL PASS');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s8] FAIL', e);
  process.exit(1);
});
