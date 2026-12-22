// Önizleme: istenen anların karelerini küçük çözünürlükte çizip tek bir film şeridi (JPEG) olarak kaydeder.
//
//   node kurgu/onizle.mjs --t 0,0.5,1,2 [--plan acilis] [--w 540] [--sutun 6] [--kilavuz] [--cikti dosya.jpg]
//   node kurgu/onizle.mjs --aralik 0:5:0.5        (başlangıç:bitiş:adım)
//   --kam "x,y,z:x,y,z:fov"  kamerayı elle yerleştirir (konum:hedef:açı), ayrıntıya bakmak için
import fs from 'node:fs';
import path from 'node:path';
import { sunucuAc, tarayiciAc, sahneAc, KOK } from './sunucu.mjs';

const arg = (ad, yedek) => { const es = process.argv.find((a) => a.startsWith(`--${ad}=`)); if (es) return es.slice(ad.length + 3);
  const i = process.argv.indexOf('--' + ad); return i < 0 ? yedek : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const w = +arg('w', 540), h = Math.round(w * 16 / 9);
let zamanlar = [];
if (arg('aralik')) { const [a, b, s] = arg('aralik').split(':').map(Number); for (let t = a; t <= b + 1e-9; t += s) zamanlar.push(+t.toFixed(4)); }
else zamanlar = String(arg('t', '0')).split(',').map(Number);
const cikti = arg('cikti', path.join(KOK, 'cikti', 'onizleme.jpg'));

const { sunucu, port } = await sunucuAc();
const tarayici = await tarayiciAc();
try {
  const t0 = Date.now();
  const sayfa = await sahneAc(tarayici, port, { w, h, ornek: +arg('ornek', 4), golge: +arg('golge', 2048), plan: arg('plan') });
  const t1 = Date.now();
  if (arg('kam')) { const [a, b, f] = arg('kam').split(':'); await sayfa.evaluate((o) => { window.kamOzel = o; }, { pos: a.split(',').map(Number), hedef: b.split(',').map(Number), fov: +(f || 30) }); }
  const veri = await sayfa.evaluate(([z, o]) => window.serit(z, o), [zamanlar, { sutun: +arg('sutun', 6), olcek: +arg('olcek', 1), kilavuz: !!arg('kilavuz'), kalite: +arg('kalite', 0.9) }]);
  fs.mkdirSync(path.dirname(cikti), { recursive: true });
  fs.writeFileSync(cikti, Buffer.from(veri.split(',')[1], 'base64'));
  console.log(`${zamanlar.length} kare → ${cikti}  (kurulum ${((t1 - t0) / 1000).toFixed(1)} sn, çizim ${((Date.now() - t1) / 1000).toFixed(1)} sn)`);
} finally {
  await tarayici.close(); sunucu.close();
}
