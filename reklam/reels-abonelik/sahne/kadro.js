// Oyuncu kadrosu: mahallenin insanları. Karakterler ilk istendiğinde kurulur ve ctx üzerinde saklanır;
// bir karakter aynı anda tek sahnede durabildiği için planlar çizimden önce `sahneyeAl` ile sahnesine taşır.
import * as THREE from 'three';
import { Insan } from './karakter.js';
import { tuval, doku } from './doku.js';
import { Cizim } from './arayuz.js';

/** Rango işareti (siyah zemin, altın R): şapka ve tişört baskısı için doku. */
export function markaDokusu(boyut = 256) {
  const c = tuval(boyut, boyut), z = new Cizim(c.getContext('2d'));
  z.marka(boyut * 0.06, boyut * 0.06, boyut * 0.88);
  return doku(c, { srgb: true, aniso: 8 });
}

const TANIM = {
  // açılıştaki stüdyoyu Rango'da bulan komşu; kapanışta gerçek öğrenci olarak gelir
  deniz: () => ({ kadin: true, ust: '#B9A3E8', alt: '#2E3442', sac: 'bob', sacRenk: '#3A2618', kol: 'kisa', goz: '#4A2E1C', ayakkabi: '#FAFAFA', ten: '#E7B08C' }),
  gitarci: () => ({ kadin: false, boy: 1.36, ust: '#C8553D', alt: '#39465A', sac: 'kivircik', sacRenk: '#2A211C', sakal: true, kol: 'uzun', ten: '#D9A37C', ayakkabi: '#F1E9DA', goz: '#3A2A1E', tohum: 5 }),
  ogrenci: () => ({ kadin: false, boy: 1.06, ust: '#F2C14E', alt: '#4A6FA5', sac: 'kisa', sacRenk: '#5A3A22', kol: 'kisa', bacak: 'sort', ten: '#EDBE9A', ayakkabi: '#E5484D', goz: '#3E2A1A' }),
  tirnakci: () => ({ kadin: true, ust: '#F7F2EC', alt: '#3B3B45', sac: 'topuz', sacRenk: '#7A4A2A', onluk: '#F3B7C6', kol: 'kisa', toka: '#D4AF37', ten: '#EBB892' }),
  musteri: () => ({ kadin: true, ust: '#6FA8DC', alt: '#F1E3C8', sac: 'uzun', sacRenk: '#1F1A18', kol: 'uzun', ten: '#D8A07A', goz: '#33241A' }),
  kameraman: () => { const m = markaDokusu(); return { kadin: false, boy: 1.34, ust: '#151515', alt: '#2B2F36', sac: 'yok', sacRenk: '#2B2422', sapka: '#151515', sapkaLogo: m, logo: m, gozluk: true, kol: 'kisa', ten: '#E3AE8A', ayakkabi: '#D4AF37' }; },
  // Rango'da işletmeyi yeni keşfeden müşteri (bölünmüş ekranın sağı)
  yeni: () => ({ kadin: false, boy: 1.3, ust: '#7FB7A4', alt: '#3A3F4B', sac: 'kisa', sacRenk: '#2B2422', kol: 'uzun', ten: '#C98F6B', goz: '#2E2018' }),
};

const KURULAN = new Set(); // kurulmuş kadro karakterleri (sahneler arasında taşınırlar)

export function kadro(ctx) {
  if (ctx._kadro) return ctx._kadro;
  const K = {};
  for (const ad of Object.keys(TANIM)) Object.defineProperty(K, ad, { enumerable: true, configurable: true, get() { const k = new Insan(TANIM[ad]()); k.ad = ad; KURULAN.add(k); Object.defineProperty(K, ad, { value: k, enumerable: true }); return k; } });
  return (ctx._kadro = K);
}

/**
 * Verilen sahnede duran bütün kadro karakterlerini gizler. Ortak sahneler (stüdyo, sokak) her çizimin başında
 * bunu çağırır; böylece başka bir bölümün o sahnede bıraktığı karakter kareye sızmaz ve her kare yalnızca
 * zamanın işlevi olur (render parçaları hangi sırayla çizilirse çizilsin aynı sonuç).
 */
export function kadroGizle(sahne) {
  for (const k of KURULAN) if (k.kok.parent === sahne) k.kok.visible = false;
}

/** Nesneleri (Insan, eşya ya da Object3D) verilen sahneye taşır ve görünür yapar. */
export function sahneyeAl(sahne, ...nesneler) {
  for (const n of nesneler) { const o = n.kok || n; if (o.parent !== sahne) sahne.add(o); o.visible = true; }
}
