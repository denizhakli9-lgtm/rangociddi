// Ana döngü: çizer (WebGL), görüntü işleme hattı, grafik katmanı ve planlar burada birleşir.
// Sayfa iki amaçla açılır: önizleme (kurgu/onizle.mjs tek tek kare ister) ve render (kurgu/render.mjs kare
// aralığı ister; kareler I420 olarak HTTP üzerinden ffmpeg'e akar). Zaman dışarıdan verilir, saat kullanılmaz.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Boru } from './post.js';
import { Arayuz } from './arayuz.js';
import { planlariKur } from './planlar.js';

const q = new URLSearchParams(location.search);
const W = +(q.get('w') || 540), H = +(q.get('h') || 960);
const ORNEK = +(q.get('ornek') || 4), GOLGE = +(q.get('golge') || (W >= 1600 ? 4096 : 2048));
const FPS = 60;

const tuvalEl = document.createElement('canvas');
tuvalEl.width = W; tuvalEl.height = H; tuvalEl.style.width = W + 'px'; tuvalEl.style.height = H + 'px';
document.body.appendChild(tuvalEl);

const renderer = new THREE.WebGLRenderer({ canvas: tuvalEl, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // sRGB dönüşümünü son geçiş yapar
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;
renderer.info.autoReset = false;

async function yazitipleri() {
  const ornek = 'AYLIK ABONELİK ğüşıöç ĞÜŞİÖÇ ₺ № · ’ “” 0123456789';
  const liste = [];
  for (const w of [400, 500, 600, 700, 800, 900]) liste.push(document.fonts.load(`${w} 40px Figtree`, ornek));
  for (const w of [500, 600, 700]) liste.push(document.fonts.load(`${w} 40px "Rango Display"`, 'Rango.'));
  await Promise.all(liste);
  await document.fonts.ready;
}

const durum = { hazir: false, hata: null };
window.durum = durum;

async function basla() {
  await yazitipleri();
  const kurgu = await (await fetch('/kurgu/kurgu.json', { cache: 'no-store' })).json();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const boru = new Boru(renderer, W, H, { ornek: ORNEK });
  const ui = new Arayuz(W, H);
  const ctx = { renderer, env, W, H, K: kurgu, ui, GOLGE, FPS, yalniz: q.get('plan') };
  const planlar = await planlariKur(ctx);

  const BULANIK = q.get('bulanik') !== '0';
  /** Sahneyi t anına getirir (poz + kamera) ve o anın çizim tarifini döndürür. */
  function durumAl(p, t) {
    const s = p.ciz(t);
    if (window.kamOzel) { // hata ayıklama: önizlemede kamerayı elle yerleştir
      const k = s.gorunumler[0].kamera, o = window.kamOzel; k.position.set(...o.pos); k.up.set(0, 1, 0); k.lookAt(...o.hedef); k.fov = o.fov || 30;
      s.gorunumler[0].odak = [k.position.distanceTo(new THREE.Vector3(...o.hedef)), 0, 0, 0];
    }
    return s;
  }
  /** Grafik katmanını (arayüz + altyazı) çizer; boşsa null döner. Sahne t anındayken çağrılmalıdır. */
  function arayuzCiz(s, t) {
    ui.basla();
    if (s.ui) s.ui(ui, t);
    if (s.altyazi !== false) ui.altyazi(kurgu.altyazi, t);
    ui.bitir();
    return ui.bos ? null : ui.doku;
  }
  function tek(p, t, kare) {
    const s = durumAl(p, t);
    boru.ciz(s.gorunumler, { grenTohum: (kare * 17.13) % 997, ...s.ayar, ui: arayuzCiz(s, t) });
    return s;
  }

  /**
   * t anındaki kareyi çizer (son görüntü boru.rtSon'da kalır). Plan `hareket: n` isterse kare, deklanşör
   * süresine yayılmış n alt karenin ortalamasıdır (hızlı hareketlerde gerçek hareket bulanıklığı).
   * Grafik katmanı (arayüz, yazılar, altyazı) bulanıklaştırılmaz: karenin kendi anında bir kez çizilip ortalamanın
   * üstüne net basılır. Görünüm alanları da (alan) karenin kendi anındaki yerinde tutulur; alt karelerde yalnızca
   * sahnenin içi hareket eder, böylece grafik çerçeve ile görüntünün kenarı her karede tam örtüşür.
   */
  function ciz(t) {
    const p = planlar.find((x) => t >= x.t0 && t < x.t1) || planlar[planlar.length - 1];
    const kare = Math.round(t * FPS);
    const n = BULANIK && p.hareket ? p.hareket(t) : 1;
    if (n <= 1) { tek(p, t, kare); return p.ad; }
    const DEK = 0.55 / FPS; // deklanşör: kare süresinin %55'i
    const alt = (i) => t + ((i + 0.5) / n - 0.5) * DEK, tohum = (kare * 17.13) % 997;
    const s0 = durumAl(p, t);
    const grafik = arayuzCiz(s0, t), ustSol = s0.ayar?.ustSol ?? 0, ustRenk = s0.ayar?.ustRenk, alanlar = s0.gorunumler.map((g) => g.alan);
    for (let i = 0; i < n; i++) {
      const s = durumAl(p, alt(i));
      s.gorunumler.forEach((g, j) => { if (j < alanlar.length) g.alan = alanlar[j]; });
      boru.ciz(s.gorunumler, { grenTohum: tohum, ...s.ayar, ui: null, ustSol: 0 }); boru.biriktir(i);
    }
    boru.birikimiYaz({ ui: grafik, ustSol, ustRenk });
    return p.ad;
  }

  window.kare = (t) => { const ad = ciz(t); boru.goster(); return ad; };
  window.planListesi = () => planlar.map((p) => ({ ad: p.ad, t0: p.t0, t1: p.t1 }));
  /** Render süresi kestirimi için: t anındaki karenin kaç alt kareden oluştuğu. */
  window.altKare = (t) => { const p = planlar.find((x) => t >= x.t0 && t < x.t1) || planlar[planlar.length - 1]; return BULANIK && p.hareket ? Math.max(1, p.hareket(t)) : 1; };
  window.kurguAl = () => kurgu;

  /** Önizleme: verilen zamanları çizip tek bir film şeridi (JPEG data URL) döndürür. */
  window.serit = async (zamanlar, { sutun = 6, olcek = 1, kilavuz = false, kalite = 0.9 } = {}) => {
    const n = zamanlar.length, sut = Math.min(sutun, n), sat = Math.ceil(n / sut);
    const kw = Math.round(W * olcek), kh = Math.round(H * olcek);
    const c = document.createElement('canvas'); c.width = sut * kw; c.height = sat * kh;
    const g = c.getContext('2d');
    for (let i = 0; i < n; i++) {
      const ad = window.kare(zamanlar[i]);
      const x = (i % sut) * kw, y = Math.floor(i / sut) * kh;
      g.drawImage(tuvalEl, x, y, kw, kh);
      if (kilavuz) { // Instagram güvenli alanı: üst %14, alt %35, yanlar %6
        g.strokeStyle = 'rgba(0,255,255,0.55)'; g.lineWidth = 1; g.strokeRect(x + kw * 0.06, y + kh * 0.14, kw * 0.88, kh * 0.51);
      }
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x, y, 150 * Math.max(1, kw / 400), 18 * Math.max(1, kw / 400));
      g.fillStyle = '#fff'; g.font = `${12 * Math.max(1, kw / 400)}px monospace`; g.textBaseline = 'top';
      g.fillText(`${zamanlar[i].toFixed(2)}s ${ad}`, x + 4, y + 3);
      await new Promise((r) => setTimeout(r, 0));
    }
    return c.toDataURL('image/jpeg', kalite);
  };

  /**
   * Render: [k0, k1) karelerini I420 olarak (Y, U, V düzlemleri ardışık) tek tek HTTP POST ile yollar.
   * Sunucu her kareyi ffmpeg'e yazdıktan sonra yanıt verir; bir sonraki kare ondan sonra çizilir.
   */
  window.gonder = async (k0, k1, url) => {
    const tampon = new Uint8Array(W * H * 3 / 2);
    for (let k = k0; k < k1; k++) {
      ciz(k / FPS);
      const [Y, UV] = boru.oku();
      tampon.set(Y, 0); tampon.set(UV, W * H);
      const y = await fetch(`${url}?k=${k}`, { method: 'POST', body: tampon });
      if (!y.ok) throw new Error(`kare ${k} gönderilemedi: ${y.status}`);
    }
    return k1 - k0;
  };

  /** Doğrulama: t anındaki karenin parlaklık düzleminin özeti (durağan son kareyi sınamak için). */
  window.ozet = (t) => { ciz(t); const [Y] = boru.oku(); let h = 2166136261; for (let i = 0; i < Y.length; i++) { h ^= Y[i]; h = Math.imul(h, 16777619); } return h >>> 0; };

  durum.hazir = true;
}

basla().catch((e) => { durum.hata = String(e && e.stack || e); console.error(e); });
