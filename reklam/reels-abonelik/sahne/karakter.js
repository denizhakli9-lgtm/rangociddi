// İnsan karakterleri: büyük başlı, yuvarlak hatlı, oyuncak oranlarında figürler. Gövde ve uzuvlar katı
// parçalardır; kollar ve bacaklar iki eklemli IK ile hedefe uzanır. Yüz (gözler, kaşlar, ağız) başın önündeki
// küresel yamaya bir tuvalden çizilir: bakış, göz kırpma ve ifade her karede parametrelerle verilir.
import * as THREE from 'three';
import { clamp, lerp, ikiKemik, arasinaKoy, V, DEG, rasgele } from './arac.js';
import { tuval, doku, kumas } from './doku.js';

const AZ = 66, UST = 52, ALT = 58; // yüz yamasının açısal sınırları (derece)

function koyult(hex, k) { const c = new THREE.Color(hex); c.multiplyScalar(k); return '#' + c.getHexString(); }

export class Insan {
  constructor(o = {}) {
    const a = this.a = { boy: 1.3, ten: '#E9B48F', ust: '#5FA8A0', alt: '#2F4858', ayakkabi: '#FAFAFA', sac: 'atkuyrugu', sacRenk: '#3A2A22',
      goz: '#4A2E1C', kol: 'kisa', bacak: 'uzun', kadin: true, toka: '#F0679D', kakul: 0, yuzCoz: 1024, ...o };
    const s = this.s = a.boy / 1.3;
    const D = this.D = { R: 0.165 * s, kalcaY: 0.5 * s, omuzY: 0.335 * s, omuzX: 0.15 * s, boyunY: 0.385 * s, kafaY: 0.385 * s + 0.028 * s + 0.165 * s * 0.93,
      ustKol: 0.175 * s, onKol: 0.16 * s, el: 0.045 * s, kalcaX: 0.072 * s, uyluk: 0.215 * s, baldir: 0.215 * s, bilekY: 0.045 * s };
    const km = kumas();
    const M = (renk, r = 0.78, ek = {}) => new THREE.MeshStandardMaterial({ color: renk, roughness: r, ...ek });
    const ten = this.tenMat = M(a.ten, 0.62);
    const ust = this.ustMat = M(a.ust, 0.85, { normalMap: km.normalMap, normalScale: new THREE.Vector2(0.5, 0.5) });
    const alt = this.altMat = M(a.alt, 0.85, { normalMap: km.normalMap, normalScale: new THREE.Vector2(0.4, 0.4) });
    const sacM = this.sacMat = M(a.sacRenk, 0.5);
    const ayk = M(a.ayakkabi, 0.55);
    const ag = (geo, mat, ust_ = null) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; if (ust_) ust_.add(m); return m; };

    this.kok = new THREE.Group();
    this.kalcaG = new THREE.Group(); this.govdeG = new THREE.Group(); this.kafaG = new THREE.Group();
    this.kok.add(this.kalcaG); this.kalcaG.add(this.govdeG); this.govdeG.add(this.kafaG);
    this.kafaG.position.set(0, D.boyunY, 0);

    // gövde (üst giysi) ve kalça (alt giysi)
    const er = a.kadin ? 0 : 1;
    const prof = (pts) => pts.map(([r, y]) => new THREE.Vector2(r * s, y * s));
    const ustP = prof([[0.001, 0.02], [0.126 + er * 0.006, 0.025], [0.118 + er * 0.008, 0.07], [0.103 + er * 0.016, 0.14], [0.108 + er * 0.016, 0.2], [0.122 + er * 0.01, 0.27], [0.118 + er * 0.012, 0.32], [0.092, 0.355], [0.058, 0.382], [0.047, 0.4]]);
    const altP = prof([[0.001, -0.088], [0.07, -0.082], [0.112, -0.05], [0.124, 0.0], [0.122 + er * 0.006, 0.04], [0.001, 0.045]]);
    const gov = ag(new THREE.LatheGeometry(ustP, 40), ust, this.govdeG); gov.scale.set(1.16, 1, 0.8);
    const kal = ag(new THREE.LatheGeometry(altP, 40), alt, this.kalcaG); kal.scale.set(1.14, 1, 0.8);
    ag(new THREE.CylinderGeometry(0.046 * s, 0.05 * s, 0.06 * s, 20), ten, this.govdeG).position.y = D.boyunY + 0.012 * s;
    if (a.onluk) { const on = ag(new THREE.CylinderGeometry(0.128 * s, 0.14 * s, 0.34 * s, 28, 1, true, -1.25, 2.5), M(a.onluk, 0.8, { side: THREE.DoubleSide, normalMap: km.normalMap }), this.govdeG); on.scale.set(1.2, 1, 0.86); on.position.y = 0.11 * s;
      const cep = ag(new THREE.BoxGeometry(0.1 * s, 0.06 * s, 0.01 * s), M(koyult(a.onluk, 0.86), 0.8), this.govdeG); cep.position.set(0, 0.06 * s, 0.118 * s); }
    if (a.logo) { const lg = ag(new THREE.PlaneGeometry(0.085 * s, 0.085 * s), new THREE.MeshStandardMaterial({ map: a.logo, transparent: true, roughness: 0.7 }), this.govdeG); lg.position.set(0, 0.245 * s, 0.1 * s); lg.castShadow = false; }

    // baş
    const R = D.R;
    const kafa = this.kafa = new THREE.Group(); this.kafaG.add(kafa); kafa.position.y = D.kafaY - D.boyunY;
    const kure = ag(new THREE.SphereGeometry(R, 56, 40), ten, kafa); kure.scale.set(1, 1.06, 0.98);
    for (const i of [-1, 1]) { const k = ag(new THREE.SphereGeometry(R * 0.17, 18, 14), ten, kafa); k.position.set(i * R * 0.985, -R * 0.08, -R * 0.02); k.scale.set(0.6, 1, 0.9); }
    const burun = ag(new THREE.SphereGeometry(R * 0.085, 18, 14), M(koyult(a.ten, 0.95), 0.6), kafa); burun.position.set(0, -R * 0.27, R * 0.955); burun.castShadow = false;
    // yüz yaması
    const yh = Math.round(a.yuzCoz * (UST + ALT) / (2 * AZ));
    this.yuzTuval = tuval(a.yuzCoz, yh); this.yuzDoku = doku(this.yuzTuval, { srgb: true, aniso: 8 });
    const yama = new THREE.Mesh(new THREE.SphereGeometry(R * 1.004, 48, 36, (90 - AZ) * DEG, 2 * AZ * DEG, (90 - UST) * DEG, (UST + ALT) * DEG),
      new THREE.MeshStandardMaterial({ map: this.yuzDoku, transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    yama.scale.copy(kure.scale); yama.renderOrder = 2; kafa.add(yama);
    this._yuzAnahtar = '';
    // saç
    this.sac = this._sacYap(a.sac, R, sacM, a); kafa.add(this.sac);
    if (a.sakal) { const sk = ag(new THREE.SphereGeometry(R * 1.022, 36, 18, 28 * DEG, 124 * DEG, 104 * DEG, 52 * DEG), M(a.sakal === true ? a.sacRenk : a.sakal, 0.7), kafa); sk.scale.copy(kure.scale); }
    if (a.gozluk) { const gm = M(a.gozluk === true ? '#222' : a.gozluk, 0.35);
      for (const i of [-1, 1]) { const az = i * 23 * DEG, el = 3 * DEG; const t = new THREE.Mesh(new THREE.TorusGeometry(R * 0.155, R * 0.014, 10, 36), gm); t.position.set(Math.sin(az) * Math.cos(el) * R * 1.03, Math.sin(el) * R * 1.06, Math.cos(az) * Math.cos(el) * R * 1.01); t.lookAt(t.position.clone().multiplyScalar(2)); kafa.add(t); }
      const kopru = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.012, R * 0.012, R * 0.2, 8), gm); kopru.rotation.z = Math.PI / 2; kopru.position.set(0, R * 0.07, R * 1.0); kafa.add(kopru); }
    if (a.sapka) { const sm = M(a.sapka, 0.75); const kp = ag(new THREE.SphereGeometry(R * 1.075, 40, 20, 0, Math.PI * 2, 0, 0.47 * Math.PI), sm, kafa); kp.scale.copy(kure.scale); kp.rotation.x = -0.42;
      const sp = ag(new THREE.CylinderGeometry(R * 0.72, R * 0.72, R * 0.05, 32, 1, false, -1.25, 2.5), sm, kafa); sp.scale.set(1, 1, 0.8); sp.position.set(0, R * 0.52, R * 0.62); sp.rotation.x = 0.16;
      if (a.sapkaLogo) { const lg = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.5, R * 0.5), new THREE.MeshStandardMaterial({ map: a.sapkaLogo, transparent: true, roughness: 0.7 })); lg.position.set(0, R * 0.78, R * 0.83); lg.rotation.x = -0.78; kafa.add(lg); } }

    // kollar ve bacaklar
    const kolUst = a.kol === 'askili' ? ten : ust, kolAlt = a.kol === 'uzun' ? ust : ten;
    const bacUst = alt, bacAlt = a.bacak === 'sort' ? ten : alt;
    this.uz = {};
    for (const [ad, isr] of [['sag', -1], ['sol', 1]]) {
      const u = {};
      u.ustKol = ag(new THREE.CapsuleGeometry(0.043 * s, D.ustKol, 8, 20), kolUst, this.kok);
      u.onKol = ag(new THREE.CapsuleGeometry(0.038 * s, D.onKol, 8, 20), kolAlt, this.kok);
      u.uyluk = ag(new THREE.CapsuleGeometry(0.064 * s, D.uyluk, 8, 22), bacUst, this.kok);
      u.baldir = ag(new THREE.CapsuleGeometry(0.052 * s, D.baldir, 8, 22), bacAlt, this.kok);
      // el: avuç + dört parmak + başparmak (yerel +Y parmak yönü, +Z avuç içi)
      const el = new THREE.Group();
      const avuc = ag(new THREE.SphereGeometry(0.04 * s, 22, 16), ten, el); avuc.scale.set(1, 1.05, 0.58);
      u.parmak = [];
      for (let i = 0; i < 4; i++) { const pg = new THREE.Group(); pg.position.set((i - 1.5) * 0.0185 * s, 0.03 * s, 0);
        const pm = ag(new THREE.CapsuleGeometry(0.0105 * s, (i === 0 || i === 3 ? 0.024 : 0.031) * s, 6, 12), ten, pg); pm.position.y = 0.02 * s; el.add(pg); u.parmak.push(pg); }
      const bp = new THREE.Group(); bp.position.set(-isr * 0.034 * s, 0.004 * s, 0.006 * s); bp.rotation.z = isr * 0.9;
      const bpm = ag(new THREE.CapsuleGeometry(0.012 * s, 0.022 * s, 6, 12), ten, bp); bpm.position.y = 0.016 * s; el.add(bp); u.basparmak = bp;
      this.kok.add(el); u.el = el;
      // ayakkabı
      const ay = new THREE.Group();
      const g1 = ag(new THREE.SphereGeometry(0.062 * s, 24, 16), ayk, ay); g1.scale.set(0.92, 0.72, 1.55); g1.position.set(0, 0.04 * s, 0.03 * s);
      const tb = ag(new THREE.CylinderGeometry(0.055 * s, 0.057 * s, 0.014 * s, 24), M(koyult(a.ayakkabi, 0.82), 0.7), ay); tb.scale.set(0.92, 1, 1.62); tb.position.set(0, 0.007 * s, 0.03 * s);
      this.kok.add(ay); u.ayak = ay;
      this.uz[ad] = u;
    }
    this.poz({});
  }

  _sacYap(tip, R, m, a) {
    const g = new THREE.Group(); g.scale.set(1, 1.06, 0.98);
    const ag = (geo, mat = m) => { const x = new THREE.Mesh(geo, mat); x.castShadow = true; g.add(x); return x; };
    const kep = (aci = 100, egim = -0.733, buyut = 1.045) => { const k = ag(new THREE.SphereGeometry(R * buyut, 44, 28, 0, Math.PI * 2, 0, aci * DEG)); k.rotation.x = egim; return k; };
    const kakul = (rz = 0, alt = 50) => { const k = ag(new THREE.SphereGeometry(R * 1.056, 32, 14, 32 * DEG, 116 * DEG, 8 * DEG, (alt - 8) * DEG)); k.rotation.z = rz; return k; };
    const tokaM = new THREE.MeshStandardMaterial({ color: a.toka, roughness: 0.6 });
    if (tip === 'atkuyrugu') {
      kep(); kakul(0.22, 44);
      const kuy = new THREE.Group(); kuy.position.set(0, R * 0.7, -R * 0.78); g.add(kuy); this.kuyruk = kuy;
      const t = new THREE.Mesh(new THREE.SphereGeometry(R * 0.34, 24, 18), m); t.scale.set(0.9, 2.5, 0.9); t.position.set(0, -R * 0.72, -R * 0.22); t.rotation.x = 0.3; t.castShadow = true; kuy.add(t);
      const tk = new THREE.Mesh(new THREE.TorusGeometry(R * 0.17, R * 0.06, 10, 24), tokaM); tk.position.set(0, -R * 0.02, -R * 0.06); tk.rotation.x = 1.15; kuy.add(tk);
    } else if (tip === 'topuz') {
      kep(); kakul(-0.18, 42);
      ag(new THREE.SphereGeometry(R * 0.42, 28, 20)).position.set(0, R * 1.08, -R * 0.36);
      const tk = ag(new THREE.TorusGeometry(R * 0.24, R * 0.055, 10, 24), tokaM); tk.position.set(0, R * 0.88, -R * 0.3); tk.rotation.x = 1.25;
    } else if (tip === 'kisa') {
      kep(96, -0.66, 1.04); const q = ag(new THREE.SphereGeometry(R * 0.6, 24, 16)); q.scale.set(1.25, 0.42, 0.9); q.position.set(R * 0.08, R * 0.93, R * 0.3); q.rotation.z = -0.12;
    } else if (tip === 'kivircik') {
      kep(96, -0.66, 1.03); const r = rasgele(a.tohum || 7);
      for (let i = 0; i < 26; i++) { const az = (r() - 0.5) * 5.2, el = 0.25 + r() * 1.15; const rr = R * (1.02 + r() * 0.06);
        const y = Math.sin(el) * rr * 1.06, xz = Math.cos(el) * rr; const zx = Math.cos(az) * xz * -1, xx = Math.sin(az) * xz; if (zx > R * 0.72 && y < R * 0.62) continue;
        ag(new THREE.SphereGeometry(R * (0.2 + r() * 0.1), 14, 10)).position.set(xx, y, zx); }
    } else if (tip === 'uzun') {
      kep(); kakul(0.3, 46);
      const ar = ag(new THREE.SphereGeometry(R, 36, 24)); ar.scale.set(1.05, 1.32, 0.74); ar.position.set(0, -R * 0.5, -R * 0.42);
      for (const i of [-1, 1]) { const l = ag(new THREE.CapsuleGeometry(R * 0.15, R * 0.95, 6, 14)); l.position.set(i * R * 0.93, -R * 0.56, R * 0.06); l.rotation.z = i * 0.1; }
    } else if (tip === 'bob') {
      kep(); kakul(0, 47);
      const ar = ag(new THREE.SphereGeometry(R * 1.09, 40, 24, 148 * DEG, 244 * DEG, 30 * DEG, 104 * DEG)); ar.scale.set(1.02, 1.08, 1.0); ar.position.set(0, -R * 0.06, -R * 0.02);
    } else if (tip === 'orgu') {
      kep(); kakul(0.15, 45);
      for (const i of [-1, 1]) { const l = ag(new THREE.CapsuleGeometry(R * 0.13, R * 0.9, 6, 14)); l.position.set(i * R * 0.86, -R * 0.75, -R * 0.2); l.rotation.z = i * 0.12;
        const tk = ag(new THREE.SphereGeometry(R * 0.11, 12, 10), tokaM); tk.position.set(i * R * 0.93, -R * 1.3, -R * 0.2); }
    } else if (tip === 'yok') { /* şapkalı */ kep(92, -0.75, 1.03); }
    return g;
  }

  /** Dünya noktasına bakış: baş ve gözler arasında paylaştırır. Poz nesnesine yazar. */
  bakis(p, hedef, agirlik = 0.6) {
    const pos = p.pos || this.kok.position.toArray(), yon = p.yon ?? this.kok.rotation.y;
    const D = this.D, dx = hedef[0] - pos[0], dy = hedef[1] - (pos[1] + D.kalcaY + D.kafaY + ((p.kalca && p.kalca.y) || 0)), dz = hedef[2] - pos[2];
    const c = Math.cos(-yon), sn = Math.sin(-yon), lx = dx * c + dz * sn, lz = -dx * sn + dz * c;
    const govdeDon = ((p.kalca && p.kalca.don) || 0) + ((p.govde && p.govde.don) || 0);
    let yaw = Math.atan2(lx, lz) - govdeDon; while (yaw > Math.PI) yaw -= 2 * Math.PI; while (yaw < -Math.PI) yaw += 2 * Math.PI;
    const pitch = Math.atan2(-dy, Math.hypot(lx, lz)) - ((p.govde && p.govde.egim) || 0);
    const ky = clamp(yaw * agirlik, -1.25, 1.25), kp = clamp(pitch * agirlik, -0.55, 0.6);
    const eski = p.kafa || [0, 0, 0];
    p.kafa = [ky, kp, eski[2] || 0];
    p.yuz = { ...(p.yuz || {}), gx: clamp((yaw - ky) / 0.42, -1, 1), gy: clamp(-(pitch - kp) / 0.36, -1, 1) };
    return p;
  }

  poz(p = {}) {
    const D = this.D, s = this.s;
    if (p.pos) this.kok.position.set(p.pos[0], p.pos[1], p.pos[2]);
    if (p.yon != null) this.kok.rotation.y = p.yon;
    const k = p.kalca || {}, gv = p.govde || {}, kf = p.kafa || [0, 0, 0];
    this.kalcaG.position.set(k.x || 0, D.kalcaY + (k.y || 0), k.z || 0);
    this.kalcaG.rotation.set(k.egim || 0, k.don || 0, k.yan || 0, 'YXZ');
    this.govdeG.rotation.set(gv.egim || 0, gv.don || 0, gv.yan || 0, 'YXZ');
    this.kafaG.rotation.set(kf[1] || 0, kf[0] || 0, kf[2] || 0, 'YXZ');
    this.kalcaG.updateMatrix(); this.govdeG.updateMatrix();
    const M1 = this.kalcaG.matrix, M2 = new THREE.Matrix4().multiplyMatrices(M1, this.govdeG.matrix);
    for (const [ad, isr] of [['sag', -1], ['sol', 1]]) {
      const u = this.uz[ad], B = ad === 'sag' ? 'Sag' : 'Sol';
      // kol
      const omuz = V(isr * D.omuzX, D.omuzY, 0).applyMatrix4(M2);
      const h = p['el' + B] ? V(...p['el' + B]) : omuz.clone().add(V(isr * 0.035 * s, -(D.ustKol + D.onKol) * 0.985, 0.03 * s + (p.kolSalla || 0) * isr * 0.12 * s));
      const ip = p['dirsek' + B] ? V(...p['dirsek' + B]) : V(isr * 0.55, -0.35, -0.75);
      const { dirsek, uc } = ikiKemik(omuz, h, D.ustKol, D.onKol, ip);
      arasinaKoy(u.ustKol, omuz, dirsek); arasinaKoy(u.onKol, dirsek, uc);
      const Y = uc.clone().sub(dirsek).normalize();
      const tercih = p['avuc' + B] ? V(...p['avuc' + B]) : V(-isr, 0, 0.25);
      const Z = tercih.addScaledVector(Y, -tercih.dot(Y)); if (Z.lengthSq() < 1e-6) Z.set(0, 0, 1); Z.normalize();
      const X = new THREE.Vector3().crossVectors(Y, Z);
      u.el.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
      u.el.position.copy(uc).addScaledVector(Y, D.el * 0.55);
      const kv = p['parmak' + B] ?? 0.25, isaret = p['isaret' + B] || 0;
      u.parmak.forEach((pg, i) => { const ki = (ad === 'sag' ? i === 3 : i === 0) ? lerp(kv, 0.02, isaret) : lerp(kv, 1, isaret); pg.rotation.x = ki * 1.55; });
      u.basparmak.rotation.x = kv * 0.9;
      // bacak
      const kalca = V(isr * D.kalcaX, -0.03 * s, 0).applyMatrix4(M1);
      const a = p['ayak' + B] || [isr * D.kalcaX * 1.18, 0, 0];
      const bilek = V(a[0], a[1] + D.bilekY, a[2]);
      const dz = p['diz' + B] ? V(...p['diz' + B]) : V(isr * 0.14, 0.1, 1);
      const r2 = ikiKemik(kalca, bilek, D.uyluk, D.baldir, dz);
      arasinaKoy(u.uyluk, kalca, r2.dirsek); arasinaKoy(u.baldir, r2.dirsek, r2.uc);
      u.ayak.position.set(r2.uc.x, r2.uc.y - D.bilekY, r2.uc.z);
      u.ayak.rotation.set(-(a[3] || 0), (p['ayakYon' + B] ?? isr * 0.14), 0, 'YXZ');
    }
    if (this.kuyruk) this.kuyruk.rotation.set((p.sacSalla || 0) * 0.5, 0, (p.sacYan || 0) * 0.6);
    this.yuzCiz(p.yuz || {});
  }

  yuzCiz(y) {
    const p = { gx: 0, gy: 0, kirp: 0, kapak: 0, kisik: 0, mutlu: 0, kasY: 0, kasAci: 0, gulus: 0.4, agiz: 0, o: 0, allik: 0.55, saskin: 0, ...y };
    const anahtar = Object.values(p).map((v) => (+v).toFixed(3)).join();
    if (anahtar === this._yuzAnahtar) return; this._yuzAnahtar = anahtar;
    const a = this.a, c = this.yuzTuval, g = c.getContext('2d'), W = c.width, H = c.height, u = W / (2 * AZ);
    const Y = (el) => ((UST - el) / (UST + ALT)) * H;
    g.clearRect(0, 0, W, H);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const kasR = koyult(a.sacRenk, 0.85), cizgi = '#2A1A16';
    // allık
    for (const i of [-1, 1]) { const bx = W / 2 + i * 42 * u, by = Y(-19), gr = g.createRadialGradient(bx, by, 0, bx, by, 12 * u);
      gr.addColorStop(0, `rgba(238,104,116,${0.36 * p.allik})`); gr.addColorStop(1, 'rgba(238,104,116,0)'); g.fillStyle = gr; g.fillRect(bx - 12 * u, by - 12 * u, 24 * u, 24 * u); }
    for (const i of [-1, 1]) {
      const cx = W / 2 + i * 24.5 * u, cy = Y(1), rx = 9.8 * u * (1 + 0.05 * p.saskin), ry = 12.4 * u * (1 + 0.12 * p.saskin);
      if (p.mutlu > 0.55) {
        g.strokeStyle = cizgi; g.lineWidth = 2.2 * u; g.beginPath(); g.arc(cx, cy + 5 * u, 8.6 * u, Math.PI * 1.13, Math.PI * 1.87); g.stroke();
      } else {
        g.save(); g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.clip();
        g.fillStyle = '#FFFFFF'; g.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
        const ix = cx + p.gx * 3.7 * u, iy = cy + 1.0 * u - p.gy * 3.6 * u;
        g.fillStyle = a.goz; g.beginPath(); g.arc(ix, iy, 7.3 * u, 0, 7); g.fill();
        g.fillStyle = '#0d0907'; g.beginPath(); g.arc(ix, iy, 4.2 * u, 0, 7); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(ix - 2.4 * u, iy - 3.0 * u, 2.0 * u, 0, 7); g.fill(); g.beginPath(); g.arc(ix + 2.6 * u, iy + 2.4 * u, 0.85 * u, 0, 7); g.fill();
        // üst gölge
        const sg = g.createLinearGradient(0, cy - ry, 0, cy - ry * 0.2); sg.addColorStop(0, 'rgba(40,20,10,0.28)'); sg.addColorStop(1, 'rgba(40,20,10,0)'); g.fillStyle = sg; g.fillRect(cx - rx, cy - ry, rx * 2, ry);
        const kap = clamp(p.kapak + p.kirp * (1 - p.kapak)), ky = cy - ry + kap * 2 * ry;
        g.fillStyle = a.ten; g.beginPath(); g.moveTo(cx - rx - 2, cy - ry - 2); g.lineTo(cx + rx + 2, cy - ry - 2); g.lineTo(cx + rx + 2, ky); g.quadraticCurveTo(cx, ky - 2.6 * u * (1 - kap), cx - rx - 2, ky); g.closePath(); g.fill();
        if (kap > 0.02) { g.strokeStyle = cizgi; g.lineWidth = 1.7 * u; g.beginPath(); g.moveTo(cx - rx - 2, ky); g.quadraticCurveTo(cx, ky - 2.6 * u * (1 - kap), cx + rx + 2, ky); g.stroke(); }
        if (p.kisik > 0) { const ay = cy + ry - p.kisik * ry * 0.95; g.fillStyle = a.ten; g.beginPath(); g.moveTo(cx - rx - 2, cy + ry + 2); g.lineTo(cx - rx - 2, ay + 1.9 * u); g.quadraticCurveTo(cx, ay - 2.8 * u, cx + rx + 2, ay + 1.9 * u); g.lineTo(cx + rx + 2, cy + ry + 2); g.closePath(); g.fill(); }
        g.restore();
        // kirpik çizgisi (üst yay) ve ince çerçeve
        g.strokeStyle = 'rgba(60,35,25,0.45)'; g.lineWidth = 0.55 * u; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.stroke();
        g.strokeStyle = cizgi; g.lineWidth = (a.kadin ? 1.8 : 1.3) * u; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, Math.PI * 1.06, Math.PI * 1.94); g.stroke();
        if (a.kadin) { g.lineWidth = 1.4 * u; g.beginPath(); g.moveTo(cx + i * rx * 0.93, cy - ry * 0.36); g.lineTo(cx + i * (rx + 3.2 * u), cy - ry * 0.72); g.stroke(); }
      }
      // kaş
      g.save(); g.translate(cx + i * 0.4 * u, cy - ry - 4.8 * u - p.kasY * 4.2 * u - p.saskin * 2.0 * u); g.rotate(i * p.kasAci);
      g.strokeStyle = kasR; g.lineWidth = (a.kadin ? 2.1 : 3.0) * u; g.beginPath(); g.moveTo(-7.2 * u, 0.9 * u); g.quadraticCurveTo(0, -1.9 * u, 7.2 * u, 0.9 * u); g.stroke(); g.restore();
    }
    // ağız
    const mx = W / 2, my = Y(-34), mw = (6.4 + 3.2 * Math.max(p.gulus, 0)) * u * (1 - 0.5 * p.o), dudak = a.kadin ? '#B4525A' : '#8C4A44';
    if (p.agiz < 0.05 && p.o < 0.05) {
      g.strokeStyle = dudak; g.lineWidth = 1.7 * u; g.beginPath(); g.moveTo(mx - mw, my - p.gulus * 2.0 * u); g.quadraticCurveTo(mx, my + p.gulus * 5.0 * u, mx + mw, my - p.gulus * 2.0 * u); g.stroke();
    } else {
      const ust = my + p.gulus * 1.4 * u - 0.7 * u * p.agiz, alt = my + p.gulus * 4.4 * u + p.agiz * 12.5 * u + p.o * 4.6 * u, kose = my - p.gulus * 1.8 * u;
      g.save(); g.beginPath(); g.moveTo(mx - mw, kose); g.quadraticCurveTo(mx, ust - (alt - ust) * 0.15, mx + mw, kose); g.quadraticCurveTo(mx, alt * 2 - kose * 0.6 - ust * 0.4, mx - mw, kose); g.closePath();
      g.fillStyle = '#571C24'; g.fill(); g.clip();
      g.fillStyle = '#E3767D'; g.beginPath(); g.ellipse(mx, alt + 0.8 * u, mw * 0.62, (alt - ust) * 0.42, 0, 0, 7); g.fill();
      if (p.agiz > 0.22 && p.o < 0.5) { g.fillStyle = '#FFFFFF'; g.fillRect(mx - mw, kose - 4 * u, mw * 2, 4 * u + Math.min(2.2 * u, (alt - ust) * 0.22) + (ust - kose) * 0.5); }
      g.restore();
      g.strokeStyle = dudak; g.lineWidth = 1.25 * u; g.beginPath(); g.moveTo(mx - mw, kose); g.quadraticCurveTo(mx, ust - (alt - ust) * 0.15, mx + mw, kose); g.quadraticCurveTo(mx, alt * 2 - kose * 0.6 - ust * 0.4, mx - mw, kose); g.closePath(); g.stroke();
    }
    this.yuzDoku.needsUpdate = true;
  }
}

/**
 * Yürüyüş döngüsü: faz (tur), adım boyu. Kökün ileri hareketini çağıran verir (tur başına 2 × adım).
 * Dönen kısmi poz, poz nesnesine yayılır.
 */
export function yuruyus(faz, adim = 0.26, s = 1, canli = 1) {
  const ayak = (f, isr) => { const u = ((f % 1) + 1) % 1;
    if (u < 0.5) return [isr * 0.085 * s, 0, lerp(adim / 2, -adim / 2, u / 0.5), 0];
    const t = (u - 0.5) / 0.5, e = t * t * (3 - 2 * t); return [isr * 0.085 * s, Math.sin(Math.PI * t) * 0.07 * s * canli, lerp(-adim / 2, adim / 2, e), Math.sin(Math.PI * t) * 0.5 - (t > 0.75 ? (t - 0.75) * 1.6 : 0)]; };
  const c = Math.cos(faz * Math.PI * 4);
  return { ayakSag: ayak(faz, -1), ayakSol: ayak(faz + 0.5, 1), kalca: { y: -0.012 * s - 0.012 * s * c * canli, yan: Math.sin(faz * Math.PI * 2) * 0.035 * canli, don: Math.sin(faz * Math.PI * 2) * 0.09 * canli },
    govde: { don: -Math.sin(faz * Math.PI * 2) * 0.14 * canli, egim: 0.04 }, kolSalla: Math.sin(faz * Math.PI * 2) * canli };
}
