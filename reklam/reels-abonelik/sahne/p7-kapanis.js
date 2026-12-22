// 7. bölüm — kapanış. İlk sahnedeki stüdyoya dönülür: kapı zili yine çalar, bu kez gerçek bir öğrenci (Deniz)
// içeri girer; eğitmen gülümser ve boş matı gösterir. Zilin iki notası Rango'nun müzikal kapanışına bağlanır.
// Son kare: özgün Rango logosu, “İşletmeni ücretsiz ekle” ve adres — kart oturduktan sonra tek piksel değişmez.
import * as THREE from 'three';
import { studyoKur, KORIDOR_X, MAT_Z, MAT_BOY, E_YER } from './p1-acilis.js';
import { kadro, sahneyeAl } from './kadro.js';
import { yuruyus } from './karakter.js';
import { leke } from './setler.js';
import { kapanisKarti } from './ekranlar.js';
import { kameraKoy, kirpma } from './oyun.js';
import { kf, lerp, clamp, oran, E, TAU } from './arac.js';

export function kur(ctx) {
  const { K } = ctx, A = K.an, [T0, T1] = K.kes.kapanis;
  const D = studyoKur(ctx), { S, egitmen } = D, deniz = kadro(ctx).deniz;
  const lekeD = leke(S.sahne, 0, 0, 0.28, 0.2, 0.5); D.ek.push(lekeD);
  const kam = new THREE.PerspectiveCamera(38.5, 9 / 16, 0.1, 80);
  const tZil = A.zilDing - 0.04;
  const Z0 = -3.42, Z1 = -1.86, tYuru0 = T0 - 0.25, tYuru1 = Math.min(A.kartGir - 0.25, T0 + 1.55);
  const tGoster = Math.max(T0 + 0.55, A.zilDong + 0.12);   // eğitmen matı gösterir

  function denizPoz(t) {
    const u = oran(tYuru0, tYuru1, t), e = u * (2 - u) * 0.75 + u * 0.25;   // sonda yavaşlar
    const z = lerp(Z0, Z1, e), ADIM = 0.2, faz = (z - Z0) / (2 * ADIM) + 0.1, yurur = 1 - oran(0.9, 1, u);
    const y = yuruyus(faz, ADIM * yurur, 1, 0.9 * yurur + 0.1);
    const sel = Math.sin(Math.PI * oran(A.zilDing + 0.05, A.zilDing + 0.75, t));         // "merhaba" el sallama
    const p = { pos: [lerp(-0.42, -0.35, e), 0, z], yon: 0.1 + 0.18 * e, ...y };
    if (sel > 0.01) { const s = E.yum(Math.min(1, sel * 1.6)); p.elSag = [lerp(-0.19, -0.37, s), lerp(0.47, 1.03, s), lerp(0.04, 0.1, s)]; p.dirsekSag = [-1, -1.2, 0.3]; p.avucSag = [0, 0, 1]; p.parmakSag = 0.04;
      p.elSag[0] += Math.sin(t * 17) * 0.035 * s; }
    const mataBak = E.yum(oran(tGoster + 0.2, tGoster + 0.55, t));
    deniz.bakis(p, mataBak > 0.5 ? [KORIDOR_X + 0.05, 0.02, 0.4] : [E_YER[0], 1.1, E_YER[2] + 0.1], 0.6);
    p.yuz = { ...p.yuz, gulus: 0.8 + 0.2 * mataBak, agiz: 0.35 * sel + 0.3 * mataBak, kasY: 0.4 + 0.3 * mataBak, mutlu: 0, kirp: kirpma(t, [T0 + 0.5, tGoster + 0.3]) };
    return p;
  }

  function egitmenPoz(t) {
    const gor = E.cik(oran(T0 - 0.1, T0 + 0.3, t)), gos = E.geriHafif(oran(tGoster, tGoster + 0.42, t));
    const nefes = Math.sin(t * 1.9 + 1) * 0.004, dp = deniz.kok.position;
    const p = { pos: E_YER, yon: -0.52, kalca: { y: nefes + 0.01 * Math.sin(Math.PI * oran(T0, T0 + 0.4, t)), yan: 0.02, don: -0.08 * gos }, govde: { egim: 0.04 - 0.05 * gor + 0.05 * gos, don: -0.2 * gos, yan: 0.04 * gos },
      ayakSag: [-0.085, 0, 0.02, 0], ayakSol: [0.095, 0, -0.03, 0] };
    // sağ kol: açık avuçla matı gösterir ("buyurun"); sol el göğüste
    p.elSag = [lerp(-0.19, -0.33, gos), lerp(0.47, 0.6, gos), lerp(0.05, 0.3, gos)]; p.dirsekSag = [-1, -0.5, -0.3]; p.avucSag = gos > 0.3 ? [0.2, 1, 0.2] : [1, 0.2, 0.3]; p.parmakSag = lerp(0.3, 0.04, gos);
    const kav = E.geriHafif(oran(T0 + 0.05, T0 + 0.4, t));
    p.elSol = [lerp(0.19, 0.05, kav), lerp(0.47, 0.8, kav), lerp(0.05, 0.16, kav)]; p.dirsekSol = [1, -0.6, -0.3]; p.avucSol = [-0.3, 0, -1]; p.parmakSol = 0.2;
    const mataBak = E.yum(oran(tGoster + 0.5, tGoster + 0.85, t)) * 0.0;
    egitmen.bakis(p, [dp.x, 1.12, dp.z], 0.62);
    p.yuz = { ...p.yuz, gulus: lerp(0.5, 1, gor), mutlu: gor > 0.9 && t > T0 + 0.5 ? 1 : 0, agiz: 0.5 * gor, kasY: 0.7 * gor, saskin: 0.4 * Math.sin(Math.PI * oran(T0 - 0.1, T0 + 0.5, t)), kirp: kirpma(t, [T0 + 0.35]) };
    p.sacSalla = 0.25 * Math.sin(Math.PI * oran(T0, T0 + 0.5, t));
    return p;
  }

  function ciz(t) {
    D.sifirla(); S.guncelle(t); sahneyeAl(S.sahne, deniz); lekeD.visible = true;
    D.fatura.kok.visible = false; D.lekeF.visible = false;
    if (D.matDurum !== 'acik') { D.mat.ayarla(MAT_BOY, false, 0); D.matDurum = 'acik'; }
    D.mat.kok.position.set(KORIDOR_X, 0, MAT_Z); D.mat.kok.quaternion.identity();
    const dp = denizPoz(t); deniz.poz(dp); egitmen.poz(egitmenPoz(t));
    lekeD.position.set(dp.pos[0], 0.004, dp.pos[2]); D.lekeE.position.set(E_YER[0], 0.004, E_YER[2]);
    S.kabuk.kapi.rotation.y = kf(t, [[T0 - 0.45, 0], [T0 + 0.05, 1.18, 'cik'], [T0 + 1.2, 1.12], [T0 + 2.6, 0.1, 'yum2']]);
    const dz = t - tZil; S.kabuk.zil.rotation.z = dz > 0 ? 0.5 * Math.exp(-1.9 * dz) * Math.cos(TAU * 3.0 * dz + 0.4) : 0.1 * Math.sin(Math.PI * oran(tZil - 0.2, tZil, t));
    const u = E.yum(oran(T0, A.kartGir + 0.3, t));
    const d = kameraKoy(kam, [-0.02, 0.80, 1.66 - 0.2 * u], [-0.02, 0.5, -2.2], 38.5, { t, sallanti: 0.004 });
    const kart = oran(A.kartGir, A.kartGir + 0.3, t), sabit = t >= A.kartSabit - 1e-6;
    const ui = (a) => {
      if (t < A.kartGir) return;
      a.kullan();
      const g = A.kartGir;
      kapanisKarti(a, sabit ? {} : { zemin: E.yum(oran(g, g + 0.3, t)), logo: oran(g + 0.1, g + 0.4, t), cizim: oran(g + 0.1, g + 0.5, t), dugme: oran(g + 0.25, g + 0.53, t), adres: oran(g + 0.46, g + 0.61, t) });
    };
    return { gorunumler: [{ sahne: S.sahne, kamera: kam, odak: [d * 0.93, 1.0 + 2.5 * kart, 0.03, 0] }], ayar: { pozlama: 1.06, bloom: 0.5, vinyet: 0.34, gren: sabit ? 0 : 0.035 * (1 - kart) }, ui };
  }

  return { ad: 'kapanis', t0: T0, t1: T1, ciz, hareket: (t) => (t < tYuru1 ? 2 : 1) };
}
