// slaytlar.html içindeki her .slide bölümünü ayrı bir PNG'ye çevirir.
//   node render.mjs [slayt-no ...] [--scale=2] [--out=.gecici/png]
// Playwright (Chromium) gerekir. Ölçek 2 → 2160×2700 px.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const scale = Number((args.find((a) => a.startsWith('--scale=')) || '--scale=2').split('=')[1]);
const outDir = path.resolve(here, (args.find((a) => a.startsWith('--out=')) || '--out=.gecici/png').split('=')[1]);
const only = args.filter((a) => /^\d+$/.test(a)).map(Number);
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--font-render-hinting=none', '--disable-lcd-text'] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: scale });
const failed = [];
page.on('requestfailed', (r) => failed.push(r.url()));
await page.goto(pathToFileURL(path.join(here, 'slaytlar.html')).href);
await page.evaluate(() => document.fonts.ready);
// Arka plan fotoğraflarının çözülmesini bekle.
await page.waitForLoadState('networkidle');
await page.waitForTimeout(400);

const slides = await page.$$('.slide');
let count = 0;
for (let i = 0; i < slides.length; i++) {
  if (only.length && !only.includes(i + 1)) continue;
  const el = slides[i];
  const name = (await el.getAttribute('data-file')) || `slayt-${String(i + 1).padStart(2, '0')}`;
  await el.scrollIntoViewIfNeeded();
  await el.screenshot({ path: path.join(outDir, `${name}.png`), type: 'png' });
  count++;
}
// Eksik fotoğraf ya da yazı tipiyle sessizce yanlış görsel üretme.
const badFonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').map((f) => `${f.family} ${f.weight} ${f.style}`));
await browser.close();
if (failed.length || badFonts.length) {
  console.error('Yüklenemeyen dosyalar:', [...failed, ...badFonts]);
  console.error('Fotoğraflar eksikse önce: python3 fotograflar.py');
  process.exit(1);
}
console.log(`${count} slayt → ${outDir} (ölçek ${scale})`);
