// Görsellerde kullanılan gerçek ekran görüntülerini canlı siteden (rango.com.tr) alır.
// Yalnızca herkese açık sayfaları okur; giriş yapmaz, hiçbir şey göndermez.
//   node ekran-al.mjs            → ekranlar/ klasörünü yeniden yazar
// Not: Görüntüler sitenin o günkü verisini yansıtır. Yeniden alındığında işletme adı, fiyat ya da
// sıralama değişmiş olabilir; slaytlar.html içindeki kırpımları buna göre gözden geçirin.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const SITE = 'https://rango.com.tr';
const ISLETME = 'sosa-barber-club';
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ekranlar');
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
async function open(dpr) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true,
    locale: 'tr-TR', timezoneId: 'Europe/Istanbul',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  // Hafta içi bir öğleden sonra: "Şu an açık / kapalı" etiketi o saatteki gerçek durumu gösterir.
  await ctx.clock.install({ time: new Date('2026-12-08T11:30:00Z') });
  const page = await ctx.newPage();
  const go = async (p) => {
    // ?app=1: uygulama içi görünüm (çerez bildirimi çıkmaz).
    await page.goto(`${SITE}${p}${p.includes('?') ? '&' : '?'}app=1`, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(1500);
  };
  return { ctx, page, go };
}

// Tam ekranlar (telefon çerçevesine girer): 390×844 pt, 3x.
{
  const { ctx, page, go } = await open(3);
  await go('/kesfet');
  await page.screenshot({ path: path.join(out, 'kesfet.png') });
  await go('/ara');
  await page.getByRole('button', { name: /Filtreler/ }).first().click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(out, 'filtre.png') });
  await ctx.close();
}

// Arayüz parçası (kart olarak kullanılır): bir işletmenin hizmet listesi.
{
  const { ctx, page, go } = await open(4);
  await go(`/i/${ISLETME}`);
  // Sabit üst ve alt çubuklar uzun listenin üstüne binmesin: yalnızca bu kırpım için gizlenir.
  await page.addStyleTag({ content: '.fixed,.sticky{display:none!important}' });
  await page.waitForTimeout(300);
  const liste = page.locator('section:not([hidden]) > div.divide-y').first();
  await liste.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const box = await liste.boundingBox();
  // İlk beş hizmet yeter; kartın alt kenarı görselde zaten taşar.
  await page.screenshot({ path: path.join(out, 'hizmetler.png'), fullPage: true, clip: { x: box.x, y: box.y + await page.evaluate(() => window.scrollY), width: box.width, height: Math.min(box.height, 420) } });
  await ctx.close();
}

await browser.close();
for (const f of fs.readdirSync(out).sort()) console.log(f, fs.statSync(path.join(out, f)).size);
