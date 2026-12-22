// Scenario 16: phone notifications (src/lib/push.ts) and announcements to customers (AdminBroadcasts).
// 16a admin: "Müşteriler" sends to all customers or to picked ones; business announcements work as before;
//     "Metni kullan" brings an earlier text back; phone width
// 16b app (iOS bridge faked): signing in asks for permission once and registers this phone; a tapped alert opens
//     its page and is marked read; a link that leaves the app is not followed; sign-out removes the phone
// 16c app, permission refused: no second question at start; the notifications page explains how to turn it on
// 16d website: nothing asks for permission and nothing is registered
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks, signIn, rpcCalls } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s16]', ...a);
const desktop = { viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const ADMIN = { id: '22222222-2222-4222-8222-2222222222ad', email: 'admin@example.com' };
const USER = { id: F.IDS.customer, email: 'customer@example.com' };
const TOKEN = 'ab'.repeat(32);
const NOTE = '99999999-9999-4999-8999-999999999999';

async function until(check, what) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timeout: ${what}`);
}

async function admin(browser) {
  const customers = [
    F.profile('c1600000-0000-4000-8000-000000000001', 'customer', { full_name: 'Ayşe Yılmaz', email: 'ayse@example.com', phone: '05321112233' }),
    F.profile('c1600000-0000-4000-8000-000000000002', 'customer', { full_name: 'Mehmet Demir', email: 'mehmet@example.com' }),
    F.profile('c1600000-0000-4000-8000-000000000003', 'customer', { full_name: 'Askıda Müşteri', is_suspended: true }),
  ].map((p) => ({ deleted_at: null, is_suspended: false, ...p }));
  const state = {
    user: ADMIN,
    db: {
      profiles: [F.profile(ADMIN.id, 'admin', { full_name: 'Yönetici' }), ...customers],
      businesses: [F.business({ owner_id: 'o1' })],
      notifications: [],
      admin_broadcasts: [{ id: 'x1', audience: 'all', title: 'Bayram tatili', body: 'Destek ekibi yarın kapalı.', link: '/isletme', recipient_count: 18, created_at: new Date().toISOString() }],
      platform_settings: [F.platformSettings()],
    },
    rpc: { admin_notify_customers: () => 2, admin_notify_businesses: () => 1 },
  };
  const context = await browser.newContext(desktop);
  const page = await context.newPage();
  await installMocks(page, state);
  await signIn(context, ADMIN);
  await page.goto(`${BASE}/yonetim/duyurular`);
  await page.getByRole('button', { name: '1 işletmeye gönder' }).waitFor({ timeout: 20000 });

  await page.getByRole('button', { name: 'Metni kullan' }).click();
  assert.equal(await page.getByLabel('Başlık').inputValue(), 'Bayram tatili');
  await page.locator('main').getByText('Müşteriler', { exact: true }).click();
  await page.getByRole('radio', { name: /Tüm müşteriler/ }).waitFor();
  assert.equal(await page.getByLabel('Başlık').inputValue(), 'Bayram tatili', 'the text stays when the group changes');
  await page.screenshot({ path: `${OUT}/s16_admin.png`, fullPage: true });
  await page.getByRole('button', { name: '2 müşteriye gönder' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Tüm müşteriler · 2 müşteri.').waitFor();
  await dialog.getByRole('button', { name: 'Gönder' }).click();
  await page.getByText('Bildirim 2 müşteriye gönderildi.').waitFor();
  assert.deepEqual(rpcCalls(state, 'admin_notify_customers')[0].args, { p_customer_ids: null, p_title: 'Bayram tatili', p_body: 'Destek ekibi yarın kapalı.', p_link: '/kesfet' });

  // A hand-picked customer; an empty selection is refused.
  await page.getByLabel('Başlık').fill('Size özel bilgi');
  await page.getByRole('radio', { name: /Seçtiklerim/ }).click();
  await page.getByRole('button', { name: 'Gönder', exact: true }).click();
  await page.getByText('En az bir müşteri seçin.').waitFor();
  assert.equal(await page.getByRole('checkbox', { name: /Askıda/ }).count(), 0, 'suspended customers are not offered');
  await page.getByLabel('Müşteri ara').fill('0532 111');
  assert.equal(await page.getByRole('checkbox').count(), 1, 'found by phone');
  await page.getByRole('checkbox', { name: /Ayşe Yılmaz/ }).click();
  await page.getByLabel('Dokununca açılacak sayfa').selectOption('/randevularim');
  await page.getByRole('button', { name: '1 müşteriye gönder' }).click();
  await dialog.getByRole('button', { name: 'Gönder' }).click();
  await page.getByText('Bildirim 1 müşteriye').or(page.getByText('Bildirim 2 müşteriye')).first().waitFor();
  await until(() => rpcCalls(state, 'admin_notify_customers').length === 2, 'second send');
  assert.deepEqual(rpcCalls(state, 'admin_notify_customers')[1].args, { p_customer_ids: [customers[0].id], p_title: 'Size özel bilgi', p_body: '', p_link: '/randevularim' });

  // Business owners as before.
  await page.locator('main').getByText('İşletmeler', { exact: true }).click();
  await page.getByLabel('Başlık').fill('Saatlerinizi güncelleyin');
  await page.getByRole('button', { name: '1 işletmeye gönder' }).click();
  await dialog.getByRole('button', { name: 'Gönder' }).click();
  await until(() => rpcCalls(state, 'admin_notify_businesses').length === 1, 'business send');
  assert.deepEqual(rpcCalls(state, 'admin_notify_businesses')[0].args, { p_audience: 'all', p_business_ids: [], p_title: 'Saatlerinizi güncelleyin', p_body: '', p_link: '/isletme' });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll on a phone');
  await page.screenshot({ path: `${OUT}/s16_admin_telefon.png` });
  await context.close();
  log('PASS 16a announcements to customers and businesses');
}

/** The app: a fake Capacitor iOS bridge with only the plugins this needs. */
async function openApp(browser, receive) {
  const writes = [];
  const state = {
    user: USER,
    db: { profiles: [F.profile(USER.id, 'customer', { full_name: 'Ayşe Müşteri' })], notifications: [], businesses: [], categories: [], working_hours: [], appointments: [], favorites: [], platform_settings: [F.platformSettings()] },
    writes: { notifications: (ctx) => { writes.push({ query: ctx.url.search, body: ctx.body }); return []; } },
    rpc: { register_push_device: () => null, unregister_push_device: () => null, generate_my_reminders: () => 0, search_businesses: () => [], first_free_slots: () => [] },
  };
  const context = await browser.newContext(iphone);
  const page = await context.newPage();
  await installMocks(page, state);
  await signIn(context, USER);
  await context.addInitScript(([initial, token]) => {
    const push = (window.__push = { receive: initial, asked: 0, listeners: {} });
    push.emit = (event, data) => (push.listeners[event] ?? []).forEach((cb) => cb(data));
    const calls = {
      checkPermissions: () => ({ receive: push.receive }),
      requestPermissions: () => { push.asked++; push.receive = 'granted'; return { receive: 'granted' }; },
      register: () => { setTimeout(() => push.emit('registration', { value: token }), 0); },
    };
    window.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
    window.Capacitor = {
      PluginHeaders: [
        { name: 'PushNotifications', methods: [...Object.keys(calls).map((name) => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] },
        { name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }] },
      ],
      nativePromise: async (plugin, method) => (plugin === 'PushNotifications' ? calls[method]?.() : undefined),
      nativeCallback: (plugin, _method, options, cb) => {
        if (plugin === 'PushNotifications') (push.listeners[options.eventName] ??= []).push(cb);
        return `${Math.random()}`;
      },
    };
  }, [receive, TOKEN]);
  return { context, page, state, writes };
}

async function app(browser) {
  const { context, page, state, writes } = await openApp(browser, 'prompt');
  await page.goto(`${BASE}/profil`);
  await until(() => rpcCalls(state, 'register_push_device').length > 0, 'registration');
  assert.deepEqual(rpcCalls(state, 'register_push_device')[0].args, { p_token: TOKEN, p_platform: 'ios' });
  assert.equal(await page.evaluate(() => window.__push.asked), 1, 'asked once');

  const tap = (link) => page.evaluate(([l, id]) => window.__push.emit('pushNotificationActionPerformed', { actionId: 'tap', notification: { id: 'x', data: { link: l, notification_id: id } } }), [link, NOTE]);
  await tap('/favoriler');
  await page.waitForURL(`${BASE}/favoriler`);
  await until(() => writes.length === 1, 'read mark');
  assert.deepEqual(writes[0].body, { is_read: true });
  assert.ok(writes[0].query.includes(`id=eq.${NOTE}`));
  await tap('//evil.example');
  await page.waitForURL(`${BASE}/bildirimler`);
  assert.equal(await page.getByText('Telefon bildirimleri kapalı').count(), 0, 'no hint while they are on');

  await page.goto(`${BASE}/profil`);
  await page.getByRole('button', { name: 'Çıkış yap' }).click();
  await until(() => rpcCalls(state, 'unregister_push_device').length > 0, 'unregistration');
  assert.deepEqual(rpcCalls(state, 'unregister_push_device')[0].args, { p_token: TOKEN });
  await until(() => page.evaluate(() => localStorage.getItem('rango.push-token') === null), 'token forgotten');
  await context.close();
  log('PASS 16b app: permission, registration, tapped alert, sign-out');
}

async function refused(browser) {
  const { context, page, state } = await openApp(browser, 'denied');
  await page.goto(`${BASE}/bildirimler`);
  await page.getByText('Telefon bildirimleri kapalı').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Ayarları aç' }).waitFor();
  await page.screenshot({ path: `${OUT}/s16_kapali.png` });
  assert.equal(await page.evaluate(() => window.__push.asked), 0, 'not asked again');
  assert.equal(rpcCalls(state, 'register_push_device').length, 0);
  await context.close();

  // Android's "refused once": the page offers the question, the start does not repeat it.
  const once = await openApp(browser, 'prompt-with-rationale');
  await once.page.goto(`${BASE}/bildirimler`);
  await once.page.getByRole('button', { name: 'Aç', exact: true }).waitFor({ timeout: 20000 });
  assert.equal(await once.page.evaluate(() => window.__push.asked), 0);
  await once.page.getByRole('button', { name: 'Aç', exact: true }).click();
  await until(() => rpcCalls(once.state, 'register_push_device').length > 0, 'registration from the page');
  await once.page.getByText('Telefon bildirimleri kapalı').waitFor({ state: 'detached' });
  await once.context.close();
  log('PASS 16c app: refused permission');
}

async function website(browser) {
  const { context, page, state } = await openApp(browser, 'prompt');
  await context.addInitScript(() => { delete window.webkit; });
  await page.goto(`${BASE}/bildirimler`);
  await page.getByText('Bildiriminiz yok').waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__push.asked), 0);
  assert.equal(rpcCalls(state, 'register_push_device').length, 0);
  assert.equal(await page.getByText('Telefon bildirimleri kapalı').count(), 0);
  await context.close();
  log('PASS 16d website unchanged');
}

(async () => {
  const browser = await chromium.launch();
  const results = await Promise.all([admin, app, refused, website].map((step) => step(browser).then(() => true, (e) => (console.log('[s16] FAIL', step.name, e.message), false))));
  await browser.close();
  const ok = results.every(Boolean);
  console.log(ok ? '[s16] ALL PASS' : '[s16] FAILED');
  process.exit(ok ? 0 : 1);
})();
