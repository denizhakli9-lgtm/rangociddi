// 1. bölüm — "İlk müşteri". Boş pilates stüdyosu, kapı zili, kendi boyunda pembe matı taşımaya çalışan fatura.
// Eğitmen kapının yanında durduğu için kâğıdı yandan (incecik) görür: gözüne önce yalnızca mat çarpar.
// Fatura matı yere indirir, ciddiyetle kendini tanıtır; yarım saniyelik sessizliğin ardından mat açılıp
// salonun öbür ucuna yuvarlanır.
import * as THREE from 'three';
import { studyo, leke, golgeOdakla } from './setler.js';
import { Fatura } from './fatura.js';
import { Mat } from './mat.js';
import { Insan } from './karakter.js';
import { kf, lerp, clamp, oran, E, gurultu, TAU } from './arac.js';
import { konusma, kirpma, kameraKoy, yerele, dunyaya } from './oyun.js';
import { kadroGizle } from './kadro.js';

export const KORIDOR_X = -0.3;      // matın açıldığı koridorun ekseni
export const F_DUR = [-0.36, 0, -1.68]; // faturanın durduğu yer
export const MAT_Z = F_DUR[2] + 0.37;   // yerdeki rulonun ekseni (matın serbest ucu)
export const E_YER = [0.60, 0, -2.86];   // eğitmen
export const MAT_BOY = 7.0;

/** Stüdyo, fatura, mat ve eğitmen: açılış, mat takibi ve kapanış aynı sahneyi paylaşır. */
export function studyoKur(ctx) {
  if (ctx._studyo) return ctx._studyo;
  const S = studyo(ctx.env);
  const fatura = new Fatura();
  const mat = new Mat({ uzunluk: MAT_BOY });
  const egitmen = new Insan({ ust: '#3FA39B', alt: '#27333F', sac: 'atkuyrugu', sacRenk: '#3B2A21', kol: 'askili', toka: '#F0679D', goz: '#5A3A22' });
  S.sahne.add(fatura.kok, mat.kok, egitmen.kok);
  const lekeF = leke(S.sahne, 0, 0, 0.26, 0.1, 0.55), lekeE = leke(S.sahne, 0, 0, 0.3, 0.22, 0.5);
  const D = { S, fatura, mat, egitmen, lekeF, lekeE, matDurum: '', ek: [] };
  /** Her plan çizime başlarken çağırır: ortak nesneleri varsayılan duruma döndürür. */
  D.sifirla = () => {
    fatura.kok.visible = true; fatura.kok.scale.setScalar(1); fatura.kok.rotation.set(0, 0, 0);
    egitmen.kok.visible = true; mat.kok.visible = true; lekeF.visible = lekeE.visible = true;
    S.tavanGizle(false); S.kabuk.kapi.rotation.y = 0; S.kabuk.zil.rotation.z = 0;
    for (const o of D.ek) o.visible = false;
    kadroGizle(S.sahne);
    golgeOdakla(S.isik.gunes, [0, 0, -0.6], 9, S.gunesYon); golgeOdakla(S.isik.lamba, [0, 0, -1], 7, S.lambaYon);
    if (!mat.cizgi.equals(D.cizgiRenk)) { mat.cizgi.copy(D.cizgiRenk); D.matDurum = ''; }
  };
  D.cizgiRenk = mat.cizgi.clone();
  return (ctx._studyo = D);
}

const qZ90 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();

/** Açılma eğrisi: patlayarak başlar, salonun sonuna doğru yavaşlar. u: 0..1 */
export const acilma = (u) => 1 - Math.pow(1 - clamp(u), 2.3);
export const ACILMA_SURE = 1.72;

export function kur(ctx) {
  const { K } = ctx, A = K.an, [T0, T1] = K.kes.acilis;
  const D = studyoKur(ctx), { S, fatura, mat, egitmen } = D;
  const kam = new THREE.PerspectiveCamera(30, 9 / 16, 0.1, 80);
  const vf = K.vo.fatura_01.kelime, ve = K.vo.egitmen_01.kelime;

  // —— zaman işaretleri ——
  const tYuruSon = 0.92;
  const tInd0 = A.fatura - 0.50, tInd1 = A.fatura - 0.13;        // mat iner (yere değdiği an: tInd1)
  const tTek0 = tInd1 + 0.02, tTek1 = A.faturaBen - 0.10;         // faturanın tek planı
  const tBak0 = A.faturaHic + 0.05, tBak1 = A.faturaSon + 0.02;   // eğitmen boş salona bakar, sonra faturaya döner

  function faturaDurum(t) {
    // yürüyüş: küçük, hızlı adımlar; mat ağır geldiği için geriye yaslanır ve iki yana sallanır
    const yu = E.cik2(oran(0, tYuruSon, t + 0.0));
    const Z0 = F_DUR[2] - 0.56, z = lerp(Z0, F_DUR[2], yu), x = lerp(-0.41, F_DUR[0], yu);
    const ADIM = 0.105, faz = (z - Z0) / (2 * ADIM) + 0.18, yurur = 1 - oran(tYuruSon - 0.1, tYuruSon + 0.05, t);
    const ayak = (f, isr) => { const u = ((f % 1) + 1) % 1;
      if (u < 0.5) return [isr * 0.115, 0, lerp(ADIM / 2, -ADIM / 2, u / 0.5) * yurur, 0];
      const k = (u - 0.5) / 0.5, e = k * k * (3 - 2 * k); return [isr * 0.115, Math.sin(Math.PI * k) * 0.045 * yurur, lerp(-ADIM / 2, ADIM / 2, e) * yurur, Math.sin(Math.PI * k) * 0.6 * yurur]; };
    const ind = oran(tInd0, tInd1, t), birak = oran(tInd1 - 0.02, tInd1 + 0.30, t);
    const tasi = 1 - E.yum(oran(tInd0, tInd1 + 0.12, t));           // taşıma zorlanması 1 → 0
    const don = E.yum(oran(tInd0 + 0.1, tInd1 + 0.28, t));
    const yon = lerp(0.26, 0.52, don) - 0.1 * E.yum(oran(A.matAc, A.matAc + 0.25, t));
    const sal = Math.sin(faz * TAU) * yurur;
    const konus = konusma(vf, t);
    const pop = E.cik(oran(A.matAc, A.matAc + 0.12, t)) * (1 - oran(A.matAc + 0.3, A.matAc + 0.9, t));
    const nefes = Math.sin(t * 2.2) * 0.004;
    const vurgu = Math.max(0, 1 - Math.abs(t - (A.faturaHic + 0.08)) / 0.2);
    const p = {
      pos: [x, 0, z], yon,
      egim: lerp(0.0, -0.17, tasi) + 0.05 * Math.sin(Math.PI * ind) + konus.agiz * 0.006 - pop * 0.08 + nefes,
      yan: sal * 0.06 * tasi + lerp(0, -0.10, tasi),
      bukum: sal * 0.05 * tasi,
      gobek: lerp(1.0, 0.78, tasi) + nefes * 3,
      kat1: -0.02 * tasi, kat2: lerp(0.03, 0.10, tasi) + vurgu * 0.03,
      yukseklik: Math.abs(Math.sin(faz * TAU)) * 0.012 * yurur + 0.02 * Math.sin(Math.PI * ind) * (ind < 1 ? 1 : 0) + pop * 0.035,
      ayakSag: ayak(faz, -1), ayakSol: ayak(faz + 0.5, 1),
      yuz: {
        gx: lerp(0.25, 0.9, don) * (1 - pop) , gy: lerp(-0.1, 0.12, don) - pop * 0.9,
        kapak: lerp(0.22, 0.38, don) - pop * 0.3,
        kas: lerp(0.16, 0.0, don), kasY: lerp(0.5, 0.0, don) + vurgu * 0.45 + pop * 0.9,
        agiz: konus.agiz * 0.85, agizGen: lerp(0.8, 1, don) * (1 - konus.o * 0.3),
        kirp: kirpma(t, [0.62, tInd1 + 0.34, A.faturaBen - 0.28, A.faturaSon + 0.2]),
      },
      bantAci: -0.035 + sal * 0.02 * tasi,
    };
    return { p, tasi, ind, birak, faz, sal, don, pop };
  }

  function matDurum(t, f) {
    const { p, ind } = f;
    if (t >= tInd1) { // yerde
      const acik = t < A.matAc ? 0 : MAT_BOY * acilma((t - A.matAc) / ACILMA_SURE);
      const sek = t < A.matAc ? Math.exp(-(t - tInd1) * 16) * Math.abs(Math.sin((t - tInd1) * 26)) * 0.03 : 0;
      const anahtar = 'y' + acik.toFixed(4);
      if (D.matDurum !== anahtar) { mat.ayarla(acik, false, t < A.matAc ? 1 : 0); D.matDurum = anahtar; }
      mat.kok.position.set(KORIDOR_X, sek, MAT_Z); mat.kok.quaternion.identity();
      return;
    }
    if (D.matDurum !== 'm') { mat.ayarla(0, true, 1); D.matDurum = 'm'; }
    // taşıma: rulo dik, faturanın sol yanında; adımlarla sallanır
    const yer = dunyaya([0.40, 0.485 + p.yukseklik * 0.8 + 0.012 * f.sal, 0.04], p.pos, p.yon);
    _q1.setFromEuler(_e.set(0.06 * f.sal * f.tasi - 0.05, p.yon, 0.13 + 0.06 * f.sal * f.tasi, 'YXZ')).multiply(qZ90);
    const e = E.gir2(ind), hedef = [KORIDOR_X, mat.Rc, MAT_Z];
    mat.kok.position.set(lerp(yer[0], hedef[0], E.yum(ind)), lerp(yer[1], hedef[1], e) + Math.sin(Math.PI * ind) * 0.04, lerp(yer[2], hedef[2], E.yum(ind)));
    mat.kok.quaternion.copy(_q1).slerp(_q2.identity(), e);
  }

  function eller(t, f) {
    const { p, ind, birak, tasi } = f, hw = 0.25;
    // sol el ruloyu tutar: rulonun dünya konumundan kök uzayına
    const mp = mat.kok.position, tut = yerele([mp.x + 0.02, mp.y - 0.10 * (1 - ind) + 0.02, mp.z + mat.R * 0.92], p.pos, p.yon);
    const solSerbest = [hw + 0.06, 0.29 + p.yukseklik, 0.03], sagSerbest = [-hw - 0.06, 0.29 + p.yukseklik, 0.03];
    const denge = [-hw - 0.13, 0.66 + 0.06 * f.sal, -0.06];          // sağ kol dengeyi tutar
    const sagInd = [-0.02, 0.2, 0.3];                               // inerken sağ el de ruloya uzanır
    const kb = E.yum(birak);
    p.elSol = tut.map((v, i) => lerp(v, solSerbest[i], kb));
    let sag = denge.map((v, i) => lerp(v, sagInd[i], E.yum(oran(tInd0, tInd1 - 0.06, t))));
    p.elSag = sag.map((v, i) => lerp(v, sagSerbest[i], kb));
    p.dirsekSol = [0.8, -0.1 - 0.5 * kb, 0.7 - 1.0 * kb]; p.dirsekSag = [-0.9, -0.3, -0.4];
  }

  function egitmenDurum(t) {
    const gor = E.yum(oran(tInd1 - 0.02, tInd1 + 0.3, t));            // faturayı fark eder
    const salon = E.yum(oran(tBak0, tBak0 + 0.32, t)) * (1 - E.yum(oran(tBak1, tBak1 + 0.26, t)));
    const pop = E.cik(oran(A.matAc, A.matAc + 0.14, t));
    const umut = E.cik(oran(0.02, 0.36, t)) * (1 - gor);
    const konus = konusma(ve, t);
    const sor = E.yum(oran(A.egitmen - 0.1, A.egitmen + 0.25, t)) * (1 - E.yum(oran(A.egitmenSon, tInd1 + 0.2, t)));
    const nefes = Math.sin(t * 1.9 + 1) * 0.004;
    const kavus = E.geriHafif(oran(0.1, 0.48, t)) * (1 - 0.75 * E.yum(oran(tInd1 + 0.25, tInd1 + 1.2, t))) * (1 - pop);
    const p = {
      pos: E_YER, yon: -0.52,
      kalca: { y: -0.003 - 0.004 * sor + nefes - pop * 0.004, x: 0.012, yan: 0.03 - 0.02 * sor, don: 0.05 * sor, z: -0.04 * pop },
      govde: { egim: 0.03 + 0.10 * sor - 0.07 * gor * (1 - salon) - 0.10 * pop, yan: -0.07 * sor, don: 0.10 * sor + 0.16 * salon },
      ayakSag: [-0.085, 0, 0.02 - 0.05 * pop, 0], ayakSol: [0.095, 0, -0.03 - 0.02 * pop, 0],
      yuz: {
        gulus: lerp(0.5, 1.0, umut) - 0.9 * gor * (1 - salon * 0.3) - 0.2 * pop, mutlu: 0, allik: 0.6,
        kasY: 0.75 * umut + 0.35 * gor + 0.5 * pop, kasAci: 0.10 * umut + 0.22 * gor * (1 - pop),
        agiz: konus.agiz * 0.9 + pop * 0.55, o: konus.o * 0.5 + pop * 0.7, saskin: 0.3 * umut + 0.55 * gor * (1 - salon) * (1 - oran(tInd1 + 0.5, tInd1 + 1.3, t) * 0.6) + pop,
        kirp: kirpma(t, [0.78, tInd1 + 0.16, tInd1 + 0.95, tBak0 + 0.02, tBak1 + 0.04, A.matAc - 0.2]),
      },
    };
    // eller: umutla göğüs önünde kavuşur; fatura görününce yavaşça iner; mat fırlayınca havaya kalkar
    const kav = kavus, ys = 0.335 + 0.5;
    p.elSag = [lerp(-0.19, -0.035, kav) - 0.1 * pop, lerp(0.47, 0.74 + 0.02 * sor, kav) + 0.33 * pop, lerp(0.05, 0.19, kav) + 0.02 * pop];
    p.elSol = [lerp(0.19, 0.035, kav) + 0.1 * pop, lerp(0.47, 0.745 + 0.02 * sor, kav) + 0.31 * pop, lerp(0.05, 0.19, kav) + 0.02 * pop];
    p.avucSag = [1, 0.2, 0.3]; p.avucSol = [-1, 0.2, 0.3]; p.parmakSag = 0.35 - 0.3 * pop; p.parmakSol = 0.35 - 0.3 * pop;
    p.dirsekSag = [-1, -0.6, -0.3]; p.dirsekSol = [1, -0.6, -0.3];
    // bakış: önce mat (rulonun ortası), sonra faturanın yüzü; cümlenin sonunda boş salon; mat fırlayınca rulo
    const mp = mat.kok.position, fp = fatura.kok.position;
    const matBak = [mp.x, Math.max(0.2, mp.y), mp.z], yuzBak = [fp.x, 0.66, fp.z + 0.05], salonBak = [-0.6 + 0.5 * oran(tBak0, tBak1, t), 0.05, 1.6];
    const ruloBak = [KORIDOR_X, 0.1, MAT_Z + MAT_BOY * acilma((t - A.matAc) / ACILMA_SURE)];
    let h = matBak.map((v, i) => lerp(v, yuzBak[i], gor));
    h = h.map((v, i) => lerp(v, salonBak[i], salon));
    h = h.map((v, i) => lerp(v, ruloBak[i], pop));
    egitmen.bakis(p, h, 0.62);
    p.kafa[2] = -0.10 * sor + 0.05 * gor * (1 - salon);
    p.sacSalla = -0.25 * E.yum(oran(0, 0.3, t)) * (1 - oran(0.3, 0.8, t)) + 0.3 * pop * (1 - oran(A.matAc + 0.15, A.matAc + 0.6, t));
    return p;
  }

  function ciz(t) {
    D.sifirla(); S.guncelle(t);
    const f = faturaDurum(t);
    matDurum(t, f); eller(t, f);
    fatura.guncelle(f.p);
    egitmen.poz(egitmenDurum(t));
    D.lekeF.position.set(f.p.pos[0], 0.004, f.p.pos[2]); D.lekeE.position.set(E_YER[0], 0.004, E_YER[2]);
    // kapı yavaşça kapanır, zil sallanır
    S.kabuk.kapi.rotation.y = kf(t, [[0, 1.2], [1.7, 0.25, 'yum2'], [2.6, 0, 'cik']]); // dışarı açılır, yavaşça kapanır
    S.kabuk.zil.rotation.z = 0.5 * Math.exp(-1.9 * t) * Math.cos(TAU * 3.0 * t + 0.4);

    let odak;
    if (t >= tTek0 && t < tTek1) {
      // tek plan: fatura, tam karşıdan (kâğıdın baktığı yönden)
      const u = oran(tTek0, tTek1, t);
      const d = kameraKoy(kam, [0.86 - 0.05 * u, 0.60, 0.62 - 0.14 * u], [-0.31, 0.325, F_DUR[2]], 31, { t, sallanti: 0.004 });
      odak = [d, 1.2, 0.03, 0];
    } else if (t < tTek0) {
      // genel plan: ikili, hafif yaklaşma
      const u = E.cik2(oran(0, tTek0, t));
      const d = kameraKoy(kam, [-0.02, 0.80, 1.76 - 0.16 * u], [-0.02, 0.49, -2.2], 38.5, { t, sallanti: 0.005 });
      odak = [d * 0.93, 1.0, 0.03, 0];
    } else {
      // genel plan (alçak): bakışlar, sessizlik, matın fırlayışı
      const u = oran(tTek1, T1, t), pop = E.cik(oran(A.matAc, A.matAc + 0.5, t));
      const d = kameraKoy(kam, [-0.11, 0.64 + 0.03 * u, 1.70 - 0.10 * u], [-0.11, 0.50 - 0.14 * pop, -2.2], 39 + 2.5 * pop, { t, sallanti: 0.005 });
      odak = [d * lerp(0.93, 0.5, pop), 1.0, 0.03, 0];
    }
    return { gorunumler: [{ sahne: S.sahne, kamera: kam, odak }], ayar: { pozlama: 1.06, bloom: 0.5, vinyet: 0.34 } };
  }

  // mat inerken ve fırlarken hareket bulanıklığı
  const hareket = (t) => (t > tInd0 && t < tInd1 + 0.1) || t > A.matAc - 0.02 ? 4 : (t < tYuruSon ? 2 : 1);
  return { ad: 'acilis', t0: T0, t1: T1, ciz, hareket };
}
