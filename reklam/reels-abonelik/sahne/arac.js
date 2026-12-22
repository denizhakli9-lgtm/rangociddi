// Ortak yardımcılar: yumuşatma eğrileri, anahtar kare okuma, tohumlu rastgele sayı, küçük vektör işleri.
// Sahnedeki her hareket zamanın saf fonksiyonudur (birikimli durum yok): kareler istenen sırayla,
// istenen parçadan başlanarak çizilebilir.
import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
/** a..b aralığında x'in 0..1 karşılığı (sınırlı). */
export const oran = (a, b, x) => clamp((x - a) / (b - a));

const outBounce = (t) => {
  const n1 = 7.5625, d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
  return n1 * (t -= 2.625 / d1) * t + 0.984375;
};

export const E = {
  lin: (t) => t,
  gir: (t) => t * t * t,
  cik: (t) => 1 - Math.pow(1 - t, 3),
  gir2: (t) => t * t,
  cik2: (t) => 1 - (1 - t) * (1 - t),
  cik5: (t) => 1 - Math.pow(1 - t, 5),
  yum: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  yum2: (t) => t * t * (3 - 2 * t),
  geri: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  geriHafif: (t) => { const c1 = 0.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  geriGir: (t) => { const c1 = 1.70158, c3 = c1 + 1; return c3 * t * t * t - c1 * t * t; },
  esnek: (t) => (t === 0 ? 0 : t === 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1),
  sek: outBounce,
  adim: (t) => (t < 1 ? 0 : 1),
};

const karis = (a, b, t) => (Array.isArray(a) ? a.map((v, i) => lerp(v, b[i], t)) : lerp(a, b, t));

/**
 * Anahtar kare okur: kf(t, [[t0, v0], [t1, v1, 'yum'], ...]).
 * Eğri adı, o anahtara VARAN parçaya uygulanır. Değerler sayı ya da sayı dizisi olabilir.
 */
export function kf(t, keys, def = 'yum') {
  if (t <= keys[0][0]) return keys[0][1];
  const n = keys.length;
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  for (let i = 1; i < n; i++) {
    const k1 = keys[i];
    if (t <= k1[0]) {
      const k0 = keys[i - 1];
      const u = (t - k0[0]) / (k1[0] - k0[0] || 1e-9);
      const e = E[k1[2] || def];
      return karis(k0[1], k1[1], e(u));
    }
  }
  return keys[n - 1][1];
}

/** t0'da başlayıp `sure` kadar süren 0→1 geçiş. */
export const gecis = (t, t0, sure, egri = 'yum') => E[egri](oran(t0, t0 + sure, t));
/** Bir aralıkta 1, kenarlarında yumuşak giriş/çıkış olan zarf. */
export const zarf = (t, t0, t1, gir = 0.25, cik = gir) => Math.min(E.yum2(oran(t0, t0 + gir, t)), 1 - E.yum2(oran(t1 - cik, t1, t)));

/** Tohumlu rastgele sayı üreteci (mulberry32). */
export function rasgele(tohum = 1) {
  let a = tohum >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ozet = (n, s) => { const x = Math.sin(n * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
/** Yumuşak 1B gürültü, −1..1 (organik titreme, nefes, sallantı için). */
export function gurultu(x, tohum = 0) {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(ozet(i, tohum), ozet(i + 1, tohum), u) * 2 - 1;
}

/** Sönümlü yay tepkisi: 0'dan 1'e hedefi aşarak oturur (analitik, durum tutmaz). */
export function yay(t, frekans = 3.2, sonum = 5.5) {
  if (t <= 0) return 0;
  return 1 - Math.exp(-sonum * t) * Math.cos(TAU * frekans * t);
}

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const renk = (c) => new THREE.Color(c);

/** İki eklemli kol/bacak için analitik IK: dirsek/diz konumunu verir. `ipucu` dirseğin dönük olacağı yön. */
const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3();
export function ikiKemik(kok, hedef, l1, l2, ipucu, cikti = new THREE.Vector3()) {
  _d.subVectors(hedef, kok);
  let d = _d.length();
  const maks = (l1 + l2) * 0.9995, min = Math.abs(l1 - l2) * 1.001 + 1e-4;
  d = clamp(d, min, maks);
  _d.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // ipucunun eksene dik bileşeni
  _p.copy(ipucu).addScaledVector(_d, -ipucu.dot(_d));
  if (_p.lengthSq() < 1e-8) { _p.set(0, 0, 1).addScaledVector(_d, -_d.z); if (_p.lengthSq() < 1e-8) _p.set(1, 0, 0); }
  _p.normalize();
  cikti.copy(kok).addScaledVector(_d, a).addScaledVector(_p, h);
  // erişilemeyen hedefte uç nokta: kökten d kadar
  _q.copy(kok).addScaledVector(_d, d);
  return { dirsek: cikti, uc: _q.clone() };
}

const _yukari = new THREE.Vector3(0, 1, 0), _yon = new THREE.Vector3();
/** Y ekseni boyunca uzanan bir ağı (kapsül/silindir) a ile b arasına yerleştirir. */
export function arasinaKoy(mesh, a, b, boy = null) {
  _yon.subVectors(b, a);
  const L = _yon.length();
  mesh.position.copy(a).addScaledVector(_yon, 0.5);
  if (L > 1e-6) mesh.quaternion.setFromUnitVectors(_yukari, _yon.multiplyScalar(1 / L));
  if (boy) mesh.scale.y = L / boy;
}

/** Dünya noktasını ekran pikseline çevirir (üst-sol köken). */
const _v = new THREE.Vector3();
export function ekranaIzdusur(nokta, kamera, W, H) {
  _v.copy(nokta).project(kamera);
  return { x: (_v.x * 0.5 + 0.5) * W, y: (1 - (_v.y * 0.5 + 0.5)) * H, z: _v.z };
}
