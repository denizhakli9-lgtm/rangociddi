// Çekimler: Gitar Atölyesi ve Tırnak Stüdyosu'ndaki üç kısa planın oyunculuğu ve kamerası.
// Her çekim bir kez kurulur; ciz(t, T) o anın sahnesini hazırlar ve { sahne, kamera, odak, ayar } döndürür
// (grafik katmanı yok). Bütün hareketler t'nin saf fonksiyonudur; T içindeki anlar mutlak film saniyesidir.
//
// Kadraj (1080 × 1920): yüzler ve asıl eylem y 430–1060, x 65–1015 içinde tutulur.
// Eksen: kamera −x'ten +x'e bakar; ekranın solu −z (camekân), sağı +z.
import * as THREE from 'three';
import { gitarOdasi, tirnakStudyosu } from './dekor.js';
import { kadro, sahneyeAl, markaDokusu } from './kadro.js';
import { leke } from './setler.js';
import { E, kf, oran, lerp, clamp, gurultu, TAU, V } from './arac.js';
import { kameraKoy, kirpma, yerele, dunyaya, kar } from './oyun.js';

const _v = new THREE.Vector3(), _e = new THREE.Euler(), _m = new THREE.Matrix4();
const dz = (v) => [v.x, v.y, v.z];
const YUZ0 = { gx: 0, gy: 0, kirp: 0, kapak: 0, kisik: 0, mutlu: 0, kasY: 0, kasAci: 0, gulus: 0.4, agiz: 0, o: 0, allik: 0.55, saskin: 0 };
/** Yüz ifadelerini ağırlıklarıyla karıştırır: [[ifade, ağırlık], …]; ağırlıklar toplamı 1'e tamamlanır (ilk ifade taban). */
function yuzKar(taban, ...katman) {
  const o = { ...YUZ0, ...taban };
  for (const [y, w] of katman) { if (w <= 0) continue; for (const k of Object.keys(YUZ0)) if (y[k] != null) o[k] = lerp(o[k], y[k], clamp(w)); }
  return o;
}

/** İşaret parmağının ucunun dünya konumu. */
function parmakUcu(k, yan, v = new THREE.Vector3()) {
  k.kok.updateWorldMatrix(true, true);
  return k.uz[yan].parmak[yan === 'sag' ? 3 : 0].localToWorld(v.set(0, 0.043 * k.s, 0));
}
/**
 * Eli (avuç ortası ya da işaret parmağının ucu) dünya noktasına götürür. Insan'ın el hedefi bilek olduğu için
 * poz iki kez çözülür ve ilk çözümdeki fark bilek hedefine eklenir. Pozun geri kalanı önceden doldurulmalıdır.
 */
function elKoy(k, p, yan, hedef, uc = false, tekrar = 2) {
  const ad = yan === 'sag' ? 'elSag' : 'elSol', h = yerele(hedef, p.pos, p.yon);
  let b = h.slice();
  for (let i = 0; i < tekrar; i++) {
    p[ad] = b; k.poz(p);
    const w = uc ? parmakUcu(k, yan, _v) : (k.kok.updateWorldMatrix(true, true), k.uz[yan].el.getWorldPosition(_v));
    const l = yerele([w.x, w.y, w.z], p.pos, p.yon);
    b = [b[0] + h[0] - l[0], b[1] + h[1] - l[1], b[2] + h[2] - l[2]];
  }
  p[ad] = b;
}
/** Başın yaklaşık dünya konumu (bakış hedefi olarak). */
const basYeri = (k, pos, yon, kalcaY = 0, one = 0) => dunyaya([0, k.D.kalcaY + kalcaY + k.D.kafaY * Math.cos(one), 0.03 + k.D.kafaY * Math.sin(one)], pos, yon);

/** Oturuş: kalça yüksekliği ve ayaklar. h: oturak yüksekliği; sarkik: ayaklar yere değmez (çocuk), sallanır. */
function oturus(k, h, { ayakZ = 0.2, ac = 0.078, sarkik = false, sal = 0 } = {}) {
  const s = k.s, p = { kalca: { y: h + 0.086 * s - k.D.kalcaY, z: -0.02 * s }, dizSag: [-0.12, 0.3, 1], dizSol: [0.12, 0.3, 1] };
  if (sarkik) { p.ayakSag = [-ac * s, 0.055 + Math.max(0, sal) * 0.03, ayakZ * s + sal * 0.05, 0.3]; p.ayakSol = [ac * s, 0.055 + Math.max(0, -sal) * 0.03, ayakZ * s - sal * 0.05, 0.3]; }
  else { p.ayakSag = [-ac * s, 0, ayakZ * s, 0]; p.ayakSol = [ac * s, 0, (ayakZ + 0.015) * s, 0]; }
  return p;
}

/**
 * Gitarı çalanın kucağına koyar. yer: kök uzayında gövde merkezi; sapYukari: sapın yukarı açısı, sapOne: sapın
 * öne açısı, tabla: ses tablasının yukarı bakışı (rad).
 */
function gitarKoy(gitar, pos, yon, yer, sapYukari = 0.3, sapOne = 0.3, tabla = 0.16) {
  const w = dunyaya(yer, pos, yon); gitar.kok.position.set(w[0], w[1], w[2]);
  gitar.kok.quaternion.setFromEuler(_e.set(-tabla, yon - sapOne, sapYukari, 'YZX'));
  gitar.kok.visible = true;
}
/** Sol el sapta (n. perde), sağ el tellerin üstünde. vur: tıngırdatma konumu (−1 aşağı … 1 yukarı). */
function gitarEller(k, p, gitar, perde, vur = 0, sik = 0.8) {
  const o = gitar.olcek;
  const x = gitar.NUT - gitar.S * (1 - Math.pow(2, -(perde - 0.5) / 12));
  p.elSol = yerele(dz(gitar.nokta(x, -0.034, 0.004, _v)), p.pos, p.yon);
  p.dirsekSol = [0.5, -1, -0.25]; p.avucSol = dz(gitar.nokta(x, 0.2, -0.2, _v).sub(gitar.kok.position)); p.parmakSol = sik;
  p.elSag = yerele(dz(gitar.nokta(-0.035, 0.052 + vur * 0.045, 0.08, _v)), p.pos, p.yon);
  p.dirsekSag = [-1, 0.25, -0.35]; p.avucSag = [0.25, -0.2, -1]; p.parmakSag = 0.45;
  return o;
}

/** Gitar Atölyesi'nde çekimlerin ortak kullandığı parçalar (temas gölgeleri, sırttaki kılıf, ter damlası). */
function gitarOrtak(ctx, S) {
  if (S._o) return S._o;
  const K = kadro(ctx), o = {};
  o.lekeO = leke(S.sahne, 0, 0, 0.21, 0.21, 0.45); o.lekeC = leke(S.sahne, 0, 0, 0.16, 0.16, 0.45);
  const c = K.ogrenci, s = c.s;
  S.kilif.kok.position.set(0.012, 0.215 * s, -0.128 * s);
  S.kilif.kok.quaternion.setFromRotationMatrix(_m.makeBasis(V(0.2, 0.98, 0).normalize(), V(0.98, -0.2, 0).normalize(), V(0, 0, -1)));
  c.govdeG.add(S.kilif.kok);
  o.ter = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 10), new THREE.MeshStandardMaterial({ color: '#CDE9FF', roughness: 0.05, transparent: true, opacity: 0.9 }));
  o.ter.scale.set(0.8, 1.3, 0.8); K.gitarci.kafa.add(o.ter); o.ter.visible = false;
  return (S._o = o);
}

// ————————————————————————————————————————————————————————————————————————————————————————————
// 1) Gitar öğretmeni öğrencisi için ikinci sandalyeyi çeker (≈ 1,3 sn)
// ————————————————————————————————————————————————————————————————————————————————————————————
export function gitarSandalyeCekimi(ctx) {
  const S = gitarOdasi(ctx), K = kadro(ctx), O = gitarOrtak(ctx, S), ogr = K.gitarci, cocuk = K.ogrenci;
  const kam = new THREE.PerspectiveCamera(44, 9 / 16, 0.1, 80);
  const O0 = [2.02, 0, -0.30], O1 = [2.02, 0, -0.80], O_YON = -2.5;      // öğretmen: ekran soluna ve kameraya dönük
  const C0 = [1.62, 0, -1.72], C1 = [1.60, 0, -1.37], C_YON = -0.8;      // öğrenci: kapıdan içeri
  const S2A = [1.74, 0, -0.36], S2B = [1.60, 0, -0.95], R2A = -1.6, R2B = -1.125;
  const S1P = [2.32, 0, -0.16], S1R = -1.9;
  const ayakYer = (yer, lx, lz) => dunyaya([lx, 0, lz], yer, O_YON);

  function ciz(t, T) {
    const D = Math.max(0.5, T.t1 - T.t0), k = D / 1.3, u = (t - T.t0) / k; // u: 1,3 sn'lik anlatıma göre zaman
    sahneyeAl(S.sahne, ogr, cocuk);
    if (S._km) S._km.kok.visible = false;
    S.kamera.kok.visible = false; S.gitarK.kok.visible = false; S.kilif.kok.visible = true; O.ter.visible = false;
    S.kabuk.kapi.rotation.y = 1.18; S.kabuk.zil.rotation.z = 0.22 * Math.exp(-2.2 * Math.max(0, u)) * Math.cos(TAU * 3 * u + 0.6);

    // —— ikinci sandalye: kayar, yerine oturur ——
    const s = E.cik(oran(0.05, 0.56, u)), sonra = u - 0.56;
    const sars = sonra > 0 ? Math.exp(-sonra * 13) * Math.sin(sonra * 34) : 0;
    const sp = kar(S2A, S2B, s), kalk = Math.sin(Math.PI * clamp(s));
    S.sandalye2.kok.position.set(sp[0], 0.011 * kalk, sp[2]);
    S.sandalye2.kok.rotation.set(-0.065 * kalk + 0.012 * sars, lerp(R2A, R2B, s) + 0.05 * sars, 0, 'YXZ');
    S.sandalye1.kok.position.set(S1P[0], 0, S1P[2]); S.sandalye1.kok.rotation.set(0, S1R, 0);
    // öğretmenin gitarı kendi sandalyesinde, sırtlığa yaslı
    const on = V(Math.sin(S1R), 0, Math.cos(S1R)), X = V(0, 0.972, 0).addScaledVector(on, -0.235).normalize(), Z = V(0, 0.235, 0).addScaledVector(on, 0.972).normalize();
    S.gitarO.kok.quaternion.setFromRotationMatrix(_m.makeBasis(X, new THREE.Vector3().crossVectors(Z, X), Z));
    S.gitarO.kok.position.set(S1P[0] - on.x * 0.075, 0.30 + 0.158, S1P[2] - on.z * 0.075); S.gitarO.kok.visible = true;

    // —— öğretmen ——
    const yuru = E.yum(oran(0.03, 0.6, u)), dogrul = E.yum(oran(0.6, 1.02, u)), buyur = E.geriHafif(oran(0.6, 0.9, u));
    const pos = kar(O0, O1, yuru);
    const adim = (a, b, u0, u1) => { const q = oran(u0, u1, u), l = yerele(kar(a, b, E.yum2(q)), pos, O_YON); return [l[0], Math.sin(Math.PI * q) * 0.045, l[2], Math.sin(Math.PI * q) * 0.3]; };
    const p = {
      pos, yon: O_YON,
      kalca: { y: -0.014 - 0.014 * Math.sin(Math.PI * yuru) - 0.012 * (1 - dogrul), yan: 0.03 * (1 - dogrul) },
      govde: { egim: lerp(0.42, 0.14, dogrul), don: lerp(0.16, -0.08, dogrul), yan: 0.05 * (1 - dogrul) },
      ayakSag: adim(ayakYer(O0, -0.09, 0.03), ayakYer(O1, -0.095, 0.02), 0.03, 0.3),
      ayakSol: adim(ayakYer(O0, 0.09, -0.05), ayakYer(O1, 0.09, -0.04), 0.27, 0.58),
      dirsekSol: [1, -0.5, -0.5], dirsekSag: [-1, -0.4, -0.4], avucSol: [0, -1, 0.2], parmakSol: 0.8,
      avucSag: kar([0, -1, 0.2], [0.15, 1, 0.25], buyur), parmakSag: lerp(0.8, 0.06, buyur),
    };
    const koltuk = dz(S.sandalye2.kok.localToWorld(_v.set(0, 0.34, 0.02)));
    const cPos = kar(C0, C1, E.yum(oran(0.1, 0.8, u))), cBas = basYeri(cocuk, cPos, C_YON);
    ogr.bakis(p, kar(koltuk, cBas, E.yum(oran(0.44, 0.68, u))), 0.62);
    p.kafa[2] = 0.08 * buyur;
    const soz = oran(0.74, 1.04, u), konus = soz > 0 && soz < 1 ? Math.abs(Math.sin(Math.PI * 2 * soz)) : 0;
    p.yuz = yuzKar({ ...p.yuz, gulus: 0.25, kasAci: -0.06, kisik: 0.12, allik: 0.6 }, [{ gulus: 1, kasY: 0.55, kasAci: 0.05, kisik: 0, agiz: 0.18 + 0.4 * konus, o: 0.15 * konus }, E.yum(oran(0.46, 0.72, u))]);
    p.yuz.kirp = kirpma(u, [0.5, 1.16], 0.14);
    const r1 = dz(S.sandalye2.sirt(0.45)), r2 = dz(S.sandalye2.sirt(-0.5));
    elKoy(ogr, p, 'sol', [r1[0], r1[1] + 0.012, r1[2]]);
    const sunum = dunyaya([-0.27, 0.66, 0.25], pos, O_YON);
    elKoy(ogr, p, 'sag', kar([r2[0], r2[1] + 0.012, r2[2]], sunum, buyur));
    ogr.poz(p);

    // —— öğrenci: kapıdan iki küçük adım, el sallar ——
    const gir = E.yum(oran(0.1, 0.8, u));
    const cAdim = (lx, lz, u0, u1) => { const q = oran(u0, u1, u), l = yerele(kar(dunyaya([lx, 0, lz], C0, C_YON), dunyaya([lx, 0, 0], C1, C_YON), E.yum2(q)), cPos, C_YON); return [l[0], Math.sin(Math.PI * q) * 0.04, l[2], Math.sin(Math.PI * q) * 0.35]; };
    const sal = Math.sin(TAU * 3.1 * u), el = E.cik(oran(-0.3, 0.12, u));
    const c = {
      pos: cPos, yon: C_YON,
      kalca: { y: -0.008 - 0.012 * Math.sin(Math.PI * gir), yan: 0.03 * Math.sin(TAU * gir) },
      govde: { egim: 0.05, don: 0.1, yan: -0.04 * sal * el },
      ayakSol: cAdim(0.068, 0.03, 0.08, 0.44), ayakSag: cAdim(-0.068, -0.03, 0.42, 0.8),
      elSag: [-0.2 - 0.045 * sal * el, lerp(0.5, 0.8, el), 0.07], dirsekSag: [-1, -0.7, 0.1], avucSag: [0.2, 0, 1], parmakSag: 0.04,
      elSol: [0.085, 0.555, 0.088], dirsekSol: [1, -0.7, -0.3], avucSol: [-0.4, 0, -1], parmakSol: 0.85,
      kafa: [0.2, -0.06, -0.07 * sal * el],
      yuz: { gx: 0.85, gy: 0.15, gulus: 1, agiz: 0.42, kasY: 0.6, allik: 0.75, saskin: 0.12, kirp: kirpma(u, [0.34, 1.1], 0.13) },
    };
    cocuk.poz(c);
    O.lekeO.position.set(pos[0], 0.006, pos[2]); O.lekeC.position.set(cPos[0], 0.006, cPos[2]);

    const d = kameraKoy(kam, [-2.16 + 0.1 * E.cik2(oran(0, 1.3, u)), 1.05, -0.86], [1.6, 0.462, -0.86], 44, { t, sallanti: 0.004 });
    return { sahne: S.sahne, kamera: kam, odak: [d + 0.15, 0.9, 0.03, 0], ayar: { pozlama: 1.04, bloom: 0.5, vinyet: 0.32 } };
  }
  /** Hareket bulanıklığı için önerilen alt kare sayısı. */
  const hareket = (t, T) => { const u = (t - T.t0) / (Math.max(0.5, T.t1 - T.t0) / 1.3); return u < 0.62 ? 4 : 2; };
  return { ciz, hareket, sure: 1.3 };
}

// ————————————————————————————————————————————————————————————————————————————————————————————
// 2) Tırnak stüdyosunda müşteri renk kartelasından seçim yapar (≈ 1,35 sn)
// ————————————————————————————————————————————————————————————————————————————————————————————
export function tirnakCekimi(ctx) {
  const S = tirnakStudyosu(ctx), K = kadro(ctx), usta = K.tirnakci, mus = K.musteri;
  const kam = new THREE.PerspectiveCamera(44, 9 / 16, 0.1, 80);
  const M_POS = [1.5, 0, -1.27], M_YON = -0.72, U_POS = [1.5, 0, -0.23], U_YON = Math.PI + 0.72;
  const lekeM = leke(S.sahne, M_POS[0], M_POS[2], 0.2, 0.2, 0.4), lekeU = leke(S.sahne, U_POS[0], U_POS[2], 0.2, 0.2, 0.4);
  const SECILEN = 2;                                                   // pembe: açılıştaki matın çizgisiyle aynı ton
  // kartelanın duruşu: örnekler kameraya ve yukarı bakar, ortadaki çubuk müşteriye doğru yükselir
  const Yk = V(0, 0.766, -0.643), Xk = new THREE.Vector3().crossVectors(Yk, V(-0.906, 0.423, 0)).normalize(), Zk = new THREE.Vector3().crossVectors(Xk, Yk);
  const qK = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(Xk, Yk, Zk));
  const a = new THREE.Vector3(), b = new THREE.Vector3();

  function ciz(t, T) {
    const D = Math.max(0.5, T.t1 - T.t0), sec = T.sec ?? T.t0 + D * 0.58;
    const u = t - T.t0;
    sahneyeAl(S.sahne, usta, mus);
    S.tabureM.kok.position.set(M_POS[0], 0, M_POS[2]); S.tabureU.kok.position.set(U_POS[0], 0, U_POS[2]);

    // —— kartela: usta müşteriye doğru uzatır ——
    const uzat = E.cik(oran(-0.25, 0.3, u)), secU = E.geri(oran(sec - 0.02, sec + 0.22, t)), sevinc = E.yum(oran(sec + 0.02, sec + 0.28, t));
    const P = [1.44, 0.585 + 0.012 * uzat + Math.sin(t * 2.1) * 0.002, lerp(-0.5, -0.6, uzat)];
    S.kartela.kok.position.set(P[0], P[1], P[2]); S.kartela.kok.quaternion.copy(qK); S.kartela.kok.rotateZ(0.05 * (1 - uzat) + Math.sin(t * 1.7) * 0.008);
    S.kartela.sec(SECILEN, secU);

    // —— müşteri: parmağı örneklerin üstünde gezer, seçer ——
    const q = kf(t, [[T.t0 - 0.2, 5.6], [T.t0 + 0.26 * D, 3.7, 'yum'], [T.t0 + 0.4 * D, 4.05, 'yum'], [sec - 0.07, SECILEN, 'yum']]);
    const i0 = clamp(Math.floor(q), 0, S.kartela.n - 2), f = q - i0;
    S.kartela.renkYeri(i0, a); S.kartela.renkYeri(i0 + 1, b); a.lerp(b, clamp(f));
    const bas = E.gir2(oran(sec - 0.09, sec, t)) * (1 - 0.35 * E.yum(oran(sec + 0.25, sec + 0.5, t)));
    const havada = lerp(0.034 + 0.006 * Math.sin(t * 9), 0.009, bas);
    const ucHedef = [a.x + Zk.x * havada - 0.004, a.y + Zk.y * havada + 0.004, a.z + Zk.z * havada - 0.012];
    const m = {
      pos: M_POS, yon: M_YON, ...oturus(mus, S.tabureM.oturmaY, { ayakZ: 0.13 }),
      govde: { egim: 0.36 - 0.03 * sevinc, don: 0.1, yan: 0.02 },
      dirsekSag: [-0.8, -0.8, -0.2], avucSag: [0, -1, 0.3], isaretSag: 1, parmakSag: 0.3,
      dirsekSol: [1, -0.6, -0.2], avucSol: [0, -1, 0], parmakSol: 0.2,
    };
    const uBas = basYeri(usta, U_POS, U_YON, m.kalca.y, 0.3);
    mus.bakis(m, kar(dz(a), uBas, E.yum(oran(sec + 0.2, sec + 0.45, t))), 0.3);
    m.kafa[1] -= 0.12; m.kafa[2] = 0.07 * sevinc;
    m.yuz = yuzKar({ ...m.yuz, gulus: 0.3, kasY: 0.45, o: 0.3, agiz: 0.08, kapak: 0.12, allik: 0.7 }, [{ gulus: 1, agiz: 0.45, o: 0, kasY: 0.75, kapak: 0, saskin: 0.25 }, sevinc]);
    m.yuz.kirp = kirpma(u, [0.42 * D, sec - T.t0 + 0.34], 0.13);
    const yastik = dz(S.yastik.getWorldPosition(_v));
    m.elSol = yerele([yastik[0] - 0.01, yastik[1] + 0.04, yastik[2] - 0.03], M_POS, M_YON);
    elKoy(mus, m, 'sag', ucHedef, true, 3);
    mus.poz(m);

    // —— usta: kartelayı tutar, gülümser, seçimi onaylar ——
    const onay = E.yum(oran(sec + 0.1, sec + 0.3, t)) * (1 - E.yum(oran(sec + 0.34, sec + 0.6, t)));
    const us = {
      pos: U_POS, yon: U_YON, ...oturus(usta, S.tabureU.oturmaY, { ayakZ: 0.13 }),
      govde: { egim: 0.33, don: 0.08 }, dirsekSol: [1, -0.8, -0.3], avucSol: [0.3, 0.3, 1], parmakSol: 0.75,
      dirsekSag: [-1, -0.5, -0.2], avucSag: [0, -1, 0], parmakSag: 0.25,
    };
    const mBas = basYeri(mus, M_POS, M_YON, m.kalca.y, 0.3);
    usta.bakis(us, kar(mBas, dz(a), 0.35 * (1 - sevinc)), 0.3);
    us.kafa[1] += -0.1 + 0.16 * onay; us.kafa[2] = -0.06;
    us.yuz = yuzKar({ ...us.yuz, gulus: 0.8, agiz: 0.12, kasY: 0.3, allik: 0.7 }, [{ gulus: 1, agiz: 0.4, mutlu: 1, kasY: 0.55 }, E.yum(oran(sec + 0.12, sec + 0.3, t))]);
    us.yuz.kirp = kirpma(u, [0.22 * D], 0.13);
    us.elSag = yerele([1.5, S.masaY + 0.05, -0.48], U_POS, U_YON);
    elKoy(usta, us, 'sol', [P[0] - 0.008, P[1] - 0.03, P[2] + 0.012]);
    usta.poz(us);

    const d = kameraKoy(kam, [-1.85 + 0.09 * E.cik2(oran(0, D, u)), 1.02, -0.76], [1.5, 0.62, -0.76], 44, { t, sallanti: 0.003 });
    return { sahne: S.sahne, kamera: kam, odak: [d, 1.0, 0.03, 0], ayar: { pozlama: 1.04, bloom: 0.5, vinyet: 0.3 } };
  }
  const hareket = () => 2;
  return { ciz, hareket, sure: 1.35 };
}

// ————————————————————————————————————————————————————————————————————————————————————————————
// 3) Reklam çekimi: öğretmen heyecandan yanlış akor basar, öğrencisi doğrusunu gösterir, ikisi güler;
//    kameraman kaydı sürdürür (ana plan ≈ 2,4 sn; oyunculuk t1 + 2,5'e kadar sürer).
// ————————————————————————————————————————————————————————————————————————————————————————————
export function reklamCekimi(ctx) {
  const S = gitarOdasi(ctx), K = kadro(ctx), O = gitarOrtak(ctx, S), ogr = K.gitarci, cocuk = K.ogrenci, km = K.kameraman;
  S._km = km;
  // kameraman ve kamerası yalnızca ana planda görünür (katman 1); `video` kamerası onları görmez
  const lekeK = leke(S.sahne, 0, 0, 0.27, 0.25, 0.45);
  const marka = markaDokusu();
  const sirt = new THREE.Mesh(new THREE.PlaneGeometry(0.12 * km.s, 0.12 * km.s), new THREE.MeshStandardMaterial({ map: marka, transparent: true, roughness: 0.7 }));
  sirt.position.set(0, 0.235 * km.s, -0.104 * km.s); sirt.rotation.y = Math.PI; km.govdeG.add(sirt);
  const R = km.D.R, ense = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.62, R * 0.62), new THREE.MeshStandardMaterial({ map: marka, transparent: true, roughness: 0.7 }));
  ense.position.set(0, R * 0.52, -R * 1.02); ense.rotation.set(0.42, Math.PI, 0, 'YXZ'); km.kafa.add(ense);
  for (const o of [km.kok, S.kamera.kok, lekeK]) o.traverse((x) => x.layers.set(1));
  const kam = new THREE.PerspectiveCamera(44, 9 / 16, 0.1, 80); kam.layers.enable(1);
  const vkam = new THREE.PerspectiveCamera(48, 9 / 16, 0.1, 80);

  const OT = [2.12, 0, -1.07], CT = [1.94, 0, -0.38], KM = [0.80, 0, -0.06];
  const HEDEF = [2.0, 0.66, -0.74];                                     // ikilinin ortası (merceğin baktığı yer)
  const MERCEK0 = [1.12, 0.93, -0.33];
  const OT_YON = Math.atan2(MERCEK0[0] - OT[0], MERCEK0[2] - OT[2]) - 0.1, CT_YON = Math.atan2(MERCEK0[0] - CT[0], MERCEK0[2] - CT[2]) - 0.32;
  const KM_YON = Math.atan2(HEDEF[0] - KM[0], HEDEF[2] - KM[2]);
  const S1R = OT_YON, S2R = CT_YON;
  const mercek = new THREE.Vector3(...MERCEK0);

  const YUZ = {
    gergin: { gulus: 0.85, agiz: 0.2, kasY: 0.6, kasAci: 0.14, saskin: 0.4, allik: 0.8 },
    eyvah: { gulus: -0.55, agiz: 0.55, o: 0.55, kasY: 1, kasAci: 0.26, saskin: 1, allik: 0.9 },
    mahcup: { gulus: 0.35, agiz: 0.1, kasY: 0.5, kasAci: 0.3, saskin: 0.2, kisik: 0.1, allik: 1 },
    rahat: { gulus: 0.95, agiz: 0.38, kasY: 0.7, kasAci: 0.05, saskin: 0.25, allik: 0.8 },
    kahkaha: { gulus: 1, agiz: 0.8, mutlu: 1, kasY: 0.55, kasAci: 0.04, allik: 0.9 },
  };

  /** t anı için herkesi ve her şeyi yerine koyar (ana plan ve video ortak kullanır). */
  function durum(t, T) {
    sahneyeAl(S.sahne, ogr, cocuk, km);
    S.kamera.kok.visible = true; S.kilif.kok.visible = false; S.kabuk.kapi.rotation.y = 0; S.kabuk.zil.rotation.z = 0;
    S.sandalye1.kok.position.set(OT[0], 0, OT[2]); S.sandalye1.kok.rotation.set(0, S1R, 0);
    S.sandalye2.kok.position.set(CT[0], 0, CT[2]); S.sandalye2.kok.rotation.set(0, S2R, 0);

    // —— anlar ——
    const eyvah = E.cik(oran(T.yanlis + 0.05, T.yanlis + 0.17, t)) * (1 - E.yum(oran(T.yanlis + 0.42, T.yanlis + 0.75, t)));
    const duzel = E.yum(oran(T.yanlis + 0.58, T.dogru - 0.12, t));         // parmaklar doğru perdeye kayar
    const rahat = E.cik(oran(T.dogru + 0.04, T.dogru + 0.24, t));
    const gul = E.cik(oran(T.gul, T.gul + 0.3, t)), gulT = Math.max(0, t - T.gul);
    const sarsinti = gul * Math.abs(Math.sin(TAU * 2.9 * gulT)) * (0.55 + 0.45 * Math.exp(-gulT * 0.5));
    const birlikte = E.yum(oran(T.gul + 0.55, T.gul + 0.95, t));           // sonra birlikte çalarlar
    const vur = (t0) => kf(t, [[t0 - 0.26, 0], [t0 - 0.07, 1, 'yum'], [t0 + 0.035, -1, 'gir2'], [t0 + 0.34, 0, 'yum']]);
    const tin = (t0) => (t > t0 ? Math.exp(-(t - t0) * 16) * Math.sin((t - t0) * 80) : 0);
    const ritim = birlikte * Math.sin(TAU * 2.2 * gulT);

    // —— kamera: önce yerleştirilir; herkesin baktığı mercek o karenin kendi konumundan okunur (önceki kareden değil) ——
    const titre = 0.0035 * sarsinti;
    const kw = dunyaya([0.2 + gurultu(t * 0.7, 21) * 0.004, 0.94 + gurultu(t * 0.6, 22) * 0.004 + titre, 0.3], KM, KM_YON);
    S.kamera.kok.position.set(kw[0], kw[1], kw[2]);
    S.kamera.kok.lookAt(HEDEF[0], HEDEF[1] + 0.02, HEDEF[2]); S.kamera.kok.rotateY(Math.PI); // lookAt −Z'yi hedefe çevirir; mercek +Z
    S.kamera.kok.rotateZ(gurultu(t * 0.8, 23) * 0.012 + 0.02 * sarsinti);
    S.kamera.kayit(((t - T.t0) * 1.5 % 1 + 1) % 1 < 0.62);
    S.kamera.kok.updateWorldMatrix(true, false);
    mercek.copy(S.kamera.mercek().konum);

    // —— öğretmen ——
    const op = {
      pos: OT, yon: OT_YON, ...oturus(ogr, S.sandalye1.oturmaY, { ayakZ: 0.21 }),
      govde: { egim: lerp(0.02, 0.13, Math.max(duzel, rahat)) - 0.1 * eyvah - 0.1 * gul + 0.035 * sarsinti, don: 0.06 * duzel, yan: -0.03 * eyvah },
    };
    op.kalca.y += 0.007 * eyvah + 0.006 * sarsinti;
    gitarKoy(S.gitarO, OT, OT_YON, [-0.035, op.kalca.y + ogr.D.kalcaY + 0.142 + 0.004 * sarsinti, 0.148], 0.3 + 0.012 * tin(T.yanlis), 0.3, 0.2 + 0.016 * (tin(T.yanlis) + tin(T.dogru)) - 0.05 * gul);
    gitarEller(ogr, op, S.gitarO, lerp(4.7, 2.0, duzel), vur(T.yanlis) + vur(T.dogru) + ritim * 0.9, lerp(0.42, 0.85, duzel));
    const elO = dz(S.gitarO.perde(lerp(4.7, 2.0, duzel), 0, _v));
    const cBas = basYeri(cocuk, CT, CT_YON, S.sandalye2.oturmaY + 0.086 * cocuk.s - cocuk.D.kalcaY);
    // bakış: mercek → (eyvah) kendi eli → öğrenci → eli → öğrenci
    const kacamak = E.yum(oran(T.t0 + 0.1, T.t0 + 0.2, t)) * (1 - E.yum(oran(T.t0 + 0.3, T.t0 + 0.4, t)));
    let bak = kar(dz(mercek), elO, Math.max(kacamak * 0.9, E.cik(oran(T.yanlis - 0.2, T.yanlis - 0.05, t))));
    bak = kar(bak, cBas, E.yum(oran(T.yanlis + 0.3, T.yanlis + 0.46, t)) * (1 - E.yum(oran(T.yanlis + 0.62, T.yanlis + 0.8, t))));
    bak = kar(bak, cBas, E.yum(oran(T.dogru + 0.12, T.dogru + 0.3, t)));
    ogr.bakis(op, bak, 0.55);
    op.kafa[1] += -0.1 * eyvah - 0.2 * gul + 0.06 * sarsinti; op.kafa[2] = 0.1 * gul + 0.05 * eyvah;
    op.yuz = yuzKar({ ...op.yuz, ...YUZ.gergin }, [YUZ.eyvah, eyvah], [YUZ.mahcup, E.yum(oran(T.yanlis + 0.4, T.yanlis + 0.7, t))], [YUZ.rahat, rahat], [{ ...YUZ.kahkaha, agiz: 0.62 + 0.3 * sarsinti }, gul]);
    op.yuz.kirp = kirpma(t, [T.t0 + 0.22, T.yanlis + 0.5, T.dogru - 0.12], 0.13);
    ogr.poz(op);
    // ter damlası: heyecan
    const terU = oran(T.t0 + 0.05, T.yanlis + 0.5, t);
    O.ter.visible = terU > 0 && terU < 1; O.ter.position.set(-ogr.D.R * 0.86, ogr.D.R * (0.5 - 0.75 * terU), ogr.D.R * 0.52);

    // —— öğrenci ——
    const fark = E.yum(oran(T.yanlis + 0.1, T.yanlis + 0.24, t));          // yanlış akoru duyar
    const uzan = E.yum(oran(T.yanlis + 0.36, T.yanlis + 0.7, t)) * (1 - E.yum(oran(T.dogru + 0.02, T.dogru + 0.34, t)));
    const sal = Math.sin(t * 5.4) * (1 - uzan) * (0.6 + 0.4 * gul);
    const cp = {
      pos: CT, yon: CT_YON, ...oturus(cocuk, S.sandalye2.oturmaY, { ayakZ: 0.15, sarkik: true, sal }),
      govde: { egim: 0.08 + 0.05 * uzan - 0.07 * gul + 0.035 * sarsinti, yan: -0.2 * uzan, don: -0.22 * uzan },
    };
    cp.kalca.x = -0.03 * uzan; cp.kalca.y += 0.005 * sarsinti;
    gitarKoy(S.gitarK, CT, CT_YON, [-0.02, cp.kalca.y + cocuk.D.kalcaY + 0.118, 0.118], 0.36, 0.34, 0.2);
    gitarEller(cocuk, cp, S.gitarK, 2, ritim * 0.9 * Math.sign(Math.cos(TAU * 0.5 * gulT) + 2), 0.85);
    const tik = uzan * Math.max(0, Math.sin(TAU * 3.4 * (t - T.yanlis - 0.7))) * 0.012;
    const perde2 = dz(S.gitarO.perde(2, 0.2, _v)), oBas = basYeri(ogr, OT, OT_YON, op.kalca.y);
    let cb = kar(dz(mercek), elO, fark);
    cb = kar(cb, oBas, E.yum(oran(T.dogru + 0.02, T.dogru + 0.2, t)) * (1 - 0.5 * birlikte));
    cocuk.bakis(cp, cb, 0.6);
    cp.kafa[1] += -0.16 * gul + 0.05 * sarsinti; cp.kafa[2] = -0.12 * uzan - 0.08 * gul;
    cp.yuz = yuzKar({ ...cp.yuz, gulus: 0.85, agiz: 0.25, kasY: 0.3, allik: 0.75 }, [{ gulus: 0.1, agiz: 0.3, o: 0.5, kasY: 0.9, saskin: 0.9 }, fark * (1 - E.yum(oran(T.yanlis + 0.34, T.yanlis + 0.5, t)))],
      [{ gulus: 0.9, agiz: 0.15, kasY: 0.45, kisik: 0.2, saskin: 0 }, uzan], [{ ...YUZ.kahkaha, agiz: 0.66 + 0.3 * sarsinti }, gul]);
    cp.yuz.kirp = kirpma(t, [T.t0 + 0.4, T.yanlis + 0.3, T.dogru + 0.1], 0.12);
    if (uzan > 0.001) { // sağ el kendi tellerinden kalkıp öğretmenin sapını gösterir
      const kendi = dunyaya(cp.elSag, CT, CT_YON), uc = [perde2[0] - 0.012, perde2[1] + 0.02 + tik, perde2[2] + 0.006];
      const serbest = { ...cp, isaretSag: uzan, parmakSag: lerp(0.45, 0.3, uzan), dirsekSag: [-0.6, -0.8, -0.3], avucSag: [0.2, -1, 0.2] };
      elKoy(cocuk, serbest, 'sag', uc, true, 3);
      cp.elSag = kar(cp.elSag, serbest.elSag, uzan); cp.isaretSag = uzan; cp.parmakSag = serbest.parmakSag;
      cp.dirsekSag = kar([-1, 0.25, -0.35], serbest.dirsekSag, uzan); cp.avucSag = kar([0.25, -0.2, -1], serbest.avucSag, uzan);
      void kendi;
    }
    cocuk.poz(cp);

    // —— kameraman: diz çökmüş, kamerası yüz hizasında; kaydı kesmez ——
    const seyir = E.yum(oran(T.yanlis + 0.14, T.yanlis + 0.34, t)) * (1 - 0.6 * E.yum(oran(T.dogru, T.dogru + 0.3, t)));  // vizörden başını kaldırır
    const kp = {
      pos: KM, yon: KM_YON,
      kalca: { y: 0.3 - km.D.kalcaY + 0.004 * sarsinti, z: -0.03 }, govde: { egim: 0.2 - 0.05 * seyir, don: -0.06 },
      ayakSag: [-0.09, 0, -0.2, 1.3], ayakSol: [0.09, 0, -0.2, 1.3], dizSag: [-0.14, -0.6, 1], dizSol: [0.14, -0.6, 1],
      kafa: [0.4 - 0.3 * seyir, 0.1 - 0.16 * seyir - 0.05 * gul + 0.04 * sarsinti, 0.1 * seyir + 0.06 * gul],
      yuz: { gulus: 0.6 + 0.4 * gul, agiz: 0.3 * gul, mutlu: gul, kasY: 0.4 * seyir },
      dirsekSag: [-1, -0.6, -0.2], dirsekSol: [0.9, -0.8, -0.1], avucSag: [1, 0, 0.1], avucSol: [0, 1, 0.2], parmakSag: 0.8, parmakSol: 0.6,
    };
    kp.elSag = yerele(dz(S.kamera.kok.localToWorld(_v.set(-0.085, -0.02, 0.0))), KM, KM_YON);
    kp.elSol = yerele(dz(S.kamera.kok.localToWorld(_v.set(0.03, -0.075, 0.09))), KM, KM_YON);
    km.poz(kp);

    O.lekeO.position.set(OT[0], 0.006, OT[2]); O.lekeC.position.set(CT[0], 0.006, CT[2]); lekeK.position.set(KM[0], 0.006, KM[2]);
    return { gul, sarsinti };
  }

  /** Ana plan: kameramanın sol omzunun üstünden, yukarıdan. Önde kameraman ve kamerası, arkada öğretmen ile öğrenci. */
  function ciz(t, T) {
    durum(t, T);
    const u = E.yum(oran(T.t0, T.t1, t));
    const d = kameraKoy(kam, [lerp(-0.76, -0.66, u), lerp(1.76, 1.72, u), lerp(0.3, 0.27, u)], [1.42, 0.69, -0.43], 44, { t, sallanti: 0.005 });
    return { sahne: S.sahne, kamera: kam, odak: [d + 0.45, 1.1, 0.03, 0], ayar: { pozlama: 1.04, bloom: 0.55, vinyet: 0.34 } };
  }
  /** Kameramanın merceğinden: reklam olarak yayınlanacak görüntü (kameraman ve kamera görünmez). */
  function video(t, T) {
    const { gul } = durum(t, T);
    const yakin = E.yum(oran(T.gul + 0.1, T.gul + 1.0, t));
    const d = kameraKoy(vkam, [-0.45 + 0.15 * yakin, 1.0, -0.12], [HEDEF[0], HEDEF[1] + 0.03 + 0.02 * gul, HEDEF[2] + 0.06], lerp(47, 44, yakin), { t, sallanti: 0.006 });
    return { sahne: S.sahne, kamera: vkam, odak: [d, 0.8, 0.04, 0], ayar: { pozlama: 1.06, bloom: 0.45, vinyet: 0.25 } };
  }
  const hareket = (t, T) => (Math.abs(t - T.yanlis) < 0.12 || Math.abs(t - T.dogru) < 0.12 ? 3 : 2);
  return { ciz, video, hareket, sure: 2.4 };
}
