# Rango – Tema Rehberi

Rango'nun iki görünümü vardır:

- **Klasik (`classic`)**: bugünkü tasarım. Krem zemin, altın vurgu, serifli başlıklar.
- **Yeni (`v2`)**: beş sektör için hazırlanan tasarım. Nötr zemin, sektör renkleri, tek yazı ailesi (Figtree).

Yeni görünümün altyapısı koddadır ama **kapalıdır**: herkes klasik görünümü görür. Bu rehber önizlemeyi,
herkes için geçişi ve geçişten önce kalan işleri anlatır.

---

## 1. Önizleme (kimseyi etkilemez)

Herhangi bir sayfanın adresine `?skin=v2` ekleyin. Örnek:

```
https://rango.com.tr/tema-onizleme?skin=v2
```

- Seçim yalnızca o tarayıcıda saklanır (`rango-skin`); diğer ziyaretçiler klasik görünümü görmeye devam eder.
- Açıldıktan sonra sitenin bütün sayfaları (arama, işletme sayfası, işletme paneli...) yeni görünümle gezilir.
- Geri dönmek için adrese `?skin=classic` ekleyin ya da `/tema-onizleme` sayfasında **Klasik**'e basın.
- `/tema-onizleme` renkleri, yazıyı, düğmeleri ve sektör bileşenlerini tek sayfada gösterir. Hiçbir yerden
  bağlantı verilmez, arama motorlarına kapalıdır.
- Mobil uygulama site kodunu kendi içinde taşır; önizleme için telefonun tarayıcısını kullanın.

## 2. Herkes için geçiş

1. `public/theme.js` içinde `DEFAULT_SKIN = 'classic'` satırını `'v2'` yapın.
2. `index.html` içinde `<html lang="tr" data-theme="light">` etiketine `data-skin="v2"` ekleyin ve
   `theme-color` değerini `#ffffff` yapın (betik çalışmadan önceki ilk boyama için).
3. `public/site.webmanifest` içindeki `theme_color` ve `background_color` değerlerini `#ffffff` yapın.
4. `main`'e birleştirin; site yeniden yayınlanır.
5. Mobil uygulamalar yeni sürüm derlenip mağazalara gönderilene kadar klasik görünümde kalır.

**Geri alma:** 1–3. adımları eski değerlerine döndürüp yeniden yayınlayın. Veritabanında hiçbir şey değişmez.

## 3. Nasıl çalışır

- `public/theme.js` sayfa çizilmeden önce `<html>` etiketine `data-skin` (görünüm) ve `data-theme` (açık/koyu) yazar.
- Renkler `src/index.css` içinde değişken olarak durur. `data-skin='v2'` blokları aynı değişkenleri yeniden
  tanımlar; bileşenlerdeki sınıflar (`bg-ink`, `text-white`, `border-line`, `rounded-2xl`...) değişmeden yeni
  değerleri alır.
- Kodda `useSkin()` / `currentSkin()` (`src/lib/theme.ts`) etkin görünümü verir.

| Sınıf | Anlamı | Klasik | Yeni |
|---|---|---|---|
| `bg-ink` | Sayfa zemini | krem / siyah | beyaz / `#0E1013` |
| `bg-coal`, `bg-coal-2`, `bg-coal-3` | Kart ve iç yüzeyler | | |
| `bg-soft` | Bölüm zemini (alt bilgi, sakin şeritler) | | `#F5F5F2` / `#14161A` |
| `text-white`, `text-mist`, `text-mist-2` | Metin, ikincil metin, soluk metin | | |
| `border-line`, `border-line-strong` | Çizgi, belirgin çizgi | | |
| `bg-primary` + `text-primary-fg` | Ana eylem | siyah / altın | siyah / beyaz |
| `text-gold-300/400/500`, `bg-gold-500`, `border-gold-500` | Vurgu | altın | metin rengi (nötr) |
| `bg-band`, `text-band-fg`, `text-band-sub`, `border-band-line` | Ters panel | | |
| `font-display` | Başlık ailesi | Rango Display (serif) | Figtree, kalın |
| `rounded-xl` / `2xl` / `3xl` | Köşeler | 10 / 14 / 20 px | 12 / 18 / 28 px |
| `shadow-float` | Yüzen kart, arama kutusu | | |

### Sektörler

Beş sektör `src/lib/sectors.ts` dosyasındadır: `guzellik`, `saglik`, `spor`, `egitim`, `evcil`.
Bir öğeye `data-sector="saglik"` verildiğinde içindeki şu sınıflar o sektörün rengini alır (açık ve koyu temada ayrı):

- `text-sector`, `bg-sector`: sektörün koyu tonu (yazı, nokta, simge)
- `bg-sector-tint`: açık zemini (kart)
- `text-sector-sub`: o zemindeki ikincil metin

Hazır bileşenler `src/components/sector/` altındadır: `SectorCard`, `SectorFilter`, `SectorTag`, `SectorDot`, `SectorIcon`.
Bir kategorinin sektörünü `categorySector(kategori)` verir; listede olmayan her kategori Güzellik ve Bakım sayılır.

## 4. Geçişten önce kalan işler

Altyapı var olan sayfaları yeni renklere, yazıya ve köşelere çevirir; tasarımdaki yeni sayfa düzenleri ayrı iştir.

- **Sayfa düzenleri:** ana sayfa (sektör kartları, fotoğraf kolajı, uygulama bölümü), sektör sayfası, işletme
  kartında saat düğmeleri.
- **Yeni sektörleri açmak:** `categories` tablosuna satırlar (taslak liste: `PLANNED_CATEGORIES`), İngilizce adlar
  (`src/i18n/categories.ts`), kapak fotoğrafları (`src/lib/sectorCovers.ts`; kaynak ve lisans `GORSEL-KAYNAKLARI.md`
  dosyasına yazılır), ardından `sectors.ts` içinde sektörün `status` değeri `open` yapılır.
- **Metinler:** site başlığı ve açıklamaları bugün "kuaför, berber ve güzellik" der (`index.html`, `src/lib/seo`).
- **Görseller:** favicon, uygulama simgesi, paylaşım görseli (`og-image.jpg`) ve açılış ekranı siyah-altın kalır.
- **Kendi rengini taşıyan sayfalar:** bakım sayfası (`src/pages/Maintenance.tsx`) ve `public/odeme-sonuc.html`.
- **Mağaza:** App Store / Google Play ekran görüntüleri.

## 5. Test

```bash
bash tests/e2e/run_all.sh
```

`s5_skin.cjs` anahtarı dener: normal ziyaret klasik kalır, `?skin=v2` yalnızca o cihazda açar, `?skin=classic` geri alır.
