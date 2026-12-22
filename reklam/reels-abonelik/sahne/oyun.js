// Oyunculuk yardımcıları: konuşurken ağız, göz kırpma, kamera yerleştirme, dünya ↔ karakter uzayı dönüşümü.
import * as THREE from 'three';
import { clamp, lerp, gurultu } from './arac.js';

const UNLU = /[aeıioöuü]/g, YUVARLAK = /[oöuü]/;

/**
 * Seslendirmenin kelime zamanlarından ağız açıklığı üretir: hece başına bir açılıp kapanma.
 * kelimeler: [{ w, t0, t1 }] (film zamanı). Döner: { agiz: 0..1, o: 0..1 (yuvarlak ünlü) }.
 */
export function konusma(kelimeler, t) {
  for (const k of kelimeler) {
    if (t < k.t0 - 0.03 || t > k.t1 + 0.04) continue;
    const w = k.w.toLocaleLowerCase('tr'), unluler = w.match(UNLU) || ['a'], hece = unluler.length;
    const u = clamp((t - k.t0) / Math.max(0.06, k.t1 - k.t0));
    const dalga = Math.abs(Math.sin(Math.PI * u * hece));
    const kenar = Math.min(1, (t - (k.t0 - 0.03)) / 0.05, ((k.t1 + 0.04) - t) / 0.07);
    const unlu = unluler[Math.min(hece - 1, Math.floor(u * hece))];
    return { agiz: clamp(0.16 + 0.84 * dalga) * clamp(kenar), o: YUVARLAK.test(unlu) ? 0.75 * dalga : 0 };
  }
  return { agiz: 0, o: 0 };
}

/** Göz kırpma: verilen anlarda 0→1→0 (kapanma hızlı, açılma biraz yavaş). */
export function kirpma(t, zamanlar, sure = 0.15) {
  let v = 0;
  for (const z of zamanlar) { const u = (t - z) / sure; if (u > 0 && u < 1) v = Math.max(v, u < 0.38 ? u / 0.38 : 1 - (u - 0.38) / 0.62); }
  return v * v * (3 - 2 * v);
}

const _h = new THREE.Vector3();
/** Kamerayı konuma koyup hedefe çevirir. sallanti: elde çekim hissi için çok hafif titreme. */
export function kameraKoy(kam, pos, hedef, fov, { t = 0, sallanti = 0, yatma = 0 } = {}) {
  const s = sallanti;
  kam.position.set(pos[0] + gurultu(t * 0.55, 11) * s, pos[1] + gurultu(t * 0.62, 12) * s, pos[2] + gurultu(t * 0.5, 13) * s * 0.6);
  _h.set(hedef[0] + gurultu(t * 0.48, 14) * s * 0.8, hedef[1] + gurultu(t * 0.57, 15) * s * 0.8, hedef[2]);
  kam.up.set(Math.sin(yatma), Math.cos(yatma), 0);
  kam.lookAt(_h);
  kam.fov = fov;
  return kam.position.distanceTo(_h);
}

/** Dünya noktasını karakterin kök uzayına çevirir (kök yalnızca konum + Y dönüşü taşır). */
export function yerele(nokta, pos, yon) {
  const dx = nokta[0] - pos[0], dy = nokta[1] - pos[1], dz = nokta[2] - pos[2], c = Math.cos(yon), s = Math.sin(yon);
  return [dx * c - dz * s, dy, dx * s + dz * c];
}
/** Kök uzayındaki noktayı dünyaya çevirir. */
export function dunyaya(nokta, pos, yon) {
  const c = Math.cos(yon), s = Math.sin(yon);
  return [pos[0] + nokta[0] * c + nokta[2] * s, pos[1] + nokta[1], pos[2] - nokta[0] * s + nokta[2] * c];
}

export const kar = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));

const _Y = new THREE.Vector3(0, 1, 0), _mt = new THREE.Matrix4(), _qt = new THREE.Quaternion(), _qy = new THREE.Quaternion();
/**
 * Karakterin elinde telefon. Poz nesnesine (p.pos, p.yon dolu olmalı) tutan elin hedeflerini yazar ve telefonu
 * dünyaya yerleştirir. pk: telefonun merkezi, n: ekranın baktığı yön, u: üst kenarın yönü (hepsi kök uzayında).
 * Döner: { X, U, N } kök uzayındaki eksenler (X: ekranın sağı).
 */
export function telefonTut(p, tel, pk, n, u, { el = 'Sol', kivir = 0.14 } = {}) {
  const N = new THREE.Vector3(...n).normalize(), U = new THREE.Vector3(...u); U.addScaledVector(N, -U.dot(N)).normalize();
  const X = new THREE.Vector3().crossVectors(U, N);
  _qt.setFromRotationMatrix(_mt.makeBasis(X, U, N)); _qy.setFromAxisAngle(_Y, p.yon || 0);
  tel.kok.quaternion.copy(_qy).multiply(_qt);
  const w = dunyaya(pk, p.pos, p.yon || 0); tel.kok.position.set(w[0], w[1], w[2]);
  const isr = el === 'Sol' ? 1 : -1;
  p['el' + el] = [pk[0] - N.x * 0.02 - U.x * 0.078 + isr * 0.012, pk[1] - N.y * 0.02 - U.y * 0.078, pk[2] - N.z * 0.02 - U.z * 0.078];
  p['avuc' + el] = [N.x, N.y, N.z]; p['parmak' + el] = kivir; p['dirsek' + el] = [isr * 0.9, -0.5, -0.25];
  return { X, U, N };
}

/**
 * Öbür elin işaret parmağıyla ekrana dokunma. eks: telefonTut'un döndürdüğü eksenler; (sx, sy): ekran merkezine göre
 * metre cinsinden yer; kalk: parmağın ekrandan uzaklığı.
 */
export function ekranaDokun(p, pk, eks, sx, sy, kalk = 0.02, { el = 'Sag' } = {}) {
  const { X, U, N } = eks, isr = el === 'Sol' ? 1 : -1;
  const uc = [pk[0] + X.x * sx + U.x * sy + N.x * (0.008 + kalk), pk[1] + X.y * sx + U.y * sy + N.y * (0.008 + kalk), pk[2] + X.z * sx + U.z * sy + N.z * (0.008 + kalk)];
  const Yf = new THREE.Vector3().addScaledVector(N, -0.5).addScaledVector(X, isr * 0.8).addScaledVector(U, 0.2).normalize();
  p['el' + el] = [uc[0] - Yf.x * 0.108, uc[1] - Yf.y * 0.108, uc[2] - Yf.z * 0.108];
  p['avuc' + el] = [-N.x, -N.y, -N.z]; p['isaret' + el] = 1; p['parmak' + el] = 0.2; p['dirsek' + el] = [isr * 0.8, -0.55, -0.2];
  return uc;
}
