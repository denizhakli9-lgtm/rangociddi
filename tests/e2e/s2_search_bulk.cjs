// Scenario 2: 120 services on a phone: accent/case-insensitive search, then owner bulk move to a category.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { BASE, installMocks, signIn, rpcCalls } = require('./harness.cjs');
const F = require('./fixtures.cjs');

const OUT = __dirname + '/shots';
const log = (...a) => console.log('[s2]', ...a);
const nbsp = (s) => s.replace(/ /g, ' ');
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' };

const CATS = [
  ['Saç Kesimi', 'Kesim'],
  ['Saç Boyama', 'Boya'],
  ['Manikür', 'Manikür'],
  ['Pedikür', 'Pedikür'],
  ['Cilt Bakımı', 'Bakım'],
  ['Makyaj', 'Makyaj'],
].map(([name, stem], i) => ({ ...F.category(`c0000000-0000-4000-8000-00000000000${i}`, name, i), stem }));

function uuid(n) {
  return `5e000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function build() {
  const services = [];
  let n = 0;
  for (let i = 0; i < 120; i++) {
    const cat = CATS[i % CATS.length];
    // About 1 in 10 uncategorised.
    const categoryId = i % 10 === 9 ? null : cat.id;
    services.push(F.service(uuid(++n), `${cat.stem} Paket ${i + 1}`, 300 + i * 5, categoryId, i));
  }
  // The services the search must find (accents / upper case differ from the query "ombre").
  services[37] = F.service(uuid(38), 'Saç Ombré Boyama', 1500, CATS[1].id, 37);
  services[38] = F.service(uuid(39), 'OMBRE RÖFLE', 1700, CATS[1].id, 38);
  return services;
}

async function customerSearch(browser) {
  const services = build();
  const ombre = services[37];
  const state = {
    user: { id: F.IDS.customer, email: 'customer@example.com' },
    db: {
      profiles: [F.profile(F.IDS.customer, 'customer')],
      businesses: [F.business({ min_price: 300 })],
      services,
      employees: [F.employee(services.map((s) => s.id))],
      working_hours: F.hours(),
      service_categories: CATS.map(({ stem, ...c }) => c),
      reviews: [], categories: [], favorites: [], notifications: [], platform_settings: [F.platformSettings()],
    },
    rpc: {
      business_service_prices: () => services.map((s) => F.priceRow(s, null)),
      public_booking_settings: () => F.bookingSettings(F.platformSettings()),
      get_available_slots: (a) => [{ slot_start: `${a.p_date}T18:00:00+03:00`, slot_employee_id: F.IDS.employee }],
      unread_message_counts: () => [],
    },
  };
  const context = await browser.newContext(iphone);
  await signIn(context, state.user);
  const page = await context.newPage();
  await installMocks(page, state);
  await page.goto(`${BASE}/i/${F.business().slug}`);
  const search = page.getByRole('textbox', { name: 'Hizmet ara' });
  await search.waitFor({ timeout: 20000 });
  // All 120 rendered under headings before searching.
  assert.equal(await page.getByRole('button', { name: /: ekle$/ }).count(), 120, '120 service rows');
  await search.fill('ombre');
  await page.getByText(/hizmet bulundu/).waitFor();
  const found = nbsp(await page.getByText(/hizmet bulundu/).innerText());
  log('result line:', found);
  assert.equal(found, '2 hizmet bulundu');
  const rows = page.locator('div.flex.items-center.gap-4');
  const names = await rows.locator('p.text-\\[15px\\]').allInnerTexts();
  log('rows:', names);
  assert.deepEqual(names.sort(), ['OMBRE RÖFLE', 'Saç Ombré Boyama'].sort());
  // Category label shown on each hit.
  const hit = rows.filter({ hasText: 'Saç Ombré Boyama' });
  assert.match(await hit.innerText(), /Saç Boyama/);
  await page.screenshot({ path: `${OUT}/s2_search_ombre.png`, fullPage: false });

  // Other spellings must find the same service.
  for (const q of ['OMBRÉ', 'Ombre boy', 'sac ombre', 'SAÇ OMBRE']) {
    await search.fill(q);
    await page.waitForTimeout(100);
    const list = await page.locator('div.flex.items-center.gap-4 p.text-\\[15px\\]').allInnerTexts();
    assert.ok(list.includes('Saç Ombré Boyama'), `query "${q}" finds it (got ${JSON.stringify(list)})`);
  }
  // Searching by category name lists the whole heading.
  await search.fill('sac boyama');
  await page.waitForTimeout(100);
  const byCat = await page.locator('div.flex.items-center.gap-4 p.text-\\[15px\\]').count();
  const expected = services.filter((s) => s.category_id === CATS[1].id).length;
  assert.equal(byCat, expected, 'category name search lists the whole category');
  // No match → empty state.
  await search.fill('zzzz');
  await page.getByText('Hizmet bulunamadı').waitFor();

  await search.fill('ombre');
  await hit.getByRole('button', { name: /: ekle$/ }).click();
  await page.getByRole('button', { name: 'Randevu al' }).click();
  await page.waitForURL(/\/randevu\?hizmet=/);
  assert.ok(page.url().includes(`hizmet=${ombre.id}`), 'continues with the found service');
  await page.getByText('Fark etmez').waitFor({ timeout: 10000 });
  await page.screenshot({ path: `${OUT}/s2_booking_step.png`, fullPage: false });
  log('2a customer search "ombre" → booking step PASS');
  await context.close();
}

async function ownerBulkMove(browser) {
  const services = build();
  const owner = { id: F.IDS.owner, email: 'owner@example.com' };
  let current = services.map((s) => ({ ...s }));
  const state = {
    user: owner,
    db: {
      profiles: [F.profile(F.IDS.owner, 'business')],
      businesses: [F.business()],
      services: () => current,
      service_categories: CATS.map(({ stem, ...c }) => c),
      notifications: [], categories: [], appointments: [], appointment_messages: [], platform_settings: [F.platformSettings()],
    },
    rpc: {
      assign_services_category: (a) => {
        let changed = 0;
        current = current.map((s) => {
          if (!a.p_services.includes(s.id) || s.category_id === a.p_category) return s;
          changed++;
          return { ...s, category_id: a.p_category };
        });
        return changed; // RETURNS integer
      },
      unread_message_counts: () => [],
      business_private_contact: () => [{ phone: F.BUSINESS_PHONE, email: 'salon@example.com' }],
    },
  };
  const context = await browser.newContext(iphone);
  await signIn(context, owner);
  const page = await context.newPage();
  await installMocks(page, state);
  await page.goto(`${BASE}/isletme/hizmetler`);
  await page.getByRole('textbox', { name: 'Hizmet ara' }).waitFor({ timeout: 20000 });
  await page.screenshot({ path: `${OUT}/s2_owner_services.png`, fullPage: false });

  // (a) pick three services one by one (two from "Kategorisiz", one from Pedikür) → Manikür.
  const picks = [services[9], services[19], services[3]];
  for (const s of picks) await page.getByRole('checkbox', { name: `${s.name} seç` }).check();
  await page.getByText('3 hizmet seçildi').waitFor();
  const target = CATS[2]; // Manikür
  await page.getByRole('combobox', { name: 'Taşınacak kategori' }).selectOption(target.id);
  await page.screenshot({ path: `${OUT}/s2_owner_selected_cookie_overlap.png`, fullPage: false });
  // On a first visit the cookie notice (z-80, fixed above the tab bar) covers the sticky bulk bar; dismiss it like a user would.
  const cookie = page.getByRole('region', { name: 'Çerez bilgilendirmesi' });
  if (await cookie.count()) {
    log('cookie notice covers the bulk bar on first visit -> dismissing');
    await cookie.getByRole('button', { name: 'Anladım' }).click();
  }
  await page.screenshot({ path: `${OUT}/s2_owner_selected.png`, fullPage: false });
  await page.getByRole('button', { name: 'Seçilenleri taşı' }).click();
  await page.getByText(/hizmet “Manikür” bölümüne taşındı/).waitFor({ timeout: 10000 });
  let calls = rpcCalls(state, 'assign_services_category');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.p_business, F.IDS.business);
  assert.equal(calls[0].args.p_category, target.id);
  assert.deepEqual([...calls[0].args.p_services].sort(), picks.map((s) => s.id).sort());
  const toast1 = nbsp(await page.getByText(/bölümüne taşındı/).innerText());
  log('toast:', toast1);
  assert.match(toast1, /^3 hizmet “Manikür” bölümüne taşındı/);
  // Selection cleared after the move.
  assert.equal(await page.getByText(/hizmet seçildi/).count(), 0);

  // (b) filter + "select all listed" → uncategorised (p_category null).
  await page.getByRole('textbox', { name: 'Hizmet ara' }).fill('ombre');
  await page.getByText(/120 hizmetten 2 tanesi gösteriliyor/).waitFor();
  await page.getByText('Listelenenlerin tümünü seç (2)').click();
  await page.getByText('2 hizmet seçildi').waitFor();
  await page.getByRole('combobox', { name: 'Taşınacak kategori' }).selectOption('none');
  await page.getByRole('button', { name: 'Seçilenleri taşı' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('“Kategorisiz” bölümüne taşındı'));
  calls = rpcCalls(state, 'assign_services_category');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].args.p_category, null);
  assert.deepEqual([...calls[1].args.p_services].sort(), [services[37].id, services[38].id].sort());
  log('2b owner bulk move PASS (calls:', JSON.stringify(calls.map((c) => ({ n: c.args.p_services.length, cat: c.args.p_category }))), ')');
  await page.screenshot({ path: `${OUT}/s2_owner_after.png`, fullPage: false });
  log('unknown endpoints:', [...new Set(state.unknown)].join(', '));
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await customerSearch(browser);
    await ownerBulkMove(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error('[s2] FAIL', e);
  process.exit(1);
});
