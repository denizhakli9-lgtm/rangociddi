// 6. bölüm — bölünmüş ekran. Solda eğitmen, telefonla arayan mevcut müşterisinin randevusunu elle ekler;
// sağda yeni bir müşteri işletmeyi Rango'da keşfeder, randevu alır ve öder. Açıklamalar sırayla görünür:
// “Kendi randevun · Komisyon yok” / “Rango’nun kazandırdığı müşteri · %10 hizmet bedeli müşteriden”.
import * as THREE from 'three';
import { studyoKur, KORIDOR_X, MAT_Z, MAT_BOY } from './p1-acilis.js';
import { sokak } from './sokak.js';
import { kadro, sahneyeAl } from './kadro.js';
import { Telefon } from './esya.js';
import { aciklama, elleEkleKarti, EKLE, odemeKarti, ODEME } from './ekranlar.js';
import { kameraKoy, kirpma, telefonTut, ekranaDokun, dunyaya } from './oyun.js';
import { lerp, clamp, oran, E } from './arac.js';

export function kur(ctx) {
  const { K } = ctx, A = K.an, [T0, T1] = K.kes.bolme;
  const D = studyoKur(ctx), { egitmen } = D, S = sokak(ctx), yeni = kadro(ctx).yeni;
  const telE = new Telefon(), telY = new Telefon({ renk: '#2A3A4A' });
  D.S.sahne.add(telE.kok); D.ek.push(telE.kok); S.sahne.add(telY.kok); S.ek.push(telY.kok);
  const kamL = new THREE.PerspectiveCamera(30, 0.28, 0.1, 80), kamR = new THREE.PerspectiveCamera(30, 0.28, 0.1, 80);
  const EP = [0.3, 0, -0.6], EY = 0.1, YP = [0.2, 0, 1.25], YY = -0.08;

  // —— zamanlar ——
  const tIndir = A.a5 + 0.42, tEkle = A.a5 + 1.0;                                  // telefonu kulaktan indirir / "Randevu ekle"
  const tAcik1 = A.a5Komisyonsuz - 0.06;                                           // 1. açıklama
  const tSag = A.a5Yalnizca - 0.05;                                                // sağ taraf öne çıkar
  const tAl = A.a5Rangodan + 0.3, tOde = A.a5Odeme + 0.3;                          // "Randevu al" / ödeme
  const tAcik2 = A.a5Musteriden - 0.06, tBedel = A.a5Yuzde - 0.05;                 // 2. açıklama / %10 vurgusu

  function solCiz(t) {
    D.sifirla(); D.S.guncelle(t); telE.kok.visible = true;
    D.fatura.kok.visible = false; D.lekeF.visible = false;
    if (D.matDurum !== 'acik') { D.mat.ayarla(MAT_BOY, false, 0); D.matDurum = 'acik'; }
    D.mat.kok.position.set(KORIDOR_X, 0, MAT_Z); D.mat.kok.quaternion.identity();
    D.lekeE.position.set(EP[0], 0.004, EP[2]);
    const ind = E.yum(oran(tIndir, tIndir + 0.42, t)), eklendi = E.cik(oran(tEkle + 0.05, tEkle + 0.35, t));
    const nefes = Math.sin(t * 2) * 0.003;
    const p = { pos: EP, yon: EY, kalca: { yan: 0.03, y: nefes }, govde: { egim: 0.02 + 0.06 * ind, yan: -0.05 * (1 - ind), don: 0.04 }, ayakSag: [-0.09, 0, 0.02, 0], ayakSol: [0.09, 0, -0.02, 0] };
    // telefon: kulakta → göğüs önünde
    const kulak = [-0.152, 1.025, 0.1], onde = [-0.04, 0.8 + nefes, 0.25];
    const pk = kulak.map((v, i) => lerp(v, onde[i], ind));
    const n = [lerp(0.8, 0.08, ind), lerp(0.05, 0.72, ind), lerp(-0.6, -0.69, ind)], uy = [lerp(-0.3, 0, ind), lerp(0.85, 0.68, ind), lerp(-0.4, 0.73, ind)];
    const eks = telefonTut(p, telE, pk, n, uy, { el: 'Sag', kivir: lerp(0.5, 0.14, ind) });
    if (ind > 0.6) { const u = oran(tEkle - 0.17, tEkle + 0.15, t), dk = u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0; ekranaDokun(p, pk, eks, 0.0, -0.045, 0.02 * (1 - dk), { el: 'Sol' }); }
    else { p.elSol = [0.2, 0.52, 0.06]; p.dirsekSol = [1, -0.4, -0.4]; }
    const tamam = E.geriHafif(oran(tEkle + 0.3, tEkle + 0.62, t)) * (1 - E.yum(oran(tSag - 0.1, tSag + 0.3, t)));
    if (tamam > 0.01) { const h = [0.2, 1.0, 0.16]; p.elSol = p.elSol.map((v, i) => lerp(v, h[i], tamam)); p.avucSol = [0, 0.1, 1]; p.parmakSol = lerp(0.2, 0.05, tamam); p.isaretSol = 0; p.dirsekSol = [1, -0.8, -0.1]; }
    const tw = dunyaya(pk, EP, EY);
    const konus = ind < 0.3 ? Math.abs(Math.sin(t * 9.5)) * (0.35 + 0.3 * Math.sin(t * 3.1)) * (1 - oran(tIndir - 0.25, tIndir, t)) : 0;
    const kameraya = E.yum(oran(tAcik1 + 0.05, tAcik1 + 0.4, t));
    const kpL = [0.16, 0.9, 4.22 - 0.22 * E.yum(oran(T0, T1, t))]; // kameranın bu karedeki yeri (kamera aşağıda yerleştirilir; önceki kareden okunmaz)
    egitmen.bakis(p, ind < 0.5 ? [EP[0] + 1.2, 1.0, EP[2] + 3] : kameraya > 0.5 ? kpL : [tw[0], tw[1], tw[2]], 0.62);
    if (ind < 0.5) p.kafa[2] = -0.12 * (1 - ind) + 0.05 * Math.sin(t * 4.2) * (1 - ind);
    p.yuz = { ...p.yuz, gulus: 0.6 + 0.4 * eklendi, agiz: konus + 0.3 * kameraya, kasY: 0.3 + 0.3 * eklendi, mutlu: kameraya > 0.8 ? 1 : 0, kirp: kirpma(t, [T0 + 0.6, tEkle + 0.5, tSag + 1.2, tSag + 3.6, tSag + 5.9]) };
    egitmen.poz(p);
    const u = E.yum(oran(T0, T1, t));
    const d = kameraKoy(kamL, kpL, [0.3, 0.79, -0.6], 30, { t, sallanti: 0.003 });
    return { sahne: D.S.sahne, kamera: kamL, alan: [0, 0, 0.5, 1], odak: [d, 1.4, 0.03, 0] };
  }

  function sagCiz(t) {
    S.sifirla(); sahneyeAl(S.sahne, yeni); telY.kok.visible = true;
    const aktif = E.yum(oran(tSag, tSag + 0.4, t)), odendi = E.cik(oran(tOde + 0.05, tOde + 0.4, t));
    const nefes = Math.sin(t * 2.1 + 1) * 0.003;
    const p = { pos: YP, yon: YY, kalca: { yan: -0.03, y: nefes }, govde: { egim: 0.07 - 0.05 * odendi, don: -0.03 }, ayakSag: [-0.09, 0, 0.03, 0], ayakSol: [0.09, 0, -0.02, 0], ayakYonSol: 0.25 };
    const pk = [0.06, 0.8 + nefes + 0.02 * odendi, 0.26];
    const eks = telefonTut(p, telY, pk, [-0.1, 0.74, -0.66], [0, 0.66, 0.75]);
    let kalk = 0.02, sy = -0.02;
    for (const td of [tSag + 0.55, tAl, tOde]) { const u = oran(td - 0.17, td + 0.15, t); if (u > 0 && u < 1) { kalk = 0.02 * (1 - Math.sin(Math.PI * u)); sy = -0.05; } }
    // aramadan önce ekranda parmağıyla gezinir
    if (t < tSag) { const k = t * 1.3; sy = -0.02 + 0.03 * Math.sin(k); kalk = 0.006; }
    ekranaDokun(p, pk, eks, 0.003, sy, kalk);
    if (odendi > 0) { const yum = [-0.21, 1.0 + 0.05 * Math.sin(Math.PI * oran(tOde + 0.08, tOde + 0.5, t)), 0.16]; const s = odendi * (1 - 0.35 * E.yum(oran(tOde + 0.9, tOde + 1.3, t)));
      p.elSag = p.elSag.map((v, i) => lerp(v, yum[i], s)); p.isaretSag = 1 - s; p.parmakSag = lerp(0.2, 0.95, s); if (s > 0.5) p.avucSag = [0.6, 0, 0.3]; }
    const tw = dunyaya(pk, YP, YY), bakKam = E.yum(oran(tOde + 0.25, tOde + 0.6, t));
    const kpR = [0.46, 0.9, 6.07 - 0.22 * E.yum(oran(T0, T1, t))];
    yeni.bakis(p, bakKam > 0.5 ? kpR : [tw[0], tw[1] + 0.02, tw[2]], 0.62);
    p.yuz = { ...p.yuz, gulus: 0.4 + 0.6 * odendi, agiz: 0.4 * bakKam, kasY: 0.2 + 0.5 * Math.sin(Math.PI * oran(tSag + 0.6, tSag + 1.4, t)) + 0.3 * odendi, mutlu: bakKam > 0.8 ? 1 : 0, kapak: 0.1 * (1 - odendi),
      kirp: kirpma(t, [T0 + 1.1, T0 + 2.5, tSag + 0.9, tAl + 0.5, tOde + 1.9]) };
    yeni.poz(p);
    const u = E.yum(oran(T0, T1, t));
    const d = kameraKoy(kamR, kpR, [0.2, 0.79, 1.25], 30, { t, sallanti: 0.003 });
    return { sahne: S.sahne, kamera: kamR, alan: [0.5, 0, 1, 1], odak: [d, 1.2, 0.03, 0], aktif };
  }

  function ciz(t) {
    const sol = solCiz(t), sag = sagCiz(t), aktif = sag.aktif;
    const ui = (a) => {
      a.kullan(); const g = a.g;
      // öne çıkmayan yarı hafifçe kararır; sonda iki yarı da aydınlanır (karşılaştırma)
      const son = E.yum(oran(tBedel + 0.7, tBedel + 1.2, t));
      const solKar = 0.36 * aktif * (1 - son), sagKar = 0.42 * (1 - aktif);
      if (solKar > 0.005) { g.fillStyle = `rgba(8,8,8,${solKar})`; g.fillRect(0, 0, 540, 1920); }
      if (sagKar > 0.005) { g.fillStyle = `rgba(8,8,8,${sagKar})`; g.fillRect(540, 0, 540, 1920); }
      g.fillStyle = '#080808'; g.fillRect(535, 0, 10, 1920); g.fillStyle = 'rgba(212,175,55,0.9)'; g.fillRect(539, 0, 2, 1920);
      // küçük kartlar (telefon ekranlarının büyütülmüş hâli)
      const KY = 872, kg = E.geriHafif(oran(T0 + 0.1, T0 + 0.42, t));
      a.ile({ alfa: clamp(kg * 2.5) * lerp(1, 0.8, aktif * (1 - son)), x: 68, y: KY + (1 - kg) * 40, olcek: lerp(0.8, 1, kg), merkez: [220, 105] }, () => elleEkleKarti(a, EKLE.w, EKLE.h, { cal: oran(T0, tIndir, t), eklendi: oran(tEkle, tEkle + 0.3, t), dok: [[...EKLE.dugme, oran(tEkle - 0.02, tEkle + 0.34, t)]] }));
      const sg = E.geriHafif(oran(tSag + 0.3, tSag + 0.62, t));
      if (sg > 0) a.ile({ alfa: clamp(sg * 2.5), x: 572, y: KY + (1 - sg) * 40, olcek: lerp(0.8, 1, sg), merkez: [220, 105] }, () => odemeKarti(a, ODEME.w, ODEME.h, { asama: E.yum(oran(tAl + 0.06, tAl + 0.34, t)), bedel: oran(tBedel, tBedel + 0.5, t), odendi: oran(tOde, tOde + 0.3, t),
        dok: [[...ODEME.dugme, oran(tAl - 0.02, tAl + 0.34, t)], [...ODEME.dugme, oran(tOde - 0.02, tOde + 0.34, t)]] }));
      // açıklamalar: önce soldaki, sonra sağdaki
      const u1 = oran(tAcik1, tAcik1 + 0.36, t), u2 = oran(tAcik2, tAcik2 + 0.36, t);
      if (u1 > 0) aciklama(a, 65, 292, 760, [['Kendi randevun · Komisyon yok', false]], u1, { boyut: 46, ok: 185, altinKelime: 'Komisyon yok' });
      if (u2 > 0) aciklama(a, 255, 409, 760, [['Rango’nun kazandırdığı müşteri ·', false], ['%10 hizmet bedeli müşteriden', true]], u2, { boyut: 39, ok: 895 });
    };
    return { gorunumler: [sol, sag], ayar: { pozlama: 1.04, bloom: 0.45, vinyet: 0.3, bolX: 0.5 }, ui };
  }
  return { ad: 'bolme', t0: T0, t1: T1, ciz, hareket: () => 1 };
}
