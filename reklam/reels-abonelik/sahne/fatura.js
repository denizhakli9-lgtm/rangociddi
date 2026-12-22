// "Fatura" karakteri: üçe katlanıp açılmış bir kâğıt fatura. Gövdesi katlanma çizgilerinden kırılan, ortası
// hafif göbek yapan ince bir kâğıttır; kolları ve bacakları ince siyah hortum, başında pembe spor bandı var.
// Üzerinde büyük harflerle AYLIK ABONELİK yazar. Yüzü ayrı bir tuvalde çizilir: ifadesi hep ciddi kalır.
import * as THREE from 'three';
import { clamp, lerp, ikiKemik, V } from './arac.js';
import { tuval, doku, kagit, havlu } from './doku.js';

export const F_GEN = 0.5, F_BOY = 0.7, F_KALIN = 0.004, F_BACAK = 0.115;
const SATIR = 42, SUTUN = 20;
const MUREKKEP = '#161616', KAGIT = '#FBF8F0';

/** Faturanın baskısı (ön yüz). 2048 × 2867 (A4 oranı). */
function baskiTuvali() {
  const W = 2048, H = Math.round(W * F_BOY / F_GEN), c = tuval(W, H), g = c.getContext('2d');
  g.fillStyle = KAGIT; g.fillRect(0, 0, W, H);
  // hafif kâğıt lekeleri
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(120,100,70,${0.012 + (i % 7) * 0.002})`; const x = (i * 733) % W, y = (i * 1291) % H, r = 40 + (i * 37) % 160; g.beginPath(); g.ellipse(x, y, r, r * 0.6, i, 0, 7); g.fill(); }
  const orta = W / 2;
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = MUREKKEP;
  // Orta bölme (göbek): AYLIK ABONELİK
  const sig = (yazi, boyut, agirlik, hedefGen) => { g.font = `${agirlik} ${boyut}px Figtree`; const w = g.measureText(yazi).width; return boyut * Math.min(1.25, hedefGen / w); };
  let b1 = sig('AYLIK', 360, 900, W * 0.60); g.font = `900 ${b1}px Figtree`; g.fillText('AYLIK', orta, H * 0.452);
  let b2 = sig('ABONELİK', 300, 900, W * 0.86); g.font = `900 ${b2}px Figtree`; g.fillText('ABONELİK', orta, H * 0.452 + b2 * 0.98);
  g.fillRect(W * 0.07, H * 0.345, W * 0.86, 10); g.fillRect(W * 0.07, H * 0.612, W * 0.86, 10);
  g.font = '700 58px Figtree'; g.textAlign = 'left'; g.fillStyle = '#4a4a4a';
  g.fillText('FATURA', W * 0.07, H * 0.335); g.textAlign = 'right'; g.fillText('№ 0001', W * 0.93, H * 0.335);
  // Alt bölme: satırlar
  const satir = (y, sol, sag, kalin) => { g.font = `${kalin ? 800 : 500} ${kalin ? 84 : 66}px Figtree`; g.fillStyle = kalin ? MUREKKEP : '#555'; g.textAlign = 'left'; g.fillText(sol, W * 0.08, y); g.textAlign = 'right'; g.fillStyle = MUREKKEP; g.fillText(sag, W * 0.92, y);
    g.strokeStyle = 'rgba(0,0,0,0.16)'; g.lineWidth = 3; g.setLineDash([4, 12]); g.beginPath(); g.moveTo(W * 0.08, y + 26); g.lineTo(W * 0.92, y + 26); g.stroke(); g.setLineDash([]); };
  satir(H * 0.715, 'Dönem', 'Her ay'); satir(H * 0.755, 'Takvim', 'Boş'); satir(H * 0.795, 'Randevu', '0');
  satir(H * 0.848, 'ÖDENECEK', 'yine de ₺₺₺', true);
  // barkod
  let x = W * 0.52; const by = H * 0.885;
  for (let i = 0; i < 46; i++) { const w = 6 + ((i * 7919) % 5) * 5; g.fillStyle = MUREKKEP; g.fillRect(x, by, w, H * 0.052); x += w + 6 + ((i * 104729) % 3) * 5; if (x > W * 0.92) break; }
  // damga
  g.save(); g.translate(W * 0.27, H * 0.915); g.rotate(-0.2); g.strokeStyle = 'rgba(205,62,52,0.86)'; g.fillStyle = 'rgba(205,62,52,0.86)'; g.lineWidth = 14;
  g.beginPath(); g.roundRect(-330, -95, 660, 190, 30); g.stroke(); g.font = '900 120px Figtree'; g.textAlign = 'center'; g.fillText('HER AY', 0, 42); g.restore();
  // katlanma çizgileri: ince gölge + ışık
  for (const yy of [H / 3, (2 * H) / 3]) {
    const gr = g.createLinearGradient(0, yy - 26, 0, yy + 26);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.46, 'rgba(60,45,25,0.13)'); gr.addColorStop(0.5, 'rgba(60,45,25,0.24)'); gr.addColorStop(0.56, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, yy - 26, W, 52);
  }
  return c;
}

function arkaTuvali() {
  const W = 512, H = 716, c = tuval(W, H), g = c.getContext('2d');
  g.fillStyle = '#F6F2E8'; g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.05; g.fillStyle = '#000'; g.fillRect(W * 0.1, H * 0.38, W * 0.8, H * 0.2); g.globalAlpha = 1;
  for (const yy of [H / 3, (2 * H) / 3]) { g.fillStyle = 'rgba(60,45,25,0.16)'; g.fillRect(0, yy - 2, W, 4); }
  return c;
}

export class Fatura {
  constructor() {
    this.kok = new THREE.Group();
    const k = kagit();
    const baski = doku(baskiTuvali(), { srgb: true, aniso: 8 });
    const on = new THREE.MeshStandardMaterial({ map: baski, roughness: 0.86, normalMap: k.normalMap, normalScale: new THREE.Vector2(0.35, 0.35) });
    const arka = new THREE.MeshStandardMaterial({ map: doku(arkaTuvali(), { srgb: true }), roughness: 0.9, normalMap: k.normalMap, normalScale: new THREE.Vector2(0.35, 0.35) });
    const kenar = new THREE.MeshStandardMaterial({ color: 0xe9e3d4, roughness: 0.9 });
    this.matOn = on; this.matArka = arka;
    const geo = new THREE.BoxGeometry(F_GEN, F_BOY, F_KALIN, SUTUN, SATIR, 1);
    geo.translate(0, F_BOY / 2, 0);
    this.geo = geo; this.durgun = geo.attributes.position.array.slice();
    this.govde = new THREE.Mesh(geo, [kenar, kenar, kenar, kenar, on, arka]);
    this.govde.castShadow = true; this.govde.receiveShadow = true; this.govde.frustumCulled = false;
    this.kok.add(this.govde);

    // yüz
    this.yuzTuval = tuval(1024, 512); this.yuzDoku = doku(this.yuzTuval, { srgb: true, aniso: 8 });
    this.yuz = new THREE.Mesh(new THREE.PlaneGeometry(F_GEN * 0.86, F_GEN * 0.43), new THREE.MeshStandardMaterial({ map: this.yuzDoku, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.yuz.matrixAutoUpdate = false; this.yuz.renderOrder = 2; this.kok.add(this.yuz);
    this._yuzAnahtar = '';

    // spor bandı
    const hv = havlu();
    const bantMat = new THREE.MeshStandardMaterial({ color: 0xf0679d, roughness: 0.95, normalMap: hv.normalMap, normalScale: new THREE.Vector2(1.2, 1.2) });
    const cizgiMat = new THREE.MeshStandardMaterial({ color: 0xfff3f8, roughness: 0.95, normalMap: hv.normalMap });
    this.bant = new THREE.Group(); this.bant.matrixAutoUpdate = false;
    const bh = 0.062, bd = 0.011;
    for (const z of [1, -1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(F_GEN + 0.03, bh, bd), bantMat); m.position.z = z * (bd / 2 + 0.001); m.castShadow = true; this.bant.add(m);
      const s = new THREE.Mesh(new THREE.BoxGeometry(F_GEN + 0.032, bh * 0.2, bd * 1.05), cizgiMat); s.position.z = z * (bd / 2 + 0.0015); this.bant.add(s);
    }
    for (const x of [1, -1]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(bd + 0.002, bd + 0.002, bh, 16), bantMat); m.position.x = x * (F_GEN / 2 + 0.012); m.castShadow = true; this.bant.add(m); }
    this.kok.add(this.bant);

    // kol ve bacaklar: ince siyah hortum
    this.hortumMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.45 });
    const eldivenMat = new THREE.MeshStandardMaterial({ color: 0xfdfbf6, roughness: 0.7 });
    const ayakMat = new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.6 });
    const ayakPembe = new THREE.MeshStandardMaterial({ color: 0xf0679d, roughness: 0.7 });
    this.uzuv = {};
    for (const ad of ['kolSag', 'kolSol', 'bacakSag', 'bacakSol']) { const m = new THREE.Mesh(new THREE.BufferGeometry(), this.hortumMat); m.castShadow = true; m.frustumCulled = false; this.kok.add(m); this.uzuv[ad] = m; }
    this.el = {};
    for (const ad of ['sag', 'sol']) {
      const g = new THREE.Group();
      const avuc = new THREE.Mesh(new THREE.SphereGeometry(0.036, 24, 16), eldivenMat); avuc.scale.set(1, 0.86, 1.08); avuc.castShadow = true; g.add(avuc);
      const basP = new THREE.Mesh(new THREE.SphereGeometry(0.017, 16, 12), eldivenMat); basP.position.set(ad === 'sag' ? 0.03 : -0.03, 0.012, 0.012); g.add(basP);
      const bilek = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.009, 10, 20), eldivenMat); bilek.rotation.x = Math.PI / 2; bilek.position.y = 0.03; g.add(bilek);
      this.kok.add(g); this.el[ad] = g;
    }
    this.ayak = {};
    for (const ad of ['sag', 'sol']) {
      const g = new THREE.Group();
      const govde = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 16), ayakMat); govde.scale.set(0.82, 0.62, 1.35); govde.position.set(0, 0.03, 0.022); govde.castShadow = true; g.add(govde);
      const burun = new THREE.Mesh(new THREE.SphereGeometry(0.036, 20, 14), ayakPembe); burun.scale.set(0.86, 0.66, 0.8); burun.position.set(0, 0.026, 0.066); g.add(burun);
      const taban = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.044, 0.012, 20), ayakPembe); taban.scale.set(0.84, 1, 1.5); taban.position.set(0, 0.006, 0.022); g.add(taban);
      this.kok.add(g); this.ayak[ad] = g;
    }
    this.s = {}; this.sat = [];
    this.guncelle({});
  }

  /** Kâğıt koordinatındaki (x, u) noktasının kök uzayındaki konumu ve eksenleri. u: 0 alt kenar, 1 üst kenar. */
  cerceve(u, x = 0, z = 0) {
    const f = clamp(u) * SATIR, j = Math.min(SATIR - 1, Math.floor(f)), t = f - j, a = this.sat[j], b = this.sat[j + 1];
    const cy = lerp(a.y, b.y, t), cz = lerp(a.z, b.z, t), cx = lerp(a.x, b.x, t), th = lerp(a.th, b.th, t), ph = lerp(a.ph, b.ph, t);
    const T = V(0, Math.cos(th), Math.sin(th)), N0 = V(0, -Math.sin(th), Math.cos(th)), X0 = V(1, 0, 0);
    const X = X0.clone().multiplyScalar(Math.cos(ph)).addScaledVector(N0, -Math.sin(ph));
    const N = N0.clone().multiplyScalar(Math.cos(ph)).addScaledVector(X0, Math.sin(ph));
    const P = V(cx, cy, cz).addScaledVector(X, x).addScaledVector(N, z);
    return { P, X, T, N };
  }

  _matris(obj, u, x, z, ek = null) {
    const c = this.cerceve(u, x, z);
    obj.matrix.makeBasis(c.X, c.T, c.N).setPosition(c.P);
    if (ek) obj.matrix.multiply(ek);
    obj.matrixWorldNeedsUpdate = true;
  }

  _hortum(mesh, a, b, c, r = 0.0125) {
    const egri = new THREE.QuadraticBezierCurve3(a, new THREE.Vector3().copy(b).multiplyScalar(2).addScaledVector(a, -0.5).addScaledVector(c, -0.5), c);
    mesh.geometry.dispose();
    mesh.geometry = new THREE.TubeGeometry(egri, 18, r, 10, false);
  }

  /**
   * p: { pos:[x,y,z], yon, egim, gobek, kat1, kat2, yan, bukum, ez, kivrim,
   *      elSag, elSol (kök uzayında hedef), ayakSag, ayakSol ([x, yükseklik, z]), ayakYon,
   *      yuz: { gx, gy, kapak, kas, agiz, kirp }, bantAci }
   */
  guncelle(p) {
    const s = this.s = { egim: 0, gobek: 1, kat1: 0, kat2: 0, yan: 0, bukum: 0, ez: 1, kivrim: 1, yukseklik: 0, ...p };
    if (p.pos) this.kok.position.set(p.pos[0], p.pos[1], p.pos[2]);
    if (p.yon != null) this.kok.rotation.y = p.yon;
    if (p.yatik != null) this.kok.rotation.x = p.yatik;
    const boy = F_BOY * s.ez, taban = F_BACAK + s.yukseklik;
    // satır çerçeveleri: açı fonksiyonunu alt kenardan üste doğru topla
    const sat = this.sat; sat.length = 0;
    let y = taban, z = 0;
    const ALT = 8;
    const aci = (u) => {
      const e = 0.012;
      const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
      let th = s.egim - 0.05 + (0.10 + s.kat1) * ss(1 / 3 - e, 1 / 3 + e, u) + (0.02 + s.kat2) * ss(2 / 3 - e, 2 / 3 + e, u);
      if (u > 1 / 3 && u < 2 / 3) th += s.gobek * 0.42 * Math.cos(Math.PI * (u - 1 / 3) * 3) - s.gobek * 0.10;
      return th;
    };
    for (let j = 0; j <= SATIR; j++) {
      const u = j / SATIR, th = aci(u);
      sat.push({ y, z, x: s.yan * u * u * boy, th, ph: s.bukum * u });
      if (j < SATIR) for (let k = 0; k < ALT; k++) { const uu = (j + (k + 0.5) / ALT) / SATIR, t2 = aci(uu); y += Math.cos(t2) * boy / SATIR / ALT; z += Math.sin(t2) * boy / SATIR / ALT; }
    }
    // köşeler
    const pos = this.geo.attributes.position.array, dg = this.durgun, hw = F_GEN / 2;
    for (let i = 0; i < pos.length; i += 3) {
      const x = dg[i], u = clamp(dg[i + 1] / F_BOY), zz = dg[i + 2];
      const f = u * SATIR, j = Math.min(SATIR - 1, Math.floor(f)), t = f - j, a = sat[j], b = sat[j + 1];
      const th = lerp(a.th, b.th, t), ph = lerp(a.ph, b.ph, t);
      const xn = x / hw;
      const kiv = s.kivrim * ((xn * xn - 0.33) * 0.012 + Math.max(0, Math.abs(xn) - 0.55) ** 2 * Math.max(0, u - 0.80) ** 2 * 2.6 + Math.max(0, Math.abs(xn) - 0.6) ** 2 * Math.max(0, 0.16 - u) ** 2 * 3.5);
      const zl = zz + kiv, c = Math.cos(ph), sn = Math.sin(ph), st = Math.sin(th), ct = Math.cos(th);
      // X = (c, sn*st, -sn*ct), N = (sn, -c*st, c*ct)
      pos[i] = lerp(a.x, b.x, t) + x * c + zl * sn;
      pos[i + 1] = lerp(a.y, b.y, t) + x * sn * st - zl * c * st;
      pos[i + 2] = lerp(a.z, b.z, t) - x * sn * ct + zl * c * ct;
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.computeVertexNormals();

    this._matris(this.yuz, 0.805, 0, F_KALIN / 2 + 0.0012);
    const bantEk = new THREE.Matrix4().makeRotationZ(s.bantAci ?? -0.035);
    this._matris(this.bant, 0.928, 0, 0, bantEk);

    // kollar
    for (const [ad, isr] of [['sag', -1], ['sol', 1]]) {
      const omuz = this.cerceve(0.585, isr * hw, 0).P;
      const hedef = s[ad === 'sag' ? 'elSag' : 'elSol'];
      const h = hedef ? V(hedef[0], hedef[1], hedef[2]) : omuz.clone().add(V(isr * 0.055, -0.245, 0.03));
      const ipucu = s[ad === 'sag' ? 'dirsekSag' : 'dirsekSol'] ? V(...s[ad === 'sag' ? 'dirsekSag' : 'dirsekSol']) : V(isr * 0.9, -0.3, -0.5);
      const { dirsek, uc } = ikiKemik(omuz, h, 0.165, 0.165, ipucu);
      this._hortum(this.uzuv[ad === 'sag' ? 'kolSag' : 'kolSol'], omuz, dirsek.clone(), uc);
      const el = this.el[ad]; el.position.copy(uc);
      const yon = uc.clone().sub(dirsek).normalize();
      el.quaternion.setFromUnitVectors(V(0, -1, 0), yon);
      el.position.addScaledVector(yon, 0.022);
    }
    // bacaklar
    for (const [ad, isr] of [['sag', -1], ['sol', 1]]) {
      const kalca = this.cerceve(0, isr * 0.115, 0).P;
      const a = s[ad === 'sag' ? 'ayakSag' : 'ayakSol'] || [isr * 0.115, 0, 0.0];
      const bilek = V(a[0], a[1] + 0.035, a[2]);
      const { dirsek, uc } = ikiKemik(kalca, bilek, 0.07, 0.07, V(isr * 0.25, 0, 1));
      this._hortum(this.uzuv[ad === 'sag' ? 'bacakSag' : 'bacakSol'], kalca, dirsek.clone(), uc, 0.0135);
      const ay = this.ayak[ad]; ay.position.set(uc.x, Math.max(0, uc.y - 0.035), uc.z);
      ay.rotation.set(-(a[3] ?? 0), (s.ayakYon ?? 0) + isr * 0.22, 0);
    }
    this.yuzCiz(s.yuz || {});
  }

  yuzCiz(y) {
    const p = { gx: 0, gy: 0, kapak: 0.36, kas: 0.0, kasY: 0, agiz: 0, kirp: 0, agizGen: 1, ...y };
    const anahtar = [p.gx, p.gy, p.kapak, p.kas, p.kasY, p.agiz, p.kirp, p.agizGen].map((v) => v.toFixed(3)).join();
    if (anahtar === this._yuzAnahtar) return; this._yuzAnahtar = anahtar;
    const c = this.yuzTuval, g = c.getContext('2d'), W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const ey = H * 0.5, ax = W * 0.185, rx = 78, ry = 92;
    for (const isr of [-1, 1]) {
      const ex = W / 2 + isr * ax;
      g.save(); g.beginPath(); g.ellipse(ex, ey, rx, ry, 0, 0, 7); g.clip();
      g.fillStyle = '#ffffff'; g.fillRect(ex - rx, ey - ry, rx * 2, ry * 2);
      const px = ex + p.gx * 34, py = ey + 12 - p.gy * 30;
      g.fillStyle = '#141414'; g.beginPath(); g.ellipse(px, py, 46, 52, 0, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(px - 15, py - 20, 13, 0, 7); g.fill(); g.beginPath(); g.arc(px + 13, py + 14, 5, 0, 7); g.fill();
      // üst kapak: düz, ciddi
      const kap = clamp(p.kapak + p.kirp * (1 - p.kapak)), ky = ey - ry + kap * ry * 2;
      g.fillStyle = KAGIT; g.fillRect(ex - rx - 4, ey - ry - 4, rx * 2 + 8, ky - (ey - ry) + 4);
      g.fillStyle = MUREKKEP; g.fillRect(ex - rx - 4, ky - 9, rx * 2 + 8, 18);
      g.restore();
      g.strokeStyle = MUREKKEP; g.lineWidth = 12; g.beginPath(); g.ellipse(ex, ey, rx, ry, 0, 0, 7); g.stroke();
      // kaş: kalın düz çizgi
      g.save(); g.translate(ex, ey - ry - 38 - p.kasY * 40); g.rotate(isr * (0.08 + p.kas)); g.fillStyle = MUREKKEP; g.beginPath(); g.roundRect(-92, -17, 184, 34, 17); g.fill(); g.restore();
    }
    // ağız: düz çizgi, konuşurken hafif açılır
    const my = H * 0.875, mw = 70 * p.agizGen, mh = 14 + p.agiz * 62;
    g.fillStyle = MUREKKEP; g.beginPath(); g.roundRect(W / 2 - mw, my - mh / 2, mw * 2, mh, Math.min(mh / 2, 30)); g.fill();
    if (p.agiz > 0.3) { g.fillStyle = '#b8454b'; g.beginPath(); g.ellipse(W / 2, my + mh * 0.24, mw * 0.55, mh * 0.22, 0, 0, 7); g.fill(); }
    this.yuzDoku.needsUpdate = true;
  }
}
