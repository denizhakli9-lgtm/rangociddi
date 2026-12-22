// Planların sırası. Her bölüm dosyası bir ya da birkaç plan döndürür: { ad, t0, t1, ciz(t) }.
// ciz(t) → { gorunumler: [{ sahne, kamera, alan, odak }], ayar: {…}, ui: (arayuz, t) => {…} }
import { AYAR } from './setler.js';

const BOLUMLER = {
  acilis: () => import('./p1-acilis.js'),
  mat: () => import('./p2-mat.js'),
  kesif: () => import('./p3-kesif.js'),
  panel: () => import('./p4-panel.js'),
  reklam: () => import('./p5-reklam.js'),
  bolme: () => import('./p6-bolme.js'),
  kapanis: () => import('./p7-kapanis.js'),
};
export async function planlariKur(ctx) {
  AYAR.golge = ctx.GOLGE;
  const istenen = ctx.yalniz ? ctx.yalniz.split(',') : Object.keys(BOLUMLER);
  const liste = [];
  for (const ad of istenen) {
    if (!BOLUMLER[ad]) throw new Error(`Bilinmeyen bölüm: ${ad} (geçerli: ${Object.keys(BOLUMLER).join(', ')})`);
    const m = await BOLUMLER[ad]();
    const p = await m.kur(ctx);
    for (const x of Array.isArray(p) ? p : [p]) liste.push(x);
  }
  liste.sort((a, b) => a.t0 - b.t0);
  return liste;
}
