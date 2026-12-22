// Prosedürel dokular: ahşap zemin, kâğıt, köpük mat, sıva, kumaş, havlu. Hiçbir görsel dosyası
// kullanılmaz; hepsi tuvalde üretilir ve tohumlu olduğu için her çalıştırmada aynıdır.
import * as THREE from 'three';
import { rasgele, lerp, clamp } from './arac.js';

export function tuval(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

/** Döşenebilir (tileable) değer gürültüsü, fbm. hx/hy: ilk oktavdaki hücre sayısı. 0..1 döner. */
export function alan(w, h, { hx = 8, hy = 8, oktav = 4, tohum = 1, kalici = 0.5 } = {}) {
  const out = new Float32Array(w * h);
  let genlik = 1, toplam = 0, cx = hx, cy = hy;
  for (let o = 0; o < oktav; o++) {
    const r = rasgele(tohum * 977 + o * 131);
    const g = new Float32Array(cx * cy);
    for (let i = 0; i < g.length; i++) g[i] = r();
    for (let y = 0; y < h; y++) {
      const fy = (y / h) * cy, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const ya = (y0 % cy) * cx, yb = ((y0 + 1) % cy) * cx;
      for (let x = 0; x < w; x++) {
        const fx = (x / w) * cx, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const xa = x0 % cx, xb = (x0 + 1) % cx;
        const v = lerp(lerp(g[ya + xa], g[ya + xb], sx), lerp(g[yb + xa], g[yb + xb], sx), sy);
        out[y * w + x] += v * genlik;
      }
    }
    toplam += genlik; genlik *= kalici; cx *= 2; cy *= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= toplam;
  return out;
}

/** Yükseklik alanından teğet uzayı normal haritası (kenarlarda sarar). */
export function normalTuval(hgt, w, h, guc = 2) {
  const c = tuval(w, h), ctx = c.getContext('2d'), id = ctx.createImageData(w, h), d = id.data;
  for (let y = 0; y < h; y++) {
    const yu = ((y - 1 + h) % h) * w, yd = ((y + 1) % h) * w, yy = y * w;
    for (let x = 0; x < w; x++) {
      const l = hgt[yy + ((x - 1 + w) % w)], r = hgt[yy + ((x + 1) % w)];
      const nx = (l - r) * guc, ny = (hgt[yd + x] - hgt[yu + x]) * guc;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const i = (yy + x) * 4;
      d[i] = (nx * inv * 0.5 + 0.5) * 255; d[i + 1] = (ny * inv * 0.5 + 0.5) * 255; d[i + 2] = (inv * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

function griTuval(alanF, w, h, a = 0, b = 1) {
  const c = tuval(w, h), ctx = c.getContext('2d'), id = ctx.createImageData(w, h), d = id.data;
  for (let i = 0; i < w * h; i++) { const v = clamp(lerp(a, b, alanF[i])) * 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  ctx.putImageData(id, 0, 0);
  return c;
}

export function doku(canvas, { srgb = false, tekrar = null, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (tekrar) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(tekrar[0], tekrar[1]); }
  t.anisotropy = aniso;
  return t;
}

const onbellek = new Map();
const bir = (ad, yap) => { if (!onbellek.has(ad)) onbellek.set(ad, yap()); return onbellek.get(ad); };

function hsl(h, s, l) { return `hsl(${h.toFixed(1)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%)`; }

/** Açık meşe parke. Bir döşeme 2 m × 2 m; tahtalar U boyunca uzanır. */
export function ahsap() {
  return bir('ahsap', () => {
    const N = 2048, r = rasgele(42);
    const c = tuval(N, N), g = c.getContext('2d');
    const hgt = new Float32Array(N * N).fill(0.5);
    const damar = alan(N, N, { hx: 5, hy: 140, oktav: 4, tohum: 7 });
    const dalga = alan(N, N, { hx: 3, hy: 10, oktav: 3, tohum: 9 });
    const SIRA = 14, ph = N / SIRA;
    const id = g.createImageData(N, N), d = id.data;
    const tahta = [];
    for (let s = 0; s < SIRA; s++) {
      let x = -r() * 700;
      while (x < N) { const L = 620 + r() * 620; tahta.push({ s, x0: x, x1: x + L, h: 31 + (r() - 0.5) * 7, sa: 0.40 + (r() - 0.5) * 0.10, l: 0.665 + (r() - 0.5) * 0.085, kay: r() * N }); x += L; }
    }
    for (const t of tahta) {
      const y0 = Math.round(t.s * ph), y1 = Math.round((t.s + 1) * ph);
      for (let y = y0; y < y1; y++) for (let xx = Math.max(0, Math.floor(t.x0)); xx < Math.min(N, Math.floor(t.x1)); xx++) {
        const sx = (xx + Math.floor(t.kay)) % N;
        const dm = damar[((y + Math.floor(dalga[y * N + sx] * 60)) % N) * N + sx];
        const kenar = Math.min(y - y0, y1 - 1 - y, xx - t.x0, t.x1 - 1 - xx);
        const oluk = kenar < 2.2 ? 1 : 0;
        const L = t.l + (dm - 0.5) * 0.17 - oluk * 0.2;
        const S = t.sa + (dm - 0.5) * 0.08;
        // hsl → rgb
        const a = S * Math.min(L, 1 - L), h = t.h / 30;
        const f = (n) => { const k = (n + h) % 12; return L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
        const i = (y * N + xx) * 4;
        d[i] = f(0) * 255; d[i + 1] = f(8) * 255; d[i + 2] = f(4) * 255; d[i + 3] = 255;
        hgt[y * N + xx] = 0.5 + (dm - 0.5) * 0.10 - oluk * 0.55;
      }
    }
    g.putImageData(id, 0, 0);
    const puruz = new Float32Array(N * N);
    for (let i = 0; i < puruz.length; i++) puruz[i] = clamp(0.40 + (damar[i] - 0.5) * 0.22 + (hgt[i] < 0.2 ? 0.35 : 0));
    return {
      map: doku(c, { srgb: true, tekrar: [1, 1], aniso: 8 }),
      normalMap: doku(normalTuval(hgt, N, N, 3.2), { tekrar: [1, 1], aniso: 8 }),
      roughnessMap: doku(griTuval(puruz, N, N), { tekrar: [1, 1], aniso: 4 }),
    };
  });
}

/** Kâğıt lifleri: ince, yönsüz pürüz + seyrek lif çizgileri. */
export function kagit() {
  return bir('kagit', () => {
    const N = 1024, r = rasgele(5);
    const ince = alan(N, N, { hx: 180, hy: 180, oktav: 2, tohum: 3 });
    const kaba = alan(N, N, { hx: 14, hy: 14, oktav: 3, tohum: 4 });
    const hgt = new Float32Array(N * N);
    for (let i = 0; i < hgt.length; i++) hgt[i] = ince[i] * 0.55 + kaba[i] * 0.45;
    // lifler
    for (let k = 0; k < 900; k++) {
      let x = r() * N, y = r() * N; const a = r() * Math.PI * 2, L = 12 + r() * 40, e = (r() - 0.5) * 0.04;
      for (let s = 0; s < L; s++) { const xi = ((Math.round(x) % N) + N) % N, yi = ((Math.round(y) % N) + N) % N; hgt[yi * N + xi] += 0.22; x += Math.cos(a + e * s); y += Math.sin(a + e * s); }
    }
    return { normalMap: doku(normalTuval(hgt, N, N, 0.9), { tekrar: [2, 2] }), puruz: doku(griTuval(kaba, N, N, 0.78, 0.96), { tekrar: [2, 2] }) };
  });
}

/** Köpük mat yüzeyi: sık elmas kabartma + ince gözenek. */
export function kopuk() {
  return bir('kopuk', () => {
    const N = 512;
    const goz = alan(N, N, { hx: 120, hy: 120, oktav: 2, tohum: 11 });
    const hgt = new Float32Array(N * N);
    const K = 16; // döşeme başına kabartma sayısı
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x / N) * K, v = (y / N) * K;
      const a = Math.abs(((u + v) % 1) - 0.5), b = Math.abs((((u - v) % 1) + 1) % 1 - 0.5);
      const elmas = Math.min(a, b) * 2; // 0 çizgide, 1 ortada
      hgt[y * N + x] = Math.pow(elmas, 0.6) * 0.75 + goz[y * N + x] * 0.25;
    }
    return { normalMap: doku(normalTuval(hgt, N, N, 1.6), { tekrar: [1, 1], aniso: 8 }), puruz: doku(griTuval(goz, N, N, 0.72, 0.92), { tekrar: [1, 1] }) };
  });
}

export function siva() {
  return bir('siva', () => {
    const N = 1024;
    const a = alan(N, N, { hx: 10, hy: 10, oktav: 4, tohum: 21 }), b = alan(N, N, { hx: 160, hy: 160, oktav: 2, tohum: 22 });
    const hgt = new Float32Array(N * N);
    for (let i = 0; i < hgt.length; i++) hgt[i] = a[i] * 0.6 + b[i] * 0.4;
    return { normalMap: doku(normalTuval(hgt, N, N, 0.9), { tekrar: [3, 2] }) };
  });
}

export function kumas() {
  return bir('kumas', () => {
    const N = 256, g = alan(N, N, { hx: 60, hy: 60, oktav: 2, tohum: 31 });
    const hgt = new Float32Array(N * N), K = 40;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = (x / N) * K * Math.PI * 2, v = (y / N) * K * Math.PI * 2;
      hgt[y * N + x] = 0.5 + 0.25 * Math.sin(u) * Math.cos(v * 0.5) + 0.25 * Math.sin(v) + (g[y * N + x] - 0.5) * 0.4;
    }
    return { normalMap: doku(normalTuval(hgt, N, N, 0.7), { tekrar: [4, 4] }) };
  });
}

export function havlu() {
  return bir('havlu', () => {
    const N = 256, g = alan(N, N, { hx: 90, hy: 90, oktav: 2, tohum: 41 });
    return { normalMap: doku(normalTuval(g, N, N, 3.5), { tekrar: [6, 2] }) };
  });
}

/** Yumuşak yuvarlak gölge lekesi (karakterlerin ve eşyaların ayak dibinde temas gölgesi). */
export function golgeLekesi() {
  return bir('leke', () => {
    const N = 256, c = tuval(N, N), g = c.getContext('2d');
    const gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, N, N);
    return doku(c, { srgb: true });
  });
}

/** Yumuşak ışık huzmesi için kenarları eriyen şerit (toplamalı karışım). */
export function huzmeDokusu() {
  return bir('huzme', () => {
    const W = 256, H = 512, c = tuval(W, H), g = c.getContext('2d');
    const n = alan(W, H, { hx: 6, hy: 3, oktav: 3, tohum: 77 });
    const id = g.createImageData(W, H), d = id.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = x / (W - 1), v = y / (H - 1);
      const yan = Math.sin(Math.PI * u) ** 1.4;
      const boy = Math.pow(1 - v, 1.3) * Math.min(1, v * 12);
      const a = yan * boy * (0.55 + 0.45 * n[y * W + x]);
      const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = a * 255;
    }
    g.putImageData(id, 0, 0);
    return doku(c, { srgb: true });
  });
}

export { hsl };
