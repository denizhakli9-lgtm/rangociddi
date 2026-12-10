// Scenario 1: campaign prices on the profile, booking wizard summary, payment summary, price-changed approval.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks, signIn, rpcCalls } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s1]', ...a);

function nbsp(s) {
  return s.replace(/ /g, ' ');
}

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  const user = { id: F.IDS.customer, email: 'customer@example.com' };
  await signIn(context, user);
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push('PAGEERROR ' + e.message));

  const hair = F.service(F.IDS.svcHair, 'Saç Boyama (Tek Renk)', 1000, F.IDS.catHair, 0);
  const nails = F.service(F.IDS.svcNails, 'Klasik Manikür', 400, F.IDS.catNails, 1);
  const campaign = { name: 'Kış İndirimi', type: 'percentage', value: 20 };
  const ps = F.platformSettings();

  // The booking snapshot as create_appointment would write it (campaigns migration: list_price, discount_amount, total_price...).
  const appt = {
    id: F.IDS.appt,
    booking_code: 'RNG-4K7Q',
    customer_id: F.IDS.customer,
    business_id: F.IDS.business,
    service_id: hair.id,
    employee_id: F.IDS.employee,
    starts_at: F.dayAfterTomorrow(18),
    ends_at: F.dayAfterTomorrow(19),
    status: 'pending_payment',
    service_name: hair.name,
    employee_name: 'Ayşe Yılmaz',
    duration_minutes: 60,
    list_price: 1000,
    discount_amount: 200,
    total_price: 800,
    deposit_amount: 160,
    remaining_amount: 640,
    service_fee: 0,
    campaign_id: F.IDS.campaign,
    campaign_name: 'Kış İndirimi',
    campaign_funded_by: 'business',
    customer_note: '',
    cancelled_by: null,
    cancellation_reason: null,
    cancelled_at: null,
    reschedule_count: 0,
    cancellation_hours: 24,
    approved_at: null,
    created_at: new Date().toISOString(),
    businesses: (({ id, name, slug, cover_url, address, district, city, latitude, longitude, cancellation_hours, auto_confirm, categories }) => ({ id, name, slug, cover_url, address, district, city, latitude, longitude, cancellation_hours, auto_confirm, categories }))(F.business()),
  };

  let campaignLive = true; // flips when the "campaign ends" during payment
  const quote = () => ({
    changed: false,
    status: appt.status,
    list_price: appt.list_price,
    discount_amount: appt.discount_amount,
    service_fee: appt.service_fee,
    total_price: appt.total_price,
    deposit_amount: appt.deposit_amount,
    remaining_amount: appt.remaining_amount,
    campaign_name: appt.campaign_name,
  });

  const state = {
    user,
    db: {
      profiles: [F.profile(F.IDS.customer, 'customer')],
      businesses: [F.business()],
      services: [hair, nails],
      employees: [F.employee([hair.id, nails.id])],
      working_hours: F.hours(),
      service_categories: [F.category(F.IDS.catHair, 'Saç Boyama', 0), F.category(F.IDS.catNails, 'Manikür', 1)],
      reviews: [],
      business_works: [],
      categories: [],
      favorites: [],
      notifications: [],
      platform_settings: [ps],
      appointments: () => [appt],
      appointment_messages: [],
    },
    rpc: {
      business_service_prices: (args) => {
        assert.equal(args.p_business, F.IDS.business);
        return [F.priceRow(hair, campaignLive ? campaign : null), F.priceRow(nails, null)];
      },
      public_booking_settings: () => F.bookingSettings(ps),
      get_available_slots: (args) => [
        { slot_start: `${args.p_date}T18:00:00+03:00`, slot_employee_id: F.IDS.employee },
        { slot_start: `${args.p_date}T19:00:00+03:00`, slot_employee_id: F.IDS.employee },
      ],
      create_appointment: (args) => {
        appt.starts_at = args.p_starts_at;
        return F.IDS.appt; // RETURNS uuid
      },
      prepare_payment: () => quote(),
      record_sale_consent: () => null,
      unread_message_counts: () => [],
    },
    functions: {
      'paytr-token': (body) => {
        if (campaignLive) {
          // The campaign ended between the page load and the click: server reprices, drops consent, answers 409.
          campaignLive = false;
          Object.assign(appt, { list_price: 1000, discount_amount: 0, total_price: 1000, deposit_amount: 200, remaining_amount: 800, campaign_id: null, campaign_name: null, campaign_funded_by: null });
          return { __status: 409, __body: { error: 'VEYRA_INVALID_STATE_PRICE_CHANGED', quote: { ...quote(), changed: true } } };
        }
        if (body.expected_kurus !== 20000) return { __status: 409, __body: { error: 'VEYRA_INVALID_STATE_PRICE_CHANGED', quote: { ...quote(), changed: true } } };
        return { url: 'https://www.paytr.com/odeme/guvenli/mocktoken', test: true };
      },
      'paytr-status': () => ({ ok: true }),
    },
  };
  await installMocks(page, state);

  // ---------- 1a. profile prices
  await page.goto(`${BASE}/i/${F.business().slug}`);
  await page.getByRole('heading', { name: 'Saç Boyama', exact: true }).waitFor({ timeout: 20000 });
  await page.screenshot({ path: `${OUT}/s1_profile.png`, fullPage: true });

  const hairRow = page.locator('div.flex.items-center.gap-4', { has: page.getByText(hair.name, { exact: true }) }).first();
  const nailsRow = page.locator('div.flex.items-center.gap-4', { has: page.getByText(nails.name, { exact: true }) }).first();
  const hairText = nbsp(await hairRow.innerText());
  const nailsText = nbsp(await nailsRow.innerText());
  log('hair row:', JSON.stringify(hairText));
  log('nails row:', JSON.stringify(nailsText));
  const struck = nbsp(await hairRow.locator('.line-through').innerText());
  assert.match(struck, /1\.000/, 'list price 1.000 shown struck through');
  const finalP = nbsp(await hairRow.locator('p.font-semibold').innerText());
  assert.match(finalP, /800/, 'final price 800 shown');
  assert.doesNotMatch(finalP, /1\.000/);
  assert.match(hairText, /Kış İndirimi · %20 indirim/, 'campaign badge');
  assert.match(hairText, /Kapora ₺160/, 'deposit computed on the discounted price');
  assert.equal(await nailsRow.locator('.line-through').count(), 0, 'no strike-through for Manikür');
  assert.match(nailsText, /₺400/);
  assert.doesNotMatch(nailsText, /indirim/);
  // The mocked businesses row carries phone 05321234567 (as if the column grant leaked it): the profile must not print it.
  const profileHtml = await page.content();
  assert.ok(!/0?532[\s.-]*123[\s.-]*45[\s.-]*67/.test(profileHtml) && !profileHtml.includes('tel:'), 'no business phone on the profile');
  log('1a profile prices PASS');

  // ---------- 1b. booking wizard → summary
  await hairRow.getByRole('button', { name: /: ekle$/ }).click();
  await page.getByRole('button', { name: 'Randevu al' }).click();
  await page.waitForURL(/\/randevu\?hizmet=/);
  await page.getByText('Fark etmez').click();
  await page.getByRole('button', { name: '18:00' }).first().click();
  await page.getByRole('button', { name: 'Devam et' }).click();
  await page.getByText('Hizmet bedeli').first().waitFor();
  await page.screenshot({ path: `${OUT}/s1_wizard_summary.png`, fullPage: true });
  const summary = nbsp(await page.locator('div.space-y-1\\.5.text-sm').first().innerText());
  log('wizard summary:', JSON.stringify(summary));
  assert.match(summary, /Hizmet bedeli\s*₺1\.000/);
  assert.match(summary, /İndirim \(Kış İndirimi\)\s*−₺200/);
  assert.match(summary, /Rango hizmet bedeli\s*Ücretsiz/);
  assert.match(summary, /Toplam\s*₺800/);
  assert.match(summary, /Şimdi ödenecek kapora\s*₺160/);
  assert.match(summary, /İşletmede ödenecek\s*₺640/);

  await page.getByRole('button', { name: /Kaporayı Öde/ }).click();
  await page.waitForURL(/\/odeme\//, { timeout: 15000 });
  const created = rpcCalls(state, 'create_appointment');
  assert.equal(created.length, 1);
  assert.equal(created[0].args.p_expected_total, 800, 'create_appointment carries the price the customer saw');
  assert.equal(created[0].args.p_service, hair.id);
  log('1b wizard summary + create_appointment(p_expected_total=800) PASS');

  // ---------- 1c. payment page summary
  await page.getByText('Kapora ödemesi').waitFor({ timeout: 15000 });
  await page.screenshot({ path: `${OUT}/s1_payment.png`, fullPage: true });
  const aside = nbsp(await page.locator('aside').innerText());
  log('payment aside:', JSON.stringify(aside));
  assert.match(aside, /Hizmet bedeli\s*₺1\.000/);
  assert.match(aside, /İndirim \(Kış İndirimi\)\s*−₺200/);
  assert.match(aside, /Rango hizmet bedeli\s*Ücretsiz/);
  assert.match(aside, /Toplam\s*₺800/);
  assert.equal(rpcCalls(state, 'prepare_payment').length >= 1, true, 'prepare_payment called on open');
  assert.equal(rpcCalls(state, 'prepare_payment')[0].args.p_appointment, F.IDS.appt);
  log('1c payment summary PASS');

  // ---------- 1d. price changed while paying (paytr-token 409)
  const payBtn = page.getByRole('button', { name: 'Kaporayı öde' });
  assert.equal(await payBtn.isDisabled(), true, 'pay disabled until consent');
  await page.locator('input[type=checkbox]').first().check();
  await payBtn.click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: 15000 });
  await page.screenshot({ path: `${OUT}/s1_price_changed_dialog.png`, fullPage: false });
  const dialogText = nbsp(await dialog.innerText());
  log('dialog:', JSON.stringify(dialogText));
  assert.match(dialogText, /Tutar güncellendi/);
  assert.match(dialogText, /Toplam\s*₺1\.000/, 'dialog shows the new total');
  assert.doesNotMatch(dialogText, /İndirim/, 'no discount line any more');
  const tokenCalls = () => state.calls.filter((c) => c.kind === 'fn' && c.name === 'paytr-token');
  assert.equal(tokenCalls().length, 1, 'exactly one token request so far');
  assert.equal(tokenCalls()[0].body.expected_kurus, 16000, 'first try sent the 160 TL deposit the customer saw');
  assert.equal(tokenCalls()[0].body.expected_total, 800, 'first try sent the 800 TL total the customer saw');
  assert.equal(await page.locator('iframe').count(), 0, 'no PayTR frame opened');
  const approve = dialog.getByRole('button', { name: 'Onayla' });
  assert.equal(await approve.isDisabled(), true, 'approve disabled until the new consent is ticked');
  // Waiting does not start a charge by itself.
  await page.waitForTimeout(1500);
  assert.equal(tokenCalls().length, 1, 'no charge without approval');
  // Cancel keeps it un-charged too.
  await dialog.getByRole('button', { name: 'Vazgeç' }).click();
  await page.waitForTimeout(500);
  assert.equal(tokenCalls().length, 1);
  const notice = nbsp(await page.locator('[role=alert]').filter({ hasText: 'Kampanya değiştiği' }).innerText());
  log('notice:', JSON.stringify(notice));
  assert.match(notice, /Yeni toplam: ₺1\.000/);
  assert.match(notice, /Şimdi ödenecek kapora: ₺200/);
  const asideAfter = nbsp(await page.locator('aside').innerText());
  assert.match(asideAfter, /Toplam\s*₺1\.000/);
  // The main consent box was reset; pay is disabled again.
  assert.equal(await page.getByRole('button', { name: 'Kaporayı öde' }).isDisabled(), true, 'consent was reset after price change');
  // Approve via the main form now: tick + pay → token with new expected amount.
  await page.locator('input[type=checkbox]').first().check();
  await page.getByRole('button', { name: 'Kaporayı öde' }).click();
  await page.locator('iframe').waitFor({ timeout: 10000 });
  assert.equal(tokenCalls().length, 2);
  assert.equal(tokenCalls()[1].body.expected_kurus, 20000, 'second try carries the approved 200 TL deposit');
  assert.equal(tokenCalls()[1].body.expected_total, 1000, 'second try carries the approved 1000 TL total');
  const consents = rpcCalls(state, 'record_sale_consent');
  assert.equal(consents.length, 2, 'sale consent re-recorded after approval');
  await page.screenshot({ path: `${OUT}/s1_after_approval.png`, fullPage: false });
  log('1d price-changed approval PASS');

  log('unknown endpoints:', [...new Set(state.unknown)].join(', '));
  log('console errors:', consoleErrors.filter((e) => !/WebSocket|realtime|ERR_|Failed to load resource/.test(e)).slice(0, 10));
  await browser.close();
}

main().catch((e) => {
  console.error('[s1] FAIL', e);
  process.exit(1);
});
