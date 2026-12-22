// Son kurgu: render parçalarını (cikti/ara/p_*.h264) sırayla birleştirir, miksi (ses/cikti/miks.wav) ekler,
// teslim dosyalarını kodlar ve doğrular.
//
//   cikti/rango-reels-4k.mp4     2160 × 3840 · 60 kare/sn · H.264 High@5.2 · yuv420p (BT.709) · AAC 48 kHz
//   cikti/rango-reels-1080.mp4   1080 × 1920 türevi (aynı kurgu; hızlı paylaşım ve önizleme için)
//   cikti/ilk-kare.png, cikti/son-kare.png
//
//   node kurgu/kurgula.mjs                 4K ara dosyalardan iki teslim dosyası
//   node kurgu/kurgula.mjs --w 720         deneme renderinden (cikti/ara-720) tek küçük dosya
//   --ses dosya.wav   --sessiz   --crf 16   --yalniz-dogrula
//   --kismi           render sürerken deneme: baştan itibaren hazır olan parçalarla kısa bir dosya (cikti/kismi-*.mp4)
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { KOK } from './sunucu.mjs';

const arg = (ad, yedek) => { const es = process.argv.find((a) => a.startsWith(`--${ad}=`)); if (es) return es.slice(ad.length + 3);
  const i = process.argv.indexOf('--' + ad); return i < 0 ? yedek : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };

const W = +arg('w', 2160), H = Math.round(W * 16 / 9), TAM = W === 2160;
const kurgu = JSON.parse(fs.readFileSync(path.join(KOK, 'kurgu/kurgu.json'), 'utf8'));
const FPS = kurgu.fps, KISMI = !!arg('kismi');
let SURE = kurgu.sure, TOPLAM = Math.round(SURE * FPS);
const ARA = path.resolve(arg('ara', path.join(KOK, 'cikti', TAM ? 'ara' : `ara-${W}`)));
const CIKTI = path.resolve(arg('cikti', path.join(KOK, 'cikti')));
const SES = arg('sessiz') ? null : path.resolve(arg('ses', path.join(KOK, 'ses/cikti/miks.wav')));
const on = KISMI ? 'kismi' : 'rango-reels';
const ana = path.join(CIKTI, TAM ? `${on}-4k.mp4` : `${on}-${W}.mp4`);
const kucuk = TAM ? path.join(CIKTI, `${on}-1080.mp4`) : null;

// —— parçalar ——
let parcalar = fs.existsSync(ARA) ? fs.readdirSync(ARA).filter((d) => /^p_\d+\.json$/.test(d)).sort().map((d) => ({ ...JSON.parse(fs.readFileSync(path.join(ARA, d), 'utf8')), dosya: path.join(ARA, d.replace('.json', '.h264')) })) : [];
function parcalariDenetle() {
  if (KISMI) { let k = 0; const hazir = []; for (const p of parcalar) { if (p.k0 !== k || !fs.existsSync(p.dosya)) break; hazir.push(p); k = p.k1; }
    if (!hazir.length) throw new Error('Henüz hazır parça yok.'); parcalar = hazir; TOPLAM = k; SURE = k / FPS; }
  let k = 0; const imzalar = new Set();
  for (const p of parcalar) { if (p.k0 !== k) throw new Error(`Parçalar kesintili: ${k}. kare eksik (${path.basename(p.dosya)} ${p.k0}'dan başlıyor).`);
    if (!fs.existsSync(p.dosya)) throw new Error(`Parça dosyası yok: ${p.dosya}`); if (p.w !== W) throw new Error(`Parça genişliği ${p.w}, beklenen ${W}`); k = p.k1; imzalar.add(p.imza); }
  if (k !== TOPLAM) throw new Error(`Render eksik: ${k}/${TOPLAM} kare hazır. Önce: node kurgu/render.mjs${TAM ? '' : ' --w ' + W}`);
  if (imzalar.size > 1) console.log(`UYARI: parçalar ${imzalar.size} farklı kaynak imzasıyla çizilmiş (${[...imzalar].join(', ')}); bilerek yapılmadıysa render'ı yenileyin.`);
}

const calistir = (komut, argv, o = {}) => new Promise((coz, red) => { const p = spawn(komut, argv, { stdio: ['ignore', 'inherit', 'inherit'], ...o }); p.on('exit', (kod) => (kod === 0 ? coz() : red(new Error(`${komut} ${kod} ile çıktı`)))); });
const RENK = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'];
const SESK = ['-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2'];

async function kodla() {
  parcalariDenetle();
  fs.mkdirSync(CIKTI, { recursive: true });
  const sesVar = SES && fs.existsSync(SES);
  if (SES && !sesVar) console.log(`UYARI: ses dosyası yok (${SES}); görüntü sessiz kodlanıyor.`);
  const crf = String(arg('crf', TAM ? 16 : 17));
  const v = (seviye, on, ek = []) => ['-c:v', 'libx264', '-preset', on, '-crf', crf, '-profile:v', 'high', '-level:v', seviye, '-pix_fmt', 'yuv420p', '-g', String(FPS * 2), '-bf', '2', ...RENK, ...ek,
    '-r', String(FPS), '-frames:v', String(TOPLAM), '-movflags', '+faststart'];
  const giris = ['-hide_banner', '-loglevel', 'warning', '-stats', '-y', '-r', String(FPS), '-f', 'h264', '-i', 'pipe:0', ...(sesVar ? ['-i', SES] : [])];
  const sesEsle = sesVar ? ['-map', '1:a', ...SESK, '-t', String(SURE)] : [];
  let argv;
  if (TAM) argv = [...giris, '-filter_complex', '[0:v]split=2[a][b];[b]scale=1080:1920:flags=lanczos[c]',
    '-map', '[a]', ...sesEsle, ...v('5.2', String(arg('on', 'medium'))), ana,
    '-map', '[c]', ...sesEsle, ...v('4.2', 'slow'), kucuk];
  else argv = [...giris, '-map', '0:v', ...sesEsle, ...v('4.2', 'medium'), ana];
  console.log(`Kodlama: ${parcalar.length} parça → ${path.basename(ana)}${kucuk ? ' + ' + path.basename(kucuk) : ''}${sesVar ? ' (sesli)' : ' (sessiz)'}`);
  const ff = spawn('ffmpeg', argv, { stdio: ['pipe', 'inherit', 'inherit'] });
  const bitti = new Promise((coz, red) => ff.on('exit', (kod) => (kod === 0 ? coz() : red(new Error('ffmpeg ' + kod)))));
  ff.stdin.on('error', () => {});
  for (const p of parcalar) await new Promise((coz, red) => { const a = fs.createReadStream(p.dosya); a.on('error', red); a.on('end', coz); a.pipe(ff.stdin, { end: false }); });
  ff.stdin.end();
  await bitti;
}

// —— doğrulama ——
const sor = (argv) => spawnSync('ffprobe', ['-v', 'error', ...argv], { encoding: 'utf8' }).stdout.trim();
function dogrula(dosya, w, h) {
  const sonuc = [], hata = [];
  const j = JSON.parse(sor(['-count_packets', '-show_entries', 'stream=codec_type,codec_name,profile,level,width,height,pix_fmt,r_frame_rate,nb_read_packets,duration,sample_rate,channels,color_space,color_range:format=duration,size', '-of', 'json', dosya]));
  const g = j.streams.find((s) => s.codec_type === 'video'), s = j.streams.find((x) => x.codec_type === 'audio');
  const denet = (ad, kosul, deger) => { sonuc.push(`${kosul ? '✓' : '✗'} ${ad}: ${deger}`); if (!kosul) hata.push(ad); };
  denet('çözünürlük', g.width === w && g.height === h, `${g.width} × ${g.height}`);
  denet('kare hızı', g.r_frame_rate === `${FPS}/1`, g.r_frame_rate);
  denet('kare sayısı', +g.nb_read_packets === TOPLAM, g.nb_read_packets);
  denet('süre', Math.abs(+j.format.duration - SURE) < 0.03, (+j.format.duration).toFixed(3) + ' sn');
  denet('görüntü kodeki', g.codec_name === 'h264' && g.pix_fmt === 'yuv420p', `${g.codec_name} ${g.profile}@${(g.level / 10).toFixed(1)} ${g.pix_fmt} ${g.color_space}/${g.color_range}`);
  if (s) { denet('ses', s.codec_name === 'aac' && +s.sample_rate === 48000, `${s.codec_name} ${s.sample_rate} Hz ${s.channels} kanal ${(+s.duration).toFixed(3)} sn`);
    const e = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', dosya, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const ozet = e.slice(e.lastIndexOf('Summary:')), I = +(/I:\s+(-?[\d.]+) LUFS/.exec(ozet) || [])[1], TP = +(/Peak:\s+(-?[\d.]+) dBFS/.exec(ozet) || [])[1];
    denet('ses yüksekliği', KISMI || (I > -15.5 && I < -12.5 && TP <= -0.9), `${I} LUFS, gerçek tepe ${TP} dBTP`);
  } else sonuc.push('– ses: yok');
  // son kare en az iki saniye durağan mı? (kart oturduktan sonraki bölümde donma algılanmalı)
  const t0 = kurgu.an.kartSabit + 0.05, d = SURE - t0 - 0.1;
  const f = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(t0), '-i', dosya, '-an', '-vf', `scale=540:-2,freezedetect=n=0.0015:d=${d.toFixed(2)}`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  if (!KISMI) denet('son kare durağan', /freeze_start: 0(\.0\d*)?\b/.test(f), `${(SURE - kurgu.an.kartSabit).toFixed(2)} sn (kart ${kurgu.an.kartSabit.toFixed(2)} sn'de oturuyor)`);
  sonuc.push(`  dosya boyu: ${(j.format.size / 1048576).toFixed(1)} MB`);
  console.log(`\n${path.basename(dosya)}\n  ` + sonuc.join('\n  '));
  return hata;
}

if (!arg('yalniz-dogrula')) await kodla(); else if (KISMI) parcalariDenetle();
let hatalar = dogrula(ana, W, H);
if (kucuk) hatalar = hatalar.concat(dogrula(kucuk, 1080, 1920));
await calistir('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', ana, '-frames:v', '1', '-update', '1', path.join(CIKTI, 'ilk-kare.png')]);
await calistir('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-sseof', '-0.2', '-i', ana, '-frames:v', '1', '-update', '1', path.join(CIKTI, 'son-kare.png')]);
console.log(hatalar.length ? `\nDOĞRULAMA BAŞARISIZ: ${hatalar.join(', ')}` : '\nDoğrulama tamam.');
process.exit(hatalar.length ? 1 : 0);
