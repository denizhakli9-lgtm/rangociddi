// Scenario 10: business cards and the home lists.
// 10a home: the first free time of every card comes from ONE first_free_slots request (no get_available_slots):
//     "İlk müsait: Bugün 18:30" with today's times and the service price, "Bugün dolu · ilk boş: Yarın 10:00",
//     "7 gün içinde boş saat yok"; no sample section even when the search answers with a sample business;
//     the "Bugün müsait olanlar" shortcut leads to /ara?gun=bugun
// 10b the 5-minute refresh is quiet: only the times are asked for again, no skeleton, no new search
// 10c older database (first_free_slots unknown, 404 PGRST202): the cards say "Şu an açık" and the prices as before
// 10d a chosen city with nothing to book: the coming-soon note, no sector cards, no "Bugün müsait olanlar"
// 10e a card with a matched service (fed through the home list, which passes item.match): the exact price of that
//     service, the availability next to the place; a first free time for another service is not shown; the
//     database's today_open=false gives "İlk müsait: Yarın …", never "Bugün dolu"
// 10f English spot check (distances with a decimal point: "2.1 km"; Turkish "2,1 km"); iPhone 13 screenshot of the
//     home page; a card with today's times that starts beyond the screen edge does not widen the phone page, and the
//     tab bar stays in view
// 10g search: the card prices the service that was searched for ("Saç Kesimi ₺550"), not the business minimum
//     (needs Search.tsx to pass `match` to BusinessCard)
// The browser clock is fixed at 12:00 İstanbul today, so "today", "tomorrow" and the open hours are stable.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks, rpcCalls } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s10]', ...a);
const flat = (s) => s.replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
const desktop = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };

const dayKey = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + offset * 86400000));
const TODAY = dayKey(0);
const TOMORROW = dayKey(1);
const at = (key, hhmm) => `${key}T${hhmm}:00+03:00`;
const NOON = new Date(at(TODAY, '12:00'));

const ID = {
  nails: 'a0000000-0000-4000-8000-0000000000a1',
  hair: 'a0000000-0000-4000-8000-0000000000a2',
  skin: 'a0000000-0000-4000-8000-0000000000a3',
  sample: 'a0000000-0000-4000-8000-0000000000a4',
  barber: 'a0000000-0000-4000-8000-0000000000a5',
};
const NAILS = { name: 'Nail Art', slug: 'nailart', icon: 'sparkles', sector: 'guzellik' };
const HAIR = { name: 'Kuaför', slug: 'kuafor', icon: 'scissors', sector: 'guzellik' };
const SKIN = { name: 'Cilt Bakımı', slug: 'cilt-bakimi', icon: 'sparkles', sector: 'guzellik' };

const biz = (id, name, slug, district, minPrice, categories, extra = {}) =>
  F.business({ id, name, slug, district, city: 'İzmir', min_price: minPrice, categories, review_count: 12, rating_avg: 4.7, ...extra });
const BUSINESSES = [
  { b: biz(ID.nails, 'Lila Nail Studio', 'lila-nail-studio', 'Konak', 350, NAILS), km: 2.1 },
  { b: biz(ID.hair, 'Usta Makas Kuaför', 'usta-makas-kuafor', 'Karşıyaka', 300, HAIR), km: 4.5 },
  { b: biz(ID.skin, 'Defne Cilt Bakım', 'defne-cilt-bakim', 'Bornova', 800, SKIN), km: 6.2 },
  // A seeded sample (no owner): the server leaves these out now; even if one slips through it is not listed.
  { b: biz(ID.sample, 'Örnek Güzellik Salonu', 'ornek-guzellik', 'Alsancak', 250, HAIR, { owner_id: null }), km: 1.2 },
];
const searchRows = (list) => list.map(({ b, km }) => ({ business: b, distance_km: km, total_count: list.length }));
const hoursFor = (ids) => ids.flatMap((id) => F.hours().map((h) => ({ ...h, id: `${id}-${h.weekday}`, business_id: id })));

function slotRows(ids, s) {
  const rows = {
    [ID.nails]: {
      business_id: ID.nails, slot_start: at(TODAY, s.nailsFirst), slots: [s.nailsFirst, '19:30', '20:00'].map((t) => at(TODAY, t)),
      service_id: 'svc-protez', service_name: 'Protez Tırnak', price: 600, duration_minutes: 60,
    },
    [ID.hair]: { business_id: ID.hair, slot_start: at(TOMORROW, '10:00'), slots: [at(TOMORROW, '10:00'), at(TOMORROW, '10:30')], service_id: 'svc-kesim', service_name: 'Kadın Saç Kesimi', price: 450, duration_minutes: 45 },
    [ID.skin]: { business_id: ID.skin, slot_start: null, slots: null, service_id: 'svc-cilt', service_name: 'Cilt Bakımı', price: 800, duration_minutes: 60 },
  };
  return ids.filter((id) => rows[id]).map((id) => rows[id]);
}

function homeState({ firstSlots = true, list = BUSINESSES, match = {} } = {}) {
  const s = { nailsFirst: '18:30' };
  const rows = list.map((x) => (match[x.b.id] ? { ...x, b: { ...x.b, ...match[x.b.id] } } : x));
  const state = {
    user: null,
    db: { businesses: [], categories: [], notifications: [], working_hours: hoursFor(list.map((x) => x.b.id)) },
    rpc: { search_businesses: () => searchRows(rows) },
  };
  if (firstSlots) state.rpc.first_free_slots = (a) => slotRows(a.p_businesses ?? [], s);
  return { state, s };
}

/** A visitor who chose Konak, İzmir (so distances are shown and the first-visit city question stays away). */
async function open(browser, state, device = desktop, place = { label: 'Konak', city: 'İzmir', lat: 38.4189, lng: 27.1287, precise: true }) {
  const context = await browser.newContext(device);
  await context.addInitScript((loc) => { try { localStorage.setItem('veyra.location', JSON.stringify(loc)); } catch { /* ignore */ } }, place);
  await context.clock.setFixedTime(NOON);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installMocks(page, state);
  return { context, page, errors };
}

/** The cookie note covers the lower part of a phone screen: closed before screenshots. */
async function closeCookieNote(page) {
  const ok = page.getByRole('button', { name: /^(Anladım|Got it)$/ });
  if (await ok.count()) await ok.first().click();
}

// The business cards, not the rows of "Mahallende neler var?" that link to the same pages (scenario 15).
const card = (page, slug) => page.locator(`main a[href="/i/${slug}"]:not([aria-labelledby="hood-title"] a)`);
const cardText = async (page, slug) => flat(await card(page, slug).innerText());

async function home(browser) {
  const { state, s } = homeState();
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/`);
  await card(page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  await page.waitForTimeout(1200);

  // ---- 10a
  const loads = rpcCalls(state, 'search_businesses').length;
  const slotCalls = rpcCalls(state, 'first_free_slots');
  // One first_free_slots request per list load (dev StrictMode may load the list twice, with the same request).
  assert.ok(loads >= 1, 'the list was loaded');
  assert.equal(slotCalls.length, loads, 'one first_free_slots request per list load');
  assert.equal(new Set(slotCalls.map((c) => JSON.stringify(c.args))).size, 1, 'every load asks the same single request');
  assert.deepEqual([...slotCalls[0].args.p_businesses].sort(), [ID.nails, ID.hair, ID.skin].sort(), 'asked for the bookable businesses only');
  assert.equal(rpcCalls(state, 'get_available_slots').length, 0, 'no per-service slot requests from the home page');
  log(`on load: ${loads} list load(s), ${slotCalls.length} first_free_slots, 0 get_available_slots`);
  assert.equal(state.calls.filter((c) => c.kind === 'rest' && c.table === 'services').length, 0, 'no services query for the cards');

  const nails = await cardText(page, 'lila-nail-studio');
  log('nails card:', JSON.stringify(nails));
  assert.match(nails, /Konak · 2,1 km · İlk müsait: Bugün 18:30/, 'free today: the first time sits next to the place');
  assert.match(nails, /Bugün 18:30 19:30 20:00/, "today's free times as chips");
  assert.match(nails, /Protez Tırnak ₺600$/, 'the footer prices the service the times are for, exactly');
  assert.ok(!nails.includes('’den'), 'no "from" price when a service is priced');
  assert.equal(await card(page, 'lila-nail-studio').locator('.text-success-300', { hasText: 'İlk müsait: Bugün 18:30' }).count(), 1, 'a free time today is shown in the positive colour');

  const hair = await cardText(page, 'usta-makas-kuafor');
  log('hair card:', JSON.stringify(hair));
  assert.match(hair, /Bugün dolu · ilk boş: Yarın 10:00/, 'open today but every time taken: the next free time');
  assert.match(hair, /₺300’den$/, 'the "from" price stays without a priced service');
  assert.ok(!hair.includes('Şu an açık'), 'no "open now" when there is no free time today');

  const skin = await cardText(page, 'defne-cilt-bakim');
  log('skin card:', JSON.stringify(skin));
  assert.match(skin, /7 gün içinde boş saat yok/, 'no free time in the next 7 days');
  assert.match(skin, /₺800’den$/);

  assert.equal(await page.getByRole('heading', { name: 'Örnek profiller' }).count(), 0, 'no sample section');
  assert.equal(await page.getByText('Örnek Güzellik Salonu').count(), 0, 'the sample business is not listed');
  const shortcut = page.getByRole('link', { name: 'Bugün müsait olanlar' });
  assert.equal(await shortcut.getAttribute('href'), '/ara?gun=bugun', 'the shortcut leads to the search for today');
  await closeCookieNote(page);
  await page.screenshot({ path: `${OUT}/s10_home_desktop.png`, fullPage: false });
  await page.locator('main section').filter({ hasText: 'randevu alabileceğiniz işletmeler' }).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/s10_home_desktop_cards.png`, fullPage: false });
  log('PASS 10a home: one first_free_slots request, three availability lines, today times + service price, no samples');

  // ---- 10b
  await page.evaluate(() => {
    window.__busy = 0;
    new MutationObserver(() => { if (document.querySelector('[aria-busy="true"]')) window.__busy += 1; }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  s.nailsFirst = '19:00';
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await card(page, 'lila-nail-studio').getByText('İlk müsait: Bugün 19:00').waitFor({ timeout: 5000 });
  assert.equal(rpcCalls(state, 'first_free_slots').length, slotCalls.length + 1, 'one more first_free_slots request');
  assert.deepEqual([...rpcCalls(state, 'first_free_slots').at(-1).args.p_businesses].sort(), [ID.nails, ID.hair, ID.skin].sort());
  assert.equal(rpcCalls(state, 'search_businesses').length, loads, 'the list itself is not loaded again');
  assert.equal(await page.evaluate(() => window.__busy), 0, 'no skeleton while refreshing');
  assert.match(await cardText(page, 'usta-makas-kuafor'), /Bugün dolu · ilk boş: Yarın 10:00/, 'the other cards keep their lines');
  // A failed refresh keeps what the cards show.
  state.rpc.first_free_slots = () => ({ __status: 500, __body: { code: 'XX000', message: 'boom' } });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(600);
  assert.match(await cardText(page, 'lila-nail-studio'), /İlk müsait: Bugün 19:00/, 'a failed refresh keeps the times');
  assert.equal(await page.evaluate(() => window.__busy), 0);
  log('PASS 10b quiet refresh: only the times, no skeleton, no new search, errors keep the old times');

  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
}

async function fallback(browser) {
  // ---- 10c
  const { state } = homeState({ firstSlots: false });
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/`);
  await card(page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  assert.ok(state.unknown.includes('rpc:first_free_slots'), 'the older database does not know first_free_slots');
  for (const [slug, price] of [['lila-nail-studio', '₺350’den'], ['usta-makas-kuafor', '₺300’den'], ['defne-cilt-bakim', '₺800’den']]) {
    const text = await cardText(page, slug);
    assert.ok(text.endsWith(`Şu an açık ${price}`), `${slug}: working-hours line and "from" price as before (${text})`);
    assert.ok(!/İlk müsait|boş saat/.test(text), `${slug}: no first-free-time line`);
  }
  assert.equal(await page.locator('main a[href^="/i/"]').filter({ hasText: /Bugün \d\d:\d\d/ }).count(), 0, 'no today chips');
  assert.equal(rpcCalls(state, 'get_available_slots').length, 0);
  assert.deepEqual(errors, [], 'nothing breaks');
  log('PASS 10c older database: "Şu an açık" and "from" prices, no errors');
  await context.close();
}

async function emptyCity(browser) {
  // ---- 10d
  const { state } = homeState({ list: [] });
  const { context, page, errors } = await open(browser, state, desktop, { label: 'Kars', city: 'Kars', lat: 40.6, lng: 43.1, precise: false });
  await page.goto(`${BASE}/`);
  await page.locator('#city-soon-title').waitFor({ timeout: 20000 });
  const main = flat(await page.locator('main').innerText());
  assert.ok(!main.includes('Yakında'), 'no sector cards that all say "Yakında"');
  assert.equal(await page.locator('main #sektorler').count(), 0, 'the sectors block is left out');
  assert.equal(await page.getByRole('link', { name: 'Bugün müsait olanlar' }).count(), 0, 'no shortcut to an empty search');
  assert.equal(rpcCalls(state, 'first_free_slots').length, 0, 'nothing to ask times for');
  assert.deepEqual(errors, []);
  log('PASS 10d empty city: coming-soon note only');
  await context.close();
}

async function matched(browser) {
  // ---- 10e
  const { state } = homeState({
    match: {
      [ID.nails]: { match_service_id: 'svc-oje', match_service: 'Kalıcı Oje', match_price: 400 },
      [ID.hair]: { match_service_id: 'svc-sac', match_service: 'Saç Kesimi', match_price: 550 },
    },
  });
  // The hair salon's first free time is for the searched service, and the database says no booking
  // could start today any more (today_open false): that is "first available tomorrow", not "fully booked".
  const slots = state.rpc.first_free_slots;
  state.rpc.first_free_slots = (a) => slots(a).map((r) => (r.business_id === ID.hair
    ? { ...r, service_id: 'svc-sac', service_name: 'Saç Kesimi', price: 550, duration_minutes: 30, today_open: false }
    : r));
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/`);
  await card(page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  const nails = await cardText(page, 'lila-nail-studio');
  log('matched nails card:', JSON.stringify(nails));
  assert.match(nails, /Konak · 2,1 km · Şu an açık Kalıcı Oje ₺400$/, 'a first free time for another service is not shown next to the searched price; the hours text stays');
  assert.ok(!/18:30/.test(nails), "the other service's times are not shown");
  const hair = await cardText(page, 'usta-makas-kuafor');
  log('matched hair card:', JSON.stringify(hair));
  assert.match(hair, /Karşıyaka · 4,5 km · İlk müsait: Yarın 10:00 Saç Kesimi ₺550$/, 'today_open false: "İlk müsait", never "Bugün dolu"; the availability moves up next to the place');
  assert.ok(!hair.includes('’den'), 'no "from" price');
  assert.match(await cardText(page, 'defne-cilt-bakim'), /Bornova · 6,2 km 7 gün içinde boş saat yok ₺800’den$/, 'a card without a match is unchanged');
  await closeCookieNote(page);
  await page.locator('main section').filter({ hasText: 'randevu alabileceğiniz işletmeler' }).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/s10_card_match.png`, fullPage: false });
  assert.deepEqual(errors, []);
  log('PASS 10e matched service: exact price, availability by the place, no times of another service, today_open respected');
  await context.close();
}

async function search(browser) {
  // ---- 10g
  const barber = biz(ID.barber, 'Sosa Barber Club', 'sosa-barber-club', 'Konak', 350, { name: 'Berber', slug: 'berber', icon: 'scissors', sector: 'guzellik' }, {
    match_service_id: 'svc-sac', match_service: 'Saç Kesimi', match_price: 550,
  });
  const state = {
    user: null,
    db: { businesses: [], categories: [], notifications: [], working_hours: hoursFor([ID.barber]) },
    rpc: {
      search_businesses: () => [{ business: barber, distance_km: 1.4, total_count: 1 }],
      first_free_slots: () => [{ business_id: ID.barber, slot_start: at(TOMORROW, '13:00'), slots: [at(TOMORROW, '13:00')], service_id: 'svc-sac', service_name: 'Saç Kesimi', price: 550, duration_minutes: 30 }],
    },
  };
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/ara?q=${encodeURIComponent('Saç kesimi')}`);
  await card(page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  const text = await cardText(page, 'sosa-barber-club');
  log('search card:', JSON.stringify(text));
  assert.match(text, /Saç Kesimi ₺550/, 'the searched service with its exact price');
  assert.ok(!text.includes('₺350’den'), 'not the business minimum');
  await page.screenshot({ path: `${OUT}/s10_search_match.png`, fullPage: false });
  assert.deepEqual(errors, []);
  log('PASS 10g search card prices the searched service');
  await context.close();
}

async function english(browser) {
  // ---- 10f
  const { state } = homeState();
  const { context, page } = await open(browser, state, { ...desktop, locale: 'en-US' });
  await page.goto(`${BASE}/`);
  await card(page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  assert.match(await cardText(page, 'lila-nail-studio'), /First available: Today 18:30/, 'English availability line');
  assert.match(await cardText(page, 'lila-nail-studio'), /Konak · 2\.1 km · /, 'English distance: decimal point (Turkish: 2,1 km)');
  await page.getByRole('link', { name: 'Available today' }).waitFor();
  log('PASS 10f English: "First available: Today 18:30", "2.1 km", "Available today"');
  await context.close();

  const phone = await open(browser, homeState().state, iphone);
  await phone.page.goto(`${BASE}/`);
  await card(phone.page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  await closeCookieNote(phone.page);
  await phone.page.waitForTimeout(500);
  const chip = await phone.page.getByRole('link', { name: 'Bugün müsait olanlar' }).boundingBox();
  assert.ok(chip && chip.x >= 0 && chip.x + chip.width <= 390, 'the shortcut fits the phone width');
  await phone.page.screenshot({ path: `${OUT}/s10_home_iphone.png`, fullPage: false });
  await card(phone.page, 'lila-nail-studio').scrollIntoViewIfNeeded();
  await phone.page.screenshot({ path: `${OUT}/s10_home_iphone_cards.png`, fullPage: false });
  const box = await card(phone.page, 'lila-nail-studio').boundingBox();
  assert.ok(box.width <= 390, 'the card fits the phone');
  assert.deepEqual(phone.errors, []);
  log('PASS 10f iPhone 13 screenshots');
  await phone.context.close();

  // A card whose today's times are shown starts beyond the screen edge in the sideways list. Its "Bugün" label
  // is screen-reader-only (absolute) on phones; it must stay inside the card, or it widens the whole page and
  // mobile Chrome moves the fixed tab bar out of view.
  const last = [{ ...BUSINESSES[1], km: 1.5 }, { ...BUSINESSES[2], km: 3.0 }, { ...BUSINESSES[0], km: 9.0 }];
  const wide = await open(browser, homeState({ list: last }).state, iphone);
  await wide.page.goto(`${BASE}/`);
  await card(wide.page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  await wide.page.waitForTimeout(500);
  const fit = await wide.page.evaluate(() => {
    const lila = document.querySelector('a[href="/i/lila-nail-studio"]');
    const bar = document.querySelector('[data-tabbar]')?.getBoundingClientRect();
    return {
      today: !!lila?.querySelector('[class*="sr-only"]'),
      lilaLeft: lila?.getBoundingClientRect().left ?? 0,
      pageWidth: document.documentElement.scrollWidth,
      // In mobile emulation a too-wide page widens the layout viewport itself (innerWidth/innerHeight grow
      // with it), so compare with the phone's own width and the visible area instead.
      layoutWidth: window.innerWidth,
      barBottom: bar ? bar.bottom : null,
      visibleHeight: window.visualViewport.height,
    };
  });
  assert.ok(fit.today && fit.lilaLeft > 390, `the card with today's times starts off screen (${JSON.stringify(fit)})`);
  assert.ok(fit.pageWidth <= 390 && fit.layoutWidth === 390, `the page is no wider than the phone (${JSON.stringify(fit)})`);
  assert.ok(fit.barBottom !== null && fit.barBottom <= fit.visibleHeight + 1, `the tab bar is in view (${JSON.stringify(fit)})`);
  assert.deepEqual(wide.errors, []);
  log('PASS 10f a card with today\'s times beyond the screen edge does not widen the page; the tab bar stays in view');
  await wide.context.close();
}

(async () => {
  require('node:fs').mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await home(browser);
    await fallback(browser);
    await emptyCity(browser);
    await matched(browser);
    await english(browser);
    await search(browser);
    log('ALL PASS');
  } catch (e) {
    console.error('[s10] FAIL', e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
