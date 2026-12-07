// Scenario 3: post-payment appointment chat on a phone; no business phone in the DOM; non-participant sees nothing.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks, signIn, rpcCalls } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s3]', ...a);
const nbsp = (s) => s.replace(/ /g, ' ');
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };

// Every way the business phone 05321234567 could be printed.
const PHONE_PATTERNS = [/0?532[\s.-]*123[\s.-]*45[\s.-]*67/, /\+?90[\s.-]*\(?532/, /5321234567/];

function apptRow() {
  const b = F.business();
  return {
    id: F.IDS.appt, booking_code: 'RNG-CH4T', customer_id: F.IDS.customer, business_id: b.id, service_id: F.IDS.svcHair, employee_id: F.IDS.employee,
    starts_at: F.dayAfterTomorrow(18), ends_at: F.dayAfterTomorrow(19), status: 'confirmed', service_name: 'Saç Boyama (Tek Renk)', employee_name: 'Ayşe Yılmaz', duration_minutes: 60,
    list_price: 1000, discount_amount: 200, total_price: 800, deposit_amount: 160, remaining_amount: 640, service_fee: 0, campaign_id: F.IDS.campaign, campaign_name: 'Kış İndirimi', campaign_funded_by: 'business',
    customer_note: '', cancelled_by: null, cancellation_reason: null, cancelled_at: null, reschedule_count: 0, cancellation_hours: 24, approved_at: null, created_at: '2026-12-01T10:00:00Z',
    // A careless backend returning the business phone/e-mail in the embed: the page must still never print it.
    businesses: { id: b.id, owner_id: b.owner_id, name: b.name, slug: b.slug, cover_url: null, address: b.address, district: b.district, city: b.city, latitude: null, longitude: null, cancellation_hours: 24, phone: F.BUSINESS_PHONE, email: b.email },
    payments: [{ id: 'aaaaaaaa-0000-4000-8000-000000000001', status: 'paid', amount: 160, card_last4: '4242', provider_payment_id: 'PTR-123', payment_type: 'deposit' }],
    reviews: [],
  };
}

function chatInfo(a) {
  // Shape of private.appointment_chat_info (20261207120000): no phone / e-mail.
  return {
    appointment_id: a.id, booking_code: a.booking_code, role: 'customer', title: a.businesses.name, business_name: a.businesses.name, business_slug: a.businesses.slug, business_logo_url: null,
    service_name: a.service_name, employee_name: a.employee_name, starts_at: a.starts_at, ends_at: a.ends_at, status: a.status, conversation_open: true, can_send: true, unread: 1,
  };
}

async function assertNoPhone(page, where) {
  const html = await page.content();
  const text = await page.evaluate(() => document.body.innerText);
  for (const re of PHONE_PATTERNS) {
    assert.doesNotMatch(html, re, `${where}: phone pattern ${re} in HTML`);
    assert.doesNotMatch(text, re, `${where}: phone pattern ${re} in text`);
  }
  assert.ok(!html.includes('tel:'), `${where}: no tel: link`);
}

async function participant(browser) {
  const a = apptRow();
  let messages = [
    { id: 'm0000000-0000-4000-8000-000000000001', appointment_id: a.id, sender_role: 'business', body: 'Merhaba, randevunuz onaylandı.', read_at: null, created_at: '2026-12-06T09:00:00Z' },
  ];
  const state = {
    user: { id: F.IDS.customer, email: 'customer@example.com' },
    db: {
      profiles: [F.profile(F.IDS.customer, 'customer')],
      businesses: [F.business()],
      appointments: () => [a],
      // order=created_at.desc honoured like PostgREST would
      appointment_messages: () => messages.slice().sort((x, y) => y.created_at.localeCompare(x.created_at)),
      platform_settings: [F.platformSettings()],
      notifications: [], favorites: [], categories: [],
    },
    rpc: {
      appointment_chat_info: (args) => {
        assert.equal(args.p_appointment, a.id);
        return chatInfo(a);
      },
      unread_message_counts: () => [{ appointment_id: a.id, unread: messages.filter((m) => m.sender_role === 'business' && !m.read_at).length }],
      appointment_chat_blocked: () => false,
      mark_appointment_messages_read: () => {
        messages = messages.map((m) => (m.sender_role === 'business' && !m.read_at ? { ...m, read_at: new Date().toISOString() } : m));
        return null;
      },
      send_appointment_message: (args) => {
        messages.push({ id: 'm0000000-0000-4000-8000-000000000002', appointment_id: a.id, sender_role: 'customer', body: args.p_body, read_at: null, created_at: '2026-12-07T09:00:00Z' });
        messages.push({ id: 'm0000000-0000-4000-8000-000000000003', appointment_id: a.id, sender_role: 'business', body: 'Tabii, 18:00 için sizi bekliyoruz.', read_at: null, created_at: '2026-12-07T09:01:00Z' });
        return null;
      },
    },
  };
  const context = await browser.newContext(iphone);
  await signIn(context, state.user);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await installMocks(page, state);
  await page.goto(`${BASE}/randevularim/${a.id}`);
  await page.getByRole('heading', { name: 'Randevu detayı' }).waitFor({ timeout: 20000 });
  const cookie = page.getByRole('region', { name: 'Çerez bilgilendirmesi' });
  if (await cookie.count()) await cookie.getByRole('button', { name: 'Anladım' }).click();
  await page.screenshot({ path: `${OUT}/s3_detail.png`, fullPage: true });
  const detail = nbsp(await page.locator('article').innerText());
  assert.match(detail, /RNG-CH4T/);
  assert.match(detail, /Toplam\s*₺800/);
  await assertNoPhone(page, 'detail page');

  const open = page.getByRole('button', { name: /İşletmeye mesaj gönder/ });
  assert.match(await open.innerText(), /1/, 'unread badge');
  await open.click();
  const chat = page.getByRole('region', { name: 'Randevu mesajları' });
  await chat.waitFor();
  await chat.getByText('Merhaba, randevunuz onaylandı.').waitFor({ timeout: 10000 });
  const header = nbsp(await chat.locator('header').innerText());
  log('chat header:', JSON.stringify(header));
  assert.match(header, new RegExp(F.business().name), 'title = business profile name');
  assert.match(header, /RNG-CH4T/);
  // Full screen on the phone.
  const box = await chat.boundingBox();
  assert.ok(box.height > 600, `chat fills the phone screen (h=${box.height})`);
  assert.equal(rpcCalls(state, 'mark_appointment_messages_read').length >= 1, true, 'unread business message marked read');

  const input = chat.getByRole('textbox', { name: 'Mesajınız' });
  await input.fill('Saat 18:00 uygun mu?');
  await chat.getByRole('button', { name: 'Gönder' }).click();
  await chat.getByText('Tabii, 18:00 için sizi bekliyoruz.').waitFor({ timeout: 10000 });
  const sent = rpcCalls(state, 'send_appointment_message');
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].args, { p_appointment: a.id, p_body: 'Saat 18:00 uygun mu?' });
  assert.equal(await input.inputValue(), '', 'input cleared');
  const bubbles = await chat.locator('p.whitespace-pre-wrap').allInnerTexts();
  assert.deepEqual(bubbles, ['Merhaba, randevunuz onaylandı.', 'Saat 18:00 uygun mu?', 'Tabii, 18:00 için sizi bekliyoruz.'], 'chronological order');
  const chatText = nbsp(await chat.innerText());
  assert.match(chatText, /Siz ·/);
  assert.match(chatText, new RegExp(`${F.business().name} ·`), 'reply labelled with the business name');
  await page.screenshot({ path: `${OUT}/s3_chat.png`, fullPage: false });
  await assertNoPhone(page, 'chat open');
  // Enter also sends (Shift+Enter would not).
  await input.fill('İkinci mesaj');
  await input.press('Enter');
  await page.waitForTimeout(500);
  assert.equal(rpcCalls(state, 'send_appointment_message').length, 2, 'Enter sends');
  assert.deepEqual(errors, []);
  log('3a participant chat PASS; unknown endpoints:', [...new Set(state.unknown)].join(', ') || '-');
  await context.close();
}

async function stranger(browser, mode) {
  const a = apptRow();
  const state = {
    user: { id: F.IDS.customer, email: 'customer@example.com' },
    db: {
      profiles: [F.profile(F.IDS.customer, 'customer')],
      appointments: [], // RLS hides someone else's booking
      appointment_messages: [{ id: 'leak', appointment_id: a.id, sender_role: 'business', body: 'GİZLİ MESAJ', read_at: null, created_at: '2026-12-06T09:00:00Z' }],
      platform_settings: [F.platformSettings()],
      notifications: [], favorites: [], categories: [], businesses: [F.business()],
    },
    rpc: {
      appointment_chat_info: () =>
        mode === 'error'
          ? { __status: 400, __body: { code: 'P0001', message: 'VEYRA_NOT_FOUND', details: null, hint: null } }
          : null,
      unread_message_counts: () => [],
      appointment_chat_blocked: () => false,
    },
  };
  const context = await browser.newContext(iphone);
  await signIn(context, state.user);
  const page = await context.newPage();
  await installMocks(page, state);
  await page.goto(`${BASE}/randevularim/${a.id}?mesaj=1`);
  await page.getByText('Randevu bulunamadı').waitFor({ timeout: 20000 });
  const text = await page.evaluate(() => document.body.innerText);
  assert.match(text, /görüntüleme yetkiniz bulunmuyor/);
  assert.doesNotMatch(text, /GİZLİ MESAJ/);
  assert.equal(await page.getByRole('region', { name: 'Randevu mesajları' }).count(), 0, 'no chat panel');
  assert.equal(await page.getByRole('textbox', { name: 'Mesajınız' }).count(), 0);
  const msgReads = state.calls.filter((c) => c.kind === 'rest' && c.table === 'appointment_messages');
  assert.equal(msgReads.length, 0, 'messages never requested');
  assert.equal(rpcCalls(state, 'send_appointment_message').length, 0);
  const apptReads = state.calls.filter((c) => c.kind === 'rest' && c.table === 'appointments');
  log(`3b stranger(${mode}) appointments reads:`, apptReads.length);
  await assertNoPhone(page, `stranger ${mode}`);
  await page.screenshot({ path: `${OUT}/s3_stranger_${mode}.png`, fullPage: false });
  log(`3b non-participant (${mode}) → not found PASS`);
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await participant(browser);
    await stranger(browser, 'error');
    await stranger(browser, 'empty');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s3] FAIL', e);
  process.exit(1);
});
