// Scenario 11: the search page (/ara).
// 11a category chips: with a search text only the categories of the businesses it matches in the city (one
//     search_businesses call with limit 50 and no other filter), never Matematik / Müzik Dersi; nothing but the
//     selected chip while that call is on its way; without a text the categories with a bookable business in the
//     city listing; the selected category always; a failed listing offers every category of the open sectors;
//     the card prices the service that was searched for
// 11b "Ne zaman?": Bugün / Akşam / Hafta sonu / custom range / picked date reach search_businesses as
//     p_free_from / p_free_to / p_free_time_from / p_free_time_to (İstanbul days) and first_free_slots as the same
//     window; the weekend on a Wednesday, a Saturday and a Sunday; the old ?bugun=1 link; values that are not
//     valid are dropped; the results line; the empty state with "Zamanı temizle"; the filter badge
// 11c price filter with a search text: no result at ₺500 → "En uygun fiyat: ₺550" from a cheapest-first lookup,
//     "Fiyat filtresini kaldır"; when the lookup finds nothing either, the usual empty state
// 11d filter sheet: the price label and hint speak of the searched service; "Ne zaman?" is there too and
//     "Temizle" clears it
// 11e English spot check
// 11f iPhone 13 and desktop screenshots with the category, day and time rows
// The browser clock is fixed (Wednesday 16 Dec 2026, 12:00 İstanbul unless a step says otherwise).
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks, rpcCalls } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s11]', ...a);
const flat = (s) => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ı/g, 'i').replace(/\s+/g, ' ').trim();
const desktop = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };

const WED = '2026-12-16';
const noon = (key) => new Date(`${key}T12:00:00+03:00`);
const addDays = (key, n) => new Date(Date.parse(`${key}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const cat = (id, slug, name, sort, sector) => ({ id, slug, name, description: '', icon: 'sparkles', image_url: null, sort_order: sort, is_active: true, sector });
const C = {
  kuafor: cat('c0000000-0000-4000-8000-000000000001', 'kuafor', 'Kuaför', 1, 'guzellik'),
  berber: cat('c0000000-0000-4000-8000-000000000002', 'berber', 'Berber', 2, 'guzellik'),
  merkez: cat('c0000000-0000-4000-8000-000000000003', 'guzellik-merkezi', 'Güzellik Merkezi', 3, 'guzellik'),
  nails: cat('c0000000-0000-4000-8000-000000000004', 'nailart', 'Nail Art', 4, 'guzellik'),
  math: cat('c0000000-0000-4000-8000-000000000005', 'matematik', 'Matematik', 20, 'egitim'),
  music: cat('c0000000-0000-4000-8000-000000000006', 'muzik-dersi', 'Müzik Dersi', 21, 'egitim'),
};
const ref = (c) => ({ name: c.name, slug: c.slug, icon: c.icon, sector: c.sector });

const svc = (id, name, price, sort = 0) => ({ id, name, description: '', price, duration_minutes: 30, is_active: true, sort_order: sort });
const biz = (id, name, slug, district, category, services, extra = {}) => ({
  b: F.business({ id, name, slug, district, city: 'İzmir', category_id: category.id, categories: ref(category), min_price: services.length ? Math.min(...services.map((s) => s.price)) : 0, review_count: 9, rating_avg: 4.8, ...extra }),
  services,
});
const SOSA = biz('b0000000-0000-4000-8000-000000000001', 'Sosa Barber Club', 'sosa-barber-club', 'Konak', C.berber, [svc('s-sac', 'Saç Kesimi', 550, 0), svc('s-sakal', 'Sakal Kesimi', 350, 1), svc('s-paket', 'Saç ve Sakal Tıraşı', 700, 2)]);
const EYLEM = biz('b0000000-0000-4000-8000-000000000002', 'Eylem Kuaför', 'eylem-kuafor', 'Karabağlar', C.kuafor, [svc('s-kadin', 'Kadın Saç Kesimi', 700, 0), svc('s-fon', 'Fön', 300, 1)], { extra_category_ids: [C.merkez.id] });
const LILA = biz('b0000000-0000-4000-8000-000000000003', 'Lila Nail Studio', 'lila-nail-studio', 'Bornova', C.nails, [svc('s-protez', 'Protez Tırnak', 600, 0), svc('s-oje', 'Kalıcı Oje', 350, 1)]);
// In the city listing only: a music school without services and a sample (no owner) tutor are not bookable.
const MUSIC = biz('b0000000-0000-4000-8000-000000000004', 'Nota Müzik Okulu', 'nota-muzik', 'Konak', C.music, []);
const SAMPLE = biz('b0000000-0000-4000-8000-000000000005', 'Örnek Matematik', 'ornek-matematik', 'Konak', C.math, [svc('s-mat', 'Matematik Dersi', 500)], { owner_id: null });
const SEARCHABLE = [SOSA, EYLEM, LILA];

/** search_businesses as the v2 function answers (20261213090000): match, price filter on it, 'fiyat' sort, window. */
function searchRpc(state) {
  return async (a) => {
    if (a.p_limit === 50 && state.gate) await state.gate;
    const q = a.p_query ? fold(a.p_query) : '';
    let rows = [];
    for (const { b, services } of SEARCHABLE) {
      let match = null;
      if (q) {
        const hits = services.filter((s) => fold(s.name).includes(q)).sort((x, y) => x.price - y.price);
        const within = a.p_max_price ? hits.filter((s) => s.price <= a.p_max_price) : hits;
        match = within[0] ?? hits[0] ?? null;
        if (!match && !fold(b.name).includes(q)) continue;
      }
      const price = match ? match.price : b.min_price;
      if (a.p_max_price && price > a.p_max_price) continue;
      if (a.p_category && b.categories.slug !== a.p_category && !(b.extra_category_ids ?? []).includes(Object.values(C).find((c) => c.slug === a.p_category)?.id)) continue;
      if (a.p_free_from && state.noFree) continue;
      rows.push({ business: { ...b, ...(match ? { match_service_id: match.id, match_service: match.name, match_price: match.price } : {}) }, price });
    }
    if (a.p_sort === 'fiyat') rows.sort((x, y) => x.price - y.price);
    const total = rows.length;
    rows = rows.slice(a.p_offset ?? 0, (a.p_offset ?? 0) + (a.p_limit ?? 24));
    return rows.map((r, i) => ({ business: r.business, distance_km: 1 + i, total_count: total }));
  };
}

/** first_free_slots: the first free time at the window's start (13:00 without a time), tomorrow without a window. */
function firstSlots(a) {
  const day = a.p_from ?? addDays(WED, 1);
  const hhmm = a.p_time_from ?? '13:00';
  return (a.p_businesses ?? []).map((id) => {
    const { services } = SEARCHABLE.find((x) => x.b.id === id);
    const s = services.find((x) => (a.p_services ?? []).includes(x.id)) ?? services[0];
    return { business_id: id, slot_start: `${day}T${hhmm}:00+03:00`, slots: [`${day}T${hhmm}:00+03:00`], service_id: s.id, service_name: s.name, price: s.price, duration_minutes: 30 };
  });
}

const listingRow = ({ b, services }) => ({ ...b, services, working_hours: F.hours().map(({ weekday, is_closed, open_time, close_time }) => ({ weekday, is_closed, open_time, close_time })) });
const hoursFor = (ids) => ids.flatMap((id) => F.hours().map((h) => ({ ...h, id: `${id}-${h.weekday}`, business_id: id })));

function makeState(extra = {}) {
  const state = {
    user: null,
    db: {
      categories: Object.values(C),
      businesses: [SOSA, EYLEM, LILA, MUSIC, SAMPLE].map(listingRow),
      working_hours: hoursFor(SEARCHABLE.map((x) => x.b.id)),
      notifications: [],
    },
    rpc: { first_free_slots: firstSlots },
    ...extra,
  };
  state.rpc.search_businesses = searchRpc(state);
  return state;
}

/** A visitor who chose Konak, İzmir (so the first-visit city question stays away). */
async function open(browser, state, { device = desktop, day = WED } = {}) {
  const context = await browser.newContext(device);
  await context.addInitScript((loc) => { try { localStorage.setItem('veyra.location', JSON.stringify(loc)); } catch { /* ignore */ } }, { label: 'Konak', city: 'İzmir', lat: 38.4189, lng: 27.1287, precise: true });
  await context.clock.setFixedTime(noon(day));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installMocks(page, state);
  return { context, page, errors };
}

async function waitFor(fn, what, timeout = 8000) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Waits until a chip is (or is not) pressed. */
const pressed = (loc, on = true) => loc.and(loc.page().locator(`[aria-pressed="${on}"]`)).waitFor({ timeout: 5000 });
/** Waits until the results line says exactly this. */
const lineIs = (page, text) => page.locator('main').getByText(text, { exact: true }).waitFor({ timeout: 5000 });
const card = (page, slug) => page.locator(`main a[href="/i/${slug}"]`);
const mainCalls = (state) => rpcCalls(state, 'search_businesses').filter((c) => c.args.p_limit === 24).map((c) => c.args);
const lastMain = (state) => mainCalls(state).at(-1);
const urlParams = (page) => new URL(page.url()).searchParams;
const categoryChips = (page) => page.locator('main').getByRole('group', { name: 'Kategoriler' }).getByRole('button').evaluateAll((bs) => bs.map((b) => b.textContent.trim()));
const when = (page) => page.locator('main').getByRole('group', { name: 'Ne zaman?' }).first();
const timeRow = (page) => page.locator('main').getByRole('group', { name: 'Saat' }).first();
const resultsLine = (page) => page.locator('main p', { hasText: /boş saat var|işletme$/ }).first();
async function closeCookieNote(page) {
  const ok = page.getByRole('button', { name: /^(Anladım|Got it)$/ });
  if (await ok.count()) await ok.first().click();
}

async function chips(browser) {
  // ---- 11a
  const state = makeState();
  let release;
  state.gate = new Promise((r) => { release = r; });
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/ara?q=${encodeURIComponent('Saç kesimi')}`);
  await card(page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  // While the matching categories are not known the row keeps its place: "Tümü" and placeholders,
  // never every category for a moment (and nothing under the row moves when they arrive).
  const waitRow = page.locator('main').getByRole('group', { name: 'Kategoriler' });
  await waitRow.waitFor();
  assert.deepEqual(await categoryChips(page), ['Tümü'], 'only "Tümü" while the matching categories are being worked out');
  assert.equal(await waitRow.locator('.skeleton').count(), 3, 'placeholders keep the row\'s place');
  const whenTop = async () => (await page.locator('main').getByRole('group', { name: /Ne zaman/ }).first().boundingBox())?.y;
  const whenBefore = await whenTop();
  release();
  state.gate = null;
  await page.locator('main').getByRole('group', { name: 'Kategoriler' }).getByRole('button', { name: 'Kuaför' }).waitFor();
  assert.deepEqual(await categoryChips(page), ['Tümü', 'Kuaför', 'Berber', 'Güzellik Merkezi'], 'only the categories of the matching businesses (primary and extra), in their order');
  if (whenBefore !== undefined) assert.equal(await whenTop(), whenBefore, 'the "Ne zaman?" row does not move when the chips arrive');
  const chipCall = rpcCalls(state, 'search_businesses').find((c) => c.args.p_limit === 50).args;
  assert.equal(chipCall.p_query, 'Saç kesimi');
  assert.equal(chipCall.p_city, 'İzmir');
  assert.equal(chipCall.p_sort, 'populer');
  assert.equal(chipCall.p_category, null, 'the chips search has no category');
  assert.equal(chipCall.p_max_price, null, 'and no price');
  assert.ok(!('p_free_from' in chipCall), 'and no time window');
  const sosa = flat(await card(page, 'sosa-barber-club').innerText());
  log('sosa card:', JSON.stringify(sosa));
  assert.match(sosa, /Saç Kesimi ₺550$/, 'the card prices the searched service');
  assert.ok(!sosa.includes('₺350'), 'not the business minimum');
  log('PASS 11a chips for "Saç kesimi": Tümü, Kuaför, Berber, Güzellik Merkezi (no Matematik / Müzik Dersi); card ₺550');

  // Choosing a category keeps the other relevant chips (the chips search has no category filter).
  const before = rpcCalls(state, 'search_businesses').filter((c) => c.args.p_limit === 50).length;
  await page.locator('main').getByRole('group', { name: 'Kategoriler' }).getByRole('button', { name: 'Berber' }).click();
  await page.waitForURL(/kategori=berber/);
  await waitFor(() => lastMain(state)?.p_category === 'berber', 'the category search');
  assert.deepEqual(await categoryChips(page), ['Tümü', 'Kuaför', 'Berber', 'Güzellik Merkezi']);
  await pressed(page.locator('main').getByRole('button', { name: 'Berber' }));
  assert.equal(rpcCalls(state, 'search_businesses').filter((c) => c.args.p_limit === 50).length, before, 'the chips are kept for this search text');

  // A business name: its own category only.
  await page.goto(`${BASE}/ara?q=Sosa`);
  await card(page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  await page.locator('main').getByRole('group', { name: 'Kategoriler' }).waitFor();
  assert.deepEqual(await categoryChips(page), ['Tümü', 'Berber']);

  // No search text: the categories with a bookable business in the city listing (no music school without
  // services, no sample tutor).
  await page.goto(`${BASE}/ara`);
  await card(page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  await page.locator('main').getByRole('group', { name: 'Kategoriler' }).waitFor();
  assert.deepEqual(await categoryChips(page), ['Tümü', 'Kuaför', 'Berber', 'Güzellik Merkezi', 'Nail Art']);
  // A category that has nothing (e.g. from a landing page) is still offered while it is selected.
  await page.goto(`${BASE}/ara?kategori=matematik`);
  await page.locator('main').getByRole('group', { name: 'Kategoriler' }).waitFor({ timeout: 20000 });
  await page.getByText('Sonuç bulunamadı').waitFor();
  assert.deepEqual(await categoryChips(page), ['Tümü', 'Kuaför', 'Berber', 'Güzellik Merkezi', 'Nail Art', 'Matematik']);
  await pressed(page.locator('main').getByRole('button', { name: 'Matematik' }));
  // A search text that matches nothing: the city's categories.
  await page.goto(`${BASE}/ara?q=${encodeURIComponent('Karabağlar Lazer')}`);
  await page.getByText('Sonuç bulunamadı').waitFor({ timeout: 20000 });
  await page.locator('main').getByRole('group', { name: 'Kategoriler' }).waitFor();
  assert.deepEqual(await categoryChips(page), ['Tümü', 'Kuaför', 'Berber', 'Güzellik Merkezi', 'Nail Art']);
  log('PASS 11a no text: categories with a bookable business; selected category kept; no match → city categories');
  assert.deepEqual(errors, []);
  await context.close();

  // The city listing cannot be read: every category of the open sectors, never an empty row.
  const broken = makeState();
  broken.db.businesses = { __status: 500, __body: { code: 'XX000', message: 'boom' } };
  const b = await open(browser, broken);
  await b.page.goto(`${BASE}/ara`);
  await card(b.page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  await b.page.locator('main').getByRole('group', { name: 'Kategoriler' }).waitFor();
  assert.deepEqual(await categoryChips(b.page), ['Tümü', 'Kuaför', 'Berber', 'Güzellik Merkezi', 'Nail Art', 'Matematik', 'Müzik Dersi']);
  assert.deepEqual(b.errors, []);
  log('PASS 11a listing error: categories of the open sectors');
  await b.context.close();
}

async function windowSearch(browser) {
  // ---- 11b
  const state = makeState();
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/ara?q=${encodeURIComponent('Saç kesimi')}`);
  await card(page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  await pressed(when(page).getByRole('button', { name: 'Her zaman' }));
  assert.equal(await timeRow(page).count(), 0, 'no time row before a day is chosen');
  assert.ok(!('p_free_from' in lastMain(state)), 'no window by default');

  await when(page).getByRole('button', { name: 'Bugün' }).click();
  await page.waitForURL(/gun=bugun/);
  let args = await waitFor(() => lastMain(state)?.p_free_from && lastMain(state), 'the window search');
  assert.equal(args.p_free_from, WED, 'today (İstanbul)');
  assert.equal(args.p_free_to, WED);
  assert.equal(args.p_available_today, false, 'the old "available today" flag is not sent');
  assert.ok(!('p_free_time_from' in args) && !('p_free_time_to' in args), 'all day');
  await page.getByText('2 işletmede bugün boş saat var').waitFor();
  await waitFor(() => rpcCalls(state, 'first_free_slots').some((c) => c.args.p_from === WED && c.args.p_days === 1), 'first free times in the same window');
  await timeRow(page).waitFor();
  log('PASS 11b Bugün → gun=bugun, p_free_from = p_free_to =', WED);

  await timeRow(page).getByRole('button', { name: 'Akşam' }).click();
  await page.waitForURL(/saat=aksam/);
  args = await waitFor(() => lastMain(state)?.p_free_time_from && lastMain(state), 'the evening search');
  assert.deepEqual([args.p_free_from, args.p_free_to, args.p_free_time_from, args.p_free_time_to], [WED, WED, '17:00', '22:00']);
  await lineIs(page, '2 işletmede bugün 17:00–22:00 boş saat var');
  await waitFor(() => rpcCalls(state, 'first_free_slots').some((c) => c.args.p_time_from === '17:00' && c.args.p_time_to === '22:00'), 'first free times in the evening');
  await card(page, 'sosa-barber-club').getByText('İlk müsait: Bugün 17:00').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Filtreler (2 etkin)' }).count(), 1, 'day and time count in the filter badge');

  await when(page).getByRole('button', { name: 'Hafta sonu' }).click();
  await page.waitForURL(/gun=haftasonu/);
  args = await waitFor(() => lastMain(state)?.p_free_from === '2026-12-19' && lastMain(state), 'the weekend search');
  assert.deepEqual([args.p_free_from, args.p_free_to, args.p_free_time_from], ['2026-12-19', '2026-12-20', '17:00'], 'Wednesday: the coming Saturday and Sunday, the evening kept');
  await lineIs(page, '2 işletmede hafta sonu 17:00–22:00 boş saat var');

  // Custom range: starts from the part of the day chosen so far.
  await timeRow(page).getByRole('button', { name: 'Saat aralığı…' }).click();
  await page.waitForURL(/saat=17%3A00-22%3A00/);
  const from = page.locator('main').getByRole('combobox', { name: 'Başlangıç' });
  const to = page.locator('main').getByRole('combobox', { name: 'Bitiş' });
  await from.selectOption('18:00');
  await page.waitForURL(/saat=18%3A00-22%3A00/);
  await to.selectOption('20:00');
  await page.waitForURL(/saat=18%3A00-20%3A00/);
  args = await waitFor(() => lastMain(state)?.p_free_time_to === '20:00' && lastMain(state), 'the custom range search');
  assert.deepEqual([args.p_free_time_from, args.p_free_time_to], ['18:00', '20:00']);
  const ends = await to.locator('option').evaluateAll((os) => os.map((o) => o.value));
  assert.ok(ends.length > 0 && ends.every((v) => v > '18:00'), 'every end comes after the start');
  await from.selectOption('21:00');
  await page.waitForURL(/saat=21%3A00-22%3A00/);
  log('PASS 11b Akşam 17:00–22:00, Hafta sonu 19–20 Dec, custom 18:00–20:00, a later start moves the end');

  // A picked date (today and today+60 are the limits).
  const date = when(page).getByLabel('Tarih seç');
  assert.equal(await date.getAttribute('min'), WED);
  assert.equal(await date.getAttribute('max'), addDays(WED, 60));
  await date.fill('2026-12-24');
  await page.waitForURL(/gun=2026-12-24/);
  args = await waitFor(() => lastMain(state)?.p_free_from === '2026-12-24' && lastMain(state), 'the picked day search');
  assert.deepEqual([args.p_free_from, args.p_free_to], ['2026-12-24', '2026-12-24']);
  const dayChip = flat(await when(page).locator('label').innerText());
  assert.match(dayChip, /^Per 24 Ara$/, 'the chip shows the picked day');
  await lineIs(page, '2 işletmede Per 24 Ara 21:00–22:00 boş saat var');
  // Picking tomorrow is "Yarın".
  await date.fill('2026-12-17');
  await page.waitForURL(/gun=yarin/);
  await pressed(when(page).getByRole('button', { name: 'Yarın' }));

  // No business free then: the window empty state; "Zamanı temizle" takes the day and time away.
  state.noFree = true;
  await when(page).getByRole('button', { name: 'Bugün' }).click();
  await page.getByText('Bu zaman aralığında boş saati olan işletme bulunamadı').waitFor();
  await page.getByText('Başka bir gün veya saat deneyin.').waitFor();
  await lineIs(page, '0 işletme');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/s11_window_empty.png`, fullPage: false });
  await page.getByRole('button', { name: 'Zamanı temizle' }).click();
  await card(page, 'sosa-barber-club').waitFor();
  assert.ok(!urlParams(page).has('gun') && !urlParams(page).has('saat'), 'day and time cleared');
  assert.equal(urlParams(page).get('q'), 'Saç kesimi', 'the search text stays');
  assert.ok(!('p_free_from' in lastMain(state)));
  assert.equal(await timeRow(page).count(), 0);
  log('PASS 11b picked date "Per 24 Ara", tomorrow → yarin, window empty state + "Zamanı temizle"');

  // "Her zaman" takes the window away.
  state.noFree = false;
  await when(page).getByRole('button', { name: 'Yarın' }).click();
  await page.waitForURL(/gun=yarin/);
  await when(page).getByRole('button', { name: 'Her zaman' }).click();
  await waitFor(() => !urlParams(page).has('gun'), 'gun removed');
  await lineIs(page, '2 işletme');
  assert.deepEqual(errors, []);
  await context.close();

  // Old links: ?bugun=1 is today's window, and the address says gun=bugun.
  const legacy = makeState();
  const l = await open(browser, legacy);
  await l.page.goto(`${BASE}/ara?bugun=1`);
  await card(l.page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  await waitFor(() => urlParams(l.page).get('gun') === 'bugun' && !urlParams(l.page).has('bugun'), 'bugun=1 rewritten');
  assert.ok(mainCalls(legacy).length > 0 && mainCalls(legacy).every((a) => a.p_free_from === WED && a.p_free_to === WED), 'every search had the window (no search without it first)');
  await pressed(when(l.page).getByRole('button', { name: 'Bugün' }));
  // Values that are not valid are dropped: a past day, and a time without a day.
  await l.page.goto(`${BASE}/ara?gun=2020-01-01&saat=aksam&q=Sosa`);
  await card(l.page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  await waitFor(() => !urlParams(l.page).has('gun') && !urlParams(l.page).has('saat'), 'invalid values removed');
  assert.ok(!('p_free_from' in lastMain(legacy)));
  await l.page.goto(`${BASE}/ara?gun=yarin&saat=20:00-18:00`);
  await card(l.page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  await waitFor(() => urlParams(l.page).get('gun') === 'yarin' && !urlParams(l.page).has('saat'), 'an end before the start is removed');
  assert.deepEqual(l.errors, []);
  log('PASS 11b ?bugun=1 → gun=bugun with the window from the first search; invalid values dropped');
  await l.context.close();

  // The weekend on a Saturday (today and Sunday) and on a Sunday (today only).
  for (const [day, expected] of [['2026-12-19', ['2026-12-19', '2026-12-20']], ['2026-12-20', ['2026-12-20', '2026-12-20']]]) {
    const st = makeState();
    const w = await open(browser, st, { day });
    await w.page.goto(`${BASE}/ara?gun=haftasonu`);
    await card(w.page, 'lila-nail-studio').waitFor({ timeout: 20000 });
    const a = lastMain(st);
    assert.deepEqual([a.p_free_from, a.p_free_to], expected, `weekend on ${day}`);
    await w.context.close();
  }
  log('PASS 11b weekend: Wed → 19–20, Sat → 19–20, Sun → 20');
}

async function price(browser) {
  // ---- 11c
  const state = makeState();
  const { context, page, errors } = await open(browser, state);
  await page.addInitScript(() => {
    window.__plainEmpty = false;
    document.addEventListener('DOMContentLoaded', () => {
      new MutationObserver(() => {
        if (document.body.innerText.includes('Sonuç bulunamadı')) window.__plainEmpty = true;
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
  });
  await page.goto(`${BASE}/ara?q=${encodeURIComponent('Saç kesimi')}&fiyat=500`);
  await page.getByText('En uygun fiyat: ₺550.').waitFor({ timeout: 20000 });
  await page.getByText('₺500 ve altında “Saç kesimi” bulunamadı').waitFor();
  assert.equal(await page.evaluate(() => window.__plainEmpty), false, 'the usual "Sonuç bulunamadı" was never shown on the way');
  const main = mainCalls(state).at(-1);
  assert.equal(main.p_max_price, 500);
  const lookup = rpcCalls(state, 'search_businesses').find((c) => c.args.p_limit === 1).args;
  assert.deepEqual([lookup.p_query, lookup.p_max_price, lookup.p_sort, lookup.p_city], ['Saç kesimi', null, 'fiyat', 'İzmir'], 'the same search without the price, cheapest first');
  await closeCookieNote(page);
  await page.screenshot({ path: `${OUT}/s11_price_empty.png`, fullPage: false });
  await page.getByRole('button', { name: 'Fiyat filtresini kaldır' }).click();
  await card(page, 'sosa-barber-club').waitFor();
  assert.ok(!urlParams(page).has('fiyat'), 'fiyat removed from the address');
  assert.equal(urlParams(page).get('q'), 'Saç kesimi');
  log('PASS 11c "₺500 ve altında “Saç kesimi” bulunamadı. En uygun fiyat: ₺550." + "Fiyat filtresini kaldır"');

  // Nothing at any price: the usual empty state.
  await page.goto(`${BASE}/ara?q=Lazer&fiyat=500`);
  await page.getByText('Sonuç bulunamadı').waitFor({ timeout: 20000 });
  assert.ok(rpcCalls(state, 'search_businesses').some((c) => c.args.p_limit === 1 && c.args.p_query === 'Lazer'), 'looked for the lowest price first');
  assert.equal(await page.getByText(/En uygun fiyat:/).count(), 0, 'no lowest price to suggest');
  assert.deepEqual(errors, []);
  log('PASS 11c nothing at any price → "Sonuç bulunamadı"');
  await context.close();
}

async function filterSheet(browser) {
  // ---- 11d
  const state = makeState();
  const { context, page, errors } = await open(browser, state);
  await page.goto(`${BASE}/ara?q=${encodeURIComponent('Saç kesimi')}`);
  await card(page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  await closeCookieNote(page);
  await page.getByRole('button', { name: 'Filtreler' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByText('Aradığınız hizmetin fiyatı').waitFor();
  await sheet.getByText('Adında “Saç kesimi” geçen hizmetin fiyatı. Böyle bir hizmeti olmayan işletmelerde en düşük hizmet fiyatı kullanılır.').waitFor();
  assert.equal(await sheet.getByText('Bugün müsait').count(), 0, 'the old "Bugün müsait" switch is gone');
  const sheetWhen = sheet.getByRole('group', { name: 'Ne zaman?' });
  await sheetWhen.getByRole('button', { name: 'Hafta sonu' }).click();
  await page.waitForURL(/gun=haftasonu/);
  await sheet.getByRole('group', { name: 'Saat' }).getByRole('button', { name: 'Sabah' }).click();
  await page.waitForURL(/saat=sabah/);
  await pressed(sheet.getByRole('group', { name: 'Saat' }).getByRole('button', { name: 'Sabah' }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/s11_filters_desktop.png`, fullPage: false });
  await sheet.getByRole('button', { name: 'Temizle' }).click();
  await waitFor(() => !urlParams(page).has('gun') && !urlParams(page).has('saat'), '"Temizle" clears day and time');
  await page.keyboard.press('Escape');
  // Without a search text: the starting price, no hint.
  await page.goto(`${BASE}/ara`);
  await card(page, 'lila-nail-studio').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Filtreler' }).click();
  await page.getByRole('dialog').getByText('En düşük hizmet fiyatı').waitFor();
  assert.equal(await page.getByRole('dialog').getByText(/Adında/).count(), 0);
  assert.deepEqual(errors, []);
  log('PASS 11d filter sheet: searched-service price label + hint, "Ne zaman?" inside, "Temizle" clears it');
  await context.close();
}

async function english(browser) {
  // ---- 11e
  const state = makeState();
  const { context, page, errors } = await open(browser, state, { device: { ...desktop, locale: 'en-US' } });
  await page.goto(`${BASE}/ara?q=${encodeURIComponent('Saç kesimi')}&gun=bugun&saat=aksam`);
  await card(page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  const w = page.locator('main').getByRole('group', { name: 'When?' }).first();
  await pressed(w.getByRole('button', { name: 'Today' }));
  await pressed(page.locator('main').getByRole('group', { name: 'Time of day' }).first().getByRole('button', { name: 'Evening' }));
  await page.getByText('2 businesses with free time today 17:00–22:00').waitFor();
  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByRole('dialog').getByText('Price of the service you searched for').waitFor();
  await page.getByRole('dialog').getByText('The price of the service whose name contains “Saç kesimi”. For businesses without one, their lowest service price is used.').waitFor();
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/ara?q=${encodeURIComponent('Saç kesimi')}&fiyat=500`);
  await page.getByText('No “Saç kesimi” at ₺500 or less').waitFor({ timeout: 20000 });
  await page.getByText('Lowest price: ₺550.').waitFor();
  await page.getByRole('button', { name: 'Remove price filter' }).waitFor();
  // An English category word still leads to the category, also from an old "available today" link.
  await page.goto(`${BASE}/ara?q=barber&bugun=1`);
  await waitFor(() => urlParams(page).get('kategori') === 'berber' && !urlParams(page).has('q') && urlParams(page).get('gun') === 'bugun' && !urlParams(page).has('bugun'), 'barber → kategori=berber with gun=bugun');
  await card(page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  state.noFree = true;
  await page.goto(`${BASE}/ara?gun=yarin`);
  await page.getByText('No business has free time in this window').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Clear time' }).waitFor();
  assert.deepEqual(errors, []);
  log('PASS 11e English: When? / Today / Evening, results line, price label + hint, barber → Berber with the old link, price and window empty states');
  await context.close();
}

async function screens(browser) {
  // ---- 11f
  const state = makeState();
  const phone = await open(browser, state, { device: iphone });
  await phone.page.goto(`${BASE}/ara?q=${encodeURIComponent('Saç kesimi')}&gun=bugun&saat=17:00-20:00`);
  await card(phone.page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  await phone.page.locator('main').getByRole('group', { name: 'Kategoriler' }).waitFor();
  await closeCookieNote(phone.page);
  await phone.page.waitForTimeout(400);
  await phone.page.screenshot({ path: `${OUT}/s11_search_iphone.png`, fullPage: false });
  const width = await phone.page.evaluate(() => document.documentElement.scrollWidth);
  const screen = phone.page.viewportSize();
  assert.ok(width <= 390, `nothing makes the page wider than the phone (${width}px)`);
  for (const [name, el] of [['categories', phone.page.locator('main').getByRole('group', { name: 'Kategoriler' })], ['day', when(phone.page)], ['time', timeRow(phone.page)], ['from', phone.page.getByRole('combobox', { name: 'Başlangıç' })], ['to', phone.page.getByRole('combobox', { name: 'Bitiş' })]]) {
    const box = await el.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= screen.height, `${name} row is on screen (${JSON.stringify(box)})`);
  }
  const line = await resultsLine(phone.page).boundingBox();
  log('iPhone: results line at y =', Math.round(line.y), 'text:', JSON.stringify(flat(await resultsLine(phone.page).innerText())));
  assert.ok(line.y + line.height < screen.height, 'the results line is on the first screen');
  await card(phone.page, 'sosa-barber-club').scrollIntoViewIfNeeded();
  await phone.page.screenshot({ path: `${OUT}/s11_search_iphone_cards.png`, fullPage: false });
  // Without a time: the category and day rows only; the filter sheet on the phone.
  await phone.page.goto(`${BASE}/ara?q=${encodeURIComponent('Saç kesimi')}`);
  await card(phone.page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  await phone.page.locator('main').getByRole('group', { name: 'Kategoriler' }).waitFor();
  await phone.page.waitForTimeout(400);
  await phone.page.screenshot({ path: `${OUT}/s11_search_iphone_plain.png`, fullPage: false });
  await phone.page.getByRole('button', { name: 'Filtreler' }).click();
  await phone.page.getByRole('dialog').getByRole('group', { name: 'Ne zaman?' }).getByRole('button', { name: 'Bugün' }).click();
  await pressed(phone.page.getByRole('dialog').getByRole('group', { name: 'Ne zaman?' }).getByRole('button', { name: 'Bugün' }));
  await phone.page.waitForTimeout(400);
  await phone.page.screenshot({ path: `${OUT}/s11_filters_iphone.png`, fullPage: false });
  assert.deepEqual(phone.errors, []);
  await phone.context.close();

  const wide = await open(browser, makeState());
  await wide.page.goto(`${BASE}/ara?q=${encodeURIComponent('Saç kesimi')}&gun=bugun&saat=17:00-20:00`);
  await card(wide.page, 'sosa-barber-club').waitFor({ timeout: 20000 });
  await wide.page.locator('main').getByRole('group', { name: 'Kategoriler' }).waitFor();
  await closeCookieNote(wide.page);
  await wide.page.waitForTimeout(400);
  await wide.page.screenshot({ path: `${OUT}/s11_search_desktop.png`, fullPage: false });
  assert.deepEqual(wide.errors, []);
  await wide.context.close();
  log('PASS 11f iPhone 13 and desktop screenshots');
}

(async () => {
  require('node:fs').mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await chips(browser);
    await windowSearch(browser);
    await price(browser);
    await filterSheet(browser);
    await english(browser);
    await screens(browser);
    log('ALL PASS');
  } catch (e) {
    console.error('[s11] FAIL', e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
