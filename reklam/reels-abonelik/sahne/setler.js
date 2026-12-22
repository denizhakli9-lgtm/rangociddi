// Setler: aynı mahallenin dükkânları. Ölçüler metre; karakterler oyuncak oranında (yetişkin ≈ 1,3 m)
// olduğu için kapı ve eşyalar da ona göre küçük tutulur. Her set kendi sahnesini, güneşini ve dolgu ışığını kurar.
import * as THREE from 'three';
import { rasgele, TAU, DEG, lerp, clamp, gurultu } from './arac.js';
import { tuval, doku, ahsap, siva, kopuk, kumas, golgeLekesi, alan } from './doku.js';

/** Önizlemede küçültülebilen ayarlar. */
export const AYAR = { golge: 4096 };

export const M = (renk, r = 0.8, ek = {}) => new THREE.MeshStandardMaterial({ color: renk, roughness: r, ...ek });
export function kutu(w, h, d, mat, x = 0, y = 0, z = 0, ust = null, golge = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = golge; m.receiveShadow = true; if (ust) ust.add(m); return m;
}
export function ag(geo, mat, ust = null, golge = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = golge; m.receiveShadow = true; if (ust) ust.add(m); return m; }

/** Yerde yumuşak temas gölgesi. */
export function leke(ust, x, z, rx, rz = rx, guc = 0.5, y = 0.004) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: golgeLekesi(), transparent: true, opacity: guc, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.scale.set(rx * 2, rz * 2, 1); m.renderOrder = 1; ust.add(m); return m;
}

export function isiklar(sahne, env, { gunes = [-2.6, 4.3, -7.0], hedef = [0.4, 0, 0.6], renk = 0xffdcb0, guc = 3.6, gok = 0xfff1de, yer = 0xb08a66, ortam = 0.95, dolgu = 0.55, alanG = 13, envGuc = 0.5 } = {}) {
  sahne.environment = env; sahne.environmentIntensity = envGuc;
  const s = new THREE.DirectionalLight(renk, guc); s.position.set(...gunes); s.target.position.set(...hedef);
  s.castShadow = true; s.shadow.mapSize.set(AYAR.golge, AYAR.golge); const c = s.shadow.camera; c.left = -alanG / 2; c.right = alanG / 2; c.top = alanG / 2; c.bottom = -alanG / 2; c.near = 0.5; c.far = 30;
  s.shadow.bias = -0.0004; s.shadow.normalBias = 0.012; s.shadow.radius = 3.2;
  const h = new THREE.HemisphereLight(gok, yer, ortam);
  const d = new THREE.DirectionalLight(0xdfe8ff, dolgu); d.position.set(1.6, 2.6, 6);
  sahne.add(s, s.target, h, d);
  return { gunes: s, yarikure: h, dolgu: d };
}

/** Yönlü ışığın gölge kutusunu bir bölgeye sıkıştırır: ışığın yönü değişmez, gölge çözünürlüğü artar. */
export function golgeOdakla(isik, merkez, boyut, yon) {
  const d = new THREE.Vector3(...yon).normalize();
  isik.target.position.set(merkez[0], merkez[1], merkez[2]); isik.position.set(merkez[0] - d.x * 14, merkez[1] - d.y * 14, merkez[2] - d.z * 14);
  const c = isik.shadow.camera; c.left = -boyut / 2; c.right = boyut / 2; c.top = boyut / 2; c.bottom = -boyut / 2; c.near = 0.5; c.far = 36; c.updateProjectionMatrix();
  isik.target.updateMatrixWorld();
}

/** Sokak fonu: karşıdaki pastel cepheler (camların ardında, bulanık ve aşırı pozlanmış görünür). */
export function sokakFonu() {
  const W = 2048, H = 1024, c = tuval(W, H), g = c.getContext('2d'), r = rasgele(8);
  const gk = g.createLinearGradient(0, 0, 0, H * 0.55); gk.addColorStop(0, '#CFE6F7'); gk.addColorStop(1, '#FDF1DE'); g.fillStyle = gk; g.fillRect(0, 0, W, H);
  const renkler = ['#F6D2B8', '#CFE3D0', '#F7E3B0', '#E8C9D8', '#C9DDEF', '#F2C6A6', '#DCE8C2'];
  let x = -40;
  while (x < W) {
    const w = 190 + r() * 150, h = 420 + r() * 330, y = H * 0.86 - h, col = renkler[Math.floor(r() * renkler.length)];
    g.fillStyle = col; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x, y, w, 14);
    for (let yy = y + 50; yy < H * 0.86 - 190; yy += 108) for (let xx = x + 26; xx < x + w - 60; xx += 82) { g.fillStyle = 'rgba(96,120,140,0.5)'; g.fillRect(xx, yy, 46, 66); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(xx, yy, 46, 8); }
    g.fillStyle = ['#E98A8A', '#7FB7A4', '#E9B45F', '#8FA8DA'][Math.floor(r() * 4)]; g.beginPath(); g.moveTo(x + 8, H * 0.86 - 170); g.lineTo(x + w - 8, H * 0.86 - 170); g.lineTo(x + w + 6, H * 0.86 - 132); g.lineTo(x - 6, H * 0.86 - 132); g.fill();
    g.fillStyle = 'rgba(70,90,100,0.55)'; g.fillRect(x + 22, H * 0.86 - 128, w - 44, 128);
    x += w + 4;
  }
  for (let i = 0; i < 7; i++) { const tx = r() * W, ty = H * 0.86 - 150 - r() * 60; g.fillStyle = '#7B5B45'; g.fillRect(tx - 7, ty, 14, 150 + r() * 60); g.fillStyle = ['#8FBF8A', '#A7CF95', '#7FB07E'][i % 3]; g.beginPath(); g.arc(tx, ty - 40, 78 + r() * 30, 0, 7); g.fill(); g.beginPath(); g.arc(tx + 50, ty, 56, 0, 7); g.fill(); g.beginPath(); g.arc(tx - 52, ty + 6, 52, 0, 7); g.fill(); }
  g.fillStyle = '#D9CFC2'; g.fillRect(0, H * 0.86, W, H * 0.14);
  return doku(c, { srgb: true });
}

/** Işık huzmesi dilimi için pencere maskesi. */
function camMaskesi(bolmeler) {
  const W = 512, H = 512, c = tuval(W, H), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.filter = 'blur(9px)'; g.fillStyle = '#fff';
  for (const [x0, y0, x1, y1] of bolmeler) g.fillRect(x0 * W, (1 - y1) * H, (x1 - x0) * W, (y1 - y0) * H);
  g.filter = 'none';
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.35)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  return doku(c, { srgb: true });
}

export function tersYazi(yazi, renk = '#ffffff') {
  const W = 1024, H = 256, c = tuval(W, H), g = c.getContext('2d');
  g.translate(W, 0); g.scale(-1, 1); g.fillStyle = renk; g.font = '800 150px Figtree'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.letterSpacing = '26px'; g.fillText(yazi, W / 2, H / 2 + 8);
  return doku(c, { srgb: true });
}

export const PASTEL = ['#9ED9C5', '#C9B6F2', '#A9CFF5', '#F9C49A', '#F6E3A1', '#B7CDA7'];

/** Rulo mat (raftaki süs). */
export function ruloMat(renk, boy = 0.5, r = 0.06) {
  const g = new THREE.Group();
  const m = ag(new THREE.CylinderGeometry(r, r, boy, 28), M(renk, 0.85, { normalMap: kopuk().normalMap, normalScale: new THREE.Vector2(0.4, 0.4) }), g); m.rotation.z = Math.PI / 2;
  for (const i of [-1, 1]) { const u = ag(new THREE.RingGeometry(r * 0.18, r * 0.98, 24, 4), M(new THREE.Color(renk).multiplyScalar(0.8), 0.9, { side: THREE.DoubleSide }), g, false); u.rotation.y = Math.PI / 2; u.position.x = i * (boy / 2 + 0.001); }
  return g;
}

export function saksi(ust, x, z, olcek = 1, tohum = 3) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(olcek); ust.add(g);
  ag(new THREE.CylinderGeometry(0.17, 0.13, 0.3, 28), M('#E7DCCB', 0.7), g).position.y = 0.15;
  ag(new THREE.CylinderGeometry(0.155, 0.155, 0.02, 28), M('#4A3A2E', 1), g, false).position.y = 0.295;
  const r = rasgele(tohum), ym = M('#5E9B72', 0.6, { side: THREE.DoubleSide });
  for (let i = 0; i < 11; i++) {
    const a = r() * TAU, e = 0.25 + r() * 0.7, L = 0.5 + r() * 0.55;
    const sap = ag(new THREE.CylinderGeometry(0.008, 0.011, L, 6), M('#4F7F5D', 0.7), g); sap.position.set(Math.cos(a) * Math.sin(e) * L / 2, 0.3 + Math.cos(e) * L / 2, Math.sin(a) * Math.sin(e) * L / 2);
    sap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a) * Math.sin(e), Math.cos(e), Math.sin(a) * Math.sin(e)));
    const yp = ag(new THREE.SphereGeometry(0.13 + r() * 0.06, 14, 10), i % 3 ? ym : M('#74B187', 0.6), g); yp.scale.set(1, 0.07, 0.72);
    yp.position.set(Math.cos(a) * Math.sin(e) * L, 0.3 + Math.cos(e) * L, Math.sin(a) * Math.sin(e) * L); yp.rotation.set(r() * 0.8 - 0.4, a, e * 0.7);
  }
  leke(ust, x, z, 0.3 * olcek, 0.3 * olcek, 0.5);
  return g;
}

/** Vitrinli dükkân kabuğu: arka duvarda camekân ve kapı, yanlarda duvar, ahşap zemin, dışarıda sokak. */
export function dukkan(sahne, o = {}) {
  const a = { gen: 6.4, on: 6.8, arka: -3.2, tavan: 2.7, duvar: '#F4EADD', dogramaRenk: '#3E524C', kapiX: [-0.85, 0.05], kapiY: 1.95, cam: true, yazi: null, zemin: true, ...o };
  const g = new THREE.Group(); sahne.add(g);
  const sv = siva();
  const duvarM = M(a.duvar, 0.92, { normalMap: sv.normalMap, normalScale: new THREE.Vector2(0.35, 0.35) });
  const dog = M(a.dogramaRenk, 0.55);
  const hw = a.gen / 2, zb = a.arka, H = a.tavan, derin = a.on - zb;
  if (a.zemin) {
    const z = ahsap(); const fg = new THREE.PlaneGeometry(a.gen + 0.4, derin + 0.4);
    const uv = fg.attributes.uv, ps = fg.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ps.getY(i) / 2, ps.getX(i) / 2); // tahtalar odanın uzun ekseni boyunca
    const zm = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: z.map, normalMap: z.normalMap, roughnessMap: z.roughnessMap, roughness: 1, normalScale: new THREE.Vector2(0.7, 0.7) }));
    zm.rotation.x = -Math.PI / 2; zm.position.set(0, 0, zb + derin / 2); zm.receiveShadow = true; g.add(zm);
  }
  // yan duvarlar, tavan, süpürgelik
  kutu(0.16, H, derin + 0.3, duvarM, -hw - 0.08, H / 2, zb + derin / 2, g); kutu(0.16, H, derin + 0.3, duvarM, hw + 0.08, H / 2, zb + derin / 2, g);
  const tavan = kutu(a.gen + 0.5, 0.12, derin + 0.6, M('#FBF7F0', 0.95), 0, H + 0.06, zb + derin / 2, g);
  const sup = M('#EDE3D6', 0.7);
  kutu(0.03, 0.09, derin, sup, -hw + 0.015, 0.045, zb + derin / 2, g, false); kutu(0.03, 0.09, derin, sup, hw - 0.015, 0.045, zb + derin / 2, g, false);
  // camekân: alt duvar, üst duvar, doğramalar
  const [kx0, kx1] = a.kapiX, altH = 0.36, ustY = 2.28, D = 0.09;
  kutu(kx0 + hw, altH, 0.16, duvarM, (-hw + kx0) / 2, altH / 2, zb, g); kutu(hw - kx1, altH, 0.16, duvarM, (kx1 + hw) / 2, altH / 2, zb, g);
  kutu(a.gen + 0.3, H - ustY, 0.2, duvarM, 0, (H + ustY) / 2, zb, g);
  kutu(kx0 + hw + 0.06, 0.04, 0.26, M('#EDE3D6', 0.6), (-hw + kx0) / 2, altH + 0.02, zb + 0.03, g); kutu(hw - kx1 + 0.06, 0.04, 0.26, M('#EDE3D6', 0.6), (kx1 + hw) / 2, altH + 0.02, zb + 0.03, g);
  const dik = (x, y0 = altH, y1 = ustY) => kutu(D * 0.75, y1 - y0, D, dog, x, (y0 + y1) / 2, zb, g);
  const yat = (x0, x1, y) => kutu(x1 - x0, D * 0.75, D, dog, (x0 + x1) / 2, y, zb, g);
  const bolmeler = [];
  const pencere = (x0, x1) => {
    const n = Math.max(1, Math.round((x1 - x0) / 1.0)), w = (x1 - x0) / n;
    for (let i = 0; i <= n; i++) dik(x0 + i * w);
    yat(x0, x1, altH + 0.03); yat(x0, x1, ustY - 0.03); yat(x0, x1, 1.78);
    for (let i = 0; i < n; i++) { bolmeler.push([x0 + i * w + 0.04, altH + 0.07, x0 + (i + 1) * w - 0.04, 1.74]); bolmeler.push([x0 + i * w + 0.04, 1.82, x0 + (i + 1) * w - 0.04, ustY - 0.07]); }
  };
  pencere(-hw + 0.05, kx0 - 0.1); pencere(kx1 + 0.1, hw - 0.05);
  // kapı kasası ve üst vasistas
  dik(kx0 - 0.045, 0, ustY); dik(kx1 + 0.045, 0, ustY); yat(kx0 - 0.08, kx1 + 0.08, a.kapiY + 0.04); yat(kx0 - 0.08, kx1 + 0.08, ustY - 0.03);
  bolmeler.push([kx0, a.kapiY + 0.08, kx1, ustY - 0.07]);
  if (a.cam) { const cm = new THREE.MeshStandardMaterial({ color: 0xdff1f5, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false });
    const c1 = new THREE.Mesh(new THREE.PlaneGeometry(a.gen, ustY - altH), cm); c1.position.set(0, (ustY + altH) / 2, zb - 0.01); c1.renderOrder = 0; g.add(c1); }
  if (a.yazi) { const ym = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.375), new THREE.MeshStandardMaterial({ map: tersYazi(a.yazi), transparent: true, alphaTest: 0.35, roughness: 0.7, side: THREE.DoubleSide, opacity: 0.92 }));
    ym.position.set(a.yaziX ?? (kx1 + hw) / 2 + 0.05, 1.42, zb + 0.005); ym.castShadow = true; g.add(ym); }
  // kapı kanadı (menteşe kx0'da, içeri açılır)
  const kapi = new THREE.Group(); kapi.position.set(kx0, 0, zb + 0.02); g.add(kapi);
  const kw = kx1 - kx0, kh = a.kapiY;
  kutu(0.07, kh, 0.05, dog, 0.035, kh / 2, 0, kapi); kutu(0.07, kh, 0.05, dog, kw - 0.035, kh / 2, 0, kapi); kutu(kw, 0.07, 0.05, dog, kw / 2, kh - 0.035, 0, kapi); kutu(kw, 0.16, 0.05, dog, kw / 2, 0.08, 0, kapi);
  const kcam = new THREE.Mesh(new THREE.PlaneGeometry(kw - 0.14, kh - 0.23), new THREE.MeshStandardMaterial({ color: 0xdff1f5, roughness: 0.04, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide })); kcam.position.set(kw / 2, kh / 2 + 0.045, 0); kapi.add(kcam);
  const kol = ag(new THREE.CapsuleGeometry(0.014, 0.3, 6, 12), M('#D4AF37', 0.3, { metalness: 0.9 }), kapi); kol.position.set(kw - 0.1, 0.98, 0.05);
  // kapı zili: kasanın üstünde, yaylı pirinç çan
  const zil = new THREE.Group(); zil.position.set(kx0 + kw * 0.62, kh + 0.03, zb + 0.14); g.add(zil);
  const pirinc = M('#D4AF37', 0.28, { metalness: 0.95 });
  const kolG = ag(new THREE.TorusGeometry(0.07, 0.006, 8, 20, Math.PI), pirinc, g, false); kolG.position.set(kx0 + kw * 0.62, kh + 0.1, zb + 0.07); kolG.rotation.y = Math.PI / 2;
  const can = new THREE.Group(); zil.add(can);
  const govde = ag(new THREE.SphereGeometry(0.05, 24, 14, 0, TAU, 0, Math.PI * 0.6), pirinc, can); govde.position.y = -0.04;
  ag(new THREE.SphereGeometry(0.014, 12, 8), pirinc, can, false).position.y = -0.085;
  // dışarısı
  const fon = new THREE.Mesh(new THREE.PlaneGeometry(30, 15), new THREE.MeshBasicMaterial({ map: sokakFonu(), toneMapped: false, color: new THREE.Color(2.3, 2.15, 1.95) })); fon.position.set(0, 5.4, zb - 9); g.add(fon);
  const kaldirim = new THREE.Mesh(new THREE.PlaneGeometry(30, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 2.3, 2.0), toneMapped: false })); kaldirim.rotation.x = -Math.PI / 2; kaldirim.position.set(0, -0.02, zb - 5.05); g.add(kaldirim);
  return { g, kapi, zil: can, bolmeler, duvarM, dog, zb, hw, H, kx0, kx1, tavan };
}

/** Pencere ve kapıdan giren sabah ışığı huzmeleri (toplamalı dilimler) ve toz zerreleri. */
export function huzmeler(sahne, kabuk, gunesYon, { guc = 0.05, dilim = 7, uzun = 4.2, kapiAcik = true } = {}) {
  const { hw, zb } = kabuk, g = new THREE.Group(); sahne.add(g);
  const bol = kabuk.bolmeler.slice(); if (kapiAcik) bol.push([kabuk.kx0, 0.02, kabuk.kx1, 1.93]);
  const mask = camMaskesi(bol.map(([x0, y0, x1, y1]) => [(x0 + hw) / (2 * hw), y0 / 2.4, (x1 + hw) / (2 * hw), y1 / 2.4]));
  const yon = new THREE.Vector3(...gunesYon).normalize();
  for (let i = 0; i < dilim; i++) {
    const d = (i + 0.6) / dilim * uzun, k = d / -yon.y; // ışık boyunca ilerle
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * hw, 2.4), new THREE.MeshBasicMaterial({ map: mask, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, color: new THREE.Color(1.0, 0.86, 0.66).multiplyScalar(guc * (1 - i / dilim * 0.55)) }));
    m.position.set(yon.x * d * 1.0, 1.2 + yon.y * d * 0.999, zb + 0.06 + yon.z * d); m.renderOrder = 5; g.add(m);
  }
  // toz
  const N = 260, r = rasgele(99), pos = new Float32Array(N * 3), taban = [];
  for (let i = 0; i < N; i++) taban.push([(r() - 0.5) * 3.2, 0.25 + r() * 1.7, zb + 0.4 + r() * 3.6, r() * 100, 0.4 + r()]);
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const nc = tuval(64, 64), ng = nc.getContext('2d'), gr = ng.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); ng.fillStyle = gr; ng.fillRect(0, 0, 64, 64);
  const toz = new THREE.Points(tg, new THREE.PointsMaterial({ map: doku(nc, { srgb: true }), size: 0.022, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xffe2b8, toneMapped: false, sizeAttenuation: true }));
  toz.frustumCulled = false; toz.renderOrder = 6; g.add(toz);
  const guncelle = (t) => { for (let i = 0; i < N; i++) { const b = taban[i]; pos[i * 3] = b[0] + gurultu(t * 0.11 * b[4] + b[3], 1) * 0.25; pos[i * 3 + 1] = b[1] + gurultu(t * 0.09 * b[4] + b[3], 2) * 0.2 - ((t * 0.012 * b[4]) % 0.3); pos[i * 3 + 2] = b[2] + gurultu(t * 0.1 * b[4] + b[3], 3) * 0.25; } tg.attributes.position.needsUpdate = true; };
  return { g, guncelle };
}

/** Pilates stüdyosu: açılış, panel ve kapanış sahnelerinin seti. */
export function studyo(env) {
  const sahne = new THREE.Scene();
  const gunesYon = [0.288, -0.498, 0.817], lambaYon = [0.30, -1.0, 0.22];
  const isik = isiklar(sahne, env, { gunes: [-2.6 + 0.4, 4.5, -7.38 + 0.6], hedef: [0.4, 0, 0.6], guc: 4.4, ortam: 0.5, dolgu: 0.36, envGuc: 0.42, gok: 0xeef3ff, yer: 0xcfa67c });
  // tavan lambalarının yumuşak ışığı: salonun güneş almayan kısmında da biçim ve gölge verir
  const lamba = new THREE.DirectionalLight(0xfff1df, 0.85); lamba.castShadow = true; lamba.shadow.mapSize.set(AYAR.golge / 2, AYAR.golge / 2);
  lamba.shadow.bias = -0.0005; lamba.shadow.normalBias = 0.01; lamba.shadow.radius = 7; sahne.add(lamba, lamba.target); isik.lamba = lamba;
  golgeOdakla(isik.gunes, [0, 0, -0.6], 9, gunesYon); golgeOdakla(lamba, [0, 0, -1], 7, lambaYon);
  const kabuk = dukkan(sahne, { yazi: 'PİLATES', on: 9.4 });
  const hz = huzmeler(sahne, kabuk, gunesYon, { guc: 0.05 });
  const g = kabuk.g, hw = kabuk.hw, zb = kabuk.zb;
  // boş ders matları (iki sıra) ve köpük bloklar
  const km = kopuk();
  const bosMatlar = [];
  const sira = [[-0.99, 0], [0.39, 1], [-0.99, 2], [0.39, 3], [-0.99, 4], [0.39, 5], [-0.99, 0], [0.39, 2], [-0.99, 3], [0.39, 4], [-0.99, 1], [0.39, 0]];
  sira.forEach(([x, ri], i) => {
    const z = -0.55 + Math.floor(i / 2) * 1.72;
    const m = ag(new THREE.BoxGeometry(0.52, 0.012, 1.42), M(PASTEL[ri % 6], 0.86, { normalMap: km.normalMap, normalScale: new THREE.Vector2(0.5, 0.5) }), g, false);
    m.position.set(x, 0.007, z); m.rotation.y = (i % 3 - 1) * 0.012; m.receiveShadow = true; bosMatlar.push(m);
    const b = kutu(0.2, 0.08, 0.12, M(new THREE.Color(PASTEL[(ri + 2) % 6]).multiplyScalar(0.92), 0.9), x + (i % 2 ? 0.1 : -0.1), 0.053, z - 0.52, g); b.rotation.y = 0.2 - i * 0.07;
    leke(g, x, z, 0.33, 0.78, 0.22);
  });
  // sol duvar: raf ve rulo matlar, saat
  const rafM = M('#C99A6B', 0.6);
  for (const y of [0.62, 1.02]) { kutu(0.26, 0.03, 1.7, rafM, -hw + 0.13, y, -1.2, g);
    for (let i = 0; i < 5; i++) { const rm = ruloMat(PASTEL[(i + (y > 0.8 ? 2 : 0)) % 6], 0.24, 0.062); rm.position.set(-hw + 0.13, y + 0.078, -1.9 + i * 0.34); rm.rotation.y = Math.PI / 2 * 0 ; g.add(rm); } }
  const saat = new THREE.Group(); saat.position.set(-hw + 0.02, 1.9, 0.3); saat.rotation.y = Math.PI / 2; g.add(saat);
  ag(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 40), M('#FBF7F0', 0.6), saat, false).rotation.x = Math.PI / 2;
  ag(new THREE.TorusGeometry(0.2, 0.014, 10, 40), M('#D4AF37', 0.3, { metalness: 0.9 }), saat, false);
  const akr = kutu(0.012, 0.11, 0.008, M('#2b2b2b', 0.5), 0, 0.045, 0.02, saat, false); akr.geometry.translate(0, 0, 0); akr.rotation.z = -1.4; akr.position.set(0.05, 0.01, 0.02);
  const yel = kutu(0.008, 0.16, 0.008, M('#2b2b2b', 0.5), 0, 0.07, 0.022, saat, false);
  // sağ duvar: bar, toplar
  const bar = ag(new THREE.CylinderGeometry(0.022, 0.022, 4.2, 16), rafM, g); bar.rotation.x = Math.PI / 2; bar.position.set(hw - 0.16, 0.86, 0.2);
  for (let i = 0; i < 4; i++) kutu(0.16, 0.02, 0.03, M('#D4AF37', 0.3, { metalness: 0.9 }), hw - 0.08, 0.84, -1.7 + i * 1.3, g);
  const toplar = [];
  [[hw - 0.5, -2.3, 0.34, '#F9C49A'], [hw - 0.42, -1.55, 0.27, '#A9CFF5'], [hw - 1.05, -2.55, 0.24, '#C9B6F2']].forEach(([x, z, r, c]) => { const t = ag(new THREE.SphereGeometry(r, 48, 32), M(c, 0.42), g); t.position.set(x, r, z); toplar.push(t); leke(g, x, z, r * 0.95, r * 0.95, 0.5); });
  saksi(g, -hw + 0.42, -2.62, 1.05, 3); saksi(g, hw - 0.36, 1.2, 0.8, 11);
  // tavan lambaları
  const lambalar = new THREE.Group(); g.add(lambalar);
  for (const [x, z] of [[-0.3, -1.2], [-0.3, 1.6], [-0.3, 4.2], [-0.3, 6.8]]) { ag(new THREE.CylinderGeometry(0.004, 0.004, 0.5, 6), M('#333', 0.5), lambalar, false).position.set(x, 2.45, z);
    const lb = ag(new THREE.SphereGeometry(0.16, 28, 18, 0, TAU, 0, Math.PI * 0.55), M('#F4EADD', 0.5, { side: THREE.DoubleSide }), lambalar, false); lb.position.set(x, 2.14, z); }
  /** Tepeden çekimde tavan görünmez olur ama gölgesi kalır (ışık değişmesin). */
  const tavanGizle = (gizli) => { const m = kabuk.tavan.material; m.colorWrite = !gizli; m.depthWrite = !gizli; lambalar.visible = !gizli; };
  return { sahne, kabuk, isik, huzme: hz, bosMatlar, toplar, gunesYon, lambaYon, tavanGizle, guncelle(t) { hz.guncelle(t); } };
}
