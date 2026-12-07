// Scenario 1 variants: (e) test-mode pay_deposit -> 'price_changed' approved inside the dialog,
// (f) create_appointment refusing with VEYRA_INVALID_STATE_PRICE_CHANGED in the booking wizard.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks, signIn, rpcCalls } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s1b]', ...a);
const nbsp = (s) => s.replace(/ /g, ' ');

function build({ paymentMode }) {
  const hair = F.service(F.IDS.svcHair, 'Saç Boyama (Tek Renk)', 1000, F.IDS.catHair, 0);
  const nails = F.service(F.IDS.svcNails, 'Klasik Manikür', 400, F.IDS.catNails, 1);
  const ps = F.platformSettings({ payment_mode: paymentMode, payment_provider: paymentMode === 'test' ? 'test' : 'paytr' });
  const b = F.business();
  const appt = {
    id: F.IDS.appt, booking_code: 'RNG-4K7Q', customer_id: F.IDS.customer, business_id: F.IDS.business, service_id: hair.id, employee_id: F.IDS.employee,
    starts_at: F.dayAfterTomorrow(18), ends_at: F.dayAfterTomorrow(19), status: 'pending_payment', service_name: hair.name, employee_name: 'Ayşe Yılmaz', duration_minutes: 60,
    list_price: 1000, discount_amount: 200, total_price: 800, deposit_amount: 160, remaining_amount: 640, service_fee: 0, campaign_id: F.IDS.campaign, campaign_name: 'Kış İndirimi', campaign_funded_by: 'business',
    customer_note: '', cancelled_by: null, cancellation_reason: null, cancelled_at: null, reschedule_count: 0, cancellation_hours: 24, approved_at: null, created_at: new Date().toISOString(),
    businesses: { id: b.id, name: b.name, slug: b.slug, cover_url: null, address: b.address, district: b.district, city: b.city, latitude: null, longitude: null, cancellation_hours: 24, auto_confirm: true, categories: b.categories },
  };
  const s = { campaignLive: true };
  const quote = (changed = false) => ({ changed, status: appt.status, list_price: appt.list_price, discount_amount: appt.discount_amount, service_fee: 0, total_price: appt.total_price, deposit_amount: appt.deposit_amount, remaining_amount: appt.remaining_amount, campaign_name: appt.campaign_name });
  const endCampaign = () => {
    s.campaignLive = false;
    Object.assign(appt, { list_price: 1000, discount_amount: 0, total_price: 1000, deposit_amount: 200, remaining_amount: 800, campaign_id: null, campaign_name: null, campaign_funded_by: null });
  };
  const state = {
    user: { id: F.IDS.customer, email: 'customer@example.com' },
    db: {
      profiles: [F.profile(F.IDS.customer, 'customer')], businesses: [b], services: [hair, nails], employees: [F.employee([hair.id, nails.id])], working_hours: F.hours(),
      service_categories: [F.category(F.IDS.catHair, 'Saç Boyama', 0), F.category(F.IDS.catNails, 'Manikür', 1)], reviews: [], categories: [], favorites: [], notifications: [],
      platform_settings: [ps], appointments: () => [appt], appointment_messages: [],
    },
    rpc: {
      business_service_prices: () => [F.priceRow(hair, s.campaignLive ? { name: 'Kış İndirimi', type: 'percentage', value: 20 } : null), F.priceRow(nails, null)],
      public_booking_settings: () => F.bookingSettings(ps),
      get_available_slots: (a) => [{ slot_start: `${a.p_date}T18:00:00+03:00`, slot_employee_id: F.IDS.employee }],
      prepare_payment: () => quote(),
      record_sale_consent: () => null,
      unread_message_counts: () => [],
    },
  };
  return { state, appt, s, endCampaign, hair, quote };
}

async function newPage(browser, state) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  await signIn(context, state.user);
  const page = await context.newPage();
  await installMocks(page, state);
  return page;
}

async function variantE(browser) {
  const { state, appt, endCampaign } = build({ paymentMode: 'test' });
  state.rpc.pay_deposit = (args) => {
    if (appt.campaign_id) {
      endCampaign(); // reprice_pending_appointment says changed → 'price_changed', nothing recorded
      return 'price_changed';
    }
    if (args.p_expected_deposit !== appt.deposit_amount) return 'price_changed';
    appt.status = 'confirmed';
    return 'confirmed';
  };
  state.db.payments = [];
  const page = await newPage(browser, state);
  await page.goto(`${BASE}/odeme/${F.IDS.appt}`);
  await page.getByText('Kapora ödemesi').waitFor({ timeout: 20000 });
  await page.locator('input[type=checkbox]').first().check();
  await page.getByRole('button', { name: 'Test ödemesini tamamla' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: 10000 });
  const text = nbsp(await dialog.innerText());
  assert.match(text, /Toplam\s*₺1\.000/);
  assert.equal(rpcCalls(state, 'pay_deposit').length, 1);
  assert.equal(rpcCalls(state, 'pay_deposit')[0].args.p_expected_deposit, 160);
  assert.equal(rpcCalls(state, 'pay_deposit')[0].args.p_expected_total, 800);
  const approve = dialog.getByRole('button', { name: 'Onayla' });
  assert.equal(await approve.isDisabled(), true);
  await dialog.locator('input[type=checkbox]').check();
  assert.equal(await approve.isDisabled(), false);
  await page.waitForTimeout(800);
  assert.equal(rpcCalls(state, 'pay_deposit').length, 1, 'ticking alone charges nothing');
  await approve.click();
  await page.waitForURL(/\/onay\//, { timeout: 10000 });
  const pays = rpcCalls(state, 'pay_deposit');
  assert.equal(pays.length, 2);
  assert.equal(pays[1].args.p_expected_deposit, 200, 'second pay_deposit carries the approved deposit');
  assert.equal(pays[1].args.p_expected_total, 1000, 'second pay_deposit carries the approved total');
  assert.equal(rpcCalls(state, 'record_sale_consent').length, 2, 'consent recorded again before paying');
  log('1e test-mode price_changed → dialog approve → pay_deposit(200) PASS');
  await page.context().close();
}

async function variantF(browser) {
  const { state, endCampaign, hair } = build({ paymentMode: 'live' });
  let first = true;
  state.rpc.create_appointment = (args) => {
    if (first) {
      first = false;
      endCampaign();
      return { __status: 400, __body: { code: 'P0001', message: 'VEYRA_INVALID_STATE_PRICE_CHANGED', details: null, hint: null } };
    }
    if (args.p_expected_total !== 1000) return { __status: 400, __body: { code: 'P0001', message: 'VEYRA_INVALID_STATE_PRICE_CHANGED', details: null, hint: null } };
    return F.IDS.appt;
  };
  const page = await newPage(browser, state);
  await page.goto(`${BASE}/i/${F.business().slug}/randevu?hizmet=${hair.id}`);
  await page.getByText('Fark etmez').click({ timeout: 20000 });
  await page.getByRole('button', { name: '18:00' }).click();
  await page.getByRole('button', { name: 'Devam et' }).click();
  await page.getByRole('button', { name: /Kaporayı Öde · ₺160/ }).click();
  const alert = page.locator('[role=alert]').filter({ hasText: 'Fiyat güncellendi' });
  await alert.waitFor({ timeout: 10000 });
  const t = nbsp(await alert.innerText());
  log('wizard alert:', JSON.stringify(t));
  assert.match(t, /₺800 → ₺1\.000/);
  await page.screenshot({ path: `${OUT}/s1f_wizard_price_changed.png`, fullPage: true });
  const summary = nbsp(await page.locator('div.space-y-1\\.5.text-sm').first().innerText());
  assert.match(summary, /Toplam\s*₺1\.000/);
  assert.doesNotMatch(summary, /İndirim/);
  assert.ok(page.url().includes('/randevu'), 'still on the wizard, nothing created');
  await page.getByRole('button', { name: /Yeni fiyatı onayla · ₺1\.000/ }).click();
  await page.waitForURL(/\/odeme\//, { timeout: 10000 });
  const calls = rpcCalls(state, 'create_appointment');
  assert.deepEqual(calls.map((c) => c.args.p_expected_total), [800, 1000]);
  log('1f wizard create_appointment PRICE_CHANGED → confirm new price PASS');
  await page.context().close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await variantE(browser);
    await variantF(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s1b] FAIL', e);
  process.exit(1);
});
