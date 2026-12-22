// Pilates matı: rulo hâlinde taşınır, yere konur ve açılarak salonun öbür ucuna kadar yuvarlanır.
// Geometri her karede yeniden kurulur: yerdeki düz kısım + kalan uzunluğun Arşimet sarmalı. Rulonun çapı
// açıldıkça gerçek bir mat gibi küçülür; uçlarda pembe hizalama çizgisi vardır.
import * as THREE from 'three';
import { kopuk } from './doku.js';

export class Mat {
  constructor({ en = 0.78, kalinlik = 0.0075, uzunluk = 7.0, renk = 0xf7a8c4, cizgi = 0xe8457f, cekirdek = 0.024 } = {}) {
    Object.assign(this, { en, kalinlik, uzunluk, cekirdek });
    this.renk = new THREE.Color(renk); this.cizgi = new THREE.Color(cizgi);
    const k = kopuk();
    const nm = k.normalMap.clone(); nm.needsUpdate = true;
    this.malzeme = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, normalMap: nm, normalScale: new THREE.Vector2(0.55, 0.55), side: THREE.DoubleSide });
    this.kenarMalzeme = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    this.kok = new THREE.Group();
    this.ag = new THREE.Mesh(new THREE.BufferGeometry(), [this.malzeme, this.kenarMalzeme]);
    this.ag.castShadow = true; this.ag.receiveShadow = true; this.ag.frustumCulled = false;
    this.kok.add(this.ag);
    // bağlama kayışı (rulo hâlindeyken)
    this.kayis = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.045, 40, 1, true), new THREE.MeshStandardMaterial({ color: 0x5b2a45, roughness: 0.8, side: THREE.DoubleSide }));
    this.kayis.rotation.z = Math.PI / 2; this.kayis.castShadow = true; this.kok.add(this.kayis);
    // çizgi şeritleri: uçtan 9 cm içeride, 5,5 cm kalınlığında
    this.seritler = [[0.09, 0.145], [uzunluk - 0.145, uzunluk - 0.09]];
    this.ayarla(0, true);
  }

  /** Rulonun o anki dış yarıçapı. */
  yaricap(acik) { const b = this.kalinlik / (2 * Math.PI), Lr = Math.max(0, this.uzunluk - acik); return Math.sqrt(this.cekirdek ** 2 + 2 * b * Lr); }

  /**
   * acik: yere serilmiş uzunluk (0 = tam rulo). merkezli: true ise köken rulonun ekseni (taşıma),
   * false ise köken matın serbest ucu, mat +Z yönünde açılır (yerde).
   */
  ayarla(acik, merkezli = false, kayis = 1) {
    const { en, kalinlik: th, uzunluk: L, cekirdek: r0 } = this;
    acik = Math.min(Math.max(acik, 0.0), L);
    const b = th / (2 * Math.PI), Lr = L - acik, R = Math.sqrt(r0 * r0 + 2 * b * Lr), Rc = R + th / 2;
    // yol örnekleri (s: uçtan uzaklık)
    const ss = [0];
    let s = 0;
    while (s < L - 1e-6) {
      let ds;
      if (s < acik) ds = Math.min(0.4, acik - s);
      else { const psi = (R - Math.sqrt(Math.max(0, R * R - 2 * b * (s - acik)))) / b; ds = Math.max(0.004, (R - b * psi) * 0.16); }
      s = Math.min(L, s + Math.max(ds, 1e-4)); ss.push(s);
    }
    for (const [a, c] of this.seritler) for (const k of [a - 1e-4, a + 1e-4, c - 1e-4, c + 1e-4]) ss.push(k);
    ss.sort((x, y) => x - y);
    const n = ss.length, P = new Float32Array(n * 2), Nn = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const si = ss[i];
      let z, y, nz, ny;
      if (si <= acik) { z = si; y = th / 2; nz = 0; ny = 1; }
      else { const psi = (R - Math.sqrt(Math.max(0, R * R - 2 * b * (si - acik)))) / b, r = R - b * psi, al = -Math.PI / 2 + psi;
        z = acik + r * Math.cos(al); y = Rc + r * Math.sin(al); nz = -Math.cos(al); ny = -Math.sin(al); } // normal: sarmalın içine (matın üst yüzü rulonun içine bakar)
      P[i * 2] = z; P[i * 2 + 1] = y; Nn[i * 2] = nz; Nn[i * 2 + 1] = ny;
    }
    const oz = merkezli ? -acik : 0, oy = merkezli ? -Rc : 0;
    const pos = [], col = [], uv = [], nor = [], idxUst = [], idxKenar = [];
    const hw = en / 2, c = new THREE.Color();
    const renkAl = (si) => { for (const [a, d] of this.seritler) if (si >= a && si <= d) return this.cizgi; return this.renk; };
    // üst (iç) ve alt (dış) yüzeyler
    for (const yuz of [1, -1]) {
      const bas = pos.length / 3;
      for (let i = 0; i < n; i++) {
        const z = P[i * 2] + Nn[i * 2] * (th / 2) * yuz + oz, y = P[i * 2 + 1] + Nn[i * 2 + 1] * (th / 2) * yuz + oy;
        c.copy(renkAl(ss[i])); if (yuz < 0) c.multiplyScalar(0.93);
        for (const sx of [-1, 1]) { pos.push(sx * hw, y, z); nor.push(0, Nn[i * 2 + 1] * yuz, Nn[i * 2] * yuz); col.push(c.r, c.g, c.b); uv.push((sx * 0.5 + 0.5) * (en / 0.26), ss[i] / 0.26); }
      }
      for (let i = 0; i < n - 1; i++) { const a = bas + i * 2; if (yuz > 0) idxUst.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idxUst.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    // yan kenarlar (rulonun uçlarında sarmal görünür)
    for (const sx of [-1, 1]) {
      const bas = pos.length / 3;
      for (let i = 0; i < n; i++) {
        c.copy(renkAl(ss[i])).multiplyScalar(0.8);
        for (const yuz of [1, -1]) { const kk = yuz > 0 ? 1.08 : 0.8; // sarmalın katları seçilsin diye kalınlık boyunca ton farkı
          pos.push(sx * hw, P[i * 2 + 1] + Nn[i * 2 + 1] * (th / 2) * yuz + oy, P[i * 2] + Nn[i * 2] * (th / 2) * yuz + oz); nor.push(sx, 0, 0); col.push(c.r * kk, c.g * kk, c.b * kk); uv.push(0, 0); }
      }
      for (let i = 0; i < n - 1; i++) { const a = bas + i * 2; if (sx > 0) idxKenar.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idxKenar.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = this.ag.geometry; g.dispose();
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ng.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    ng.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); ng.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    ng.setIndex([...idxUst, ...idxKenar]); ng.addGroup(0, idxUst.length, 0); ng.addGroup(idxUst.length, idxKenar.length, 1);
    this.ag.geometry = ng;
    this.R = R; this.Rc = Rc; this.acik = acik;
    this.kayis.visible = kayis > 0.01 && Lr > 0.5;
    this.kayis.scale.set(Rc + th / 2 + 0.003, 1, Rc + th / 2 + 0.003);
    this.kayis.position.set(0, merkezli ? 0 : Rc, merkezli ? 0 : acik);
  }
}
