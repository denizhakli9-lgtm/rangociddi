# Rango Reels reklamı — “Hiç ders kaçırmayan abonelik ücreti”

50 saniyelik, dikey (9:16), Türkçe seslendirmeli Instagram Reels reklamının **bütün kaynağı**: 3D sahneler,
karakter oyunu, arayüz grafikleri, seslendirme, müzik, efektler, miks ve kurgu. Video elle kurgulanmış bir dosya
değil; aşağıdaki komutlarla baştan sona yeniden üretilir.

| Teslim | |
|---|---|
| `cikti/rango-reels-4k.mp4` | 2160 × 3840, 60 kare/sn, H.264 High, yuv420p (BT.709), AAC 48 kHz, 50,0 sn |
| `cikti/rango-reels-1080.mp4` | aynı kurgunun 1080 × 1920 türevi |
| `cikti/rango-reels.srt` | Türkçe altyazı (en çok iki satır) |

Videolar depoya girmez (`.gitignore`); kaynaktan üretilir.

## Yeniden üretim

Gerekenler: Node 22+, Playwright + Chromium (`require('playwright')` çözülebilmeli), ffmpeg (libx264),
miks için Python 3.10+ ve `ses/muzik/gereksinimler.txt`.

```bash
npm install
node kurgu/zaman.mjs                              # seslendirmenin kelime zamanlarından kurgu.json, miks.json, .srt
python ses/muzik/miks.py --kurgu kurgu/miks.json  # müzik + efekt + seslendirme → ses/cikti/miks.wav (−14 LUFS)
python ses/muzik/dogrula.py                       # miksin 30 maddelik denetimi
node kurgu/onizle.mjs --aralik 0:49.9:2.5 --sutun 7 --kilavuz   # küçük boy film şeridi (cikti/onizleme.jpg)
node kurgu/denetle.mjs                            # her kare çizim sırasından bağımsız mı?
node kurgu/render.mjs --isci 4                    # 4K kareler (cikti/ara/, parça parça; yarıda kalırsa sürdürür)
node kurgu/kurgula.mjs                            # parçalar + miks → mp4'ler, ardından otomatik doğrulama
```

4K render GPU'suz bir makinede (yazılımsal WebGL) çekirdek başına bir işçiyle çalışır: 4 çekirdekte
`node kurgu/render.mjs --isci 4` yaklaşık 2 saat sürer ve işçi başına ~3 GB bellek ister. `--w 1080` ya da `--w 720`
ile hızlı deneme alınır. `render.mjs` kaynak değişince yalnızca eskiyen parçaları yeniden çizer; yarıda kesilirse
aynı komut kaldığı yerden sürdürür.

## Nasıl çalışır

- **Her şey zamanın işlevi.** Sahne dosyaları `t` anındaki pozu, kamerayı ve grafiği hesaplar; hiçbir kare bir
  öncekine bağlı değildir (bu yüzden parçalar paralel çizilebilir; `denetle.mjs` bunu sınar).
- **Zamanlama seslendirmeden gelir.** `kurgu/zaman.mjs`, `ses/cikti/vo/vo.json` içindeki kelime zamanlarından
  kesmeleri, eylem anlarını (`an.*`), altyazıları ve efekt/müzik işaretlerini üretir. Bir replik değişirse
  görüntü ve ses kendiliğinden yeniden hizalanır.
- **Görüntü hattı** (`sahne/post.js`): HDR + MSAA×4 → alan derinliği → parlama → ton eşleme, renk, gren →
  net grafik katmanı (arayüz, altyazı, logo) → I420. Hareket bulanıklığı alt karelerin ortalamasıdır; grafik
  katmanı bulanıklaştırılmaz.

| Klasör | İçerik |
|---|---|
| `sahne/` | three.js sahnesi: `karakter.js`, `fatura.js`, `mat.js`, setler (`setler.js`, `sokak.js`, `dekor.js`), bölümler `p1…p7`, çekimler (`cekimler.js`), arayüz çizimleri (`arayuz.js`, `ekranlar.js`), görüntü hattı (`post.js`) |
| `kurgu/` | `zaman.mjs` (kurgu çizelgesi), `onizle.mjs`, `denetle.mjs`, `duragan.mjs`, `render.mjs`, `kurgula.mjs` |
| `ses/seslendirme/` | seslendirme metinleri, üretim ve hizalama betikleri, referans sesler, `NOTLAR.md` |
| `ses/muzik/` | özgün müzik (`muzik.py`), efektler (`efektler.py`), miks (`miks.py`), ölçüm ve doğrulama |
| `ses/cikti/vo/` | kullanılan sekiz seslendirme klibi ve kelime zamanları (`vo.json`) |

Bölümler: `p1` açılış (0–5,9 sn) · `p2` mat → takvim (–11,4) · `p3` keşif (–18,6) · `p4` işletme paneli (–28,2) ·
`p5` reklam çekimi (–35,6) · `p6` bölünmüş ekran (–45,3) · `p7` kapanış (son 2,2 sn tek kare bile değişmez).

## Seslendirme hakkında

Üç ses de **sentetiktir** (açık lisanslı modellerle üretildi, gerçek bir kişinin sesi klonlanmadı; ayrıntı:
`ses/seslendirme/NOTLAR.md`). Metinler senaryodakiyle birebir aynıdır ve otomatik dökümle doğrulanmıştır.
Yayın öncesinde bir seslendirme sanatçısıyla yeniden kayıt önerilir; değiştirmek için:

1. Yeni kaydı aynı adla bırakın: `ses/cikti/vo/<id>.wav` (ör. `anlatici_03.wav`; mono, 48 kHz).
2. `python ses/seslendirme/kalite.py hizala` → kelime zamanları `vo.json`'a yeniden yazılır.
3. `node kurgu/zaman.mjs`, ardından miks, render ve kurgu adımları. Sahneler yeni zamanlamaya kendiliğinden uyar.

## Marka ve içerik

Renkler: `#080808`, `#151515`, `#D4AF37`. Logo ve yazı tipleri sitedekilerle aynıdır (Figtree, Newsreader — SIL OFL).
Müzik ve efektler bu proje için sentezlenmiştir (hazır kayıt ya da örnek kullanılmadı). three.js: MIT.
