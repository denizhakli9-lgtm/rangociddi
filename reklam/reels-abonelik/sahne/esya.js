// Eşyalar: el (yakın planlar için parmakları eklemli), telefon ve küçük dekor parçaları.
import * as THREE from 'three';
import { clamp, lerp, V, TAU, DEG } from './arac.js';
import { tuval, doku } from './doku.js';
import { Cizim } from './arayuz.js';

/**
 * Tek başına el + ön kol. Yerel eksenler: +Y parmakların yönü, +Z avuç içi, ön kol bilekten −Y'ye uzanır.
 * sol: true ise sol el (ayna görüntüsü).
 */
export class El {
  constructor({ ten = '#E9B48F', s = 1, sol = false, kolBoy = 0.6, kolRenk = null } = {}) {
    this.s = s; this.sol = sol;
    const m = new THREE.MeshStandardMaterial({ color: ten, roughness: 0.62 });
    const ag = (geo, ust, mat = m) => { const x = new THREE.Mesh(geo, mat); x.castShadow = true; x.receiveShadow = true; ust.add(x); return x; };
    this.kok = new THREE.Group();
    const ic = this.ic = new THREE.Group(); this.kok.add(ic); if (sol) ic.scale.x = -1;
    const avuc = ag(new THREE.SphereGeometry(0.04 * s, 28, 20), ic); avuc.scale.set(1, 1.08, 0.56);
    // parmaklar: iki boğum
    this.parmak = [];
    const boy = [0.9, 1.0, 0.96, 0.8];
    for (let i = 0; i < 4; i++) {
      const g1 = new THREE.Group(); g1.position.set((1.5 - i) * 0.0188 * s, 0.031 * s, 0); ic.add(g1);
      const b = boy[i], l1 = 0.021 * s * b, l2 = 0.017 * s * b, r = 0.0104 * s;
      ag(new THREE.CapsuleGeometry(r, l1, 6, 14), g1).position.y = l1 / 2 + r * 0.3;
      const g2 = new THREE.Group(); g2.position.y = l1 + r * 0.6; g1.add(g2);
      ag(new THREE.CapsuleGeometry(r * 0.94, l2, 6, 14), g2).position.y = l2 / 2 + r * 0.2;
      this.parmak.push([g1, g2]);
    }
    // başparmak: sağ elde +X tarafında (avuç bize bakarken solda görünür)
    const bp = new THREE.Group(); bp.position.set(0.034 * s, -0.004 * s, 0.006 * s); ic.add(bp);
    ag(new THREE.CapsuleGeometry(0.0118 * s, 0.02 * s, 6, 14), bp).position.y = 0.014 * s;
    const bp2 = new THREE.Group(); bp2.position.y = 0.03 * s; bp.add(bp2);
    ag(new THREE.CapsuleGeometry(0.0108 * s, 0.014 * s, 6, 14), bp2).position.y = 0.009 * s;
    this.bas = [bp, bp2];
    // bilek ve ön kol
    this.bilek = new THREE.Group(); this.bilek.position.y = -0.03 * s; ic.add(this.bilek);
    const kol = ag(new THREE.CapsuleGeometry(0.031 * s, kolBoy, 8, 20), this.bilek, kolRenk ? new THREE.MeshStandardMaterial({ color: kolRenk, roughness: 0.85 }) : m);
    kol.position.y = -kolBoy / 2 - 0.012 * s; kol.scale.set(1, 1, 0.86);
    this.poz({});
  }

  /**
   * p: { pos: avuç merkezi, parmak: [x,y,z] parmakların baktığı yön, avuc: [x,y,z] avuç içinin baktığı yön,
   *      kivir: 0..1 ya da dört parmak için dizi, isaret: 0..1 (işaret parmağı düz, diğerleri kıvrık),
   *      bas: başparmağın açılması (0 kapalı, 1 açık), bilekEg: ön kolun bükülmesi [x, z] }
   */
  poz(p) {
    if (p.pos) this.kok.position.set(p.pos[0], p.pos[1], p.pos[2]);
    const Y = V(...(p.parmak || [0, 1, 0])).normalize(), Zt = V(...(p.avuc || [0, 0, 1]));
    const Z = Zt.addScaledVector(Y, -Zt.dot(Y)); if (Z.lengthSq() < 1e-8) Z.set(0, 0, 1); Z.normalize();
    const X = new THREE.Vector3().crossVectors(Y, Z);
    this.kok.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    const kv = p.kivir ?? 0.15, isr = p.isaret || 0;
    this.parmak.forEach(([g1, g2], i) => {
      let k = Array.isArray(kv) ? kv[i] : kv;
      k = i === 0 ? lerp(k, 0.02, isr) : lerp(k, 1.0, isr);
      g1.rotation.x = k * 1.5; g2.rotation.x = k * 1.45;
    });
    const b = p.bas ?? 0.5;
    this.bas[0].rotation.set(lerp(0.9, 0.15, b) + isr * 0.5, 0, -lerp(0.25, 1.05, b) + isr * 0.2);
    this.bas[1].rotation.x = lerp(0.7, 0.1, b) + isr * 0.4;
    const be = p.bilekEg || [0, 0]; this.bilek.rotation.set(be[0], 0, be[1]);
  }

  /** İşaret parmağının ucunun dünya konumu. */
  uc(hedef = new THREE.Vector3()) { this.kok.updateMatrixWorld(true); return this.parmak[0][1].localToWorld(hedef.set(0, 0.026 * this.s, 0.004 * this.s)); }
}

/**
 * Telefon. Yerel eksenler: +Y üst kenar, +Z ekranın baktığı yön; köken gövdenin merkezi.
 * Ekran içeriği iki yoldan gelir: dokuya çizilir (uzak planlar) ya da grafik katmanında tam hizalı çizilir (yakın planlar).
 */
export class Telefon {
  constructor({ gen = 0.078, yuk = 0.164, kalin = 0.0092, renk = '#1A1A1C', coz = 720 } = {}) {
    Object.assign(this, { gen, yuk, kalin });
    this.kok = new THREE.Group();
    const r = gen * 0.14, sekil = new THREE.Shape();
    const x0 = -gen / 2, y0 = -yuk / 2;
    sekil.moveTo(x0 + r, y0); sekil.lineTo(-x0 - r, y0); sekil.quadraticCurveTo(-x0, y0, -x0, y0 + r); sekil.lineTo(-x0, -y0 - r); sekil.quadraticCurveTo(-x0, -y0, -x0 - r, -y0);
    sekil.lineTo(x0 + r, -y0); sekil.quadraticCurveTo(x0, -y0, x0, -y0 - r); sekil.lineTo(x0, y0 + r); sekil.quadraticCurveTo(x0, y0, x0 + r, y0);
    const geo = new THREE.ExtrudeGeometry(sekil, { depth: kalin - 0.003, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0015, bevelSegments: 4, curveSegments: 12 });
    geo.translate(0, 0, -(kalin - 0.003) / 2);
    const govde = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: renk, roughness: 0.32, metalness: 0.75 }));
    govde.castShadow = true; govde.receiveShadow = true; this.kok.add(govde);
    // ekran
    const kenar = gen * 0.035; this.eg = gen - kenar * 2; this.ey = yuk - kenar * 2;
    this.oran = this.ey / this.eg; this.tw = coz; this.th = Math.round(coz * this.oran);
    this.tuval = tuval(this.tw, this.th); this.c = new Cizim(this.tuval.getContext('2d'));
    this.doku = doku(this.tuval, { srgb: true, aniso: 8 });
    this.ekranMat = new THREE.MeshBasicMaterial({ map: this.doku, toneMapped: false });
    const eg = new THREE.ShapeGeometry(yuvarlakDikdortgen(this.eg, this.ey, gen * 0.105), 10);
    // UV: 0..1
    const uv = eg.attributes.uv, pos = eg.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / this.eg + 0.5, pos.getY(i) / this.ey + 0.5);
    this.ekran = new THREE.Mesh(eg, this.ekranMat); this.ekran.position.z = kalin / 2 + 0.0002; this.kok.add(this.ekran);
    // arka kamera adası
    const ada = new THREE.Mesh(new THREE.BoxGeometry(gen * 0.36, gen * 0.36, 0.0022), new THREE.MeshStandardMaterial({ color: '#0f0f10', roughness: 0.3, metalness: 0.6 }));
    ada.position.set(-gen * 0.24, yuk * 0.34, -kalin / 2 - 0.001); this.kok.add(ada);
    this.parlaklik(1);
    this.ekranCiz((c, w, h) => { c.kutu(0, 0, w, h, 0, { dolgu: '#0b0b0b' }); });
  }

  parlaklik(k) { this.ekranMat.color.setScalar(k); }

  /** Ekran dokusuna çizer: fn(cizim, genişlik, yükseklik). Tasarım genişliği 360 birim. */
  ekranCiz(fn) {
    const g = this.c.g, k = this.tw / 360; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.tw, this.th); g.setTransform(k, 0, 0, k, 0, 0); g.globalAlpha = 1;
    fn(this.c, 360, 360 * this.oran); this.doku.needsUpdate = true;
  }

  /** Ekranın dünya uzayındaki köşeleri: [sol-üst, sağ-üst, sol-alt]. */
  koseler() {
    this.kok.updateMatrixWorld(true);
    const z = this.kalin / 2 + 0.0002, a = this.eg / 2, b = this.ey / 2;
    return [V(-a, b, z), V(a, b, z), V(-a, -b, z)].map((v) => this.ekran.parent.localToWorld(v));
  }
}

export function yuvarlakDikdortgen(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
