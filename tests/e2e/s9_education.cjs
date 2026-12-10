// Scenario 9: the Eğitim ve Dersler sector is open before its first tutor.
// 9a  the home page and the header menu lead to the sector's page; the sectors that are not open still say "Yakında"
// 9b  the sector page says it has opened, lists every lesson category and invites tutors first
// 9c  a lesson category's page speaks of tutors ("eğitmen"), not businesses
// 9d  /kategoriler lists the lessons under the sector, also one added from the admin panel (sector from the database)
// 9e  a tutor creating a profile finds the lessons under their sector and can add further lessons
// 9f  phone: the sector page shows the categories and the invitation
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks, signIn } = require('./harness.cjs');

const log = (...a) => console.log('[s9]', ...a);

const row = (id, slug, name, sort, sector, icon = 'sparkles') => ({ id, slug, name, description: `${name} açıklaması`, icon, image_url: null, sort_order: sort, is_active: true, sector, created_at: '2026-01-01T00:00:00Z' });
const CATEGORIES = [
  row('c-kuafor', 'kuafor', 'Kuaför', 0, 'guzellik', 'scissors'),
  row('c-berber', 'berber', 'Berber', 1, 'guzellik', 'scissors'),
  row('c-ozel', 'ozel-ders', 'Özel Ders', 20, 'egitim', 'graduation'),
  row('c-mat', 'matematik', 'Matematik', 21, 'egitim', 'calculator'),
  row('c-ing', 'ingilizce', 'İngilizce', 25, 'egitim', 'languages'),
  row('c-sinav', 'sinav-hazirlik', 'Sınav Hazırlık', 27, 'egitim', 'target'),
  // Added later from the admin panel: the code does not know this slug, the database says its sector.
  row('c-alm', 'almanca', 'Almanca', 32, 'egitim', 'messages'),
];
const LESSONS = ['Özel Ders', 'Matematik', 'İngilizce', 'Sınav Hazırlık', 'Almanca'];
const OWNER = { id: '00000000-0000-0000-0000-0000000000a9', email: 'egitmen@example.com' };

function freshState(user = null) {
  return {
    user,
    db: {
      businesses: [],
      categories: CATEGORIES,
      notifications: [],
      profiles: user ? [{ id: user.id, role: 'business', full_name: 'Ayşe Yılmaz', phone: '05321112233', email: user.email, created_at: '2026-01-01T00:00:00Z' }] : [],
    },
    rpc: { search_businesses: () => [] },
  };
}

async function open(browser, options, user = null) {
  const context = await browser.newContext({ ...options, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  await signIn(context, user);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const state = freshState(user);
  await installMocks(page, state);
  return { context, page, errors, state };
}

async function visitor(browser) {
  const { context, page, errors } = await open(browser, { viewport: { width: 1280, height: 900 } });

  // ---- 9a
  await page.goto(`${BASE}/`);
  const card = page.locator('main a[href="/izmir/egitim-ve-dersler"]').first();
  await card.waitFor({ timeout: 20000 });
  assert.match(await card.innerText(), /Eğitim ve Dersler/, 'the home page links to the sector');
  assert.equal(await page.locator('main a[href="/izmir/saglik"]').count(), 0, 'a sector that is not open has no link');
  assert.ok((await page.locator('main').innerText()).includes('Yakında'), 'the sectors that are not open still say "Yakında"');
  await page.getByRole('button', { name: /Sektörler/ }).first().click();
  const inMenu = page.locator('header a[href="/izmir/egitim-ve-dersler"]');
  await inMenu.waitFor({ timeout: 5000 });
  await inMenu.click();
  await page.waitForURL('**/izmir/egitim-ve-dersler');
  log('PASS 9a home page and header menu lead to the open sector');

  // ---- 9b
  await page.locator('h1', { hasText: 'İzmir’de Eğitim ve Dersler' }).waitFor({ timeout: 10000 });
  const main = page.locator('main');
  const text = await main.innerText();
  assert.match(text, /eğitim ve dersler alanı Rango’da açıldı; henüz online randevu alınabilen bir eğitmen yok/, 'the lead says the sector is open and has no tutor yet');
  for (const name of LESSONS) assert.equal(await main.getByRole('link', { name, exact: true }).count(), 1, `${name} is listed among the sector's categories`);
  assert.equal(await main.getByRole('link', { name: 'Kuaför', exact: true }).count(), 0, 'a beauty category is not listed under the sector');
  const invite = main.getByRole('heading', { name: 'İzmir’de özel ders mi veriyorsunuz?' });
  await invite.waitFor({ timeout: 5000 });
  const others = main.getByRole('heading', { name: 'Diğer sektörler' });
  assert.ok((await invite.boundingBox()).y < (await others.boundingBox()).y, 'the invitation comes before the other sectors');
  const signup = main.getByRole('link', { name: 'Eğitmen hesabı oluştur' });
  assert.equal(await signup.getAttribute('href'), '/kayit?tip=isletme', 'the invitation leads to the business sign-up');
  await page.screenshot({ path: `${__dirname}/shots/s9_sector.png`, fullPage: true });
  log('PASS 9b sector page: open, all lesson categories, tutors invited first');

  // ---- 9c
  await main.getByRole('link', { name: 'Matematik', exact: true }).click();
  await page.waitForURL('**/izmir/matematik');
  await page.locator('h1', { hasText: 'İzmir’de Matematik' }).waitFor({ timeout: 10000 });
  const categoryText = await page.locator('main').innerText();
  assert.match(categoryText, /matematik için Rango’da henüz online randevu alınabilen bir eğitmen yok\. Yeni eğitmenler eklendikçe burada listelenir\./, 'the category page speaks of tutors');
  assert.ok(categoryText.includes('özel ders mi veriyorsunuz?'), 'the category page invites tutors too');
  // The unknown slug gets its sector from the database: its page is an education page.
  await page.goto(`${BASE}/izmir/almanca`);
  await page.locator('h1', { hasText: 'İzmir’de Almanca' }).waitFor({ timeout: 10000 });
  assert.match(await page.locator('main').innerText(), /bir eğitmen yok/, 'a category added later follows the sector stored with it');
  // A beauty category keeps its own words.
  await page.goto(`${BASE}/izmir/berber`);
  await page.locator('h1', { hasText: 'İzmir’de Berber' }).waitFor({ timeout: 10000 });
  const barber = await page.locator('main').innerText();
  assert.match(barber, /berber için Rango’da henüz online randevu alınabilen bir işletme yok\. Yeni işletmeler eklendikçe burada listelenir\./, 'a beauty category page is unchanged');
  assert.ok(barber.includes('İzmir’de işletmeniz mi var?') && !barber.includes('özel ders mi veriyorsunuz?'), 'a beauty category page keeps the business invitation');
  log('PASS 9c category pages: tutors in education, businesses elsewhere');

  // ---- 9d
  await page.goto(`${BASE}/kategoriler`);
  const section = page.locator('section#egitim');
  await section.getByRole('link', { name: /Matematik/ }).waitFor({ timeout: 10000 });
  const names = await section.locator('ul a').evaluateAll((links) => links.map((a) => a.innerText));
  assert.equal(names.length, LESSONS.length, 'every lesson category is under the sector');
  for (const entry of names) assert.ok(entry.includes('Eğitmen kaydı açık'), `the lesson says sign-up is open: ${entry.replace(/\s+/g, ' ')}`);
  assert.ok(names.some((n) => n.includes('Almanca')), 'the category added later is under the sector the database gives it');
  assert.equal(await section.locator('a[href="/izmir/egitim-ve-dersler"]').count(), 1, 'the sector heading links to its page');
  const beauty = await page.locator('section#guzellik ul a').evaluateAll((links) => links.map((a) => a.innerText));
  assert.equal(beauty.length, 2, 'the beauty categories stay under their sector');
  assert.ok(beauty.every((n) => n.includes('Yakında') && !n.includes('Eğitmen')), 'a beauty category without a business still says "Yakında"');
  assert.ok((await page.locator('section#saglik').innerText()).includes('Yakında'), 'a sector that is not open says "Yakında"');
  await page.screenshot({ path: `${__dirname}/shots/s9_categories.png`, fullPage: true });
  log('PASS 9d categories page');

  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
}

async function tutor(browser) {
  const { context, page, errors } = await open(browser, { viewport: { width: 1280, height: 900 } }, OWNER);

  // ---- 9e
  await page.goto(`${BASE}/isletme`);
  const select = page.locator('select[name="category_id"]');
  await select.waitFor({ timeout: 20000 });
  await page.locator('select[name="category_id"] optgroup[label="Eğitim ve Dersler"] option').first().waitFor({ state: 'attached', timeout: 10000 });
  const groups = await select.locator('optgroup').evaluateAll((gs) => gs.map((g) => ({ label: g.label, options: [...g.querySelectorAll('option')].map((o) => o.textContent.trim()) })));
  assert.deepEqual(groups.map((g) => g.label), ['Güzellik ve Bakım', 'Eğitim ve Dersler'], 'the categories are grouped by sector');
  assert.deepEqual(groups[1].options, LESSONS, 'the lessons are under Eğitim ve Dersler');
  assert.match(await page.locator('form').innerText(), /özel ders veriyorsanız adınız ve dersiniz/, 'the name field tells a tutor what to write');
  await select.selectOption({ label: 'Matematik' });
  const extras = page.locator('fieldset', { hasText: 'Diğer hizmet kategorileri' });
  await extras.waitFor({ timeout: 5000 });
  const chips = () => extras.locator('button[aria-pressed]').evaluateAll((bs) => bs.map((b) => b.textContent.trim()));
  assert.deepEqual(await chips(), LESSONS.filter((n) => n !== 'Matematik'), 'the other lessons are offered as extra categories');
  await extras.getByRole('button', { name: 'Sınav Hazırlık' }).click();
  assert.equal(await extras.getByRole('button', { name: 'Sınav Hazırlık' }).getAttribute('aria-pressed'), 'true', 'an extra lesson can be chosen');
  await extras.getByRole('button', { name: 'Diğer sektörlerin kategorilerini göster' }).click();
  assert.ok((await chips()).includes('Kuaför'), 'the categories of other sectors are there on request');
  await page.screenshot({ path: `${__dirname}/shots/s9_tutor_form.png`, fullPage: true });
  log('PASS 9e a tutor finds the lessons when creating a profile');

  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
}

async function phone(browser) {
  const { context, page, errors } = await open(browser, { ...devices['iPhone 13'] });

  // ---- 9f
  await page.goto(`${BASE}/izmir/egitim-ve-dersler`);
  await page.locator('h1', { hasText: 'İzmir’de Eğitim ve Dersler' }).waitFor({ timeout: 20000 });
  const main = page.locator('main');
  for (const name of LESSONS) assert.equal(await main.getByRole('link', { name, exact: true }).count(), 1, `${name} is listed on a phone`);
  const signup = main.getByRole('link', { name: 'Eğitmen hesabı oluştur' });
  await signup.scrollIntoViewIfNeeded();
  const box = await signup.boundingBox();
  assert.ok(box && box.height >= 40 && box.x >= 0 && box.x + box.width <= page.viewportSize().width, 'the sign-up button fits the screen');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `the page does not scroll sideways (${overflow}px)`);
  await page.screenshot({ path: `${__dirname}/shots/s9_sector_phone.png`, fullPage: true });
  log('PASS 9f phone');

  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await visitor(browser);
    await tutor(browser);
    await phone(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s9] FAIL', e);
  process.exit(1);
});
