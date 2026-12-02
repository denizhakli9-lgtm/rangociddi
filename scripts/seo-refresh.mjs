// Otomatik SEO yenileme yardımcıları (.github/workflows/seo-refresh.yml kullanır).
//
//   node scripts/seo-refresh.mjs snapshot   dist/ içindeki derlemeden seo/published.json yazar ve
//                                            arama motoruna gösterilen sayfalardan değişenleri
//                                            seo-changed.txt dosyasına (her satıra bir adres) yazar.
//   node scripts/seo-refresh.mjs ping-all   sitemap'teki bütün adresleri IndexNow ile bildirir (ilk kurulum).
//   node scripts/seo-refresh.mjs ping       canlı sitenin yeni sitemap'i sunmasını bekler, sonra
//                                            seo-changed.txt içindeki adresleri IndexNow ile bildirir.
//
// "Değişti" demek: sayfa sitemap'e girdi ya da çıktı, ya da başlığı, açıklaması, canonical/robots
// etiketi veya yapısal verisi (adres, saatler, hizmet ve fiyatlar, puan) değişti. Randevu sayısı gibi
// arama sonucunu etkilemeyen ayrıntılar yeni yayın başlatmaz.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SITE = 'https://rango.com.tr';
/** Gizli değildir; doğrulama dosyası: public/<anahtar>.txt. Değiştirirseniz o dosyayı da değiştirin. */
const INDEXNOW_KEY = 'da1d16257c6fb884424a06e439e51720';
const ROOT = process.cwd();
const DIST = resolve(ROOT, 'dist');
const SNAPSHOT = resolve(ROOT, 'seo/published.json');
const CHANGED = resolve(ROOT, 'seo-changed.txt');

function sitemapPaths(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(SITE, '') || '/');
}

/** The static file that serves an address (see the rewrite rules written by seo/prerender.ts). */
function fileFor(path) {
  return resolve(DIST, '_seo', path === '/' ? 'index.html' : `${path.slice(1)}.html`);
}

function headHash(path) {
  const file = fileFor(path);
  if (!existsSync(file)) return 'missing';
  const html = readFileSync(file, 'utf8');
  const start = html.indexOf('<!--seo:start-->');
  const end = html.indexOf('<!--seo:end-->');
  const head = start >= 0 && end > start ? html.slice(start, end) : html;
  return createHash('sha256').update(head).digest('hex').slice(0, 16);
}

function snapshot() {
  const paths = sitemapPaths(readFileSync(resolve(DIST, 'sitemap.xml'), 'utf8'));
  if (paths.length === 0) throw new Error('sitemap.xml boş; derleme başarısız olmuş olabilir.');
  const pages = Object.fromEntries(paths.sort().map((path) => [path, headHash(path)]));
  const previous = existsSync(SNAPSHOT) ? JSON.parse(readFileSync(SNAPSHOT, 'utf8')).pages ?? {} : {};
  const changed = [...new Set([...Object.keys(pages), ...Object.keys(previous)])].filter((path) => pages[path] !== previous[path]).sort();
  writeFileSync(
    SNAPSHOT,
    `${JSON.stringify({ note: 'Otomatik üretilir (scripts/seo-refresh.mjs). Arama motorlarına gösterilen sayfalar ve özetleri; değişince site yeniden yayınlanır.', pages }, null, 2)}\n`,
  );
  writeFileSync(CHANGED, changed.map((path) => `${SITE}${path === '/' ? '/' : path}`).join('\n'));
  console.log(`${paths.length} sayfa, ${changed.length} değişiklik${changed.length ? `:\n  ${changed.join('\n  ')}` : ''}`);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function ping() {
  const urls = existsSync(CHANGED) ? readFileSync(CHANGED, 'utf8').split('\n').filter(Boolean) : [];
  if (!urls.length) return console.log('Bildirilecek değişiklik yok.');
  // Wait until the host has published the new build (Hostinger redeploys on every push to main).
  const expected = sitemapPaths(readFileSync(resolve(DIST, 'sitemap.xml'), 'utf8')).sort().join(' ');
  let live = false;
  for (let attempt = 0; attempt < 40 && !live; attempt++) {
    try {
      const response = await fetch(`${SITE}/sitemap.xml?ts=${Date.now()}`, { headers: { 'cache-control': 'no-cache' } });
      live = response.ok && sitemapPaths(await response.text()).sort().join(' ') === expected;
    } catch {
      /* try again */
    }
    if (!live) await sleep(30_000);
  }
  if (!live) console.warn('Canlı sitemap 20 dakikada güncellenmedi; yine de bildiriliyor.');
  const response = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(SITE).host, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList: [...urls, `${SITE}/sitemap.xml`] }),
  });
  console.log(`IndexNow: HTTP ${response.status} (${urls.length} adres)`);
  if (response.status >= 400 && response.status !== 422) process.exitCode = 1;
}

const command = process.argv[2];
if (command === 'snapshot') snapshot();
else if (command === 'ping') await ping();
else if (command === 'ping-all') {
  writeFileSync(CHANGED, sitemapPaths(readFileSync(resolve(DIST, 'sitemap.xml'), 'utf8')).map((path) => `${SITE}${path}`).join('\n'));
  await ping();
}
else {
  console.error('Kullanım: node scripts/seo-refresh.mjs snapshot|ping|ping-all');
  process.exitCode = 2;
}
