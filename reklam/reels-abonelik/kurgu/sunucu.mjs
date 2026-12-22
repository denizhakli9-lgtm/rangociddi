// Küçük durağan dosya sunucusu + başsız Chromium açılışı (önizleme ve render ortak kullanır).
// Chromium, GPU'suz makinede de çalışsın diye WebGL'i yazılımla (SwiftShader) çizer.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TUR = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

/** isle(istek, yanit): doğru dönerse istek ele alınmış sayılır (render, kareleri POST ile buradan alır). */
export function sunucuAc(isle) {
  return new Promise((coz) => {
    const s = http.createServer((istek, yanit) => {
      if (isle && isle(istek, yanit)) return;
      const yol = path.normalize(decodeURIComponent(new URL(istek.url, 'http://x').pathname));
      const dosya = path.join(KOK, yol);
      if (!dosya.startsWith(KOK) || !fs.existsSync(dosya) || fs.statSync(dosya).isDirectory()) { yanit.writeHead(404); yanit.end('yok'); return; }
      yanit.writeHead(200, { 'Content-Type': TUR[path.extname(dosya)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(dosya).pipe(yanit);
    });
    s.listen(0, '127.0.0.1', () => coz({ sunucu: s, port: s.address().port }));
  });
}

export async function tarayiciAc() {
  const require = createRequire(import.meta.url);
  let playwright;
  try { playwright = require('playwright'); } catch { playwright = require(path.join(process.env.PLAYWRIGHT_YOLU || '/opt/node22/lib/node_modules', 'playwright')); }
  return playwright.chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit',
      '--enable-webgl', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--js-flags=--max-old-space-size=6144'],
  });
}

/** Sahne sayfasını açar ve hazır olmasını bekler. */
export async function sahneAc(tarayici, port, { w, h, ornek = 4, golge, plan } = {}) {
  const sayfa = await tarayici.newPage({ viewport: { width: Math.min(w, 1280), height: Math.min(h, 1280) } });
  sayfa.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[sayfa ${m.type()}]`, m.text().slice(0, 600)); });
  sayfa.on('pageerror', (e) => console.log('[sayfa hatası]', String(e.stack || e).slice(0, 1200)));
  const q = new URLSearchParams({ w, h, ornek }); if (golge) q.set('golge', golge); if (plan) q.set('plan', plan);
  await sayfa.goto(`http://127.0.0.1:${port}/sahne/index.html?${q}`);
  await sayfa.waitForFunction(() => window.durum && (window.durum.hazir || window.durum.hata), null, { timeout: 300000 });
  const hata = await sayfa.evaluate(() => window.durum.hata);
  if (hata) throw new Error('Sahne kurulamadı:\n' + hata);
  return sayfa;
}
