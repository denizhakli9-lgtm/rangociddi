// Scenario 4 (website): "Google ile devam et" / "Apple ile devam et".
// Mocks Supabase Auth's redirect flow: /auth/v1/settings, /authorize (stubbed, never followed to Google/Apple),
// the return to /giris with the session in the hash, /user, PUT /user (consent metadata), /logout,
// /otp + /verify (e-mail code), /user/identities/authorize (linkIdentity) and rpc begin_identity_link.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, SUPA, installMocks } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s4]', ...a);
const PENDING_KEY = 'rango.social-pending';

const GOOGLE_USER = '3a3a3a3a-0000-4000-8000-00000000a001';
const APPLE_USER = '3a3a3a3a-0000-4000-8000-00000000a002';
const NEW_GOOGLE_USER = '3a3a3a3a-0000-4000-8000-00000000a003';
const PASSWORD_USER = F.IDS.customer;

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

function jwt(user, amrMethod) {
  const now = Math.floor(Date.now() / 1000);
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
    sub: user.id,
    role: 'authenticated',
    aud: 'authenticated',
    exp: now + 3600,
    iat: now,
    email: user.email,
    session_id: `sess-${user.id.slice(-4)}-${now}`,
    amr: [{ method: amrMethod, timestamp: now }],
  })}.c2lnbmF0dXJl`;
}

function subOf(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub;
  } catch {
    return null;
  }
}

function authUser(u) {
  return {
    id: u.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: u.email,
    email_confirmed_at: '2026-01-01T00:00:00Z',
    app_metadata: { provider: u.provider, providers: u.identities.map((i) => i.provider) },
    user_metadata: u.metadata,
    identities: u.identities.map((i) => ({
      identity_id: `ident-${i.provider}-${u.id.slice(-4)}`,
      id: i.sub,
      user_id: u.id,
      provider: i.provider,
      identity_data: { sub: i.sub, email: u.email, email_verified: true },
      last_sign_in_at: '2026-01-01T00:00:00Z',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    })),
    // created_at ≈ last_sign_in_at is how a first sign-in looks (Supabase writes both in the same request).
    created_at: u.createdAt ?? '2026-01-01T00:00:00Z',
    ...(u.lastSignInAt ? { last_sign_in_at: u.lastSignInAt } : {}),
    updated_at: '2026-01-01T00:00:00Z',
  };
}

function sessionFor(u, amr) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: jwt(u, amr), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `rt-${u.id.slice(-4)}`, user: authUser(u) };
}

/** The URL Supabase Auth sends the browser back to after a successful provider sign-in (implicit flow). */
function returnUrl(u, extra = '') {
  return `${BASE}/giris#access_token=${jwt(u, 'oauth')}&expires_in=3600&refresh_token=x&token_type=bearer${extra}`;
}

function booking() {
  const hair = F.service(F.IDS.svcHair, 'Saç Boyama (Tek Renk)', 1000, F.IDS.catHair, 0);
  const nails = F.service(F.IDS.svcNails, 'Klasik Manikür', 400, F.IDS.catNails, 1);
  const ps = F.platformSettings();
  return {
    hair,
    db: {
      businesses: [F.business()],
      services: [hair, nails],
      employees: [F.employee([hair.id, nails.id])],
      working_hours: F.hours(),
      service_categories: [F.category(F.IDS.catHair, 'Saç Boyama', 0), F.category(F.IDS.catNails, 'Manikür', 1)],
      platform_settings: [ps],
    },
    rpc: {
      business_service_prices: () => [F.priceRow(hair, null), F.priceRow(nails, null)],
      public_booking_settings: () => F.bookingSettings(ps),
      get_available_slots: (args) => [{ slot_start: `${args.p_date}T18:00:00+03:00`, slot_employee_id: F.IDS.employee }],
    },
  };
}

/** One browser context with the harness mocks plus a stateful Auth mock. */
async function setup(browser, { users, profiles, extraDb = {}, extraRpc = {}, contextOptions = {} }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', ...contextOptions });
  // What the app left in sessionStorage when the page (re)loads: proves the pending record survives the round trip.
  // The app's origin follows E2E_PORT (harness BASE), so the check also holds when run_all.sh picks another port.
  await context.addInitScript(([key, origin]) => {
    if (location.origin === origin) {
      window.__pendingAtLoad = sessionStorage.getItem(key);
      window.__hrefAtLoad = location.href;
    }
  }, [PENDING_KEY, new URL(BASE).origin]);
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push('PAGEERROR ' + e.message));
  const navs = [];
  page.on('framenavigated', (f) => f === page.mainFrame() && navs.push(f.url()));

  const state = {
    user: null,
    db: {
      profiles: () => Object.values(profiles),
      appointments: [],
      appointment_conversations: [],
      favorites: [],
      notifications: [],
      categories: [],
      reviews: [],
      businesses: [],
      platform_settings: [F.platformSettings()],
      ...extraDb,
    },
    rpc: {
      field_agent_me: () => null,
      search_businesses: () => [],
      unread_message_counts: () => [],
      begin_identity_link: () => null,
      ...extraRpc,
    },
    writes: {},
    functions: { 'apple-token': () => ({ ok: true }) },
  };
  await installMocks(page, state);

  // Auth mock (registered after installMocks, so it wins for /auth/v1/*).
  state.consents = [];
  await page.route(`${SUPA}/auth/v1/**`, async (route) => {
    const req = route.request();
    const method = req.method();
    if (method === 'OPTIONS') return route.fallback();
    const url = new URL(req.url());
    const path = url.pathname;
    let body = null;
    try {
      body = req.postData() ? JSON.parse(req.postData()) : null;
    } catch {
      body = req.postData();
    }
    const bearer = (req.headers()['authorization'] ?? '').replace(/^Bearer\s+/i, '');
    const caller = users[subOf(bearer)] ?? null;
    state.calls.push({ kind: 'auth', method, path, query: url.search, body, caller: caller?.id ?? null });
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
    const json = (status, data) => route.fulfill({ status, headers, body: JSON.stringify(data) });

    if (path === '/auth/v1/settings') return json(200, { external: { email: true, phone: false, google: true, apple: true, github: false }, disable_signup: false, mailer_autoconfirm: true });
    if (path === '/auth/v1/authorize') {
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: `<html><body>provider stub: ${url.searchParams.get('provider')}</body></html>` });
    }
    if (path === '/auth/v1/user' && method === 'GET') return caller ? json(200, authUser(caller)) : json(401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' });
    if (path === '/auth/v1/user' && method === 'PUT') {
      if (!caller) return json(401, { code: 401, msg: 'invalid JWT' });
      if (body?.data) {
        caller.metadata = { ...caller.metadata, ...body.data };
        state.consents.push({ userId: caller.id, data: body.data });
      }
      return json(200, authUser(caller));
    }
    if (path === '/auth/v1/logout') return route.fulfill({ status: 204, headers, body: '' });
    if (path === '/auth/v1/token') {
      const u = Object.values(users).find((x) => `rt-${x.id.slice(-4)}` === body?.refresh_token) ?? (body?.refresh_token === 'x' ? state.lastReturned : null);
      return u ? json(200, sessionFor(u, 'oauth')) : json(400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' });
    }
    if (path === '/auth/v1/otp') {
      const u = Object.values(users).find((x) => x.email === body?.email);
      if (!u && body?.create_user === false) return json(422, { code: 422, error_code: 'otp_disabled', msg: 'Signups not allowed for otp' });
      return json(200, {});
    }
    if (path === '/auth/v1/verify') {
      const u = Object.values(users).find((x) => x.email === body?.email);
      if (!u || body?.token !== '123456') return json(403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      return json(200, sessionFor(u, 'otp'));
    }
    if (path === '/auth/v1/user/identities/authorize') {
      if (!caller) return json(401, { code: 401, msg: 'invalid JWT' });
      return json(200, { url: `https://accounts.google.com/o/oauth2/v2/auth?mock_link=1&provider=${url.searchParams.get('provider')}` });
    }
    state.unknown.push(`auth:${method}:${path}`);
    return json(404, { msg: 'not mocked' });
  });
  return { context, page, state, navs, consoleErrors };
}

const authCalls = (state, path, method) => state.calls.filter((c) => c.kind === 'auth' && c.path === path && (!method || c.method === method));

/** Clicks a provider button and waits for the (stubbed) /authorize navigation. Returns its URL. */
async function pressProvider(page, label) {
  const btn = page.getByRole('button', { name: label });
  await btn.waitFor({ timeout: 20000 });
  await Promise.all([page.waitForURL(/mock\.supabase\.co\/auth\/v1\/authorize/, { timeout: 15000 }), btn.click()]);
  return new URL(page.url());
}

async function pendingAtLoad(page) {
  return page.evaluate(() => (window.__pendingAtLoad ? JSON.parse(window.__pendingAtLoad) : null));
}

const NOTICE_KEY = 'rango.social-new-account';
const NOTICE_TITLE = 'Yeni müşteri hesabınız açıldı';
const HINT_TITLE = 'İşletme sahibi misiniz?';
const noticeCount = (page) => page.getByRole('dialog').filter({ hasText: NOTICE_TITLE }).count();

/** A Google account signing in for the first time: created and signed in within the same request. */
function newGoogleUser() {
  const created = new Date(Date.now() - 2000);
  return {
    id: NEW_GOOGLE_USER,
    email: 'yeni.google@example.com',
    provider: 'google',
    createdAt: created.toISOString(),
    lastSignInAt: new Date(created.getTime() + 30).toISOString(),
    identities: [{ provider: 'google', sub: '2098765432101234567890' }],
    metadata: { full_name: 'Tuğçe Yeni', name: 'Tuğçe Yeni', email: 'yeni.google@example.com', email_verified: true },
  };
}

function googleUser() {
  return { id: GOOGLE_USER, email: 'ornek.google@example.com', provider: 'google', identities: [{ provider: 'google', sub: '1098765432101234567890' }], metadata: { full_name: 'Örnek Google', name: 'Örnek Google', email: 'ornek.google@example.com', provider_id: '1098765432101234567890', email_verified: true } };
}

// ------------------------------------------------------------------ 4.1–4.3 Google: buttons, return, sign out / in again
async function googleFlow(browser) {
  // An account that already existed: created long ago, signed in now. Never gets the new-account notice.
  const u = { ...googleUser(), createdAt: '2026-01-01T00:00:00Z', lastSignInAt: new Date().toISOString() };
  const users = { [u.id]: u };
  const profiles = { [u.id]: F.profile(u.id, 'customer', { full_name: 'Örnek Google', email: u.email, phone: null }) };
  const { context, page, state, navs, consoleErrors } = await setup(browser, { users, profiles });
  state.lastReturned = u;

  // (1) buttons + authorize URL
  await page.goto(`${BASE}/giris`);
  await page.getByRole('button', { name: 'Google ile devam et' }).waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Apple ile devam et' }).waitFor();
  assert.equal(await page.getByText(HINT_TITLE).count(), 1, 'business-owner hint under the provider buttons');
  assert.equal(authCalls(state, '/auth/v1/settings').length >= 1, true, 'auth settings read');
  await page.screenshot({ path: `${OUT}/s4_login_buttons.png` });
  const auth = await pressProvider(page, 'Google ile devam et');
  assert.equal(auth.searchParams.get('provider'), 'google');
  const redirectTo = auth.searchParams.get('redirect_to');
  assert.ok(redirectTo && redirectTo.endsWith('/giris'), `redirect_to ends with /giris: ${redirectTo}`);
  assert.equal(redirectTo, `${BASE}/giris`);
  assert.equal(auth.searchParams.get('prompt'), 'select_account');
  log('4.1 buttons + authorize?provider=google&redirect_to=…/giris PASS', auth.search);

  // (2) the return
  await page.goto(returnUrl(u));
  const pending = await pendingAtLoad(page);
  assert.ok(pending && pending.provider === 'google' && pending.mode === 'signin' && pending.next === null, `pending record kept across the redirect: ${JSON.stringify(pending)}`);
  await page.waitForURL((url) => url.pathname === '/kesfet', { timeout: 20000 });
  await page.waitForTimeout(800);
  const userGets = authCalls(state, '/auth/v1/user', 'GET');
  assert.ok(userGets.length >= 1 && userGets[0].caller === u.id, 'session in the hash checked with GET /auth/v1/user');
  const puts = authCalls(state, '/auth/v1/user', 'PUT');
  assert.equal(puts.length, 1, 'consent written once');
  const d = puts[0].body.data;
  log('consent metadata:', JSON.stringify(d));
  assert.equal(d.signup_method, 'google');
  assert.ok(d.terms_version && d.privacy_notice_version && d.terms_accepted_at, 'terms/privacy versions + time recorded');
  assert.equal(d.preferred_language, 'tr');
  assert.ok(!navs.some((n) => /\/kayit/.test(n)), 'never went to /kayit');
  assert.equal(await page.getByRole('heading', { name: 'Hesap oluştur' }).count(), 0, 'no registration form');
  assert.equal(await page.locator('input[type=password]').count(), 0, 'no password / sign-up fields');
  assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), PENDING_KEY), null, 'pending record consumed');
  assert.ok(!page.url().includes('access_token'), 'tokens removed from the address');
  const profileWrites = state.calls.filter((c) => c.kind === 'rest' && c.table === 'profiles' && c.method !== 'GET');
  assert.equal(profileWrites.length, 0, 'no profile write needed (Google: name came from handle_new_user)');
  assert.equal(await noticeCount(page), 0, 'existing account: no new-account notice');
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), NOTICE_KEY), null, 'existing account: nothing remembered');
  await page.screenshot({ path: `${OUT}/s4_google_home.png` });
  log('4.2 Google return → /kesfet, consent PUT /auth/v1/user once, no registration form, no new-account notice PASS');

  // Profile + appointments for this user
  await page.goto(`${BASE}/profil`);
  await page.getByRole('heading', { name: 'Kişisel bilgiler' }).waitFor({ timeout: 20000 });
  const email1 = await page.getByLabel('E-posta').inputValue();
  const name1 = await page.getByLabel('Ad Soyad').inputValue();
  await page.goto(`${BASE}/randevularim`);
  await page.waitForTimeout(1500);
  const apptQ1 = state.calls.filter((c) => c.kind === 'rest' && c.table === 'appointments' && c.method === 'GET').map((c) => decodeURIComponent(c.query));
  assert.ok(apptQ1.some((q) => q.includes(`customer_id=eq.${u.id}`)), `appointments filtered by ${u.id}: ${apptQ1}`);

  // (3) sign out, sign in again the same way
  await page.goto(`${BASE}/profil`);
  await page.getByRole('heading', { name: 'Kişisel bilgiler' }).waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Çıkış yap' }).click();
  await page.waitForURL((url) => url.pathname === '/giris', { timeout: 15000 });
  assert.equal(authCalls(state, '/auth/v1/logout').length, 1, 'logout called');
  assert.equal(await page.evaluate(() => localStorage.getItem('sb-mock-auth-token')), null, 'session cleared');
  await page.waitForTimeout(1000);
  log('after sign out:', page.url(), 'navs:', navs.slice(-4).map((n) => n.replace(BASE, '')).join(' | '));
  const auth2 = await pressProvider(page, 'Google ile devam et');
  assert.equal(auth2.searchParams.get('provider'), 'google');
  const callsBefore = state.calls.length;
  await page.goto(returnUrl(u));
  const pending2 = await pendingAtLoad(page);
  log('pending at second return:', JSON.stringify(pending2));
  // Profile's sign-out lands on /giris?sonra=%2Fprofil (RequireAuth's redirect wins over navigate('/giris')),
  // so the saved sonra is /profil here; the app must honour whatever was saved, else go home.
  const expected2 = pending2?.next ?? '/kesfet';
  await page.waitForURL((url) => url.pathname === expected2, { timeout: 20000 });
  log('second sign-in landed on', page.url().replace(BASE, ''));
  await page.waitForTimeout(800);
  assert.equal(authCalls(state, '/auth/v1/user', 'PUT').length, 1, 'consent not re-written on the second sign-in (terms_version already set)');
  await page.goto(`${BASE}/profil`);
  await page.getByRole('heading', { name: 'Kişisel bilgiler' }).waitFor({ timeout: 20000 });
  assert.equal(await page.getByLabel('E-posta').inputValue(), email1);
  assert.equal(await page.getByLabel('Ad Soyad').inputValue(), name1);
  await page.goto(`${BASE}/randevularim`);
  await page.waitForTimeout(1500);
  const apptQ2 = state.calls.slice(callsBefore).filter((c) => c.kind === 'rest' && c.table === 'appointments' && c.method === 'GET').map((c) => decodeURIComponent(c.query));
  assert.ok(apptQ2.length && apptQ2.every((q) => q.includes(`customer_id=eq.${u.id}`)), `second sign-in: appointments filtered by the same id: ${apptQ2}`);
  const ids = new Set(state.calls.filter((c) => c.kind === 'auth' && c.caller).map((c) => c.caller));
  assert.deepEqual([...ids], [u.id], 'every auth call made as the same user');
  assert.ok(!navs.some((n) => /\/kayit/.test(n)), 'never went to /kayit');
  log(`4.3 sign out + Google again → same user ${u.id} (${email1}, ${name1}) PASS`);
  log('unknown endpoints:', [...new Set(state.unknown)].join(', '));
  log('console errors:', consoleErrors.filter((e) => !/Failed to load resource|WebSocket connection/.test(e)));
  await context.close();
}

// ------------------------------------------------------------------ 4.4 Apple + Hide My Email
async function appleRelay(browser) {
  const u = { id: APPLE_USER, email: 'xyz@privaterelay.appleid.com', provider: 'apple', identities: [{ provider: 'apple', sub: '001234.abcdef0123456789.1234' }], metadata: { email: 'xyz@privaterelay.appleid.com', email_verified: true, is_private_email: true, provider_id: '001234.abcdef0123456789.1234', sub: '001234.abcdef0123456789.1234' } };
  const users = { [u.id]: u };
  // Apple's web flow returns no name; handle_new_user stores '' (20261207130000_social_login.sql).
  const profiles = { [u.id]: F.profile(u.id, 'customer', { full_name: '', email: u.email, phone: null }) };
  const { context, page, state, navs, consoleErrors } = await setup(browser, { users, profiles });
  state.lastReturned = u;
  await page.goto(`${BASE}/giris`);
  const auth = await pressProvider(page, 'Apple ile devam et');
  assert.equal(auth.searchParams.get('provider'), 'apple');
  assert.equal(auth.searchParams.get('redirect_to'), `${BASE}/giris`);
  assert.equal(auth.searchParams.get('prompt'), null, 'no Google-only prompt param for Apple');
  await page.goto(returnUrl(u, '&provider_token=apple-at&provider_refresh_token=apple-rt'));
  await page.waitForURL((url) => url.pathname === '/kesfet', { timeout: 20000 });
  await page.waitForTimeout(800);
  const puts = authCalls(state, '/auth/v1/user', 'PUT');
  assert.equal(puts.length, 1);
  assert.equal(puts[0].body.data.signup_method, 'apple');
  const appleToken = state.calls.filter((c) => c.kind === 'fn' && c.name === 'apple-token');
  assert.equal(appleToken.length, 1, 'apple-token called once');
  assert.deepEqual(appleToken[0].body, { refresh_token: 'apple-rt' }, 'Apple refresh token from the website session stored for revocation');
  await page.goto(`${BASE}/profil`);
  await page.getByRole('heading', { name: 'Kişisel bilgiler' }).waitFor({ timeout: 20000 });
  assert.equal(await page.getByLabel('E-posta').inputValue(), 'xyz@privaterelay.appleid.com', 'profile shows the relay address');
  const aside = await page.locator('aside').first().innerText();
  assert.match(aside, /xyz@privaterelay\.appleid\.com/);
  assert.match(aside, /Müşteri/, 'customer role');
  assert.ok(await page.getByText('Bağlı hesaplar').count(), 'linked accounts card for customers');
  await page.getByText('Bağlı hesaplar').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/s4_apple_profile.png`, fullPage: true });
  const linkedCard = await page.locator('section').filter({ hasText: 'Bağlı hesaplar' }).last().innerText();
  log('linked accounts card:', JSON.stringify(linkedCard.slice(0, 300)));
  await page.goto(`${BASE}/randevularim`);
  await page.waitForTimeout(1500);
  assert.ok(page.url().endsWith('/randevularim'), 'customer-only page opens');
  const q = state.calls.filter((c) => c.kind === 'rest' && c.table === 'appointments').map((c) => decodeURIComponent(c.query));
  assert.ok(q.some((x) => x.includes(`customer_id=eq.${u.id}`)));
  assert.ok(!navs.some((n) => /\/kayit/.test(n)));
  log('4.4 Apple Hide My Email → customer account, relay address on profile, apple-token stored PASS');
  log('console errors:', consoleErrors.filter((e) => !/Failed to load resource|WebSocket connection/.test(e)));
  await context.close();
}

// ------------------------------------------------------------------ 4.5 booking return
async function bookingReturn(browser) {
  // A brand-new account (first sign-in) made to finish a booking: a customer, so no new-account notice.
  const created = new Date(Date.now() - 2000);
  const u = { id: APPLE_USER, email: 'xyz@privaterelay.appleid.com', provider: 'apple', createdAt: created.toISOString(), lastSignInAt: new Date(created.getTime() + 25).toISOString(), identities: [{ provider: 'apple', sub: 'apple-sub-1' }], metadata: {} };
  const users = { [u.id]: u };
  const profiles = { [u.id]: F.profile(u.id, 'customer', { full_name: '', email: u.email, phone: null }) };
  const b = booking();
  const { context, page, state, navs } = await setup(browser, { users, profiles, extraDb: b.db, extraRpc: b.rpc });
  state.lastReturned = u;
  await page.goto(`${BASE}/i/${F.business().slug}/randevu?hizmet=${b.hair.id}`);
  await page.getByText('Fark etmez').click({ timeout: 20000 });
  await page.getByRole('button', { name: '18:00' }).first().click();
  await page.getByRole('button', { name: 'Devam et' }).click();
  await page.getByText('Devam etmek için giriş yapın').waitFor({ timeout: 15000 });
  const bookingUrl = new URL(page.url());
  const bookingPath = bookingUrl.pathname + bookingUrl.search;
  assert.match(bookingPath, /adim=3/);
  log('guest booking step:', bookingPath);
  const card = page.locator('div.card', { has: page.getByText('Devam etmek için giriş yapın') });
  const cardLink = card.getByRole('link', { name: 'Giriş yap' });
  log('card link href:', await cardLink.getAttribute('href'));
  await cardLink.click();
  await page.waitForURL((url) => url.pathname === '/giris', { timeout: 15000 });
  assert.equal(new URL(page.url()).searchParams.get('sonra'), bookingPath, 'login card carries sonra');
  const auth = await pressProvider(page, 'Apple ile devam et');
  assert.equal(auth.searchParams.get('provider'), 'apple');
  assert.equal(auth.searchParams.get('redirect_to'), `${BASE}/giris`, 'redirect_to is the fixed /giris (sonra kept in storage)');
  await page.goto(returnUrl(u));
  const pending = await pendingAtLoad(page);
  assert.equal(pending?.next, bookingPath, `pending holds sonra: ${JSON.stringify(pending)}`);
  assert.equal(pending?.provider, 'apple');
  await page.waitForURL((url) => url.pathname + url.search === bookingPath, { timeout: 20000 });
  await page.getByRole('button', { name: /Kaporayı Öde/ }).waitFor({ timeout: 15000 });
  assert.equal(await page.getByText('Devam etmek için giriş yapın').count(), 0, 'signed in: guest card gone');
  await page.waitForTimeout(600);
  assert.equal(await noticeCount(page), 0, 'new account made to book: no new-account notice');
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), NOTICE_KEY), null, 'booking sign-in: nothing remembered');
  await page.screenshot({ path: `${OUT}/s4_booking_return.png`, fullPage: true });
  assert.equal(authCalls(state, '/auth/v1/user', 'PUT').length, 1, 'consent recorded');
  assert.ok(!navs.some((n) => /\/kayit/.test(n)));
  log('4.5 booking → login card → Apple → back to', bookingPath, 'PASS');
  await context.close();
}

// ------------------------------------------------------------------ 4.6 link required → e-mail code → link
async function linkRequired(browser, where) {
  const pw = { id: PASSWORD_USER, email: 'ornek@example.com', provider: 'email', identities: [{ provider: 'email', sub: PASSWORD_USER }], metadata: { full_name: 'Ayşe Müşteri', terms_version: '2026-01-01' } };
  const users = { [pw.id]: pw };
  const profiles = { [pw.id]: F.profile(pw.id, 'customer', { email: pw.email }) };
  const { context, page, state, navs } = await setup(browser, { users, profiles });
  await page.goto(`${BASE}/giris`);
  await pressProvider(page, 'Google ile devam et');
  const err = 'error=server_error&error_code=unexpected_failure&error_description=Error+creating+identity';
  await page.goto(where === 'hash' ? `${BASE}/giris#${err}` : `${BASE}/giris?${err}`);
  await page.getByText('Google hesabınızı bağlayın').waitFor({ timeout: 20000 });
  assert.ok(!page.url().includes('error'), `address cleaned: ${page.url()}`);
  await page.screenshot({ path: `${OUT}/s4_link_required_${where}.png` });
  const emailInput = page.getByLabel('E-posta', { exact: true }).first();
  await emailInput.fill('Ornek@Example.com');
  await page.getByRole('button', { name: 'Kod gönder' }).click();
  await page.getByLabel('Doğrulama kodu').waitFor({ timeout: 10000 });
  const otp = authCalls(state, '/auth/v1/otp');
  assert.equal(otp.length, 1);
  assert.equal(otp[0].body.email, 'ornek@example.com');
  assert.equal(otp[0].body.create_user, false, 'never creates an account');
  await page.getByLabel('Doğrulama kodu').fill('123456');
  await Promise.all([
    page.waitForURL(/accounts\.google\.com\/o\/oauth2/, { timeout: 20000 }),
    page.getByRole('button', { name: 'Doğrula ve bağla' }).click(),
  ]);
  const seq = state.calls
    .filter((c) => (c.kind === 'auth' && ['/auth/v1/otp', '/auth/v1/verify', '/auth/v1/user/identities/authorize'].includes(c.path)) || (c.kind === 'rpc' && c.name === 'begin_identity_link'))
    .map((c) => (c.kind === 'rpc' ? `rpc:${c.name}` : c.path));
  log('sequence:', seq.join(' → '));
  assert.deepEqual(seq, ['/auth/v1/otp', '/auth/v1/verify', 'rpc:begin_identity_link', '/auth/v1/user/identities/authorize']);
  const verify = authCalls(state, '/auth/v1/verify')[0];
  assert.equal(verify.body.type, 'email');
  assert.equal(verify.body.token, '123456');
  assert.equal(verify.body.email, 'ornek@example.com');
  const begin = state.calls.find((c) => c.kind === 'rpc' && c.name === 'begin_identity_link');
  assert.deepEqual(begin.args, { p_provider: 'google' });
  const linkAuth = authCalls(state, '/auth/v1/user/identities/authorize')[0];
  const lq = new URLSearchParams(linkAuth.query);
  assert.equal(lq.get('provider'), 'google');
  assert.equal(lq.get('redirect_to'), `${BASE}/giris`);
  assert.equal(linkAuth.caller, pw.id, 'linkIdentity made as the code-verified account');
  assert.ok(!navs.some((n) => /\/kayit/.test(n)));

  // Back from Google with the identity linked: pending mode 'link' → linked toast → /profil.
  pw.identities.push({ provider: 'google', sub: 'g-sub-77' });
  await page.goto(returnUrl(pw));
  const pending = await pendingAtLoad(page);
  assert.equal(pending?.mode, 'link');
  await page.waitForURL((url) => url.pathname === '/profil', { timeout: 20000 });
  await page.getByText('Google hesabınız bağlandı').waitFor({ timeout: 10000 });
  assert.equal(authCalls(state, '/auth/v1/user', 'PUT').length, 0, 'consent already on file: not re-written');
  log(`4.6 link required (${where}) → code → otp/verify/begin_identity_link/linkIdentity → linked → /profil PASS`);
  await context.close();
}

// ------------------------------------------------------------------ 4.7 first Google sign-in → new-account notice
async function newAccountNotice(browser) {
  const u = newGoogleUser();
  const users = { [u.id]: u };
  const profiles = { [u.id]: F.profile(u.id, 'customer', { full_name: 'Tuğçe Yeni', email: u.email, phone: null }) };
  const { context, page, state, consoleErrors } = await setup(browser, { users, profiles });
  state.lastReturned = u;

  await page.goto(`${BASE}/giris`);
  await page.getByText(HINT_TITLE).waitFor({ timeout: 20000 });
  const hint = await page.locator('p', { hasText: HINT_TITLE }).innerText();
  assert.match(hint, /yeni bir müşteri hesabı açar/);
  assert.match(hint, /telefon numaranız veya e-postanız/);
  await pressProvider(page, 'Google ile devam et');
  await page.goto(returnUrl(u));
  await page.waitForURL((url) => url.pathname === '/kesfet', { timeout: 20000 });
  const dialog = page.getByRole('dialog').filter({ hasText: NOTICE_TITLE });
  await dialog.waitFor({ timeout: 10000 });
  const text = await dialog.innerText();
  assert.match(text, /Google ile ilk kez giriş yaptığınız için/);
  assert.match(text, /İşletme paneliniz ve randevu talepleriniz bu hesapta görünmez/);
  assert.ok(await dialog.getByRole('link', { name: /WhatsApp/ }).count(), 'WhatsApp help link');
  const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), NOTICE_KEY);
  assert.equal(stored?.userId, u.id);
  assert.equal(stored?.provider, 'google');
  assert.equal(authCalls(state, '/auth/v1/user', 'PUT').length, 1, 'consent still recorded once');
  await page.waitForTimeout(600); // the sheet's slide-up animation
  await page.screenshot({ path: `${OUT}/s4_new_account_notice.png` });

  // Not answered yet: still there after a reload. "Müşteri olarak devam et" ends it for good.
  await page.reload();
  await dialog.waitFor({ timeout: 20000 });
  await dialog.getByRole('button', { name: 'Müşteri olarak devam et' }).click();
  await page.waitForTimeout(300);
  assert.equal(await noticeCount(page), 0, 'closed');
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), NOTICE_KEY), null, 'forgotten');
  await page.reload();
  await page.waitForTimeout(1500);
  assert.equal(await noticeCount(page), 0, 'not shown again after a reload');
  await page.goto(`${BASE}/randevularim`);
  await page.waitForTimeout(1200);
  assert.equal(await noticeCount(page), 0, 'not shown on other pages');
  log('4.7 first Google sign-in → notice on /kesfet, survives reload until answered, "Müşteri olarak devam et" ends it PASS');
  log('console errors:', consoleErrors.filter((e) => !/Failed to load resource|WebSocket connection/.test(e)));
  await context.close();
}

// ------------------------------------------------------------------ 4.8 the business owner's way back (phone)
async function newAccountSignOut(browser) {
  const u = newGoogleUser();
  const users = { [u.id]: u };
  const profiles = { [u.id]: F.profile(u.id, 'customer', { full_name: 'Tuğçe Yeni', email: u.email, phone: null }) };
  const { context, page, state } = await setup(browser, { users, profiles });
  await page.setViewportSize({ width: 390, height: 844 });
  state.lastReturned = u;

  // A business owner opening the panel while signed out: /isletme → /giris?sonra=/isletme → Google.
  await page.goto(`${BASE}/isletme`);
  await page.waitForURL((url) => url.pathname === '/giris', { timeout: 20000 });
  assert.equal(new URL(page.url()).searchParams.get('sonra'), '/isletme');
  await page.getByText(HINT_TITLE).waitFor({ timeout: 20000 });
  await page.screenshot({ path: `${OUT}/s4_login_hint_mobile.png` });
  await pressProvider(page, 'Google ile devam et');
  await page.goto(returnUrl(u));
  const pending = await pendingAtLoad(page);
  assert.equal(pending?.next, '/isletme', 'return path kept');
  // A customer account cannot open the business panel: it ends on its own home, with the notice.
  await page.waitForURL((url) => url.pathname === '/kesfet', { timeout: 20000 });
  const dialog = page.getByRole('dialog').filter({ hasText: NOTICE_TITLE });
  await dialog.waitFor({ timeout: 10000 });
  await page.waitForTimeout(600); // the sheet's slide-up animation
  await page.screenshot({ path: `${OUT}/s4_new_account_notice_mobile.png` });
  await dialog.getByRole('button', { name: 'Çıkış yap, işletme hesabıyla gir' }).click();
  await page.waitForURL((url) => url.pathname === '/giris', { timeout: 15000 });
  assert.equal(authCalls(state, '/auth/v1/logout').length, 1, 'signed out');
  assert.equal(await page.evaluate(() => localStorage.getItem('sb-mock-auth-token')), null, 'session cleared');
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), NOTICE_KEY), null, 'forgotten');
  await page.getByText(HINT_TITLE).waitFor({ timeout: 10000 });
  assert.equal(await noticeCount(page), 0, 'no notice on the sign-in page');
  log('4.8 /isletme → Google → new customer account → notice → "Çıkış yap, işletme hesabıyla gir" → /giris PASS');
  await context.close();
}

// ------------------------------------------------------------------ 4.9 notice + city question together: the page scrolls again
// The city question (CityPrompt) skips headless browsers, so this context uses an ordinary Chrome user agent.
// A new account on a device with no saved city gets both dialogs on /kesfet; however they close, the page must
// scroll again (each dialog used to save and restore body overflow itself, which could leave it 'hidden').
async function noticeWithCityQuestion(browser) {
  const DESKTOP_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
  const overflow = (page) => page.evaluate(() => document.body.style.overflow);
  const dialogs = (page) => page.locator('[role="dialog"]').count();
  for (const way of ['stay', 'escape', 'leave']) {
    const u = newGoogleUser();
    const users = { [u.id]: u };
    const profiles = { [u.id]: F.profile(u.id, 'customer', { full_name: 'Tuğçe Yeni', email: u.email, phone: null }) };
    const { context, page, state } = await setup(browser, { users, profiles, contextOptions: { userAgent: DESKTOP_UA } });
    state.lastReturned = u;
    await page.goto(`${BASE}/giris`);
    await pressProvider(page, 'Google ile devam et');
    await page.goto(returnUrl(u));
    await page.waitForURL((url) => url.pathname === '/kesfet', { timeout: 20000 });
    const notice = page.getByRole('dialog').filter({ hasText: NOTICE_TITLE });
    await notice.waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Şimdilik geç' }).waitFor({ timeout: 10000 });
    assert.equal(await dialogs(page), 2, `${way}: notice and city question both open`);
    assert.equal(await overflow(page), 'hidden', `${way}: page locked while dialogs are open`);
    if (way === 'stay') {
      await notice.getByRole('button', { name: 'Müşteri olarak devam et' }).click();
      await page.waitForTimeout(200);
      assert.equal(await dialogs(page), 1, 'city question still open');
      assert.equal(await overflow(page), 'hidden', 'still locked under the city question');
      await page.getByRole('button', { name: 'Şimdilik geç' }).click();
    } else if (way === 'escape') {
      await page.keyboard.press('Escape');
    } else {
      await notice.getByRole('button', { name: 'Çıkış yap, işletme hesabıyla gir' }).click();
      await page.waitForURL((url) => url.pathname === '/giris', { timeout: 15000 });
      await page.getByText(HINT_TITLE).waitFor({ timeout: 10000 });
    }
    await page.waitForTimeout(400);
    assert.equal(await dialogs(page), 0, `${way}: all dialogs closed`);
    assert.equal(await overflow(page), '', `${way}: page scroll restored`);
    const before = await page.evaluate(() => scrollY);
    await page.mouse.move(640, 450);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(400);
    assert.ok((await page.evaluate(() => scrollY)) > before, `${way}: the page scrolls again`);
    log(`4.9 notice + city question, closed by "${way}" → page scrolls again PASS`);
    await context.close();
  }
}

async function main() {
  const browser = await chromium.launch();
  const only = process.argv[2];
  const run = async (name, fn) => {
    if (only && !name.startsWith(only)) return;
    await fn();
  };
  try {
    await run('google', () => googleFlow(browser));
    await run('apple', () => appleRelay(browser));
    await run('booking', () => bookingReturn(browser));
    await run('link-hash', () => linkRequired(browser, 'hash'));
    await run('link-query', () => linkRequired(browser, 'query'));
    await run('new-account', () => newAccountNotice(browser));
    await run('new-signout', () => newAccountSignOut(browser));
    await run('new-city', () => noticeWithCityQuestion(browser));
    log('ALL PASS');
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error('[s4] FAIL', e);
  process.exit(1);
});
