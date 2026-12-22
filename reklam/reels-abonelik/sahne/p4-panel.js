// 4. bölüm — işletme paneli. Eğitmen ders arasında pilates topuna oturup paneli açar: aynı takvimde önce kendi
// eklediği “Elif · 14.00”, sonra “Deniz · 15.00 · Rango’dan”; ikinci derse ekip arkadaşını atar; günlük gelir ve
// giderine bakar; müşterilerine “Cumartesi sabah grubu açıldı” bildirimini gönderir. Her eylem anlatıcının
// ilgili sözüne oturur. Panel yazıları keskin grafik katmanıdır; altında eğitmenin yüzü görünür.
import * as THREE from 'three';
import { studyoKur, KORIDOR_X, MAT_Z, MAT_BOY } from './p1-acilis.js';
import { M, ag, leke } from './setler.js';
import { Telefon } from './esya.js';
import { PANEL, panelTakvim, TAKVIM, panelGelir, panelBildirim, BILDIRIM, panelOzet } from './ekranlar.js';
import { kameraKoy, kirpma, telefonTut, ekranaDokun, dunyaya } from './oyun.js';
import { lerp, clamp, oran, E, V } from './arac.js';

export function kur(ctx) {
  const { K } = ctx, A = K.an, [T0, T1] = K.kes.panel;
  const D = studyoKur(ctx), { S, egitmen } = D;
  const tel = new Telefon();
  // oturduğu pilates topu
  const TOP_R = 0.172, BP = [0.46, 0, -0.72], BY = -0.08;
  const top = ag(new THREE.SphereGeometry(TOP_R, 48, 32), M('#F9C49A', 0.42), null); top.position.set(BP[0], TOP_R, BP[2] - 0.045);
  const topLeke = leke(S.sahne, BP[0], BP[2] - 0.045, TOP_R * 1.05, TOP_R * 1.05, 0.5);
  S.sahne.add(tel.kok, top); D.ek.push(tel.kok, top, topLeke);
  const kam = new THREE.PerspectiveCamera(30, 9 / 16, 0.1, 80), _v = new THREE.Vector3();

  // —— zamanlar ——
  const tGelir = A.a3Gelir - 0.1, tBild = A.a3Musteri - 0.1, tOzet = A.a3Hepsi - 0.06;
  const tAta = A.a3Ekip - 0.2, tSec = A.a3Ekip + 0.18, tKapat = tSec + 0.16;
  const tYaz0 = tBild + 0.1, tYaz1 = Math.max(tYaz0 + 0.5, A.a3Bildirim + 0.28), tGon = A.a3Gonder - 0.3;
  const dokunuslar = [A.a3 + 0.1, A.a3Rangodan + 0.05, tAta, tSec, tGelir + 0.2, tGon, A.a3Aylik];
  const KX = 65, KY = 612;

  function egitmenPoz(t, bolum) {
    const zip = Math.sin(t * Math.PI * 2 * 1.05), b = 0.008 * zip;
    top.scale.set(1.05 - b * 1.6, 0.9 + b * 3, 1.05 - b * 1.6); top.position.y = TOP_R * (0.9 + b * 3);
    const son = bolum === 3 ? E.yum(oran(A.a3Yok - 0.1, A.a3Yok + 0.3, t)) : 0;                 // sonda başını kaldırıp gülümser
    const onay = bolum === 0 ? Math.sin(Math.PI * oran(A.a3Ayni + 0.05, A.a3Ayni + 0.7, t)) : 0; // "aynı takvimde": memnun baş sallama
    const p = { pos: BP, yon: BY, kalca: { y: -0.5 + 2 * TOP_R * 0.9 + 0.052 + b * 3, egim: -0.05, z: -0.02 }, govde: { egim: 0.13 - 0.1 * son, don: 0.03 * zip * 0.3 },
      ayakSag: [-0.115, 0, 0.215, 0], ayakSol: [0.115, 0, 0.215, 0], ayakYonSag: -0.22, ayakYonSol: 0.22, dizSag: [-0.3, 0.5, 1], dizSol: [0.3, 0.5, 1], sacSalla: -0.25 * b * 30 };
    const pk = [-0.045, p.kalca.y + 0.5 + 0.27 + 0.03 * son, 0.235];
    const eks = telefonTut(p, tel, pk, [0.08, 0.7, -0.7], [0, 0.7, 0.72], { el: 'Sag' });
    // sol el: dokunuş anlarında ekrana iner
    let kalk = 0.022, sx = 0.0, sy = -0.02;
    for (const [i, td] of dokunuslar.entries()) { const u = oran(td - 0.17, td + 0.15, t); if (u > 0 && u < 1) { kalk = lerp(kalk, 0, Math.sin(Math.PI * u)); sx = (i % 3 - 1) * 0.012; sy = -0.03 + (i % 2) * 0.03; } }
    if (bolum === 2 && t > tYaz0 && t < tYaz1) { const k = (t - tYaz0) * 9; kalk = 0.004 + 0.014 * Math.abs(Math.sin(k * Math.PI)); sx = Math.sin(Math.floor(k) * 2.4) * 0.022; sy = -0.05; }
    ekranaDokun(p, pk, eks, sx, sy, kalk, { el: 'Sol' });
    const tw = dunyaya(pk, BP, BY);
    egitmen.bakis(p, son > 0.5 ? [kam.position.x, kam.position.y + 0.05, kam.position.z] : [tw[0], tw[1] + 0.03, tw[2]], lerp(0.6, 0.8, son));
    p.kafa[1] += 0.1 * onay; p.kafa[2] = 0.05 * Math.sin(t * 0.9);
    const sevinc = bolum === 2 ? E.cik(oran(tGon + 0.1, tGon + 0.4, t)) : 0;
    p.yuz = { ...p.yuz, kirp: kirpma(t, [T0 + 0.7, T0 + 2.6, tGelir + 0.5, tBild + 0.9, tOzet + 0.6, A.a3Yok + 0.02]), kapak: 0.1 * (1 - son),
      gulus: 0.45 + 0.3 * onay + 0.55 * son + 0.3 * sevinc, kasY: 0.35 * onay + 0.5 * son + 0.4 * sevinc, agiz: 0.45 * son, mutlu: son > 0.8 ? 1 : 0 };
    egitmen.poz(p);
    return tw;
  }

  // dört plan: aynı oturuş, farklı kamera açıları
  // Kadraj: yüz üstte, panel kartı göğüs hizasında (telefonun büyütülmüş ekranı), altyazı kartın altında.
  const KAMERALAR = [
    (u) => [[-0.38 + 0.05 * u, 0.62, 2.83 - 0.16 * u], [0.46, 0.353, -0.72]],
    (u) => [[2.59 - 0.05 * u, 0.66, 2.24 - 0.12 * u], [0.5, 0.353, -0.74]],
    (u) => [[-1.51 + 0.07 * u, 0.5, 2.37 - 0.1 * u], [0.42, 0.353, -0.72]],
    (u) => [[0.3, 0.66, 2.95 + 0.14 * u], [0.46, 0.353, -0.72]],
  ];

  function plan(bolum, t0, t1) {
    function ciz(t) {
      D.sifirla(); S.guncelle(t); tel.kok.visible = top.visible = topLeke.visible = true;
      D.fatura.kok.visible = false; D.lekeF.visible = false; D.lekeE.visible = false;
      if (D.matDurum !== 'acik') { D.mat.ayarla(MAT_BOY, false, 0); D.matDurum = 'acik'; }
      D.mat.kok.position.set(KORIDOR_X, 0, MAT_Z); D.mat.kok.quaternion.identity();
      const u = oran(t0, t1, t), [kp, kh] = KAMERALAR[bolum](E.yum(u));
      const d = kameraKoy(kam, kp, kh, 30, { t, sallanti: 0.0025 });
      egitmenPoz(t, bolum);
      const ui = (a) => {
        a.kullan(); kam.updateMatrixWorld(true);
        const o = a.izdusur(kam, tel.kok.getWorldPosition(_v)).map((v) => v / a.k);
        const cx = KX + PANEL.w / 2, cy = KY + PANEL.h / 2;
        const g = bolum === 0 ? E.geriHafif(oran(T0 + 0.02, T0 + 0.34, t)) : 1;
        const kes = bolum > 0 ? E.cik(oran(t0, t0 + 0.16, t)) : 1; // plan değişince kart hafifçe yerine oturur
        a.ile({ alfa: clamp(g * 2.5), x: lerp(o[0] - cx, 0, g), y: lerp(o[1] - cy, 0, g) + (1 - kes) * 14, olcek: lerp(0.12, 1, g) * lerp(0.975, 1, kes), merkez: [cx, cy] }, () => a.ile({ x: KX, y: KY }, () => {
          if (bolum === 0) {
            const menuAc = E.cik(oran(tAta + 0.06, tAta + 0.28, t)) * (1 - oran(tKapat, tKapat + 0.14, t));
            panelTakvim(a, PANEL.w, PANEL.h, { elif: oran(A.a3 + 0.04, A.a3 + 0.4, t), deniz: oran(A.a3Rangodan - 0.06, A.a3Rangodan + 0.3, t), ayni: oran(A.a3Ayni - 0.05, A.a3Ayni + 0.75, t),
              menu: menuAc, sec: oran(tSec, tSec + 0.1, t), atandi: oran(tKapat - 0.1, tKapat + 0.3, t),
              dok: [[...TAKVIM.ata, oran(tAta - 0.02, tAta + 0.34, t)], [...TAKVIM.zeynep, oran(tSec - 0.02, tSec + 0.3, t)]] });
          } else if (bolum === 1) panelGelir(a, PANEL.w, PANEL.h, { gir: oran(t0, t0 + 0.55, t), say: oran(t0 + 0.08, t0 + 0.85, t) });
          else if (bolum === 2) panelBildirim(a, PANEL.w, PANEL.h, { yazi: oran(tYaz0, tYaz1, t), bas: oran(tGon - 0.05, tGon + 0.2, t), gitti: oran(tGon + 0.04, tGon + 0.3, t), dok: [[...BILDIRIM.dugme, oran(tGon - 0.02, tGon + 0.34, t)]] });
          else panelOzet(a, PANEL.w, PANEL.h, { kutu: oran(t0 + 0.02, t0 + 0.8, t), abone: oran(A.a3Aylik - 0.22, A.a3Aylik + 0.12, t), yok: oran(A.a3Yok - 0.1, A.a3Yok + 0.3, t) });
        }));
        // gönderilen bildirimler: düğmeden müşterilere doğru uçan kâğıt uçaklar
        if (bolum === 2 && t > tGon + 0.05) {
          for (let i = 0; i < 5; i++) {
            const uu = oran(tGon + 0.05 + i * 0.045, tGon + 0.5 + i * 0.045, t); if (uu <= 0 || uu >= 1) continue;
            const e = E.cik(uu), x0 = KX + BILDIRIM.dugme[0], y0 = KY + BILDIRIM.dugme[1], x1 = [1120, 980, 1140, 860, 1060][i], y1 = [470, 130, 250, 50, 10][i];
            const bx = lerp(x0, x1, e), by = lerp(y0, y1, e) - Math.sin(Math.PI * e) * 70, aci = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 4;
            a.ile({ alfa: Math.min(1, uu * 8) * (1 - oran(0.7, 1, uu)), donme: aci * 0.6 - 0.2, merkez: [bx, by], olcek: lerp(0.9, 1.5, e) }, () => { a.daire(bx, by, 30, { dolgu: 'rgba(8,8,8,0.85)', cizgi: 'rgba(212,175,55,0.7)', kalinlik: 2 }); a.simge('gonder', bx - 18, by - 17, 34, '#D4AF37', 2.6); });
          }
        }
      };
      return { gorunumler: [{ sahne: S.sahne, kamera: kam, odak: [d, 1.5, 0.03, 0] }], ayar: { pozlama: 1.04, bloom: 0.5, vinyet: 0.34 }, ui };
    }
    return { ad: 'panel-' + ['takvim', 'gelir', 'bildirim', 'ozet'][bolum], t0, t1, ciz, hareket: () => 1 };
  }

  return [plan(0, T0, tGelir), plan(1, tGelir, tBild), plan(2, tBild, tOzet), plan(3, tOzet, T1)];
}
