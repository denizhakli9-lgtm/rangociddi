// Belirlenim denetimi: her kare yalnızca zamanın işlevi mi?
// Render parçaları ayrı tarayıcılarda ve karışık sırayla çizildiği için bir karenin görüntüsü, ondan önce ne
// çizildiğine bağlı olmamalıdır. Bu betik iki şeyi sınar (küçük boyda, 360 × 640):
//   1) sızıntı — her bölüm tek başına kurulduğunda ve bütün film kuruluyken (ileri ve geri sırayla) aynı kareler
//   2) parça başları — her render parçasının ilk karesi: taze sayfada, sıralı çizimde ve ilgisiz bir kareden sonra
//   node kurgu/denetle.mjs [--ornek 9] [--parca 100] [--esik 3]
// Birkaç alt pikselde ±1–3 düzeylik farklar (ilk kullanımda doku yükleme sırası) kusur sayılmaz: --esik.
import fs from 'node:fs';
import path from 'node:path';
import { sunucuAc, tarayiciAc, sahneAc, KOK } from './sunucu.mjs';

const arg = (ad, yedek) => { const i = process.argv.indexOf('--' + ad); return i < 0 ? yedek : +process.argv[i + 1]; };
const N = arg('ornek', 9), PARCA = arg('parca', 100), ESIK = arg('esik', 3);
const K = JSON.parse(fs.readFileSync(path.join(KOK, 'kurgu/kurgu.json'), 'utf8'));
const FPS = K.fps, TOPLAM = Math.round(K.sure * FPS), BOY = { w: 360, h: 640, golge: 1024 };
const AL = `(kareler) => { const el = document.querySelector('canvas'), c = document.createElement('canvas'); c.width = el.width; c.height = el.height;
  const g = c.getContext('2d', { willReadFrequently: true }), sonuc = [];
  for (const k of kareler) { window.kare(k / ${FPS}); g.drawImage(el, 0, 0); sonuc.push(Array.from(g.getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 4 !== 3))); }
  return sonuc; }`;
const fark = (a, b) => { let n = 0, enb = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d) { n++; if (d > enb) enb = d; } } return [n, enb]; };
const yaz = (ad, [n, enb]) => { const kotu = enb > ESIK; console.log(`  ${kotu ? '✗' : '✓'} ${ad}${n ? ` — ${n} değer farklı, en büyük ${enb}` : ''}`); return kotu ? 1 : 0; };

const { sunucu, port } = await sunucuAc(); const tarayici = await tarayiciAc();
let kusur = 0;
try {
  const film = await sahneAc(tarayici, port, BOY);
  const cek = (sayfa, kareler) => sayfa.evaluate(`(${AL})(${JSON.stringify(kareler)})`);
  console.log('1) Sızıntı: bölüm tek başına ↔ bütün film (ileri, sonra geri sırayla)');
  const tek = {}, ornek = {};
  for (const [ad, [a, b]] of Object.entries(K.kes)) {
    ornek[ad] = Array.from({ length: N }, (_, i) => Math.round((a + (b - a - 1 / FPS) * i / (N - 1)) * FPS));
    const s = await sahneAc(tarayici, port, { ...BOY, plan: ad }); tek[ad] = await cek(s, ornek[ad]); await s.close();
  }
  for (const yon of ['ileri', 'geri']) for (const ad of (yon === 'ileri' ? Object.keys(K.kes) : Object.keys(K.kes).reverse())) {
    const sira = yon === 'ileri' ? ornek[ad] : [...ornek[ad]].reverse(), beklenen = yon === 'ileri' ? tek[ad] : [...tek[ad]].reverse();
    const g = await cek(film, sira); let enk = [0, 0];
    g.forEach((x, i) => { const f = fark(x, beklenen[i]); if (f[1] > enk[1] || (f[1] === enk[1] && f[0] > enk[0])) enk = f; });
    kusur += yaz(`${yon} ${ad} (${sira.length} kare)`, enk);
  }
  console.log(`2) Parça başları (${PARCA} karede bir): taze sayfa ↔ sıralı çizim ↔ ilgisiz kareden sonra`);
  for (let k = 0; k < TOPLAM; k += PARCA) {
    const taze = await sahneAc(tarayici, port, BOY); const [a] = await cek(taze, [k]); await taze.close();
    const b = (await cek(film, [Math.max(0, k - 2), Math.max(0, k - 1), k])).pop(), c = (await cek(film, [(k + TOPLAM / 2) % TOPLAM, k])).pop();
    const f1 = fark(a, b), f2 = fark(b, c);
    kusur += yaz(`kare ${k} (${(k / FPS).toFixed(2)} sn)`, f1[1] >= f2[1] ? f1 : f2);
  }
  console.log(kusur ? `\n${kusur} denetim başarısız: bu kareler çizim sırasına bağlı.` : '\nBütün kareler çizim sırasından bağımsız.');
} finally { await tarayici.close(); sunucu.close(); }
process.exit(kusur ? 1 : 0);
