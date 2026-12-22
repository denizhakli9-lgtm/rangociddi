// 2. bölüm — mat salonun ucuna kadar açılır, kamera onu tepeden izler. Matın ucundaki pembe çizgi altına
// dönüp boş bir randevu takvimi olarak açılır. Takvimin yanına aylık abonelik faturası "şap" diye düşer;
// eğitmen onu parmağıyla kenara kaydırır ve telefonu eline alır: "İşletme hesabın ücretsiz".
import * as THREE from 'three';
import { studyoKur, KORIDOR_X, MAT_Z, MAT_BOY, acilma, ACILMA_SURE } from './p1-acilis.js';
import { golgeOdakla } from './setler.js';
import { El, Telefon } from './esya.js';
import { takvimKarti, hesapEkrani } from './ekranlar.js';
import { R } from './arayuz.js';
import { kf, lerp, clamp, oran, E, gurultu, DEG, V, yay } from './arac.js';
import { kirpma, kar } from './oyun.js';

export function kur(ctx) {
  const { K } = ctx, A = K.an, [T0, T1] = K.kes.mat;
  const D = studyoKur(ctx), { S, fatura, mat } = D;
  const sag = new El(), sol = new El({ sol: true }), tel = new Telefon();
  S.sahne.add(sag.kok, sol.kok, tel.kok); D.ek.push(sag.kok, sol.kok, tel.kok);
  tel.parlaklik(2.2);
  const kam = new THREE.PerspectiveCamera(40, 9 / 16, 0.1, 80);
  const FOV = 40, GEN0 = 1.78, GEN1 = 0.62, YUK1 = GEN1 * 16 / 9;
  const yukseklik = (gen) => gen / (2 * Math.tan(FOV * DEG / 2) * 9 / 16);
  const H1 = yukseklik(GEN1);
  const zCizgi = MAT_Z + MAT_BOY - 0.1175, CIZGI_KALIN = 0.055;
  const CX = KORIDOR_X, CZ1 = zCizgi + (0.5 - 348 / 1920) * YUK1;
  /** Son kadrajda tasarım pikselinden (1080 × 1920) zemin noktasına. */
  const yer = (sx, sy, y = 0) => [CX + (sx / 1080 - 0.5) * GEN1, y, CZ1 + (sy / 1920 - 0.5) * YUK1];

  // —— zaman işaretleri ——
  const tDur = A.matAc + ACILMA_SURE;                    // rulo biter
  const tIt0 = tDur - 0.55, tIt1 = tDur + 0.42;          // kamera matın ucuna iner
  const tKart = Math.max(tDur + 0.02, A.a1Takvim - 0.32); // çizgi takvime dönüşür
  const tDus = A.a1Aylik - 0.2, tKon = tDus + 0.2;       // fatura düşer / yere değer
  const tDok = A.a1Rango - 0.54;                         // parmak faturaya dokunur
  const tDeg = A.a1Rango - 0.31, tGit = A.a1Rango - 0.03; // kaydırma başlar / fatura kadrajdan çıkar
  const tTel0 = A.a1Rango - 0.10, tTel1 = tTel0 + 0.58;  // telefon yükselir
  const tDamga = A.a1Ucretsiz + 0.02;

  // kart: dünya üzerinde, çizginin hemen altından başlar
  const KW = 950, KH = 700, kartSol = yer(65, 300), kartEn = KW / 1080 * GEN1, kartBoy = KH / 1080 * GEN1;
  const F_OLCEK = 0.42, fUst = yer(826, 380, 0.012);
  const fKok = [fUst[0], 0.012, fUst[2] + 0.815 * F_OLCEK];
  const telYer = [CX, 1.10, CZ1 + (740 / 1920 - 0.5) * YUK1 * ((H1 - 1.10) / H1)];
  const qTel = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(1, 0, 0), V(0, 0, -1), V(0, 1, 0)));
  const _v = new THREE.Vector3(), tel360Yuk = 360 * tel.oran;
  const PEMBE = '#' + D.cizgiRenk.getHexString(), _r = new THREE.Color(), _altin = new THREE.Color(R.altin);

  function ciz(t) {
    D.sifirla(); S.guncelle(t); S.tavanGizle(true);
    D.egitmen.kok.visible = false; D.lekeE.visible = false; D.lekeF.visible = false;

    // —— mat ——
    const acik = MAT_BOY * acilma((t - A.matAc) / ACILMA_SURE);
    const solma = E.yum(oran(tKart - 0.22, tKart - 0.02, t));         // 3B çizgi matın rengine döner (çizgi "kalkıp" takvim olur)
    const cizgi = D.cizgiRenk.clone().lerp(mat.renk, solma);
    const anahtar = 'y' + acik.toFixed(4) + cizgi.getHexString();
    if (D.matDurum !== anahtar) { mat.cizgi.copy(cizgi); mat.ayarla(acik, false, 0); D.matDurum = anahtar; }
    mat.kok.position.set(KORIDOR_X, 0, MAT_Z); mat.kok.quaternion.identity();
    const zRulo = MAT_Z + acik;

    // —— kamera: rulonun önünde geri geri gider (eğik bakış), rulo bitince matın ucuna tam tepeden iner ——
    const it = E.yum(oran(tIt0, tIt1, t));
    const gen = GEN1 * (1 - 0.012 * E.yum(oran(tIt1, T1, t)));
    const giris = E.cik2(oran(T0, T0 + 0.7, t));
    const izleKam = [CX + gurultu(t * 0.6, 3) * 0.01, 1.95 - 0.25 * giris, zRulo + 1.95 - 0.35 * giris], izleHedef = [CX, 0.05, zRulo + 0.12];
    const sonKam = [CX, yukseklik(gen), CZ1], sonHedef = [CX, 0, CZ1 - 1e-4];
    const kp = kar(izleKam, sonKam, it), kh = kar(izleHedef, sonHedef, it), cz = kh[2], h = kp[1];
    kam.position.set(kp[0], kp[1], kp[2]); kam.up.set(0, 0, -1); kam.lookAt(kh[0], kh[1], kh[2]); kam.fov = lerp(46, FOV, it);
    golgeOdakla(S.isik.gunes, [CX, 0, lerp(zRulo - 1.5, CZ1, it)], lerp(11, 7, it), S.gunesYon);
    golgeOdakla(S.isik.lamba, [CX, 0, lerp(Math.round((zRulo - 1) * 2) / 2, CZ1, it)], lerp(8, 2.4, it), S.lambaYon);

    // —— fatura: küçük bir kâğıt olarak takvimin yanına düşer ——
    const dus = oran(tDus, tKon, t), kondu = t >= tKon, git = E.gir2(oran(tDeg, tGit, t));
    fatura.kok.visible = t >= tDus && t < tGit + 0.05;
    let fpos = fKok.slice(), fDon = 0.035;
    if (fatura.kok.visible) {
      const e = E.gir2(dus), sek = kondu ? Math.exp(-(t - tKon) * 14) * Math.abs(Math.sin((t - tKon) * 22)) * 0.018 : 0;
      fpos[1] = lerp(1.05, 0.012, e) + sek; fpos[0] += (1 - e) * 0.05; fpos[2] += (1 - e) * 0.03;
      fDon = lerp(0.55, 0.035, E.cik(dus)) + (kondu ? Math.exp(-(t - tKon) * 9) * 0.03 * Math.sin((t - tKon) * 18) : 0);
      // parmakla kaydırma: sağ alta doğru, dönerek çıkar
      fpos[0] += git * 0.62; fpos[2] += git * 0.2; fDon += git * -0.9;
      const bak = E.yum(oran(tKon + 0.25, tKon + 0.6, t)), urk = E.cik(oran(tDok - 0.16, tDok + 0.02, t));
      fatura.kok.scale.setScalar(F_OLCEK);
      fatura.guncelle({
        pos: fpos, yon: 0, yatik: -Math.PI / 2,
        egim: 0, gobek: 0.22 + (kondu ? Math.exp(-(t - tKon) * 10) * 0.5 : 0), kat1: 0.02, kat2: -0.04, kivrim: 1.4, yan: 0, bukum: git * 0.25,
        ez: kondu ? 1 - Math.exp(-(t - tKon) * 16) * 0.05 : 1,
        elSag: [-0.185 - 0.05 * git, 0.775, -0.002 + 0.03 * git], dirsekSag: [-1, 0.3, 0.1],
        elSol: [0.27 + 0.06 * git, 0.36 + 0.2 * git, 0.035], dirsekSol: [1, 0.1, 0.6],
        ayakSag: [0.03 - 0.1 * git, 0.004, 0.035, 0], ayakSol: [0.115 + 0.05 * git, 0, 0.0, 0], ayakYon: 0.1,
        yuz: { gx: lerp(-0.85, 0.1, bak) + 0.6 * urk, gy: lerp(0.1, 0.0, bak) - 0.5 * urk, kapak: lerp(0.3, 0.4, bak) - 0.3 * urk, kas: 0, kasY: 0.8 * urk,
          kirp: kirpma(t, [tKon + 0.12, tKon + 0.95]), agiz: 0.25 * git, agizGen: 1 },
      });
      fatura.kok.rotation.z = fDon;
    }

    // —— sağ el: işaret parmağıyla faturayı kenara çeker ——
    const elVar = t > tDok - 0.38 && t < tGit + 0.3;
    sag.kok.visible = elVar;
    if (elVar) {
      const deg = yer(770, 650, 0.03), bas = yer(1210, 1260, 0.2), son = yer(1560, 1010, 0.07);
      const gel = E.cik(oran(tDok - 0.36, tDok, t));
      let uc = kar(bas, deg, gel); uc[1] += Math.sin(Math.PI * gel) * 0.03;
      uc = kar(uc, son, E.gir2(oran(tDeg, tGit + 0.04, t)));
      const yon = [-0.6, -0.26, -0.76];
      sag.poz({ pos: uc, parmak: yon, avuc: [0, -1, 0], isaret: 1, kivir: 0.1, bas: 0.25, bilekEg: [-0.12, 0.1] });
      const fark = sag.uc(_v).sub(sag.kok.position); // parmak ucu tam hedefe gelsin
      sag.kok.position.set(uc[0] - fark.x, uc[1] - fark.y, uc[2] - fark.z);
    }

    // —— telefon ve sol el ——
    const tu = oran(tTel0, tTel1, t), tk = E.cik(tu), telVar = t >= tTel0;
    tel.kok.visible = sol.kok.visible = telVar;
    if (telVar) {
      const bas = [CX - 0.16, 0.42, CZ1 + 0.62];
      const p = kar(bas, telYer, tk); p[1] += Math.sin(t * 2.1) * 0.0015 * tk; p[0] += Math.sin(t * 1.3) * 0.001;
      tel.kok.position.set(p[0], p[1], p[2]);
      tel.kok.quaternion.copy(qTel).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(lerp(0.5, 0, tk), lerp(-0.4, 0, tk), lerp(0.25, 0, tk))));
      // el telefonun altında: parmaklar sağ kenarı sarar, kol sol alta uzanır
      const py = V(0.86, 0, -0.5).applyQuaternion(tel.kok.quaternion.clone().multiply(qTel.clone().invert())).normalize();
      const yukari = V(0, 0, 1).applyQuaternion(tel.kok.quaternion);
      sol.poz({ pos: [p[0] - py.x * 0.012 - yukari.x * 0.021, p[1] - yukari.y * 0.021 - 0.002, p[2] - py.z * 0.012 + 0.012], parmak: [py.x, py.y, py.z], avuc: [yukari.x, yukari.y, yukari.z],
        kivir: [0.62, 0.6, 0.6, 0.64], bas: 0.2, bilekEg: [0.15, 0] });
      const damga = oran(tDamga, tDamga + 0.34, t), gir = oran(tTel0 + 0.2, tTel1 + 0.1, t), cizik = oran(tDamga - 0.42, tDamga - 0.08, t);
      tel.ekranCiz((c, w, h) => hesapEkrani(c, w, h, { gir, damga, ciz: cizik }));
    }

    const odakU = lerp(lerp(kam.position.distanceTo(_v.set(CX, 0.1, zRulo)), h, it), H1 - telYer[1], E.yum(oran(tTel0 + 0.1, tTel1, t)));
    const ayar = { pozlama: 1.08, bloom: 0.4, vinyet: 0.3 + 0.1 * it };

    const ui = (u) => {
      // çizgi → takvim kartı
      const bant = E.yum(oran(tKart - 0.22, tKart, t));
      if (bant <= 0) return;
      kam.updateProjectionMatrix(); kam.updateMatrixWorld(true);
      const ac = E.cik(oran(tKart, tKart + 0.45, t)), sikis = E.geriHafif(oran(tKon - 0.03, tKon + 0.3, t));
      const k = lerp(1, 0.56, sikis);
      // karttan telefona uçuş (ekran uzayında)
      const uc = E.yum(oran(tTel0 + 0.12, tTel1 - 0.02, t));
      const P = (v) => u.izdusur(kam, V(...v));
      let a = P([kartSol[0], 0.008, kartSol[2]]), b = P([kartSol[0] + kartEn * k, 0.008, kartSol[2]]), c = P([kartSol[0], 0.008, kartSol[2] + kartBoy * k]);
      if (uc > 0 && telVar) {
        const [ta, tb, tc] = tel.koseler().map((v) => u.izdusur(kam, v));
        const ic = (x, y) => [ta[0] + (tb[0] - ta[0]) * x / 360 + (tc[0] - ta[0]) * y / tel360Yuk, ta[1] + (tb[1] - ta[1]) * x / 360 + (tc[1] - ta[1]) * y / tel360Yuk];
        const ha = ic(18, 402), hb = ic(342, 402), hc = ic(18, 402 + 324 * KH / KW);
        a = kar(a, ha, uc); b = kar(b, hb, uc); c = kar(c, hc, uc);
      }
      if (ac <= 0) {
        // altın bant: 3B çizginin tam üstünde belirir
        const z0 = zCizgi - CIZGI_KALIN / 2, x0 = CX - 0.39, p0 = P([x0, 0.008, z0]), p1 = P([x0 + 0.78, 0.008, z0]), p2 = P([x0, 0.008, z0 + CIZGI_KALIN]);
        u.uclu(p0, p1, p2, 780, 55, (cz_) => cz_.kutu(0, 0, 780, 55, 0, { dolgu: PEMBE }), { alfa: bant });
        return;
      }
      // bant kartın üst çizgisine daralır, kart aşağı doğru açılır
      const z0 = zCizgi - CIZGI_KALIN / 2, bx0 = lerp(CX - 0.39, kartSol[0], ac), bx1 = lerp(CX + 0.39, kartSol[0] + kartEn, ac);
      const kartAlfa = 1 - E.yum(oran(0.75, 1, uc));
      u.uclu(a, b, c, KW, KH, (cz_) => {
        takvimKarti(cz_, KW, KH, { hucre: oran(tKart + 0.18, tKart + 0.95, t), vurgu: oran(A.a1Takvim + 0.45, A.a1Takvim + 0.95, t), ust: uc > 0 ? '#' + _r.set(PEMBE).lerp(_altin, uc).getHexString() : PEMBE });
      }, { alfa: kartAlfa, yaricap: 34, kirpYuk: Math.max(12, KH * ac) });
      if (ac < 1) {
        const kal = lerp(CIZGI_KALIN, 0.006, ac), zz = lerp(z0, kartSol[2], ac);
        const p0 = P([bx0, 0.008, zz]), p1 = P([bx1, 0.008, zz]), p2 = P([bx0, 0.008, zz + kal]);
        u.uclu(p0, p1, p2, 100, 10, (cz_) => cz_.kutu(0, 0, 100, 10, 0, { dolgu: PEMBE }));
      }
      // telefon ekranı: keskin grafik katmanı
      if (telVar && tu > 0.55) {
        const damga = oran(tDamga, tDamga + 0.34, t), gir = oran(tTel0 + 0.2, tTel1 + 0.1, t), cizik = oran(tDamga - 0.42, tDamga - 0.08, t);
        u.duzlemde(kam, tel.koseler(), 360, tel360Yuk, (cz_, w, hh) => hesapEkrani(cz_, w, hh, { gir, damga, ciz: cizik }), { alfa: oran(0.55, 0.9, tu), yaricap: 360 * 0.105 / (1 - 0.07) });
      }
    };
    return { gorunumler: [{ sahne: S.sahne, kamera: kam, odak: [odakU, lerp(0.9, 0.22, it), 0.03, 0] }], ayar, ui };
  }

  const hareket = (t) => (t < tIt1 - 0.1 ? 5 : (t > tDus - 0.02 && t < tKon + 0.06) || (t > tDok - 0.36 && t < tDok) || (t > tDeg && t < tGit + 0.1) ? 4 : (t > tTel0 && t < tTel1) ? 2 : 1);
  return { ad: 'mat', t0: T0, t1: T1, ciz, hareket };
}
