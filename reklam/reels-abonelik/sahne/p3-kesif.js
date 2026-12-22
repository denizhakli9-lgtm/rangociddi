// 3. bölüm — keşif. Aynı mahalleden Deniz telefonunda pilates dersi arar, açılıştaki stüdyoyu bulur ve saat seçer;
// rezervasyon eğitmenin telefonuna düşer. Ardından hızlı geçişler: gitar öğretmeni ikinci sandalyeyi çeker,
// tırnak stüdyosunda müşteri kartelâdan renk seçer. Üstte: “Rango’da ücretsiz listelen.”
import * as THREE from 'three';
import { sokak } from './sokak.js';
import { kadro, sahneyeAl } from './kadro.js';
import { studyoKur, KORIDOR_X, MAT_Z, MAT_BOY } from './p1-acilis.js';
import { Telefon } from './esya.js';
import { aramaKarti, ARAMA, bildirimKarti, listelenYazisi } from './ekranlar.js';
import { kameraKoy, kirpma, telefonTut, ekranaDokun, dunyaya } from './oyun.js';
import { lerp, clamp, oran, E, V, gurultu } from './arac.js';

export async function kur(ctx) {
  const { K } = ctx, A = K.an, [T0, T1] = K.kes.kesif;
  const tB = Math.min(A.a2Arayan + 0.45, T1 - 3.3), tC = lerp(tB, T1, 0.3), tD = lerp(tB, T1, 0.65);
  const kam = new THREE.PerspectiveCamera(30, 9 / 16, 0.1, 80);
  const _v = new THREE.Vector3();
  const zarfU = (t, t0, sure) => oran(t0, t0 + sure, t);

  // ———————————————————————————— 3a: sokak ————————————————————————————
  const S = sokak(ctx), Kd = kadro(ctx), deniz = Kd.deniz, tel = new Telefon({ renk: '#E9E2D6' });
  S.sahne.add(tel.kok); S.ek.push(tel.kok);
  const DP = [0.4, 0, 1.32], DY = -0.3;
  const tYaz0 = A.a2Pilates - 0.42, tYaz1 = A.a2Pilates + 0.3, tSonuc = tYaz1 + 0.05;
  const tSaat = Math.min(A.a2Tirnak + 0.38, tB - 0.75), tBas = tSaat + 0.3, tTamam = tBas + 0.05;
  const KX = 65, KY = 440; // arama kartının yeri (tasarım pikseli)

  function sokakCiz(t) {
    S.sifirla(); sahneyeAl(S.sahne, deniz); tel.kok.visible = true;
    const sevinc = E.cik(oran(tTamam + 0.03, tTamam + 0.3, t));
    const p = { pos: DP, yon: DY, kalca: { yan: 0.035, x: 0.012, don: 0.04 }, govde: { egim: 0.07 - 0.05 * sevinc, don: -0.03, yan: -0.02 },
      ayakSag: [-0.09, 0, 0.0, 0], ayakSol: [0.085, 0, 0.05, 0], ayakYonSol: 0.3 };
    const nefes = Math.sin(t * 2.2) * 0.003;
    const pk = [0.065, 0.8 + nefes + 0.02 * sevinc, 0.262];
    const eks = telefonTut(p, tel, pk, [-0.12, 0.74, -0.66], [0, 0.66, 0.75]);
    // parmak: yazarken ekranın altında gezinir, sonra saat ve düğmeye dokunur
    const yaziyor = t > tYaz0 && t < tYaz1;
    let sx = 0.004, sy = -0.035, kalk = 0.016;
    if (yaziyor) { const k = (t - tYaz0) * 9; sx = (gurultu(Math.floor(k) * 1.7, 5)) * 0.05; sy = -0.05 + gurultu(Math.floor(k) * 2.3, 6) * 0.012; kalk = 0.004 + 0.014 * Math.abs(Math.sin(k * Math.PI)); }
    const dok = (tt) => { const u = oran(tt - 0.16, tt + 0.14, t); return u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0; };
    const d1 = dok(tSaat), d2 = dok(tBas);
    if (d1 > 0) { sx = lerp(sx, 0.0, d1); sy = lerp(sy, -0.035, d1); kalk = lerp(kalk, 0, d1); }
    if (d2 > 0 || t > tSaat + 0.14) { sy = lerp(sy, -0.058, clamp(d2 + oran(tSaat + 0.14, tBas - 0.1, t))); kalk = lerp(kalk, 0, d2); }
    ekranaDokun(p, pk, eks, sx, sy, kalk);
    if (sevinc > 0) { // küçük bir "oldu!" sevinci: sağ el yumruk olup kalkar
      const yum = [-0.2, 0.86 + 0.06 * Math.sin(Math.PI * oran(tTamam + 0.05, tTamam + 0.4, t)), 0.2];
      p.elSag = p.elSag.map((v, i) => lerp(v, yum[i], sevinc)); p.isaretSag = 1 - sevinc; p.parmakSag = lerp(0.2, 0.95, sevinc); p.avucSag = [0.6, 0, 0.3];
    }
    const tw = dunyaya(pk, DP, DY);
    deniz.bakis(p, sevinc > 0.5 ? [-0.9, 1.15, 4.4] : [tw[0], tw[1] + 0.02, tw[2]], lerp(0.62, 0.75, sevinc));
    p.yuz = { ...p.yuz, kirp: kirpma(t, [T0 + 0.9, T0 + 2.3, tTamam + 0.08]), kapak: 0.12 * (1 - sevinc), gulus: lerp(0.35, 1, sevinc), mutlu: sevinc > 0.75 ? 1 : 0, agiz: 0.5 * sevinc, kasY: 0.5 * sevinc };
    deniz.poz(p);
    const u = E.yum(oran(T0, tB, t));
    const d = kameraKoy(kam, [-0.86 + 0.1 * u, 0.95, 4.5 - 0.22 * u], [0.3, 0.9, 1.0], 30, { t, sallanti: 0.004 });
    const ui = (a) => {
      a.kullan();
      const gir = E.geriHafif(oran(T0 + 0.02, T0 + 0.34, t));
      kam.updateMatrixWorld(true); const o = a.izdusur(kam, tel.kok.getWorldPosition(_v)).map((v) => v / a.k);
      const cip = [E.yum(oran(A.a2Pilates - 0.1, A.a2Pilates + 0.12, t)), Math.sin(Math.PI * zarfU(t, A.a2Gitar - 0.05, 0.55)), Math.sin(Math.PI * zarfU(t, A.a2Tirnak - 0.05, 0.55))];
      a.ile({ alfa: clamp(gir * 2.5), x: lerp(o[0] - KX - 240, 0, gir), y: lerp(o[1] - KY - 310, 0, gir), olcek: lerp(0.15, 1, gir), merkez: [KX + 240, KY + 310] }, () => {
        a.ile({ x: KX, y: KY }, () => aramaKarti(a, ARAMA.w, ARAMA.h, { yazi: oran(tYaz0, tYaz1, t), cip, sonuc: oran(tSonuc, tSonuc + 0.34, t),
          saat: oran(tSaat, tSaat + 0.08, t), tamam: oran(tTamam, tTamam + 0.3, t), dok: [[...ARAMA.saat, oran(tSaat - 0.02, tSaat + 0.36, t)], [...ARAMA.dugme, oran(tBas - 0.02, tBas + 0.36, t)]] }));
      });
    };
    return { gorunumler: [{ sahne: S.sahne, kamera: kam, odak: [d - 0.25, 1.1, 0.03, 0] }], ayar: { pozlama: 0.96, bloom: 0.4, vinyet: 0.3, kontrast: 0.42, doygunluk: 1.12 }, ui };
  }

  // ———————————————————————————— 3b: stüdyo, eğitmenin telefonu ————————————————————————————
  const D = studyoKur(ctx), tel2 = new Telefon();
  D.S.sahne.add(tel2.kok); D.ek.push(tel2.kok);
  const EP = [0.52, 0, -0.75], EY = -0.12;
  function studyoCiz(t) {
    D.sifirla(); D.S.guncelle(t); tel2.kok.visible = true;
    D.fatura.kok.visible = false; D.lekeF.visible = false;
    // mat açık duruyor
    const anahtar = 'acik'; if (D.matDurum !== anahtar) { D.mat.ayarla(MAT_BOY, false, 0); D.matDurum = anahtar; }
    D.mat.kok.position.set(KORIDOR_X, 0, MAT_Z); D.mat.kok.quaternion.identity();
    D.lekeE.position.set(EP[0], 0.004, EP[2]);
    const gel = E.cik(oran(tB + 0.12, tB + 0.42, t)), u = oran(tB, tC, t);
    const p = { pos: EP, yon: EY, kalca: { yan: -0.03, y: 0.012 * Math.sin(Math.PI * oran(tB + 0.2, tB + 0.6, t)) }, govde: { egim: 0.06 - 0.06 * gel, don: 0.05 },
      ayakSag: [-0.09, 0, 0.02, 0], ayakSol: [0.09, 0, -0.02, 0] };
    const pk = [-0.05, 0.8 + 0.03 * gel, 0.25];
    telefonTut(p, tel2, pk, [0.1, 0.72, -0.68], [0, 0.68, 0.73], { el: 'Sag' });
    p.elSol = [lerp(0.19, 0.075, gel), lerp(0.56, 0.9, gel), lerp(0.1, 0.125, gel)]; p.dirsekSol = [1, -0.5, -0.2]; p.parmakSol = lerp(0.3, 0.08, gel); p.avucSol = [-0.2, -0.1, -1];
    const tw = dunyaya(pk, EP, EY);
    D.egitmen.bakis(p, [tw[0], tw[1], tw[2]], 0.62);
    p.yuz = { ...p.yuz, kirp: kirpma(t, [tB + 0.16]), gulus: lerp(0.3, 1, gel), agiz: 0.55 * gel, kasY: 0.9 * gel, saskin: 0.6 * Math.sin(Math.PI * clamp(gel * 1.2)), mutlu: 0 };
    D.egitmen.poz(p);
    const d = kameraKoy(kam, [-0.2 + 0.04 * u, 0.98, 2.05 - 0.1 * u], [0.44, 0.985, -0.75], 30, { t, sallanti: 0.003 });
    const ui = (a) => {
      a.kullan(); kam.updateMatrixWorld(true);
      const o = a.izdusur(kam, tel2.kok.getWorldPosition(_v)).map((v) => v / a.k), g = E.geriHafif(oran(tB + 0.08, tB + 0.38, t));
      const bx = 130, by = 312;
      a.ile({ alfa: clamp(g * 2.5), x: lerp(o[0] - bx - 410, 0, g), y: lerp(o[1] - by - 95, 0, g), olcek: lerp(0.12, 1, g), merkez: [bx + 410, by + 95] }, () => a.ile({ x: bx, y: by }, () => bildirimKarti(a, 820, 190)));
    };
    return { gorunumler: [{ sahne: D.S.sahne, kamera: kam, odak: [d, 1.3, 0.03, 0] }], ayar: { pozlama: 1.04, bloom: 0.5, vinyet: 0.32 }, ui };
  }

  // ———————————————————————————— 3c, 3d: hızlı geçişler ————————————————————————————
  const cek = await import('./cekimler.js').catch(() => null);
  const gitar = cek ? cek.gitarSandalyeCekimi(ctx) : null, tirnak = cek ? cek.tirnakCekimi(ctx) : null;
  const TG = { t0: tC, t1: tD }, TT = { t0: tD, t1: T1, sec: tD + (T1 - tD) * 0.52 };
  const yaziUi = (t) => (a) => { a.kullan(); listelenYazisi(a, 540, 352, oran(tC + 0.1, tC + 0.5, t)); };
  const sar = (s, t) => ({ gorunumler: [{ sahne: s.sahne, kamera: s.kamera, odak: s.odak }], ayar: s.ayar, ui: yaziUi(t) });

  const planlar = [
    { ad: 'kesif-sokak', t0: T0, t1: tB, ciz: sokakCiz, hareket: (t) => (t < T0 + 0.3 ? 2 : 1) },
    { ad: 'kesif-studyo', t0: tB, t1: tC, ciz: studyoCiz, hareket: () => 1 },
  ];
  if (gitar) planlar.push({ ad: 'kesif-gitar', t0: tC, t1: tD, ciz: (t) => sar(gitar.ciz(t, TG), t), hareket: () => 2 });
  if (tirnak) planlar.push({ ad: 'kesif-tirnak', t0: tD, t1: T1, ciz: (t) => sar(tirnak.ciz(t, TT), t), hareket: () => 1 });
  if (!gitar) planlar[1].t1 = T1;
  return planlar;
}
