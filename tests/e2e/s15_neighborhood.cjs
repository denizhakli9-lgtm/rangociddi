// Scenario 15: "Mahallende neler var?" on the home page (src/components/home/NeighborhoodSection.tsx).
// 15a a chosen district (Konak): the businesses within 2 km, nearest first, with distance, walking minutes,
//     today's free time ("Bugün 18:30 boş"), "Şu an açık", the "Yeni" label for a business that joined
//     this month; one further than 2 km is left out; the summary line counts them
// 15b the filters: "Bugün boş saat" keeps the two with a free time today and "Tümünü gör" carries
//     ?gun=bugun; "Yeni" keeps the new one; "Hepsi" brings all back; a row opens the business page
// 15c fewer than three businesses within 2 km: the circle widens to 5 km and says so
// 15d only a city chosen (no area): the card asks for the location; "Konumumu kullan" reads the device
//     position, saves its nearest district (Alsancak) and the list appears; the position is never stored exactly
// 15e phone: the page is exactly as wide as the screen with free-time chips on the cards (an sr-only
//     label used to escape the card row and make the page three screens wide, pushing the app's tab bar
//     off-screen); the section's rows fit
// 15f Instagram (@rangorandevu, src/lib/contact.ts): a row in the profile menu; the card at the end of the
//     home page only in the app, never on the website
// The browser clock is fixed at 12:00 İstanbul today.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks, signIn } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s15]', ...a);
const flat = (s) => s.replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
const desktop = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };

const dayKey = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + offset * 86400000));
const TODAY = dayKey(0);
const TOMORROW = dayKey(1);
const at = (key, hhmm) => `${key}T${hhmm}:00+03:00`;
const NOON = new Date(at(TODAY, '12:00'));
const daysAgo = (n) => new Date(NOON.getTime() - n * 86400000).toISOString();

const BARBER = { name: 'Berber', slug: 'berber', icon: 'scissors', sector: 'guzellik' };
const NAILS = { name: 'Nail Art', slug: 'nailart', icon: 'sparkles', sector: 'guzellik' };
const SKIN = { name: 'Cilt Bakımı', slug: 'cilt-bakimi', icon: 'sparkles', sector: 'guzellik' };
const id = (n) => `b1500000-0000-4000-8000-00000000000${n}`;
const biz = (n, name, slug, district, categories, extra = {}) =>
  F.business({ id: id(n), name, slug, district, city: 'İzmir', min_price: 300, categories, review_count: 10, rating_avg: 4.8, created_at: daysAgo(400), ...extra });

const NEAR = [
  { b: biz(1, 'Sosa Barber Club', 'sosa-barber-club', 'Konak', BARBER), km: 0.35, today: '18:30' },
  { b: biz(2, 'Defne Cilt Bakım', 'defne-cilt-bakim', 'Konak', SKIN), km: 0.8, tomorrow: true },
  { b: biz(3, 'Lila Nail Studio', 'lila-nail-studio', 'Alsancak', NAILS, { created_at: daysAgo(9) }), km: 1.4, today: '15:00' },
  { b: biz(4, 'Uzak Güzellik', 'uzak-guzellik', 'Bornova', SKIN), km: 3.2, today: '16:00' },
];

const hoursFor = (ids) => ids.flatMap((bid) => F.hours().map((h) => ({ ...h, id: `${bid}-${h.weekday}`, business_id: bid })));
function slotRow(x) {
  const base = { business_id: x.b.id, service_id: `svc-${x.b.slug}`, service_name: 'Hizmet', price: 300, duration_minutes: 45 };
  if (x.today) return { ...base, slot_start: at(TODAY, x.today), slots: [x.today, '19:30', '20:00'].map((t) => at(TODAY, t)), today_open: true };
  if (x.tomorrow) return { ...base, slot_start: at(TOMORROW, '10:00'), slots: [at(TOMORROW, '10:00')], today_open: true };
  return { ...base, slot_start: null, slots: null };
}

function homeState(list = NEAR, user = null) {
  return {
    user,
    db: { businesses: [], categories: [], notifications: [], working_hours: hoursFor(list.map((x) => x.b.id)), profiles: user ? [F.profile(user.id, 'customer', { full_name: 'Ayşe Müşteri' })] : [], platform_settings: [F.platformSettings()] },
    rpc: {
      search_businesses: () => list.map(({ b, km }) => ({ business: b, distance_km: km, total_count: list.length })),
      first_free_slots: (a) => list.filter((x) => (a.p_businesses ?? []).includes(x.b.id)).map(slotRow),
    },
  };
}

const KONAK = { label: 'Konak', city: 'İzmir', lat: 38.4189, lng: 27.1287, precise: true };
const IZMIR = { label: 'İzmir', city: 'İzmir', lat: 38.4189, lng: 27.1287, precise: false };

async function open(browser, state, { device = desktop, place = KONAK, user = null } = {}) {
  const context = await browser.newContext(device);
  await context.addInitScript((loc) => { try { localStorage.setItem('veyra.location', JSON.stringify(loc)); localStorage.setItem('veyra.onboarded', '1'); } catch { /* ignore */ } }, place);
  await context.clock.setFixedTime(NOON);
  if (user) await signIn(context, user);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installMocks(page, state);
  return { context, page, errors };
}

const hood = (page) => page.locator('section[aria-labelledby="hood-title"]');
const rows = (page) => hood(page).locator('li');
// innerText follows text-transform: the "Yeni" label reads "YENİ".
const rowNames = async (page) => (await rows(page).allInnerTexts()).map((t) => flat(t).replace(/^YENİ /, '').split(' ').slice(0, 2).join(' '));

async function chosenDistrict(browser) {
  const { context, page, errors } = await open(browser, homeState());
  await page.goto(`${BASE}/`);
  await hood(page).waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  const section = flat(await hood(page).innerText());
  log('section:', JSON.stringify(section.slice(0, 160)));
  assert.match(section, /^Konak · yürüme mesafesi Mahallende neler var\?/, 'the area and walking distance above the title');
  assert.match(section, /Konak çevresinde 3 işletme, bugün 2 tanesinde boş saat var\./, 'the summary counts the three within 2 km');
  assert.deepEqual(await rowNames(page), ['Sosa Barber', 'Defne Cilt', 'Lila Nail'], 'nearest first, the one 3.2 km away left out');
  const first = flat(await rows(page).nth(0).innerText());
  assert.match(first, /Sosa Barber Club Berber · Konak Bugün 18:30 boş 350 m Yürüyerek 4 dk/, `first row: ${first}`);
  const second = flat(await rows(page).nth(1).innerText());
  assert.match(second, /Şu an açık 800 m Yürüyerek 10 dk/, `a business full today but open says so: ${second}`);
  const third = flat(await rows(page).nth(2).innerText());
  assert.match(third, /^YENİ Lila Nail Studio/, 'the business that joined this month carries "Yeni"');
  assert.match(third, /Bugün 15:00 boş 1\.4 km/, `third row: ${third}`);
  assert.equal(await hood(page).getByRole('link', { name: /Tümünü gör/ }).getAttribute('href'), '/ara?sirala=mesafe', 'see all: nearest first');
  log('PASS 15a chosen district: three rows within 2 km, distances, walking minutes, today, open, new');

  // ---- 15b
  const chip = (name) => hood(page).getByRole('button', { name });
  assert.deepEqual(flat((await hood(page).getByRole('group').innerText())).split(' '), ['Hepsi', '3', 'Bugün', 'boş', 'saat', '2', 'Şu', 'an', 'açık', '3', 'Yeni', '1'], 'chips with counts');
  await chip(/^Bugün boş saat/).click();
  assert.equal(await chip(/^Bugün boş saat/).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await rowNames(page), ['Sosa Barber', 'Lila Nail'], 'free today only');
  assert.equal(await hood(page).getByRole('link', { name: /Tümünü gör/ }).getAttribute('href'), '/ara?sirala=mesafe&gun=bugun', 'see all keeps the filter');
  await chip(/^Yeni/).click();
  assert.deepEqual(await rowNames(page), ['Lila Nail'], 'new only');
  await chip(/^Hepsi/).click();
  assert.equal((await rows(page).count()), 3, 'all again');
  await page.screenshot({ path: `${OUT}/s15_desktop.png`, fullPage: false });
  await rows(page).nth(0).getByRole('link').click();
  await page.waitForURL(/\/i\/sosa-barber-club$/, { timeout: 10000 });
  assert.deepEqual(errors, [], `no page errors: ${errors.join(' | ')}`);
  log('PASS 15b filters, see-all keeps "today", a row opens the business');
  await context.close();
}

async function widened(browser) {
  const list = [NEAR[0], { ...NEAR[1], km: 2.6 }, { ...NEAR[2], km: 4.1 }, { ...NEAR[3], km: 7.5 }];
  const { context, page } = await open(browser, homeState(list));
  await page.goto(`${BASE}/`);
  await hood(page).waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  const section = flat(await hood(page).innerText());
  assert.match(section, /^Konak · 5 km içinde/, `the wider circle is named: ${section.slice(0, 60)}`);
  assert.deepEqual(await rowNames(page), ['Sosa Barber', 'Defne Cilt', 'Lila Nail'], 'within 5 km, the 7.5 km one left out');
  const far = flat(await rows(page).nth(2).innerText());
  assert.ok(!/dk$/.test(far), `no walking minutes past 2 km: ${far}`);
  log('PASS 15c fewer than three within 2 km: widened to 5 km');
  await context.close();
}

async function askLocation(browser) {
  const { context, page, errors } = await open(browser, homeState(), { place: IZMIR });
  await context.grantPermissions(['geolocation'], { origin: BASE });
  // A few streets from Alsancak's centre (src/lib/cities.ts).
  await context.setGeolocation({ latitude: 38.4392, longitude: 27.1451 });
  await page.goto(`${BASE}/`);
  const ask = page.locator('section[aria-labelledby="hood-ask"]');
  await ask.waitFor({ timeout: 20000 });
  const text = flat(await ask.innerText());
  assert.match(text, /Mahallende neler var\? Konumunu paylaş;/, 'the card asks for the location');
  assert.equal(await ask.getByRole('link', { name: 'Semtimi seçeyim' }).getAttribute('href'), '/konum');
  assert.equal(await hood(page).count(), 0, 'no list without an area');
  await ask.getByRole('button', { name: 'Konumumu kullan' }).click();
  await hood(page).waitFor({ timeout: 15000 });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('veyra.location')));
  assert.equal(saved.label, 'Alsancak (Konumum)', 'the nearest district is saved');
  assert.deepEqual([saved.lat, saved.lng], [38.4375, 27.1435], "the district's centre is kept, not the device position");
  assert.match(flat(await hood(page).innerText()), /^Alsancak · yürüme mesafesi/, 'the list is about the new area');
  assert.deepEqual(errors, [], `no page errors: ${errors.join(' | ')}`);
  log('PASS 15d only a city: the card asks; "Konumumu kullan" saves the nearest district and the list appears');
  await context.close();
}

async function phone(browser) {
  const { context, page } = await open(browser, homeState(), { device: iphone });
  await page.goto(`${BASE}/kesfet`);
  await hood(page).waitFor({ timeout: 20000 });
  await page.locator('main a.tile').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1000);
  const m = await page.evaluate(() => ({
    iw: window.innerWidth,
    sw: document.documentElement.scrollWidth,
    rows: [...document.querySelectorAll('section[aria-labelledby="hood-title"] li')].map((li) => Math.round(li.getBoundingClientRect().right)),
  }));
  assert.equal(m.iw, 390, `the page is as wide as the screen (was ~1150 with the escaping label): ${m.iw}`);
  assert.equal(m.sw, 390, 'nothing scrolls sideways');
  assert.ok(m.rows.every((r) => r <= 390 - 16), `rows fit inside the page padding: ${m.rows}`);
  // Whatever a page puts beyond the screen edge, the layout clips it: the tab bar keeps the screen's width.
  const stray = await page.evaluate(async () => {
    const el = document.createElement('span');
    el.style.cssText = 'position:absolute;left:1400px;width:60px;height:10px';
    document.querySelector('main').append(el);
    await new Promise((r) => setTimeout(r, 300));
    const tabs = [...document.querySelectorAll('[data-tabbar] a')].map((a) => Math.round(a.getBoundingClientRect().right));
    const out = { iw: window.innerWidth, sw: document.documentElement.scrollWidth, tabs };
    el.remove();
    return out;
  });
  assert.ok(stray.iw === 390 && stray.sw === 390 && stray.tabs.length === 5 && stray.tabs.every((r) => r <= 390), `a stray element does not push the tab bar off screen (${JSON.stringify(stray)})`);
  await hood(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/s15_iphone.png` });
  log('PASS 15e phone: page exactly screen-wide, rows fit');

  // ---- 15f
  const IG = 'https://www.instagram.com/rangorandevu/';
  assert.equal(await page.locator('a[href*="instagram.com"]').count(), 0, 'no Instagram card on the website home page');
  await context.close();
  const user = { id: F.IDS.customer, email: 'customer@example.com' };
  const signedIn = await open(browser, homeState(NEAR, user), { device: iphone, user });
  await signedIn.page.goto(`${BASE}/profil`);
  await signedIn.page.getByText('WhatsApp destek hattı').waitFor({ timeout: 20000 });
  const row = signedIn.page.locator(`a[href="${IG}"]`);
  assert.equal(await row.count(), 1, 'one Instagram row in the profile menu');
  assert.equal(flat(await row.innerText()), 'Instagram’da takip edin @rangorandevu');
  assert.equal(await row.getAttribute('target'), '_blank', 'opens outside the site');
  await signedIn.context.close();
  // The app (Capacitor's Android bridge): the card at the end of Keşfet.
  const app = await open(browser, homeState(), { device: iphone });
  await app.context.addInitScript(() => { window.androidBridge = { postMessage() {} }; });
  await app.page.goto(`${BASE}/kesfet`);
  await hood(app.page).waitFor({ timeout: 20000 });
  const card = app.page.locator(`main a[href="${IG}"]`);
  await card.waitFor({ timeout: 10000 });
  assert.equal(flat(await card.innerText()), 'Rango Instagram’da Kampanyalar, yeni işletmeler ve mahallenden ipuçları. @rangorandevu Takip et');
  await card.scrollIntoViewIfNeeded();
  await app.page.screenshot({ path: `${OUT}/s15_app_instagram.png` });
  log('PASS 15f Instagram: profile row everywhere, home card only in the app');
  await app.context.close();
}

(async () => {
  const browser = await chromium.launch();
  let failed = false;
  for (const step of [chosenDistrict, widened, askLocation, phone]) {
    try {
      await step(browser);
    } catch (e) {
      failed = true;
      console.log('[s15] FAIL', step.name, e.message);
    }
  }
  await browser.close();
  console.log(failed ? '[s15] FAILED' : '[s15] ALL PASS');
  process.exit(failed ? 1 : 0);
})();
