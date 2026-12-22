// Dekor: mahalledeki diğer iki dükkânın eşyaları ve setleri — Gitar Atölyesi ile Tırnak Stüdyosu.
//
// Eksen düzeni (iki sette de aynı): camekân ve kapı z = arka duvarındadır; kamera −x'ten +x'e bakar, yani
// camekân ekranın solunda, fon ise +x'teki süslü duvardır. Güneş camekândan içeri (+z'ye doğru) girer ve
// oyuncuları yandan aydınlatır. Ölçüler metre, oyuncak oranı (yetişkin ≈ 1,3–1,36 m).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TAU, DEG, clamp, rasgele, arasinaKoy, V } from './arac.js';
import { tuval, doku, kumas, havlu } from './doku.js';
import { M, kutu, ag, leke, isiklar, golgeOdakla, dukkan, saksi, sokakFonu } from './setler.js';
import { markaDokusu } from './kadro.js';

// —— ortak malzemeler ve küçük kurucular ——
let _damar = null;
/** Ahşap damarı (renk çarpanı): açık zemin üstünde uzunlamasına koyu lifler. */
function damar() {
  if (_damar) return _damar;
  const N = 256, c = tuval(N, N), g = c.getContext('2d'), r = rasgele(71);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 110; i++) {
    const y = r() * N; g.strokeStyle = `rgba(95,58,30,${(0.05 + r() * 0.13).toFixed(3)})`; g.lineWidth = 0.6 + r() * 2.4;
    g.beginPath(); g.moveTo(-4, y); g.bezierCurveTo(N * 0.3, y + (r() - 0.5) * 14, N * 0.7, y + (r() - 0.5) * 14, N + 4, y + (r() - 0.5) * 8); g.stroke();
  }
  return (_damar = doku(c, { srgb: true, tekrar: [1, 1] }));
}
const AM = (renk, r = 0.5, ek = {}) => new THREE.MeshStandardMaterial({ color: renk, roughness: r, map: damar(), ...ek });
const KM = (renk, r = 0.9, guc = 0.5) => M(renk, r, { normalMap: kumas().normalMap, normalScale: new THREE.Vector2(guc, guc) });
const ALTIN = () => M('#D4AF37', 0.3, { metalness: 0.9 });
/** a'dan b'ye uzanan çubuk (yarıçap a'da rA, b'de rB). */
const cubuk = (ust, a, b, rA, rB, mat, seg = 12) => { const c = ag(new THREE.CylinderGeometry(rB, rA, a.distanceTo(b), seg), mat, ust); arasinaKoy(c, a, b); return c; };
const yuvKutu = (w, h, d, r, mat, x, y, z, ust, golge = true) => { const m = ag(new RoundedBoxGeometry(w, h, d, 3, r), mat, ust, golge); m.position.set(x, y, z); return m; };

/**
 * Sandalye. Köken: zeminde, oturağın ortasının altı. +Z oturanın baktığı yön; sırtlık −Z'de.
 * `oturmaY`: oturma yüzeyinin yüksekliği.
 */
export class Sandalye {
  constructor({ renk = '#A9683A', minder = '#C8553D', oturak = 0.30, gen = 0.36, derin = 0.34 } = {}) {
    const g = this.kok = new THREE.Group(); this.oturmaY = oturak; this.gen = gen; this.derin = derin;
    const m = AM(renk, 0.48), hw = gen / 2, hd = derin / 2, yT = oturak - 0.012; // tahta oturağın üstü
    yuvKutu(gen, 0.03, derin, 0.012, m, 0, yT - 0.015, 0, g);
    if (minder) { const mm = ag(new THREE.CylinderGeometry(hw * 0.9, hw * 0.95, 0.026, 36), KM(minder, 0.92), g); mm.scale.z = derin / gen; mm.position.y = yT + 0.011; }
    for (const i of [-1, 1]) {
      cubuk(g, V(i * (hw - 0.012), 0, hd - 0.012), V(i * (hw - 0.04), yT - 0.03, hd - 0.04), 0.012, 0.017, m);       // ön ayak
      cubuk(g, V(i * (hw - 0.012), 0, -hd + 0.004), V(i * (hw - 0.035), yT - 0.02, -hd + 0.03), 0.012, 0.017, m);    // arka ayak
      cubuk(g, V(i * (hw - 0.035), yT - 0.02, -hd + 0.03), V(i * (hw - 0.03), 0.63, -hd - 0.035), 0.016, 0.012, m);  // sırt direği
      cubuk(g, V(i * (hw - 0.02), 0.11, hd - 0.02), V(i * (hw - 0.02), 0.11, -hd + 0.012), 0.008, 0.008, m, 8);     // yan kayıt
    }
    cubuk(g, V(-hw + 0.022, 0.13, hd - 0.02), V(hw - 0.022, 0.13, hd - 0.02), 0.008, 0.008, m, 8);
    yuvKutu(gen - 0.03, 0.075, 0.02, 0.009, m, 0, 0.605, -hd - 0.033, g).rotation.x = -0.11;
    yuvKutu(gen - 0.07, 0.04, 0.015, 0.006, m, 0, 0.465, -hd - 0.018, g).rotation.x = -0.11;
    this.lekeM = leke(g, 0, 0, hw * 1.3, hd * 1.35, 0.4);
  }
  /** Sırtlığın üst kenarının (tutma yeri) dünya konumu; yan: −1..1 kenar boyunca. */
  sirt(yan = 0, v = new THREE.Vector3()) { this.kok.updateWorldMatrix(true, false); return this.kok.localToWorld(v.set(yan * (this.gen / 2 - 0.03), 0.648, -this.derin / 2 - 0.038)); }
}

/** Yuvarlak, döşemeli tabure (tırnak stüdyosu). Köken zeminde; `oturmaY` oturma yüksekliği. */
export class Tabure {
  constructor({ minder = '#D99AA8', oturak = 0.30, r = 0.155 } = {}) {
    const g = this.kok = new THREE.Group(); this.oturmaY = oturak;
    const altin = ALTIN();
    const ms = ag(new THREE.CylinderGeometry(r, r * 0.97, 0.055, 40), KM(minder, 0.9, 0.6), g); ms.position.y = oturak - 0.0275;
    ag(new THREE.CylinderGeometry(r * 0.99, r * 0.99, 0.012, 40), altin, g).position.y = oturak - 0.061;
    for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + TAU / 8; cubuk(g, V(Math.cos(a) * r * 0.95, 0, Math.sin(a) * r * 0.95), V(Math.cos(a) * r * 0.7, oturak - 0.065, Math.sin(a) * r * 0.7), 0.008, 0.01, altin, 8); }
    const hlk = ag(new THREE.TorusGeometry(r * 0.86, 0.006, 8, 36), altin, g); hlk.rotation.x = Math.PI / 2; hlk.position.y = 0.1;
    leke(g, 0, 0, r * 1.35, r * 1.35, 0.4);
  }
}

// —— gitar ——
/** Akustik gitar gövdesinin konturu (x: sap yönü). */
function gitarKonturu(k = 1) {
  const ust = [[-0.145, 0], [-0.139, 0.055], [-0.112, 0.1], [-0.068, 0.116], [-0.022, 0.104], [0.025, 0.083], [0.066, 0.086], [0.103, 0.089], [0.132, 0.07], [0.146, 0.03]];
  const p = ust.map(([x, y]) => new THREE.Vector3(x * k, y * k, 0));
  for (let i = ust.length - 1; i >= 1; i--) p.push(new THREE.Vector3(ust[i][0] * k, -ust[i][1] * k, 0));
  return new THREE.Shape(new THREE.CatmullRomCurve3(p, true, 'catmullrom', 0.5).getPoints(96).map((v) => new THREE.Vector2(v.x, v.y)));
}

/**
 * Akustik gitar. Yerel eksenler: köken gövdenin ortası; +X sap (burgulara doğru), +Y çalarken yukarı
 * (kalın teller), +Z ses tablasının baktığı yön. Çalan kişinin kök eksenleriyle aynı hizadadır
 * (sap çalanın soluna uzanır). Toplam boy ≈ 0,64 m (olcek = 1).
 * ayrinti: false → perde telleri ve teller çizilmez (duvarda asılı duranlar için).
 */
export class Gitar {
  constructor({ govde = '#E2B46C', yan = '#7A4526', sap = '#5A3520', klavye = '#2A1A12', olcek = 1, ayrinti = true } = {}) {
    const g = this.kok = new THREE.Group(); g.scale.setScalar(olcek); this.olcek = olcek;
    const NUT = this.NUT = 0.403, KOPRU = -0.068; this.S = NUT - KOPRU;
    const geo = new THREE.ExtrudeGeometry(gitarKonturu(), { depth: 0.062, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 3, curveSegments: 1, steps: 1 });
    geo.translate(0, 0, -0.031);
    ag(geo, AM(yan, 0.4), g);
    const tabla = ag(new THREE.ShapeGeometry(gitarKonturu(0.972)), AM(govde, 0.42), g, false); tabla.position.z = 0.0365; tabla.receiveShadow = true;
    const koyu = M(klavye, 0.55), duz = (geo2, mat, x, y, z) => { const m = new THREE.Mesh(geo2, mat); m.position.set(x, y, z); g.add(m); return m; };
    duz(new THREE.CircleGeometry(0.031, 32), new THREE.MeshStandardMaterial({ color: '#120B07', roughness: 0.9 }), 0.035, 0, 0.0369);
    duz(new THREE.RingGeometry(0.034, 0.043, 40), M('#4A2C1A', 0.6), 0.035, 0, 0.0368);
    duz(new THREE.RingGeometry(0.0445, 0.0462, 40), M('#E9D7A8', 0.5), 0.035, 0, 0.0368);
    const pena = duz(new THREE.CircleGeometry(0.03, 24, 0, Math.PI), M('#2A1810', 0.35), 0.03, -0.046, 0.0367); pena.rotation.z = Math.PI + 0.25; pena.scale.set(1.25, 1, 1);
    yuvKutu(0.018, 0.078, 0.007, 0.003, koyu, KOPRU - 0.002, 0, 0.04, g);
    kutu(0.003, 0.064, 0.004, M('#F4EEE0', 0.4), KOPRU, 0, 0.0455, g, false);
    // sap, klavye, burguluk
    const sapM = AM(sap, 0.5);
    const sp = ag(new THREE.CylinderGeometry(0.019, 0.022, 0.262, 14), sapM, g); sp.rotation.z = -Math.PI / 2; sp.scale.z = 0.62; sp.position.set(0.273, 0, 0.03);
    yuvKutu(0.03, 0.04, 0.05, 0.008, sapM, 0.152, 0, 0.012, g);                                  // topuk
    kutu(0.335, 0.043, 0.006, koyu, 0.2375, 0, 0.0465, g);
    kutu(0.004, 0.043, 0.0045, M('#F4EEE0', 0.4), NUT + 0.001, 0, 0.0495, g, false);
    const bas = yuvKutu(0.09, 0.054, 0.012, 0.005, sapM, 0.449, 0, 0.034, g); bas.rotation.y = 0.16;
    const altin = ALTIN();
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
      const x = 0.424 + i * 0.024, z = 0.036 - (x - NUT) * 0.16;
      const d = ag(new THREE.SphereGeometry(0.0078, 10, 8), altin, g, false); d.scale.set(1, 0.6, 1.25); d.position.set(x, s * 0.036, z - 0.004);
      if (ayrinti) { const mil = ag(new THREE.CylinderGeometry(0.003, 0.003, 0.012, 8), altin, g, false); mil.rotation.x = Math.PI / 2; mil.position.set(x, s * 0.017, z + 0.008); }
    }
    const perdeX = (n) => NUT - this.S * (1 - Math.pow(2, -n / 12));
    if (ayrinti) {
      const gumus = M('#D9D5CC', 0.3, { metalness: 0.85 });
      for (let n = 1; n <= 14; n++) kutu(0.0016, 0.043, 0.0016, gumus, perdeX(n), 0, 0.0499, g, false);
      for (const n of [3, 5, 7, 9, 12]) duz(new THREE.CircleGeometry(0.0028, 12), M('#EFE6D2', 0.5), (perdeX(n) + perdeX(n - 1)) / 2, 0, 0.0497);
      const telM = M('#D8D0BC', 0.25, { metalness: 0.9 });
      for (let i = 0; i < 6; i++) { const u = i / 5 - 0.5; cubuk(g, V(KOPRU, u * 0.034, 0.0478), V(NUT, u * 0.03, 0.0518), 0.00055 + (i / 5) * 0.0005, 0.00055 + (i / 5) * 0.0005, telM, 5).castShadow = false; }
    }
  }
  /** n. perde aralığının klavye üzerindeki dünya konumu (sol el). yan: −1 ince teller (alt) … 1 kalın teller (üst). */
  perde(n, yan = 0, v = new THREE.Vector3()) { return this.nokta(this.NUT - this.S * (1 - Math.pow(2, -(n - 0.5) / 12)), yan * 0.016, 0.053, v); }
  /** Ses deliğinin önünde tellerin dünya konumu (sağ el). yan: −1 alt … 1 üst. */
  tel(yan = 0, v = new THREE.Vector3()) { return this.nokta(0.03, yan * 0.02, 0.056, v); }
  /** Yerel noktanın dünya konumu. */
  nokta(x, y, z, v = new THREE.Vector3()) { this.kok.updateWorldMatrix(true, false); return this.kok.localToWorld(v.set(x, y, z)); }
}

/** Yumuşak gitar kılıfı (sırtta taşınır). Yerel eksenler gitarla aynı; askılar −Z yüzündedir. */
export class GitarKilifi {
  constructor({ renk = '#2B3038', olcek = 1 } = {}) {
    const g = this.kok = new THREE.Group(); g.scale.setScalar(olcek);
    const m = KM(renk, 0.92, 0.7), acik = KM('#3A414C', 0.9, 0.7);
    const geo = new THREE.ExtrudeGeometry(gitarKonturu(1.07), { depth: 0.07, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.012, bevelSegments: 4, curveSegments: 1, steps: 1 });
    geo.translate(0, 0, -0.035); ag(geo, m, g);
    yuvKutu(0.37, 0.08, 0.066, 0.03, m, 0.325, 0, 0, g);
    yuvKutu(0.12, 0.13, 0.014, 0.006, acik, -0.05, 0, 0.052, g);
    kutu(0.004, 0.11, 0.004, ALTIN(), 0.012, 0, 0.0595, g, false);
    for (const i of [-1, 1]) yuvKutu(0.25, 0.024, 0.01, 0.004, acik, 0.04, i * 0.048, -0.052, g);
    const tut = ag(new THREE.TorusGeometry(0.03, 0.006, 8, 16, Math.PI), acik, g); tut.position.set(0.1, 0.095, 0); tut.rotation.x = 0;
  }
}

/**
 * Elde tutulan küçük sinema kamerası. Yerel eksenler: +Z merceğin baktığı yön, +Y yukarı; köken gövdenin
 * ortası. Tutamak −X (kullananın sağı) yanındadır; arka yüzde vizör ekranı, önde ve tutma sapının arkasında
 * kırmızı kayıt lambası vardır.
 */
export class KameraEsya {
  constructor() {
    const g = this.kok = new THREE.Group();
    const govde = M('#1C1D21', 0.42, { metalness: 0.35 }), kaucuk = M('#101114', 0.85), gri = M('#3A3D44', 0.5, { metalness: 0.5 });
    yuvKutu(0.088, 0.096, 0.15, 0.012, govde, 0, 0, 0, g);
    const sil = (r0, r1, L, mat, z, acik = false) => { const c = ag(new THREE.CylinderGeometry(r1, r0, L, 28, 1, acik), mat, g); c.rotation.x = Math.PI / 2; c.position.z = z; return c; };
    sil(0.038, 0.038, 0.02, gri, 0.084);
    sil(0.034, 0.034, 0.064, govde, 0.124);
    sil(0.0366, 0.0366, 0.024, kaucuk, 0.118);
    const baslik = sil(0.036, 0.047, 0.042, new THREE.MeshStandardMaterial({ color: '#101114', roughness: 0.85, side: THREE.DoubleSide }), 0.176, true);
    baslik.castShadow = true;
    const cam = new THREE.Mesh(new THREE.CircleGeometry(0.0315, 28), M('#0B1424', 0.06, { metalness: 0.95 })); cam.position.z = 0.1565; g.add(cam);
    const halka = new THREE.Mesh(new THREE.RingGeometry(0.016, 0.022, 28), M('#27406B', 0.1, { metalness: 0.9 })); halka.position.z = 0.1568; g.add(halka);
    // üst tutma sapı ve mikrofon
    kutu(0.012, 0.032, 0.012, gri, 0, 0.062, 0.045, g); kutu(0.012, 0.032, 0.012, gri, 0, 0.062, -0.045, g);
    yuvKutu(0.02, 0.016, 0.13, 0.007, kaucuk, 0, 0.084, 0, g);
    const mik = ag(new THREE.CapsuleGeometry(0.0115, 0.07, 6, 14), M('#2A2B2F', 0.95), g); mik.rotation.x = Math.PI / 2; mik.position.set(0.03, 0.068, 0.07);
    // el tutamağı (sağ yanda) ve kayışı
    yuvKutu(0.034, 0.088, 0.058, 0.014, kaucuk, -0.06, -0.008, 0.012, g);
    yuvKutu(0.008, 0.06, 0.04, 0.003, KM('#2B3038', 0.9), -0.08, -0.008, 0.012, g, false);
    // arka ekran
    yuvKutu(0.082, 0.058, 0.006, 0.003, kaucuk, 0, 0.004, -0.076, g, false);
    const c = tuval(256, 170), x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 0, 170); gr.addColorStop(0, '#C98A5A'); gr.addColorStop(1, '#8E5B3A'); x.fillStyle = gr; x.fillRect(0, 0, 256, 170);
    const kisi = (cx, boy, ust, ten) => { x.fillStyle = ust; x.beginPath(); x.ellipse(cx, 150, 34 * boy, 52 * boy, 0, 0, 7); x.fill(); x.fillStyle = ten; x.beginPath(); x.arc(cx, 86 - 20 * (boy - 1), 26 * boy, 0, 7); x.fill();
      x.fillStyle = '#E2B46C'; x.beginPath(); x.ellipse(cx + 6, 138, 26 * boy, 17 * boy, -0.3, 0, 7); x.fill(); };
    kisi(92, 1, '#C8553D', '#D9A37C'); kisi(170, 0.8, '#F2C14E', '#EDBE9A');
    x.strokeStyle = 'rgba(255,255,255,0.75)'; x.lineWidth = 3; for (const [a, b, sx, sy] of [[14, 14, 1, 1], [242, 14, -1, 1], [14, 156, 1, -1], [242, 156, -1, -1]]) { x.beginPath(); x.moveTo(a + sx * 22, b); x.lineTo(a, b); x.lineTo(a, b + sy * 22); x.stroke(); }
    x.fillStyle = '#fff'; x.font = '700 17px Figtree'; x.fillText('REC', 204, 34);
    const ekran = new THREE.Mesh(new THREE.PlaneGeometry(0.074, 0.049), new THREE.MeshBasicMaterial({ map: doku(c, { srgb: true }), toneMapped: false, color: new THREE.Color(1.5, 1.5, 1.5) }));
    ekran.rotation.y = Math.PI; ekran.position.set(0, 0.004, -0.0794); g.add(ekran);
    const kirmizi = () => new THREE.MeshStandardMaterial({ color: '#3A0606', emissive: '#FF2A1A', emissiveIntensity: 3.2, roughness: 0.4 });
    this.nokta = new THREE.Mesh(new THREE.CircleGeometry(0.0032, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.25, 0.15), toneMapped: false }));
    this.nokta.rotation.y = Math.PI; this.nokta.position.set(-0.016, 0.0185, -0.0797); g.add(this.nokta);
    this.lambalar = [[-0.03, 0.04, 0.0765, 0.0068], [0, 0.1, -0.052, 0.0095], [0, 0.1, 0.05, 0.008], [-0.0465, 0.036, 0.056, 0.007], [0.031, 0.04, -0.079, 0.0055]]
      .map(([lx, ly, lz, r]) => { const l = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), kirmizi()); l.position.set(lx, ly, lz); g.add(l); return l; });
    // Rango çıkartması (sol yan)
    const ck = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.05), new THREE.MeshStandardMaterial({ map: markaDokusu(), roughness: 0.5 })); ck.rotation.y = Math.PI / 2; ck.position.set(0.0446, -0.004, -0.01); g.add(ck);
    this.kayit(true);
  }
  /** Kayıt lambasını yakar/söndürür. */
  kayit(acik) { for (const l of this.lambalar) l.material.emissiveIntensity = acik ? 5.5 : 0.1; this.nokta.visible = !!acik; }
  /** Merceğin dünya konumu ve baktığı yön. */
  mercek() { this.kok.updateWorldMatrix(true, false); return { konum: this.kok.localToWorld(new THREE.Vector3(0, 0, 0.2)), yon: new THREE.Vector3(0, 0, 1).transformDirection(this.kok.matrixWorld) }; }
}

/**
 * Tırnak rengi kartelası: perçinden yelpaze gibi açılan oje örnekleri. Yerel eksenler: köken perçin, ortadaki
 * çubuk +Y'ye uzanır, yelpaze XY düzleminde açılır, örneklerin renkli yüzü +Z'ye bakar.
 */
export class Kartela {
  constructor({ renkler = ['#F2E3DA', '#F7C6D0', '#E8457F', '#D62246', '#9D174D', '#7B2CBF', '#4895EF', '#57C4AD', '#F4B942'], boy = 0.15, yay = 124 } = {}) {
    const g = this.kok = new THREE.Group(); this.n = renkler.length; this.parca = [];
    const plastik = new THREE.MeshStandardMaterial({ color: '#FBF7F2', roughness: 0.25, transparent: true, opacity: 0.92 });
    renkler.forEach((c, i) => {
      const a = (i / (this.n - 1) - 0.5) * yay * DEG;
      const p = new THREE.Group(); p.rotation.z = -a; p.position.z = (i - (this.n - 1) / 2) * 0.0015; g.add(p);
      const ic = new THREE.Group(); p.add(ic);
      const cb = ag(new RoundedBoxGeometry(0.017, boy, 0.0018, 2, 0.0008), plastik, ic); cb.position.y = boy / 2;
      const uc = ag(new THREE.SphereGeometry(0.5, 20, 14), new THREE.MeshStandardMaterial({ color: c, roughness: 0.14, emissive: c, emissiveIntensity: 0 }), ic);
      uc.scale.set(0.03, 0.043, 0.008); uc.position.set(0, boy + 0.012, 0.0012);
      this.parca.push({ p, ic, uc, a });
    });
    const altin = ALTIN();
    const pr = ag(new THREE.CylinderGeometry(0.008, 0.008, 0.022, 16), altin, g); pr.rotation.x = Math.PI / 2;
    const hl = ag(new THREE.TorusGeometry(0.016, 0.0025, 8, 20), altin, g); hl.position.y = -0.018;
  }
  /** i. örneğin renkli ucunun dünya konumu. */
  renkYeri(i, v = new THREE.Vector3()) { this.kok.updateWorldMatrix(true, true); return this.parca[i].uc.getWorldPosition(v); }
  /** i. örneği öne çıkarır (u: 0..1); diğerleri yerine döner. */
  sec(i, u = 1) { this.parca.forEach((q, j) => { const s = j === i ? clamp(u) : 0; q.ic.position.set(0, 0.02 * s, 0.006 * s); q.ic.scale.setScalar(1 + 0.2 * s); q.uc.material.emissiveIntensity = 0.3 * s; }); }
}

// —— küçük dekor parçaları ——
function amfi(ust, x, z, yon = -Math.PI / 2) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon; ust.add(g);
  yuvKutu(0.36, 0.3, 0.17, 0.02, KM('#3A2A22', 0.85, 0.8), 0, 0.165, 0, g);
  const c = tuval(128, 128), q = c.getContext('2d'); q.fillStyle = '#B58A56'; q.fillRect(0, 0, 128, 128);
  q.strokeStyle = 'rgba(70,45,20,0.55)'; q.lineWidth = 1; for (let i = -128; i < 256; i += 6) { q.beginPath(); q.moveTo(i, 0); q.lineTo(i + 128, 128); q.stroke(); q.beginPath(); q.moveTo(i + 128, 0); q.lineTo(i, 128); q.stroke(); }
  const iz = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.2), new THREE.MeshStandardMaterial({ map: doku(c, { srgb: true, tekrar: [3, 2] }), roughness: 0.95 })); iz.position.set(0, 0.135, 0.0865); g.add(iz);
  kutu(0.31, 0.035, 0.004, ALTIN(), 0, 0.272, 0.086, g, false);
  for (let i = 0; i < 4; i++) { const d = ag(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 12), M('#1b1b1b', 0.5), g, false); d.rotation.x = Math.PI / 2; d.position.set(-0.1 + i * 0.058, 0.272, 0.094); }
  const sap = ag(new THREE.TorusGeometry(0.05, 0.007, 8, 16, Math.PI), M('#1b1b1b', 0.7), g); sap.position.set(0, 0.315, 0);
  leke(ust, x, z, 0.24, 0.2, 0.45);
  return g;
}

function notaSehpasi(ust, x, z, yon = -Math.PI / 2) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon; ust.add(g);
  const m = M('#26272B', 0.45, { metalness: 0.6 });
  for (let i = 0; i < 3; i++) { const a = i * TAU / 3 + 0.5; cubuk(g, V(Math.cos(a) * 0.16, 0.005, Math.sin(a) * 0.16), V(0, 0.2, 0), 0.006, 0.006, m, 6); }
  cubuk(g, V(0, 0.18, 0), V(0, 0.74, 0), 0.008, 0.006, m, 8);
  const tabla = new THREE.Group(); tabla.position.set(0, 0.8, 0.01); tabla.rotation.x = -0.32; g.add(tabla);
  kutu(0.3, 0.2, 0.006, m, 0, 0, 0, tabla); kutu(0.3, 0.012, 0.03, m, 0, -0.1, 0.012, tabla);
  const c = tuval(256, 180), q = c.getContext('2d'); q.fillStyle = '#FBF6EA'; q.fillRect(0, 0, 256, 180); q.strokeStyle = '#3b3b3b'; q.lineWidth = 1;
  const r = rasgele(4);
  for (let s = 0; s < 4; s++) { for (let l = 0; l < 5; l++) { q.beginPath(); q.moveTo(14, 22 + s * 40 + l * 5); q.lineTo(242, 22 + s * 40 + l * 5); q.stroke(); }
    for (let n = 0; n < 11; n++) { q.fillStyle = '#222'; q.beginPath(); q.ellipse(26 + n * 20, 22 + s * 40 + r() * 22, 4, 3, -0.4, 0, 7); q.fill(); } }
  const kag = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.18), new THREE.MeshStandardMaterial({ map: doku(c, { srgb: true }), roughness: 0.9 })); kag.position.set(0, 0.005, 0.0045); tabla.add(kag);
  return g;
}

function hali(ust, x, z, w, d, renkler) {
  const c = tuval(512, 512), q = c.getContext('2d'), [zemin, a, b, k] = renkler;
  q.fillStyle = zemin; q.fillRect(0, 0, 512, 512);
  const bant = (y, h, col) => { q.fillStyle = col; q.fillRect(0, y, 512, h); };
  [[36, 22, a], [70, 8, k], [118, 46, b], [190, 10, a], [236, 40, k], [302, 10, a], [348, 46, b], [420, 8, k], [454, 22, a]].forEach(([y, h, col]) => bant(y, h, col));
  q.strokeStyle = zemin; q.lineWidth = 5; for (const y of [141, 371]) { q.beginPath(); for (let i = 0; i <= 16; i++) q.lineTo(i * 32, y + (i % 2 ? -14 : 14)); q.stroke(); }
  q.fillStyle = zemin; for (let i = 0; i < 8; i++) { q.save(); q.translate(32 + i * 64, 256); q.rotate(Math.PI / 4); q.fillRect(-9, -9, 18, 18); q.restore(); }
  q.strokeStyle = k; q.lineWidth = 14; q.strokeRect(7, 7, 498, 498);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: doku(c, { srgb: true, aniso: 8 }), roughness: 1, normalMap: havlu().normalMap, normalScale: new THREE.Vector2(0.6, 0.6) }));
  m.rotation.x = -Math.PI / 2; m.rotation.z = Math.PI / 2; m.position.set(x, 0.005, z); m.receiveShadow = true; ust.add(m);
  return m;
}

/** Bir rafa dizili oje şişeleri (tek çizim çağrısı için InstancedMesh). */
function ojeler(ust, yerler, tohum = 1) {
  const PALET = ['#F7C6D0', '#F29BB2', '#E8457F', '#D62246', '#9D174D', '#C77DFF', '#7B2CBF', '#4895EF', '#57C4AD', '#F4B942', '#F2E3DA', '#E07A5F', '#B5838D', '#FFB4A2'];
  const r = rasgele(tohum), n = yerler.length, d = new THREE.Object3D(), c = new THREE.Color();
  const govde = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.019, 0.023, 0.05, 14), new THREE.MeshStandardMaterial({ roughness: 0.12 }), n);
  const kapak = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0105, 0.012, 0.044, 10), new THREE.MeshStandardMaterial({ roughness: 0.35 }), n);
  yerler.forEach(([x, y, z], i) => {
    d.position.set(x, y + 0.025, z); d.rotation.y = r() * 6; d.updateMatrix(); govde.setMatrixAt(i, d.matrix); govde.setColorAt(i, c.set(PALET[Math.floor(r() * PALET.length)]));
    d.position.y = y + 0.071; d.updateMatrix(); kapak.setMatrixAt(i, d.matrix); kapak.setColorAt(i, c.set(r() < 0.3 ? '#D4AF37' : '#1E1E22'));
  });
  for (const m of [govde, kapak]) { m.castShadow = true; m.receiveShadow = true; m.instanceColor.needsUpdate = true; ust.add(m); }
  return govde;
}

/** Ortak kabuk: camekânlı dükkân + güneş + karşı cephe; kamera odaya −x yanından bakar. */
function kabukKur(ctx, o) {
  const sahne = new THREE.Scene(); sahne.background = new THREE.Color(...o.disRenk);
  const gunesYon = [0.26, -0.5, 0.826];
  const isik = isiklar(sahne, ctx.env, { renk: o.gunesRenk, guc: o.guc, gok: o.gok, yer: o.yer, ortam: o.ortam, dolgu: o.dolgu, envGuc: o.envGuc });
  isik.dolgu.position.set(-5, 2.6, 0.8);                                   // dolgu kamera tarafından gelir
  golgeOdakla(isik.gunes, o.golgeMerkez, o.golgeBoyut, gunesYon);
  const kabuk = dukkan(sahne, { gen: o.gen, on: o.on, arka: o.arka, tavan: o.tavan, duvar: o.duvar, dogramaRenk: o.dograma, kapiX: o.kapiX, yazi: o.yazi, yaziX: o.yaziX });
  const g = kabuk.g, hw = kabuk.hw, H = kabuk.H;
  kutu(o.gen + 0.3, H, 0.16, kabuk.duvarM, 0, H / 2, o.on + 0.08, g);      // ön duvar: odayı kapatır
  // cama yandan bakıldığında görünen karşı cephe (+x yönünde, dışarıda)
  const fon = g.children.find((c) => c.isMesh && c.geometry.type === 'PlaneGeometry' && c.geometry.parameters.width === 30 && c.geometry.parameters.height === 15);
  const fon2 = new THREE.Mesh(new THREE.PlaneGeometry(26, 13), new THREE.MeshBasicMaterial({ map: fon ? fon.material.map : sokakFonu(), toneMapped: false, color: new THREE.Color(2.2, 2.05, 1.85) }));
  fon2.rotation.y = -Math.PI / 2; fon2.position.set(hw + 9, 4.6, o.arka - 8.2); g.add(fon2);
  return { sahne, isik, kabuk, gunesYon, g, hw, H };
}

/**
 * Gitar Atölyesi. Kapı camekânda x 1.15…2.05 (z = −1.7); fon duvarı x = +2.8 (asılı gitarlar).
 * Oyun alanı x ≈ 1.5…2.3, z ≈ −1.6…0; kamera x ≈ −2.2'den +x'e bakar.
 */
export function gitarOdasi(ctx) {
  if (ctx._gitarOdasi) return ctx._gitarOdasi;
  const K = kabukKur(ctx, { gen: 5.6, on: 2.3, arka: -1.7, tavan: 2.6, duvar: '#F3E4CB', dograma: '#7B4A34', kapiX: [1.15, 2.05], yazi: 'GİTAR', yaziX: -0.3,
    disRenk: [1.9, 1.72, 1.45], gunesRenk: 0xffd9a8, guc: 3.4, gok: 0xfff3e2, yer: 0xc99a6c, ortam: 0.58, dolgu: 0.55, envGuc: 0.46, golgeMerkez: [1.5, 0, -0.5], golgeBoyut: 6.5 });
  const { sahne, g, hw } = K;
  // fon duvarı: çıtalı ahşap pano ve asılı gitarlar
  // (gitarlar baş hizasının üstünde asılıdır: oyuncuların yüzlerinin arkası sade kalır)
  kutu(0.03, 2.3, 3.7, AM('#B4693F', 0.55), hw - 0.015, 1.32, 0.05, g);
  const cita = AM('#8E4E2C', 0.6);
  for (let i = 0; i < 13; i++) kutu(0.012, 2.3, 0.012, cita, hw - 0.036, 1.32, -1.62 + i * 0.3, g, false);
  kutu(0.05, 0.05, 3.7, cita, hw - 0.03, 2.49, 0.05, g);
  kutu(0.05, 0.04, 3.7, cita, hw - 0.03, 0.17, 0.05, g);
  const asili = [];
  [[-1.5, '#E2B46C', '#6B3F24'], [-0.82, '#C8553D', '#3A2418'], [-0.14, '#3F7F7A', '#1F2E2C'], [0.54, '#EBD3A2', '#7A4A2A'], [1.22, '#D98E4A', '#4A2A1A']].forEach(([z, govde, yan], i) => {
    const o = i === 2 ? 0.92 : 1, y = 1.79 + (i % 2) * 0.03;
    const gt = new Gitar({ govde, yan, ayrinti: false, olcek: o });
    gt.kok.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 1, 0), V(0, 0, -1), V(-1, 0, 0)));
    gt.kok.position.set(hw - 0.085, y, z); g.add(gt.kok); asili.push(gt);
    kutu(0.06, 0.014, 0.07, ALTIN(), hw - 0.06, y + 0.4 * o, z, g, false);
  });
  amfi(g, hw - 0.22, -0.42); notaSehpasi(g, 2.45, 0.66, -Math.PI / 2 - 0.35);
  saksi(g, hw - 0.2, -1.46, 0.6, 5);
  hali(g, 1.85, -0.72, 1.9, 1.75, ['#EBD9B8', '#C8553D', '#3F7F7A', '#8E4E2C']);
  const sandalye1 = new Sandalye({ minder: '#C8553D' }), sandalye2 = new Sandalye({ minder: '#E0B04A' });
  const gitarO = new Gitar({ govde: '#E2B46C', yan: '#7A4526' }), gitarK = new Gitar({ govde: '#F0D9A8', yan: '#B5552F', olcek: 0.8 });
  const kilif = new GitarKilifi({ olcek: 0.8 }), kamera = new KameraEsya();
  g.add(sandalye1.kok, sandalye2.kok, gitarO.kok, gitarK.kok, kamera.kok);
  return (ctx._gitarOdasi = { sahne, isik: K.isik, kabuk: K.kabuk, gunesYon: K.gunesYon, sandalye1, sandalye2, gitarO, gitarK, kilif, kamera, asili, guncelle() {} });
}

/**
 * Tırnak Stüdyosu. Kapı camekânda x −1.6…−0.7 (z = −1.7); manikür masası (1.5, −0.75), tabureler z = −1.15
 * (müşteri) ve z = −0.35 (usta); fon duvarı x = +2.8: ortada yuvarlak ayna, iki yanında oje rafları.
 * Kamera x ≈ −1.3'ten +x'e bakar. Rafların 1,28–1,45 m bandı boştur (üst yazı kuşağının arkası sade kalır).
 */
export function tirnakStudyosu(ctx) {
  if (ctx._tirnakStudyosu) return ctx._tirnakStudyosu;
  const K = kabukKur(ctx, { gen: 5.6, on: 2.3, arka: -1.7, tavan: 2.6, duvar: '#F8ECE6', dograma: '#B5707F', kapiX: [-1.6, -0.7], yazi: 'TIRNAK', yaziX: 1.2,
    disRenk: [1.9, 1.75, 1.6], gunesRenk: 0xffe2c4, guc: 3.0, gok: 0xfff4ee, yer: 0xd9b7a2, ortam: 0.66, dolgu: 0.6, envGuc: 0.5, golgeMerkez: [1.5, 0, -0.6], golgeBoyut: 5.5 });
  const { sahne, g, hw } = K;
  const altin = ALTIN(), beyaz = M('#FBF6F1', 0.4), gul = '#C97B8E', ZM = -0.75;
  // fon duvarı: alt lambri, iki raf sütunu, oje şişeleri, ortada ayna
  kutu(0.03, 0.56, 3.7, M('#E7B9C2', 0.7), hw - 0.015, 0.28, 0.05, g); kutu(0.04, 0.02, 3.7, altin, hw - 0.02, 0.57, 0.05, g, false);
  const yerler = [];
  for (const [z0, kay] of [[-1.78, 0], [-0.38, 1]]) [0.64, 0.9, 1.16, 1.5].forEach((y, s) => {
    kutu(0.13, 0.018, 0.66, beyaz, hw - 0.065, y - 0.009, z0 + 0.33, g);
    for (const z of [z0 + 0.05, z0 + 0.61]) kutu(0.1, 0.05, 0.012, altin, hw - 0.05, y - 0.04, z, g, false);
    for (let i = 0; i < 6; i++) if ((i + s + kay) % 5 !== 3) yerler.push([hw - 0.07, y, z0 + 0.08 + i * 0.1 + ((s + kay) % 2) * 0.015]);
  });
  ojeler(g, yerler, 9);
  const ac = tuval(256, 256), aq = ac.getContext('2d'), agr = aq.createLinearGradient(0, 0, 256, 256);
  agr.addColorStop(0, '#FFFFFF'); agr.addColorStop(0.45, '#E3ECEF'); agr.addColorStop(1, '#C9D6DC'); aq.fillStyle = agr; aq.fillRect(0, 0, 256, 256);
  aq.fillStyle = 'rgba(255,255,255,0.7)'; aq.beginPath(); aq.moveTo(40, 256); aq.lineTo(150, 0); aq.lineTo(196, 0); aq.lineTo(86, 256); aq.fill();
  aq.fillStyle = 'rgba(244,190,204,0.35)'; aq.fillRect(0, 196, 256, 60);
  const ayna = new THREE.Mesh(new THREE.CircleGeometry(0.25, 56), new THREE.MeshBasicMaterial({ map: doku(ac, { srgb: true }), color: new THREE.Color(0.92, 0.92, 0.92) }));
  ayna.rotation.y = -Math.PI / 2; ayna.position.set(hw - 0.034, 1.0, ZM); g.add(ayna);
  const cer = ag(new THREE.TorusGeometry(0.255, 0.017, 12, 56), altin, g); cer.rotation.y = Math.PI / 2; cer.position.set(hw - 0.032, 1.0, ZM);
  // alçak dolap ve havlular
  yuvKutu(0.3, 0.44, 0.9, 0.02, beyaz, hw - 0.17, 0.22, 1.1, g);
  for (let i = 0; i < 3; i++) { const h = ag(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 18), M(i === 1 ? '#F7C6D0' : '#FFFFFF', 0.95, { normalMap: havlu().normalMap }), g); h.rotation.x = Math.PI / 2; h.position.set(hw - 0.17, 0.485 + (i === 2 ? 0.078 : 0), 0.95 + (i === 2 ? 0.047 : i * 0.095)); }
  saksi(g, hw - 0.3, -1.5, 0.6, 8);
  hali(g, 1.5, ZM, 1.7, 1.5, ['#F6E4DC', '#E7B9C2', '#D4AF37', gul]);
  // manikür masası (üstü 0,44 × 0,52)
  const masa = new THREE.Group(); masa.position.set(1.5, 0, ZM); g.add(masa);
  const MY = 0.47;
  yuvKutu(0.44, 0.03, 0.52, 0.012, beyaz, 0, MY - 0.015, 0, masa);
  for (const [x, z] of [[-0.18, -0.22], [0.18, -0.22], [-0.18, 0.22], [0.18, 0.22]]) cubuk(masa, V(x * 1.06, 0, z * 1.05), V(x, MY - 0.03, z), 0.009, 0.012, altin, 10);
  kutu(0.02, 0.02, 0.44, altin, 0.18, 0.16, 0, masa, false);
  leke(masa, 0, 0, 0.34, 0.38, 0.35);
  const yastik = yuvKutu(0.1, 0.05, 0.15, 0.024, KM('#F29BB2', 0.9, 0.6), 0.05, MY + 0.03, -0.12, masa);
  yuvKutu(0.16, 0.012, 0.2, 0.005, M('#FFFFFF', 0.95, { normalMap: havlu().normalMap }), 0.05, MY + 0.006, -0.12, masa, false);
  ojeler(masa, [[0.17, MY, -0.22], [0.12, MY, -0.235], [-0.16, MY, 0.215]], 3);
  // masa lambası: ustanın tarafındaki arka köşede
  const LX = 0.165, LZ = 0.185;
  ag(new THREE.CylinderGeometry(0.04, 0.045, 0.012, 24), altin, masa).position.set(LX, MY + 0.006, LZ);
  cubuk(masa, V(LX, MY + 0.01, LZ), V(LX + 0.01, MY + 0.2, LZ + 0.01), 0.005, 0.005, altin, 8);
  cubuk(masa, V(LX + 0.01, MY + 0.2, LZ + 0.01), V(LX - 0.03, MY + 0.245, LZ - 0.075), 0.005, 0.005, altin, 8);
  const bas = ag(new THREE.SphereGeometry(0.05, 24, 14, 0, TAU, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: '#FBF6F1', roughness: 0.35, side: THREE.DoubleSide }), masa);
  bas.position.set(LX - 0.04, MY + 0.225, LZ - 0.095); bas.rotation.x = -0.5;
  const amp = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.7, 1.9), toneMapped: false })); amp.position.set(LX - 0.042, MY + 0.215, LZ - 0.1); masa.add(amp);
  const isik = new THREE.PointLight(0xffe2b8, 0.5, 1.4, 1.6); isik.position.set(LX - 0.06, MY + 0.2, LZ - 0.12); masa.add(isik);
  const tabureM = new Tabure({ minder: '#D99AA8' }), tabureU = new Tabure({ minder: '#D99AA8' });
  tabureM.kok.position.set(1.5, 0, ZM - 0.4); tabureU.kok.position.set(1.5, 0, ZM + 0.4);
  const kartela = new Kartela();
  g.add(tabureM.kok, tabureU.kok, kartela.kok);
  return (ctx._tirnakStudyosu = { sahne, isik: K.isik, kabuk: K.kabuk, gunesYon: K.gunesYon, masa, masaY: MY, masaZ: ZM, yastik, tabureM, tabureU, kartela, lamba: isik, guncelle() {} });
}
