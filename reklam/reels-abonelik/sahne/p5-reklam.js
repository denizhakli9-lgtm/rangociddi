// 5. bölüm — reklam desteği ve güven.
//   a) Gitar Atölyesi'nde çekim: öğretmen heyecandan yanlış akora basar, öğrencisi doğrusunu gösterir,
//      ikisi de güler; kameraman kayda devam eder.
//   b) Aynı an kameranın merceğinden görünür, küçülüp bir telefonda oynayan işletme reklamına dönüşür.
//   c) “Randevu al”a dokunulur: kısa bir rezervasyon ekranı ve sade bir kalkan.
import { reklamCekimi } from './cekimler.js';
import { telefonZemini, telefonCercevesi, reklamArayuzu, reklamDugmesi, rezervasyonKarti, dokunus } from './ekranlar.js';
import { R } from './arayuz.js';
import { lerp, clamp, oran, E } from './arac.js';

// Telefon ekranı (tasarım pikseli, 9:16). “Randevu al” düğmesi altyazının üstünde kalır; gezinme çubuğu altyazının arkasındadır.
const EK = { x: 225, y: 112, w: 630, h: 1120, r: 48, alt: 142, ust: 150 };
const KART = { w: 820, h: 560, x: 130, y: 330 };

export function kur(ctx) {
  const { K } = ctx, A = K.an, [T0, T1] = K.kes.reklam;
  const C = reklamCekimi(ctx);
  const tTel = A.rkTelefon, tRez = A.rkRezerv;
  const T = { t0: T0, yanlis: A.rkYanlis, dogru: A.rkDogru, gul: A.rkGul, t1: tTel };
  const tDok = tRez - 0.15;                                   // “Randevu al”a dokunuş
  const tOde = A.a4Sahte + 0.5, tKalkan = A.a4Onlem - 0.14;

  const cekim = {
    ad: 'reklam-cekim', t0: T0, t1: tTel, hareket: (t) => C.hareket(t, T),
    ciz: (t) => { const g = C.ciz(t, T); return { gorunumler: [{ sahne: g.sahne, kamera: g.kamera, odak: g.odak }], ayar: g.ayar }; },
  };

  function telefonCiz(t) {
    const g = C.video(t, T);
    // tam kare vizör görüntüsü → telefon ekranına küçülür
    const kuc = E.yum(oran(tTel + 0.14, tTel + 0.56, t));
    const x = lerp(0, EK.x, kuc), y = lerp(0, EK.y, kuc), w = lerp(1080, EK.w, kuc), h = lerp(1920, EK.h, kuc), r = lerp(0, EK.r, kuc);
    const p = kuc > 0 ? 2 : 0; // grafik kenarının altında kalsın diye görünüm alanı birkaç piksel taşar
    const alan = [Math.max(0, (x - p) / 1080), Math.max(0, 1 - (y + h + p) / 1920), Math.min(1, (x + w + p) / 1080), Math.min(1, 1 - (y - p) / 1920)];
    const rez = E.geriHafif(oran(tRez, tRez + 0.34, t));
    const ui = (a) => {
      a.kullan(); const c = a.g;
      if (kuc > 0) {
        telefonZemini(a, 1080, 1920, x, y, w, h, r, 1);
        // zeminde sıcak, çok hafif bir ışıma (kapanış kartıyla aynı dil)
        c.save(); c.beginPath(); c.rect(0, 0, 1080, 1920); c.roundRect(x - 13, y - 13, w + 26, h + 26, r + 13); c.clip('evenodd');
        const gr = c.createRadialGradient(540, 700, 80, 540, 700, 900); gr.addColorStop(0, `rgba(212,175,55,${0.1 * kuc})`); gr.addColorStop(1, 'rgba(212,175,55,0)'); c.fillStyle = gr; c.fillRect(0, 0, 1080, 1920); c.restore();
      }
      // vizör işaretleri: kayıt sürüyor
      const viz = 1 - E.yum(oran(tTel + 0.3, tTel + 0.6, t));
      if (viz > 0.01) a.ile({ alfa: viz }, () => {
        const m = 46 * (w / 1080) + 18, L = 60 * (w / 1080) + 16;
        c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 4; c.lineCap = 'round';
        for (const [cx, cy, sx, sy] of [[x + m, y + m + 250 * (h / 1920), 1, 1], [x + w - m, y + m + 250 * (h / 1920), -1, 1], [x + m, y + h - m - 781 * (h / 1920), 1, -1], [x + w - m, y + h - m - 781 * (h / 1920), -1, -1]]) {
          c.beginPath(); c.moveTo(cx + sx * L, cy); c.lineTo(cx, cy); c.lineTo(cx, cy + sy * L); c.stroke(); }
        const yan = (t * 1.5) % 1 < 0.62, kx = x + m + 26, ky = y + m + 250 * (h / 1920) + 46;
        a.daire(kx, ky, 13, { dolgu: yan ? '#E5484D' : 'rgba(229,72,77,0.25)' });
        a.yazi('KAYIT', kx + 26, ky + 12, { boyut: 34, agirlik: 800, golge: 0.5 });
      });
      if (kuc > 0) a.ile({ alfa: clamp(kuc * 2.5) }, () => telefonCercevesi(a, x, y, w, h, r));
      if (kuc > 0.98) {
        reklamArayuzu(a, EK.x, EK.y, EK.w, EK.h, { gir: oran(tTel + 0.56, tTel + 0.86, t), kalp: oran(tTel + 1.05, tTel + 1.5, t), r: EK.r, alt: EK.alt, ust: EK.ust });
        dokunus(a, ...reklamDugmesi(EK.x, EK.y, EK.w, EK.h, EK.alt), oran(tDok, tDok + 0.36, t), 56);
        // “Ücretsiz reklam desteği” etiketi
        const et = E.geriHafif(oran(tTel + 0.7, tTel + 1.02, t)) * (1 - E.yum(oran(tRez - 0.05, tRez + 0.2, t)));
        if (et > 0.01) a.ile({ alfa: clamp(et * 2.5), olcek: lerp(0.6, 1, et), donme: -0.075, merkez: [752, 372] }, () => {
          const m = 'Ücretsiz reklam desteği', yo = { boyut: 35, agirlik: 800 }, tw = a.olc(m, yo), bw = tw + 118, bx = 752 - bw / 2;
          a.kutu(bx, 336, bw, 72, 36, { dolgu: R.altin, golge: 0.5 });
          a.marka(bx + 12, 348, 48); a.yazi(m, bx + 76, 384, { ...yo, renk: R.murekkep });
        });
      }
      // rezervasyon ekranı ve kalkan
      if (rez > 0) {
        c.fillStyle = `rgba(8,8,8,${0.66 * clamp(rez * 1.6)})`; c.fillRect(0, 0, 1080, 1920);
        a.ile({ alfa: clamp(rez * 2.5), x: KART.x, y: KART.y + (1 - rez) * 70, olcek: lerp(0.86, 1, rez), merkez: [KART.w / 2, KART.h / 2] }, () =>
          rezervasyonKarti(a, KART.w, KART.h, { odeme: oran(tOde, tOde + 0.75, t), kalkan: oran(tKalkan, tKalkan + 0.6, t) }));
      }
    };
    return { gorunumler: [{ sahne: g.sahne, kamera: g.kamera, alan, odak: g.odak }], ayar: { ...g.ayar, vinyet: lerp(g.ayar.vinyet ?? 0.3, 0.12, kuc) }, ui };
  }
  const telefon = { ad: 'reklam-telefon', t0: tTel, t1: T1, ciz: telefonCiz, hareket: (t) => (t < tRez + 0.4 ? 2 : 1) };
  return [cekim, telefon];
}
