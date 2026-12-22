// Sokak: aynı mahallenin üç dükkânı yan yana — Gitar Atölyesi, Pilates Stüdyosu, Tırnak Stüdyosu.
// Cepheler z = 0 düzleminde, +Z'ye (kaldırıma) bakar. Kaldırım z 0…2.6, sonrası yol. Ölçek oyuncak oranında.
import * as THREE from 'three';
import { M, kutu, ag, leke, isiklar, golgeOdakla, saksi } from './setler.js';
import { tuval, doku, siva } from './doku.js';
import { rasgele, TAU, lerp } from './arac.js';
import { kadroGizle } from './kadro.js';

function kaldirimDokusu() {
  const W = 1024, c = tuval(W, W), g = c.getContext('2d'), r = rasgele(21), n = 4, s = W / n;
  g.fillStyle = '#B9AD9E'; g.fillRect(0, 0, W, W);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = 0.94 + r() * 0.1; g.fillStyle = `rgb(${(222 * v) | 0},${(211 * v) | 0},${(196 * v) | 0})`; g.fillRect(i * s + 3, j * s + 3, s - 6, s - 6); }
  for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(${r() > 0.5 ? 255 : 90},${r() > 0.5 ? 250 : 80},${r() > 0.5 ? 240 : 70},${0.03 + r() * 0.05})`; g.fillRect(r() * W, r() * W, 1 + r() * 2.5, 1 + r() * 2.5); }
  return c;
}
function asfaltDokusu() {
  const W = 512, c = tuval(W, W), g = c.getContext('2d'), r = rasgele(5);
  g.fillStyle = '#6E6A68'; g.fillRect(0, 0, W, W);
  for (let i = 0; i < 9000; i++) { const v = 80 + r() * 70; g.fillStyle = `rgba(${v},${v},${v + 3},${0.18 + r() * 0.3})`; g.fillRect(r() * W, r() * W, 1 + r() * 2, 1 + r() * 2); }
  return c;
}

/** Vitrinin ardındaki dükkân içi: yumuşak, sıcak bir resim (camın arkasında flu görünür). */
function icResmi(tur, duvar) {
  const W = 1024, H = 640, c = tuval(W, H), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, duvar); gr.addColorStop(0.72, duvar); gr.addColorStop(0.73, '#B98A5E'); gr.addColorStop(1, '#8E6644'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const isik = g.createRadialGradient(W * 0.5, H * 0.15, 20, W * 0.5, H * 0.15, W * 0.6); isik.addColorStop(0, 'rgba(255,236,200,0.55)'); isik.addColorStop(1, 'rgba(255,236,200,0)'); g.fillStyle = isik; g.fillRect(0, 0, W, H);
  if (tur === 'pilates') {
    const rk = ['#9ED9C5', '#C9B6F2', '#A9CFF5', '#F9C49A', '#F6E3A1'];
    rk.forEach((k, i) => { g.fillStyle = k; g.beginPath(); g.roundRect(90 + i * 175, H * 0.76 + (i % 2) * 22, 150, 26, 10); g.fill(); });
    g.fillStyle = '#F7A8C4'; g.beginPath(); g.roundRect(W * 0.36, H * 0.9, W * 0.3, 30, 10); g.fill();
    [['#F9C49A', 820, 70], ['#A9CFF5', 905, 52]].forEach(([k, x, rr]) => { g.fillStyle = k; g.beginPath(); g.arc(x, H * 0.73 - rr + 8, rr, 0, 7); g.fill(); });
  } else if (tur === 'gitar') {
    [[190, '#C98A4B'], [400, '#8A4B32'], [800, '#E0B070']].forEach(([x, k]) => { g.fillStyle = '#5B3A26'; g.fillRect(x - 9, 110, 18, 190); g.fillStyle = k; g.beginPath(); g.ellipse(x, 345, 62, 54, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(x, 280, 46, 40, 0, 0, 7); g.fill(); g.fillStyle = '#2A1A12'; g.beginPath(); g.arc(x, 300, 17, 0, 7); g.fill(); });
    g.fillStyle = '#3B3B40'; g.beginPath(); g.roundRect(560, H * 0.73 - 120, 150, 120, 12); g.fill(); g.fillStyle = '#C9B28A'; g.beginPath(); g.roundRect(574, H * 0.73 - 106, 122, 78, 8); g.fill();
  } else {
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.roundRect(120, 150, 360, 16, 6); g.fill(); g.beginPath(); g.roundRect(120, 270, 360, 16, 6); g.fill();
    const rk = ['#E5484D', '#F0679D', '#F9C49A', '#C9B6F2', '#9ED9C5', '#D4AF37', '#A9CFF5', '#8A4B32'];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 8; i++) { g.fillStyle = rk[(i + j * 3) % 8]; g.beginPath(); g.roundRect(136 + i * 42, 104 + j * 120, 26, 46, 7); g.fill(); g.fillStyle = '#2B2B2B'; g.fillRect(143 + i * 42, 86 + j * 120, 12, 20); }
    g.fillStyle = '#F4D6DD'; g.beginPath(); g.ellipse(760, 240, 110, 150, 0, 0, 7); g.fill(); g.strokeStyle = '#D4AF37'; g.lineWidth = 10; g.stroke();
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.roundRect(600, H * 0.73 - 70, 320, 70, 10); g.fill();
  }
  g.fillStyle = 'rgba(30,20,14,0.28)'; g.fillRect(0, 0, W, H);
  return doku(c, { srgb: true });
}

function yaziDokusu(yazi, renk, { W = 2048, H = 320, boyut = 190, aralik = 14, agirlik = 800 } = {}) {
  const c = tuval(W, H), g = c.getContext('2d');
  g.fillStyle = renk; g.font = `${agirlik} ${boyut}px Figtree`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.letterSpacing = `${aralik}px`; g.fillText(yazi, W / 2, H / 2 + 8);
  return doku(c, { srgb: true, aniso: 8 });
}

function tente(ust, x, w, renk, y = 2.06) {
  const N = 64, c = tuval(N * 8, 64), g = c.getContext('2d');
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#FBF4E8' : renk; g.fillRect(i * N, 0, N, 64); }
  const t = doku(c, { srgb: true, tekrar: [Math.round(w / 0.56) / 2, 1] });
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, side: THREE.DoubleSide });
  const g1 = new THREE.Group(); g1.position.set(x, y, 0.06); ust.add(g1);
  const egik = ag(new THREE.BoxGeometry(w, 0.018, 0.74), m, g1); egik.position.set(0, -0.14, 0.34); egik.rotation.x = 0.4;
  const sacak = ag(new THREE.BoxGeometry(w, 0.13, 0.014), m, g1); sacak.position.set(0, -0.345, 0.682);
  for (const i of [-1, 1]) { const kol = ag(new THREE.CylinderGeometry(0.008, 0.008, 0.72, 8), M('#3A3A3A', 0.4, { metalness: 0.8 }), g1); kol.position.set(i * (w / 2 - 0.02), -0.2, 0.34); kol.rotation.x = Math.PI / 2 + 0.28; }
  return g1;
}

function agac(ust, x, z, olcek = 1, tohum = 1) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(olcek); ust.add(g);
  const r = rasgele(tohum);
  ag(new THREE.CylinderGeometry(0.06, 0.085, 1.5, 12), M('#7B5B45', 0.9), g).position.y = 0.75;
  kutu(0.62, 0.05, 0.62, M('#6B4F3C', 1), 0, 0.012, 0, g, false);
  const yesil = ['#8FBF8A', '#A7CF95', '#7FB07E', '#9CC68F'];
  for (let i = 0; i < 9; i++) { const a = r() * TAU, d = r() * 0.42, y = 1.75 + r() * 0.75;
    const yp = ag(new THREE.IcosahedronGeometry(0.34 + r() * 0.2, 2), M(yesil[i % 4], 0.85, { flatShading: false }), g); yp.position.set(Math.cos(a) * d, y, Math.sin(a) * d); yp.scale.y = 0.86; }
  leke(ust, x, z, 0.75 * olcek, 0.6 * olcek, 0.32);
  return g;
}

const DUKKANLAR = [
  { ad: 'gitar', x: -3.4, yazi: 'GİTAR', tabela: 'GİTAR ATÖLYESİ', duvar: '#F1DFC2', vurgu: '#9C4F33', ic: '#E9D2AE', ust: '#F6D2B8', kapiSag: true },
  { ad: 'pilates', x: 0, yaziY: 1.875, yazi: 'PİLATES', tabela: 'PİLATES STÜDYOSU', duvar: '#F4EADD', vurgu: '#3E524C', ic: '#F4EADD', ust: '#CFE3D0', kapiSag: false },
  { ad: 'tirnak', x: 3.4, yazi: 'TIRNAK', tabela: 'TIRNAK STÜDYOSU', duvar: '#F8E4E4', vurgu: '#B86A80', ic: '#F6E3E6', ust: '#E8C9D8', kapiSag: false },
];
const GEN = 3.4, KAT = 2.56;

function cephe(ust, d, sv) {
  const g = new THREE.Group(); g.position.x = d.x; ust.add(g);
  const duvarM = M(d.duvar, 0.92, { normalMap: sv.normalMap, normalScale: new THREE.Vector2(0.35, 0.35) }), dog = M(d.vurgu, 0.55);
  const hw = GEN / 2, altH = 0.36, ustY = 2.12, kw = 0.84, kapiY = 1.9;
  const kx0 = d.kapiSag ? hw - 0.2 - kw : -hw + 0.2, kx1 = kx0 + kw;       // kapı açıklığı
  const px0 = d.kapiSag ? -hw + 0.16 : kx1 + 0.16, px1 = d.kapiSag ? kx0 - 0.16 : hw - 0.16; // vitrin
  // duvar parçaları (vitrin ve kapı boşlukları açık kalır)
  kutu(GEN, KAT - ustY, 0.22, duvarM, 0, (KAT + ustY) / 2, -0.11, g);
  kutu(px1 - px0 + 0.02, altH, 0.22, duvarM, (px0 + px1) / 2, altH / 2, -0.11, g);
  const sutun = (x0, x1) => { if (x1 - x0 > 0.005) kutu(x1 - x0, ustY, 0.22, duvarM, (x0 + x1) / 2, ustY / 2, -0.11, g); };
  if (d.kapiSag) { sutun(-hw, px0); sutun(px1, kx0); sutun(kx1, hw); } else { sutun(-hw, kx0); sutun(kx1, px0); sutun(px1, hw); }
  kutu(px1 - px0 + 0.1, 0.045, 0.3, M('#EDE3D6', 0.6), (px0 + px1) / 2, altH + 0.022, -0.04, g);
  // vitrin doğraması ve cam
  const D = 0.07, dik = (x, y0, y1) => kutu(D * 0.8, y1 - y0, D, dog, x, (y0 + y1) / 2, -0.05, g), yat = (x0, x1, y) => kutu(x1 - x0, D * 0.8, D, dog, (x0 + x1) / 2, y, -0.05, g);
  const n = 2, pw = (px1 - px0) / n; for (let i = 0; i <= n; i++) dik(px0 + i * pw, altH, ustY);
  yat(px0, px1, altH + 0.03); yat(px0, px1, ustY - 0.03); yat(px0, px1, 1.66);
  const camM = new THREE.MeshStandardMaterial({ color: 0xcfe6ee, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, envMapIntensity: 1.3 });
  const cam = new THREE.Mesh(new THREE.PlaneGeometry(px1 - px0, ustY - altH), camM); cam.position.set((px0 + px1) / 2, (ustY + altH) / 2, -0.06); cam.renderOrder = 3; g.add(cam);
  // dükkânın içi (resim) ve camdaki yazı
  const ic = new THREE.Mesh(new THREE.PlaneGeometry(GEN - 0.1, ustY), new THREE.MeshBasicMaterial({ map: icResmi(d.ad, d.ic), toneMapped: false, color: new THREE.Color(0.95, 0.92, 0.88) })); ic.position.set(0, ustY / 2, -1.0); g.add(ic);
  const tavanIc = kutu(GEN - 0.1, 0.05, 1.0, M('#2A2623', 1), 0, ustY + 0.02, -0.55, g, false); tavanIc.castShadow = true;
  const yz = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 0.2125), new THREE.MeshStandardMaterial({ map: yaziDokusu(d.yazi, '#FFFDF7'), transparent: true, alphaTest: 0.3, roughness: 0.6 }));
  yz.position.set((px0 + px1) / 2, d.yaziY ?? 1.3, -0.045); yz.renderOrder = 4; g.add(yz);
  // kapı
  dik(kx0 - 0.03, 0, ustY); dik(kx1 + 0.03, 0, ustY); yat(kx0 - 0.06, kx1 + 0.06, kapiY + 0.035); yat(kx0 - 0.06, kx1 + 0.06, ustY - 0.03);
  const kapi = new THREE.Group(); kapi.position.set(kx0, 0, -0.05); g.add(kapi);
  kutu(0.07, kapiY, 0.05, dog, 0.035, kapiY / 2, 0, kapi); kutu(0.07, kapiY, 0.05, dog, kw - 0.035, kapiY / 2, 0, kapi); kutu(kw, 0.07, 0.05, dog, kw / 2, kapiY - 0.035, 0, kapi); kutu(kw, 0.18, 0.05, dog, kw / 2, 0.09, 0, kapi);
  const kcam = new THREE.Mesh(new THREE.PlaneGeometry(kw - 0.14, kapiY - 0.25), camM); kcam.position.set(kw / 2, kapiY / 2 + 0.055, 0); kcam.renderOrder = 3; kapi.add(kcam);
  const kol = ag(new THREE.CapsuleGeometry(0.014, 0.3, 6, 12), M('#D4AF37', 0.3, { metalness: 0.9 }), kapi); kol.position.set(kw - 0.1, 0.98, 0.05);
  kutu(kw + 0.16, 0.05, 0.3, M('#CFC3B3', 0.8), (kx0 + kx1) / 2, 0.025, 0.1, g);
  // tabela ve tente
  const tb = kutu(GEN - 0.5, 0.3, 0.05, M(d.vurgu, 0.6), 0, ustY + 0.24, 0.03, g);
  const ty = new THREE.Mesh(new THREE.PlaneGeometry(GEN - 0.7, (GEN - 0.7) * 320 / 2048 * 1.1), new THREE.MeshStandardMaterial({ map: yaziDokusu(d.tabela, '#FFF6E6', { boyut: 150, aralik: 10 }), transparent: true, alphaTest: 0.3, roughness: 0.6 }));
  ty.position.set(0, ustY + 0.235, 0.058); g.add(ty);
  tente(g, (px0 + px1) / 2, px1 - px0 + 0.24, d.vurgu, ustY + 0.06);
  // üst kat
  const ustM = M(d.ust, 0.92, { normalMap: sv.normalMap, normalScale: new THREE.Vector2(0.3, 0.3) });
  kutu(GEN, 2.7, 0.22, ustM, 0, KAT + 1.35, -0.11, g); kutu(GEN + 0.06, 0.08, 0.34, M('#FBF4E8', 0.8), 0, KAT + 0.02, -0.06, g);
  for (const px of [-0.82, 0.82]) { kutu(0.74, 1.02, 0.03, M('#5E7480', 0.25, { metalness: 0.3 }), px, KAT + 1.25, 0.005, g, false);
    kutu(0.82, 0.06, 0.07, M('#FBF4E8', 0.7), px, KAT + 0.72, 0.03, g); kutu(0.82, 0.05, 0.05, M('#FBF4E8', 0.7), px, KAT + 1.78, 0.02, g); kutu(0.04, 1.02, 0.04, M('#FBF4E8', 0.7), px, KAT + 1.25, 0.022, g, false);
    for (const i of [-1, 1]) kutu(0.2, 1.02, 0.025, M(d.vurgu, 0.7), px + i * 0.49, KAT + 1.25, 0.02, g); }
  return { g, kapi, kx0: d.x + kx0, kx1: d.x + kx1, px0: d.x + px0, px1: d.x + px1 };
}

export function sokak(ctx) {
  if (ctx._sokak) return ctx._sokak;
  const sahne = new THREE.Scene();
  sahne.background = new THREE.Color(1.5, 1.85, 2.3);
  const gunesYon = [0.5, -0.62, -0.6];
  const isik = isiklar(sahne, ctx.env, { guc: 5.4, renk: 0xffdcae, ortam: 0.5, dolgu: 0.2, gok: 0xdcebff, yer: 0xd6c2a4, envGuc: 0.36 });
  golgeOdakla(isik.gunes, [0.4, 0, 1.2], 10, gunesYon);
  isik.dolgu.position.set(-3, 2.4, 6);
  const g = new THREE.Group(); sahne.add(g);
  const sv = siva();
  const kt = doku(kaldirimDokusu(), { srgb: true, tekrar: [7, 1.3], aniso: 8 });
  const kald = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.6), new THREE.MeshStandardMaterial({ map: kt, roughness: 0.9 })); kald.rotation.x = -Math.PI / 2; kald.position.set(0, 0, 1.3); kald.receiveShadow = true; g.add(kald);
  kutu(14, 0.1, 0.12, M('#C9BDAE', 0.85), 0, -0.05, 2.66, g, false).receiveShadow = true;
  const yol = new THREE.Mesh(new THREE.PlaneGeometry(22, 9), new THREE.MeshStandardMaterial({ map: doku(asfaltDokusu(), { srgb: true, tekrar: [10, 4] }), roughness: 0.95 })); yol.rotation.x = -Math.PI / 2; yol.position.set(0, -0.1, 7.1); yol.receiveShadow = true; g.add(yol);
  const dukkanlar = {};
  for (const d of DUKKANLAR) dukkanlar[d.ad] = cephe(g, d, sv);
  // komşu binalar (kadraj kenarları boş kalmasın)
  for (const [x, renk] of [[-6.6, '#DCE8C2'], [6.6, '#F7E3B0']]) { kutu(3.0, 5.3, 0.3, M(renk, 0.92, { normalMap: sv.normalMap, normalScale: new THREE.Vector2(0.3, 0.3) }), x, 2.65, -0.15, g);
    kutu(1.5, 1.5, 0.03, M('#566A75', 0.25, { metalness: 0.3 }), x, 1.2, 0.01, g, false); }
  agac(g, -1.72, 2.2, 1, 3); agac(g, 2.05, 2.24, 1.08, 8);
  saksi(g, dukkanlar.pilates.kx1 + 0.02, 0.24, 0.62, 5); saksi(g, dukkanlar.tirnak.px1 - 0.1, 0.22, 0.55, 9); saksi(g, dukkanlar.gitar.px0 + 0.1, 0.22, 0.58, 13);
  // sokak lambası ve bank
  const direk = ag(new THREE.CylinderGeometry(0.03, 0.04, 2.5, 12), M('#33403C', 0.5, { metalness: 0.6 }), g); direk.position.set(3.75, 1.25, 2.38);
  const fener = ag(new THREE.SphereGeometry(0.13, 20, 14), M('#FFF6E0', 0.3, { emissive: 0xfff0d0, emissiveIntensity: 0.25 }), g, false); fener.position.set(3.75, 2.56, 2.38);
  const bank = new THREE.Group(); bank.position.set(-2.9, 0, 0.42); g.add(bank);
  for (let i = 0; i < 3; i++) kutu(1.0, 0.03, 0.09, M('#C99A6B', 0.6), 0, 0.3, -0.1 + i * 0.1, bank);
  kutu(1.0, 0.2, 0.03, M('#C99A6B', 0.6), 0, 0.48, -0.17, bank); for (const i of [-1, 1]) kutu(0.05, 0.3, 0.3, M('#33403C', 0.5, { metalness: 0.5 }), i * 0.42, 0.15, 0, bank);
  leke(g, -2.9, 0.42, 0.6, 0.25, 0.4);
  // ek: bölümlerin bu sahneye eklediği kendi eşyaları; her bölüm çizmeden önce sifirla() ile hepsini gizler, kendininkini açar
  const ek = [];
  return (ctx._sokak = { sahne, isik, gunesYon, dukkanlar, GEN, ek, sifirla() { for (const o of ek) o.visible = false; kadroGizle(sahne); } });
}
