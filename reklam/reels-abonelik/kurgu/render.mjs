// Final render. Kareleri başsız Chromium'da çizer (sahne/ana.js → window.gonder), I420 olarak alıp ffmpeg'e
// aktarır. Film sabit boyda parçalara bölünür; her parça ayrı bir ara dosyadır (cikti/ara/p_00012.h264),
// böylece yarıda kalan render kaldığı yerden sürer ve yalnızca değişen bölüm yeniden çizilebilir.
// Parçaları birden çok işçi (ayrı tarayıcı) paralel çizer. Ara dosyalar görsel olarak kayıpsızdır (x264 CRF 8);
// son kodlama ve ses kurgu/kurgula.mjs içindedir.
//
// Yazılımsal çizici tek çekirdek kullanır: işçi sayısı = çekirdek sayısı en hızlısıdır (4K'da işçi başına ~3 GB bellek).
// Kareler sayfadan bir bağlama (exposeBinding) ile gelir. HTTP POST kullanılmaz: tarayıcının ağ izleme katmanı
// her isteğin gövdesini saklar ve 4K'da kare başına ~12 MB birikerek belleği doldurur.
// Kapanış kartı oturduktan sonraki kareler birbirinin aynısıdır; yeniden çizilmez, son kare yinelenir.
//
//   node kurgu/render.mjs                         4K (2160 × 3840), 2 işçi
//   node kurgu/render.mjs --isci 4                dört çekirdekli makinede
//   node kurgu/render.mjs --w 1080 --isci 3       daha küçük deneme
//   node kurgu/render.mjs --k0 1700 --k1 2140     yalnızca bu kare aralığına değen parçaları yeniden çiz
//   --plan acilis   yalnızca adı verilen bölümleri kur (deneme; --k0/--k1 ile birlikte)
//   --eskiyi-koru   kaynak imzası değişmiş olsa da var olan parçalara dokunma
//   --hepsini-ciz   durağan son kareleri de tek tek çiz
//   --temiz         ara klasörünü boşalt
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { sunucuAc, tarayiciAc, sahneAc, KOK } from './sunucu.mjs';

const arg = (ad, yedek) => { const es = process.argv.find((a) => a.startsWith(`--${ad}=`)); if (es) return es.slice(ad.length + 3);
  const i = process.argv.indexOf('--' + ad); return i < 0 ? yedek : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };

const W = +arg('w', 2160), H = Math.round(W * 16 / 9);
if (W % 8 || H % 2) { console.error('Genişlik 8’in katı olmalı (I420 paketleme): 2160, 1080, 720…'); process.exit(2); }
const ISCI = +arg('isci', 2), PARCA = +arg('parca', 100), TAZELE = +arg('tazele', 6);
const ORNEK = +arg('ornek', 4), GOLGE = +arg('golge', W >= 1600 ? 4096 : 2048), CRF = +arg('crf', 8);
const kurgu = JSON.parse(fs.readFileSync(path.join(KOK, 'kurgu/kurgu.json'), 'utf8'));
const FPS = kurgu.fps, TOPLAM = Math.round(kurgu.sure * FPS), KARE_BOYU = W * H * 3 / 2;
const ARA = path.resolve(arg('ara', path.join(KOK, 'cikti', W === 2160 ? 'ara' : `ara-${W}`)));
const K0 = +arg('k0', 0), K1 = +arg('k1', TOPLAM), ZORLA = arg('k0') != null || arg('k1') != null;
// Kapanış kartı an.kartSabit'te oturur; ondan birkaç kare sonrasından filmin sonuna dek görüntü değişmez.
const SABIT = arg('hepsini-ciz') || kurgu.an?.kartSabit == null ? TOPLAM : Math.min(TOPLAM, Math.round(kurgu.an.kartSabit * FPS) + 3);
/** Parçanın gerçekten çizilecek kareleri [k0, son); kalanı son çizilen karenin yinelenmesidir. */
const cizimSonu = (p) => Math.min(p.k1, Math.max(p.k0, SABIT) + 1);

// Kaynak imzası: sahne kodu ya da kurgu değişirse eski parçalar geçersiz sayılır.
const imza = (() => {
  const h = crypto.createHash('sha1');
  for (const d of fs.readdirSync(path.join(KOK, 'sahne')).sort()) if (/\.(js|html)$/.test(d)) h.update(d).update(fs.readFileSync(path.join(KOK, 'sahne', d)));
  h.update(fs.readFileSync(path.join(KOK, 'kurgu/kurgu.json'))).update(`${W}x${H}/${ORNEK}/${GOLGE}`);
  return h.digest('hex').slice(0, 12);
})();

if (arg('temiz')) fs.rmSync(ARA, { recursive: true, force: true });
fs.mkdirSync(ARA, { recursive: true });
const ad = (i) => path.join(ARA, `p_${String(i).padStart(5, '0')}`);
const tumu = []; for (let i = 0; i * PARCA < TOPLAM; i++) tumu.push({ i, k0: i * PARCA, k1: Math.min((i + 1) * PARCA, TOPLAM) });
const gecerli = (p) => { try { const m = JSON.parse(fs.readFileSync(ad(p.i) + '.json', 'utf8'));
  return fs.existsSync(ad(p.i) + '.h264') && m.k0 === p.k0 && m.k1 === p.k1 && m.w === W && (arg('eskiyi-koru') || m.imza === imza); } catch { return false; } };
const kuyruk = tumu.filter((p) => (ZORLA ? p.k1 > K0 && p.k0 < K1 : !gecerli(p)));
const hedefKare = kuyruk.reduce((s, p) => s + p.k1 - p.k0, 0), isler = [...kuyruk];
console.log(`Render ${W}×${H} @ ${FPS} · ${TOPLAM} kare · imza ${imza} · çizilecek ${kuyruk.length}/${tumu.length} parça (${hedefKare} kare) · ${ISCI} işçi → ${ARA}`);
if (!kuyruk.length) { console.log('Bütün parçalar hazır.'); process.exit(0); }

const hedef = {};      // işçi no → { yaz, kare, son }
let biten = 0, bitenIs = 0; const basla = Date.now();
// İş birimi alt karedir (hareket bulanıklığı olan kareler birkaç kez çizilir); sayılar ilk sayfadan öğrenilir.
let altSay = null, hedefIs = 0;
const { sunucu, port } = await sunucuAc();

/** Sayfadan gelen kare (base64 I420) → o işçinin ffmpeg'i. Yazma bitmeden dönmez; sayfa sıradaki kareyi ondan sonra çizer. */
async function kareAl(no, k, b64) {
  const h = hedef[no];
  if (!h) throw new Error('hedef yok');
  const kare = Buffer.from(b64, 'base64');
  if (kare.length !== KARE_BOYU) throw new Error(`kare ${k}: boyut ${kare.length}`);
  await h.yaz(kare);
  const is = altSay ? altSay[k] : 1;
  h.kare++; h.is += is; h.son = kare; biten++; bitenIs += is;
  return 'ok';
}
/** Sayfada: window.gonder'in kullandığı fetch, kare adresleri için bağlamaya yönlendirilir (ağ katmanına hiç girmez). */
const SAYFA_KANCASI = () => {
  const asil = window.fetch.bind(window);
  const b64 = (u8) => (typeof u8.toBase64 === 'function' ? Promise.resolve(u8.toBase64()) : new Promise((coz, red) => {
    const o = new FileReader(); o.onload = () => coz(o.result.slice(o.result.indexOf(',') + 1)); o.onerror = () => red(o.error); o.readAsDataURL(new Blob([u8])); }));
  window.fetch = async (url, secenek) => {
    const m = typeof url === 'string' && /^\/kare\/\d+\?k=(\d+)/.exec(url);
    if (!m) return asil(url, secenek);
    const sonuc = await window.__kareYaz(+m[1], await b64(secenek.body));
    return { ok: sonuc === 'ok', status: sonuc === 'ok' ? 200 : 500 };
  };
};

const sure = (s) => `${Math.floor(s / 60)} dk ${String(Math.round(s % 60)).padStart(2, '0')} sn`;
const rapor = setInterval(() => {
  const gecen = (Date.now() - basla) / 1000, hiz = bitenIs / Math.max(gecen, 1);
  console.log(`  ${biten}/${hedefKare} kare · ${bitenIs}/${hedefIs || '?'} alt kare · ${hiz.toFixed(2)} alt kare/sn · geçen ${sure(gecen)} · kalan ~${hiz > 0 && hedefIs ? sure((hedefIs - bitenIs) / hiz) : '?'}`);
}, +arg('rapor', 60) * 1000);

function ffmpegAc(dosya) {
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(CRF), '-g', String(FPS), '-bf', '0', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-threads', '2', '-f', 'h264', dosya], { stdio: ['pipe', 'inherit', 'inherit'] });
  ff.stdin.on('error', () => {});
  let cikis = null;
  const bitti = new Promise((coz) => ff.on('exit', (kod) => { cikis = kod ?? -1; coz(cikis); }));
  /** Bir kare yazar; ffmpeg'in tamponu doluysa boşalmasını bekler (bellekte kare birikmez). */
  const yaz = (kare) => new Promise((coz, red) => {
    if (cikis !== null) return red(new Error(`ffmpeg kapandı (${cikis})`));
    if (ff.stdin.write(kare)) return coz();
    const tamam = () => { ff.off('exit', oldu); coz(); };
    const oldu = (kod) => { ff.stdin.off('drain', tamam); red(new Error(`ffmpeg kapandı (${kod})`)); };
    ff.stdin.once('drain', tamam); ff.once('exit', oldu);
  });
  return { ff, bitti, yaz };
}

async function parcaCiz(no, sayfa, p) {
  const gecici = ad(p.i) + '.yeni.h264', t0 = Date.now();
  const { ff, bitti, yaz } = ffmpegAc(gecici);
  const h = hedef[no] = { yaz, kare: 0, is: 0, son: null };
  try {
    const son = cizimSonu(p);
    await sayfa.evaluate(([a, b, u]) => window.gonder(a, b, u), [p.k0, son, `/kare/${no}`]);
    for (let k = son; k < p.k1; k++) { await yaz(h.son); h.kare++; biten++; }   // durağan son: aynı kare yinelenir
    ff.stdin.end();
    const kod = await bitti;
    if (kod !== 0 || h.kare !== p.k1 - p.k0) throw new Error(`ffmpeg ${kod}, ${h.kare}/${p.k1 - p.k0} kare`);
  } catch (e) {
    hedef[no] = null; biten -= h.kare; bitenIs -= h.is;
    ff.kill('SIGKILL'); await bitti; fs.rmSync(gecici, { force: true });
    throw e;
  }
  hedef[no] = null;
  fs.renameSync(gecici, ad(p.i) + '.h264');
  fs.writeFileSync(ad(p.i) + '.json', JSON.stringify({ k0: p.k0, k1: p.k1, w: W, h: H, imza, fps: FPS }));
  const gecen = (Date.now() - t0) / 1000;
  console.log(`[işçi ${no}] parça ${p.i} (${p.k0}–${p.k1}) bitti · ${sure(gecen)}${h.is ? ` · ${(gecen / h.is).toFixed(1)} sn/alt kare` : ''}`);
}

async function isci(no) {
  let tarayici = null, sayfa = null, sayac = 0;
  const ac = async () => {
    if (tarayici) await tarayici.close().catch(() => {});
    tarayici = await tarayiciAc(); sayfa = await sahneAc(tarayici, port, { w: W, h: H, ornek: ORNEK, golge: GOLGE, plan: arg('plan') }); sayac = 0;
    await sayfa.exposeBinding('__kareYaz', (_kaynak, k, b64) => kareAl(no, k, b64));
    await sayfa.evaluate(SAYFA_KANCASI);
    if (!altSay) {
      const say = await sayfa.evaluate(([n, fps]) => Array.from({ length: n }, (_, k) => window.altKare(k / fps)), [TOPLAM, FPS]);
      if (!altSay) { altSay = say; for (const q of [...isler]) for (let k = q.k0; k < cizimSonu(q); k++) hedefIs += say[k]; }
    }
  };
  while (kuyruk.length) {
    const p = kuyruk.shift();
    for (let deneme = 1; ; deneme++) {
      try {
        if (!sayfa || sayac >= TAZELE) await ac();
        await parcaCiz(no, sayfa, p);
        sayac++; break;
      } catch (e) {
        console.log(`[işçi ${no}] parça ${p.i} (${p.k0}–${p.k1}) ${deneme}. denemede başarısız: ${String(e.message || e).slice(0, 300)}`);
        sayfa = null;
        if (deneme >= 3) throw e;
      }
    }
  }
  if (tarayici) await tarayici.close().catch(() => {});
}

let hata = null;
try { await Promise.all(Array.from({ length: Math.min(ISCI, kuyruk.length) }, (_, i) => isci(i))); } catch (e) { hata = e; }
clearInterval(rapor); sunucu.close();
const eksik = tumu.filter((p) => !fs.existsSync(ad(p.i) + '.json'));
console.log(hata ? `Render yarıda kaldı: ${hata.message}` : `Render bitti: ${biten} kare, ${sure((Date.now() - basla) / 1000)}.`, eksik.length ? `Eksik parça: ${eksik.length}` : 'Bütün parçalar hazır.');
process.exit(hata ? 1 : 0);
