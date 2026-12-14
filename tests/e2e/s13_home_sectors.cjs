// Scenario 13: the home page's sectors take little room while most of them are not open yet.
// 13a desktop 1280: only Güzellik ve Bakım has a bookable business (a pet shop without services and a
//     sample clinic do not count): slim cards for Güzellik and Eğitim (open by status) that lead to their
//     pages, then ONE line "Yakında: Sağlık · Spor ve Hareket · Evcil Hayvan" (coloured dots, no links);
//     no "Yakında" badge inside the cards; the section is under 230px tall (it was 331px)
// 13b iPhone 13 (390px): the two cards side by side, short names on the line ("Sağlık Spor Evcil hayvan"),
//     nothing wider than the screen
// 13c the pet shop lists a service: Evcil Hayvan becomes a card with a link and leaves the line;
//     three cards in one row on desktop
// 13d English: "Coming soon: Health Sports & Movement"
// 13e a city without its own pages (Ankara) with a beauty business only: one card, the other four on the line
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s13]', ...a);
const flat = (s) => s.replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
const desktop = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 2, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };
const KONAK = { label: 'Konak', city: 'İzmir', lat: 38.4189, lng: 27.1287, precise: true };
const ANKARA = { label: 'Ankara', city: 'Ankara', lat: 39.9334, lng: 32.8597, precise: false };

const cat = (id, slug, name, sort, sector, icon = 'sparkles') => ({ id, slug, name, description: '', icon, image_url: null, sort_order: sort, is_active: true, sector, created_at: '2026-01-01T00:00:00Z' });
const CATEGORIES = [
  cat('c-kuafor', 'kuafor', 'Kuaför', 0, 'guzellik', 'scissors'),
  cat('c-diyet', 'diyetisyen', 'Diyetisyen', 10, 'saglik', 'heart'),
  cat('c-mat', 'matematik', 'Matematik', 21, 'egitim', 'calculator'),
  cat('c-pet', 'pet-kuafor', 'Pet Kuaför', 30, 'evcil', 'dog'),
];
const ref = (c) => ({ name: c.name, slug: c.slug, icon: c.icon, sector: c.sector });
const [KUAFOR, DIYET, , PET] = CATEGORIES;

const ID = {
  salon: 'b1300000-0000-4000-8000-000000000001',
  pet: 'b1300000-0000-4000-8000-000000000002',
  clinic: 'b1300000-0000-4000-8000-000000000003',
};
const svc = (name, price) => ({ name, description: '', price, duration_minutes: 45, is_active: true, sort_order: 0 });
const hours = () => F.hours().map(({ weekday, is_closed, open_time, close_time }) => ({ weekday, is_closed, open_time, close_time }));

/** The city listing behind the sector statuses (businesses table, LISTING_SELECT). */
function listing({ petService = false, city = 'İzmir' } = {}) {
  const row = (id, name, slug, category, services, extra = {}) =>
    F.business({ id, name, slug, city, district: 'Konak', category_id: category.id, categories: ref(category), min_price: services[0]?.price ?? 0, services, working_hours: hours(), ...extra });
  return [
    row(ID.salon, 'Sosa Barber Club', 'sosa-barber-club', KUAFOR, [svc('Saç Kesimi', 550)]),
    // Approved with an owner but no services yet: not bookable, so Evcil Hayvan stays "Yakında".
    row(ID.pet, 'Pati Pet Kuaför', 'pati-pet-kuafor', PET, petService ? [svc('Köpek Tıraşı', 700)] : []),
    // A seeded sample (no owner) never opens a sector.
    row(ID.clinic, 'Örnek Diyet Kliniği', 'ornek-diyet', DIYET, [svc('İlk Görüşme', 900)], { owner_id: null }),
  ];
}

function state(opts = {}) {
  const businesses = listing(opts);
  const bookable = businesses.filter((b) => b.owner_id && b.services.length);
  return {
    user: null,
    db: { businesses, categories: CATEGORIES, notifications: [], working_hours: [] },
    rpc: {
      search_businesses: () => bookable.map((b) => ({ business: b, distance_km: 1.4, total_count: bookable.length })),
      first_free_slots: (a) =>
        (a.p_businesses ?? []).map((id) => ({ business_id: id, slot_start: null, slots: null, service_id: null, service_name: null, price: null, duration_minutes: null })),
    },
  };
}

async function open(browser, device, st, place = KONAK) {
  const context = await browser.newContext(device);
  await context.addInitScript((loc) => { try { localStorage.setItem('veyra.location', JSON.stringify(loc)); } catch { /* ignore */ } }, place);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await installMocks(page, st);
  return { context, page, errors };
}

async function closeCookieNote(page) {
  const ok = page.getByRole('button', { name: /^(Anladım|Got it)$/ });
  if (await ok.count()) await ok.first().click();
}

/** Opens the home page and waits until the sector cards show `links` (the listing has arrived). */
async function sectors(page, links) {
  await page.goto(`${BASE}/`);
  const section = page.locator('main #sektorler');
  await section.waitFor({ timeout: 20000 });
  await page.waitForFunction((want) => JSON.stringify([...document.querySelectorAll('main #sektorler ul a')].map((a) => a.getAttribute('href'))) === want, JSON.stringify(links), { timeout: 10000 });
  await closeCookieNote(page);
  await page.waitForTimeout(300);
  return section;
}

/** The "Yakında:" line: its visible text, its sectors, its dot colours and whether it has links. */
async function soonLine(section, label = 'Yakında:') {
  const line = section.locator('p', { hasText: label });
  assert.equal(await line.count(), 1, `one "${label}" line`);
  return line.evaluate((p) => ({
    text: p.innerText,
    sectors: [...p.querySelectorAll('[data-sector]')].map((s) => s.getAttribute('data-sector')),
    dots: [...p.querySelectorAll('[data-sector] [aria-hidden="true"]')].map((d) => getComputedStyle(d).backgroundColor),
    links: p.querySelectorAll('a').length,
    box: p.getBoundingClientRect().toJSON(),
  }));
}

const cardBoxes = (section) => section.locator('ul > li > a').evaluateAll((as) => as.map((a) => a.getBoundingClientRect().toJSON()));

async function desktopView(browser) {
  const { context, page, errors } = await open(browser, desktop, state());
  const section = await sectors(page, ['/izmir/guzellik-ve-bakim', '/izmir/egitim-ve-dersler']);

  // ---- 13a
  const cards = flat(await section.locator('ul').innerText());
  log('cards:', JSON.stringify(cards));
  assert.match(cards, /Güzellik ve Bakım Kuaför, berber, tırnak, cilt bakımı, masaj Keşfet/, 'the beauty card: name, examples, "Keşfet"');
  assert.match(cards, /Eğitim ve Dersler .* Keşfet/, 'the education card');
  assert.ok(!cards.includes('Yakında'), 'no "Yakında" badge on a card');
  for (const slug of ['saglik', 'spor-ve-hareket', 'evcil-hayvan']) assert.equal(await page.locator(`main a[href="/izmir/${slug}"]`).count(), 0, `no link to /izmir/${slug}`);

  const line = await soonLine(section);
  log('line:', JSON.stringify(flat(line.text)));
  assert.equal(flat(line.text), 'Yakında: Sağlık Spor ve Hareket Evcil Hayvan', 'the coming sectors on one line, full names');
  assert.deepEqual(line.sectors, ['saglik', 'spor', 'evcil']);
  assert.equal(new Set(line.dots).size, 3, `each sector has its own dot colour (${line.dots.join(' / ')})`);
  assert.equal(line.links, 0, 'the coming sectors are not links');

  const height = (await section.boundingBox()).height;
  const boxes = await cardBoxes(section);
  log(`section ${Math.round(height)}px, cards ${boxes.map((b) => `${Math.round(b.width)}x${Math.round(b.height)}`).join(', ')}`);
  assert.ok(height < 230, `the section is under 230px tall (${height})`);
  assert.ok(boxes.every((b) => b.height <= 96 && b.top === boxes[0].top), 'two slim cards in one row');
  assert.ok(line.box.top >= boxes[0].bottom && line.box.height <= 24, 'the line sits under the cards, on one line');
  await section.screenshot({ path: `${OUT}/s13_sectors_desktop.png` });
  await section.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/s13_home_desktop.png` });
  assert.deepEqual(errors, []);
  log('PASS 13a desktop: 2 slim cards + "Yakında:" line,', Math.round(height), 'px');
  await context.close();
}

async function phoneView(browser) {
  const { context, page, errors } = await open(browser, iphone, state());
  const section = await sectors(page, ['/izmir/guzellik-ve-bakim', '/izmir/egitim-ve-dersler']);

  // ---- 13b
  const cards = flat(await section.locator('ul').innerText());
  assert.equal(cards, 'Güzellik Eğitim', 'short names on the phone cards');
  const line = await soonLine(section);
  log('line:', JSON.stringify(flat(line.text)));
  assert.equal(flat(line.text), 'Yakında: Sağlık Spor Evcil hayvan', 'short names on the phone line');
  const boxes = await cardBoxes(section);
  log(`section ${Math.round((await section.boundingBox()).height)}px, cards ${boxes.map((b) => `${Math.round(b.width)}x${Math.round(b.height)}`).join(', ')}`);
  assert.equal(boxes.length, 2);
  assert.ok(boxes[0].top === boxes[1].top && boxes.every((b) => b.left >= 0 && b.right <= 390), 'the two cards side by side within the screen');
  assert.ok(line.box.right <= 390 && line.box.height <= 24, 'the line fits the screen on one line');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling');
  // In the middle of the screen, clear of the sticky header and the tab bar.
  await section.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/s13_home_iphone.png` });
  assert.deepEqual(errors, []);
  log('PASS 13b iPhone 13: cards side by side, short names on the line');
  await context.close();
}

async function petOpens(browser) {
  const { context, page, errors } = await open(browser, desktop, state({ petService: true }));
  // ---- 13c
  const section = await sectors(page, ['/izmir/guzellik-ve-bakim', '/izmir/egitim-ve-dersler', '/izmir/evcil-hayvan']);
  const line = await soonLine(section);
  assert.equal(flat(line.text), 'Yakında: Sağlık Spor ve Hareket', 'Evcil Hayvan leaves the line');
  const boxes = await cardBoxes(section);
  assert.ok(boxes.length === 3 && boxes.every((b) => b.top === boxes[0].top), 'three cards in one row');
  const height = (await section.boundingBox()).height;
  assert.ok(height < 230, `still under 230px (${height})`);
  await section.screenshot({ path: `${OUT}/s13_sectors_three.png` });
  assert.deepEqual(errors, []);
  log('PASS 13c a pet shop with a service opens Evcil Hayvan: 3 cards, line "Yakında: Sağlık Spor ve Hareket"');
  await context.close();
}

async function english(browser) {
  const { context, page, errors } = await open(browser, { ...desktop, locale: 'en-US' }, state({ petService: true }));
  // ---- 13d
  const section = await sectors(page, ['/izmir/guzellik-ve-bakim', '/izmir/egitim-ve-dersler', '/izmir/evcil-hayvan']);
  const line = await soonLine(section, 'Coming soon:');
  assert.equal(flat(line.text), 'Coming soon: Health Sports & Movement');
  assert.deepEqual(errors, []);
  log('PASS 13d English: "Coming soon: Health Sports & Movement"');
  await context.close();
}

async function otherCity(browser) {
  const { context, page, errors } = await open(browser, desktop, state({ city: 'Ankara' }), ANKARA);
  // ---- 13e  (Home.tsx: without city pages a card leads to the sector's part of /kategoriler)
  const section = await sectors(page, ['/kategoriler#guzellik']);
  const line = await soonLine(section);
  assert.equal(flat(line.text), 'Yakında: Sağlık Spor ve Hareket Eğitim ve Dersler Evcil Hayvan');
  assert.ok((await section.boundingBox()).height < 230);
  await section.screenshot({ path: `${OUT}/s13_sectors_ankara.png` });
  assert.deepEqual(errors, []);
  log('PASS 13e Ankara: one card, four sectors on the line');
  await context.close();
}

(async () => {
  require('node:fs').mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await desktopView(browser);
    await phoneView(browser);
    await petOpens(browser);
    await english(browser);
    await otherCity(browser);
    log('ALL PASS');
  } catch (e) {
    console.error('[s13] FAIL', e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
