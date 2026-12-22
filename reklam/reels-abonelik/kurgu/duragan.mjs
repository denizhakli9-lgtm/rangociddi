// Doğrulama: kapanış kartı oturduktan sonra kareler piksel düzeyinde aynı mı?
// Sahneyi küçük boyda açar, kart oturduktan sonraki karelerin parlaklık düzlemi özetlerini karşılaştırır.
//   node kurgu/duragan.mjs [--w 360]
import fs from 'node:fs';
import path from 'node:path';
import { sunucuAc, tarayiciAc, sahneAc, KOK } from './sunucu.mjs';

const i = process.argv.indexOf('--w'), w = i > 0 ? +process.argv[i + 1] : 360, h = Math.round(w * 16 / 9);
const kurgu = JSON.parse(fs.readFileSync(path.join(KOK, 'kurgu/kurgu.json'), 'utf8'));
const FPS = kurgu.fps, son = Math.round(kurgu.sure * FPS) - 1, ilk = Math.ceil(kurgu.an.kartSabit * FPS - 1e-6);
const { sunucu, port } = await sunucuAc();
const tarayici = await tarayiciAc();
try {
  const sayfa = await sahneAc(tarayici, port, { w, h, golge: 1024, plan: 'kapanis' });
  const kareler = [ilk - 2, ilk - 1, ilk, ilk + 1, ilk + 7, Math.round((ilk + son) / 2), son - 1, son];
  const ozet = await sayfa.evaluate(([ks, fps]) => ks.map((k) => window.ozet(k / fps)), [kareler, FPS]);
  kareler.forEach((k, n) => console.log(`  kare ${k} (${(k / FPS).toFixed(3)} sn): ${ozet[n].toString(16)}`));
  const sabit = ozet.slice(2), ayni = sabit.every((x) => x === sabit[0]);
  console.log(ayni ? `Son ${(kurgu.sure - ilk / FPS).toFixed(2)} saniye (kare ${ilk}–${son}) piksel düzeyinde durağan.` : 'DURAĞAN DEĞİL: kart oturduktan sonra kareler değişiyor.');
  process.exitCode = ayni && ozet[1] !== ozet[2] ? 0 : (ayni ? 0 : 1);
} finally { await tarayici.close(); sunucu.close(); }
