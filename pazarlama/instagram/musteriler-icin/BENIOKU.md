# Instagram · “Neden Rango?”

Müşterilere yönelik 5 görsellik kaydırmalı gönderi. Oran 4:5, dosyalar 2160×2700 px JPEG.

Beş görsel tek bir tuvalden kesilir: alttaki fotoğraf ve ekran şeridi bir görselden ötekine kesintisiz devam eder. Bu yüzden **beşi birlikte ve dosya adındaki sırayla** paylaşılır; bir görsel çıkarılır ya da sırası değişirse şerit tutmaz. TikTok’ta fotoğraf modunda da aynı sırayla kullanılabilir.

| Dosya | İçerik |
|---|---|
| `gorseller/` | Yüklenecek görseller. Dosya adındaki sırayla seçilir. |
| `gonderi-metni.txt` | Gönderi açıklaması ve etiketler. |
| `onizleme.jpg` | Beş görsel yan yana: kaydırırken görünecek bütün resim. |
| `kaynak/` | Görsellerin üretildiği dosyalar. |

## Görseller

| No | Dosya | Başlık | Konu |
|---|---|---|---|
| 1 | `01-kapak` | Neden Rango? | Kapak ve içindekiler |
| 2 | `02-uc-neden` | Bizi tercih etmeniz için üç neden | Neden Rango |
| 3 | `03-sunduklarimiz` | Size sunduklarımız | Sunulan imkânlar |
| 4 | `04-farkimiz` | Farkımız | Farkımız |
| 5 | `05-cagri` | Randevunuzu Rango’dan alın. | Kapanış ve çağrı |

Kapaktaki “Bu gönderide” listesi ve sağ üstteki sayfa numaraları (1 / 5 …) görsel sayısına ve sırasına bağlıdır.

## Metin kuralı

Görsellerdeki her ifade, sitedeki metinlerle (`src/lib/seo/pages/common.ts`, `src/lib/seo/pages/faq.ts`, çerez bildirimi) ve müşteri tarafında gerçekten bulunan özelliklerle sınırlıdır: rakam, üstünlük iddiası ve garanti yoktur. Metin değiştirilirse aynı kural geçerlidir.

“Farkımız” görseli başka uygulamalarla karşılaştırma yapmaz, ad vermez; yalnızca Rango’nun kendi kurallarını anlatır. Başka bir uygulamada neyin olup olmadığını doğrulayamayız.

“Reklamsız” ifadesi, uygulamada reklam gösterilmemesine ve çerez politikasındaki “reklam veya analitik çerezi kullanmıyoruz” beyanına dayanır. İkisinden biri değişirse 4 numaralı görsel de değişmelidir.

## Ekran görüntüleri

1, 2 ve 3 numaralı görsellerdeki arayüz çizim değildir; canlı siteden (rango.com.tr) alınmış ekran görüntüleridir (`kaynak/ekranlar/`).

| Görsel | Dosya | Ekran |
|---|---|---|
| 1 | `kesfet.png` | Ana sayfa |
| 2 | `hizmetler.png` | Bir işletmenin hizmet listesi |
| 3 | `filtre.png` | Arama sayfasında filtreler |

- 6 Aralık 2026’da, giriş yapılmadan, yalnızca herkese açık sayfalardan alınmıştır.
- 2 numaralı görseldeki hizmet adları, süreler, fiyatlar ve kaporalar o gün Sosa Barber Club sayfasında yazanlardır. İşletmenin adı görselde geçmez. Fiyatlar değişir ya da işletme listeden çıkarsa ekran görüntüsü yenilenmelidir.
- 1 numaralı görseldeki ana sayfa, sitenin o gün öne çıkardığı işletmelerin kapak fotoğraflarını da gösterir.
- Telefon çerçevesi ile durum çubuğu (saat, sinyal, pil) sonradan eklenmiştir; ekranın içeriğine dokunulmamıştır.

Yenilemek için `node pazarlama/instagram/musteriler-icin/kaynak/ekran-al.mjs` çalıştırılır (`kaynak/ekranlar/` klasörünü yeniden yazar), ardından görseller yeniden üretilir. Site o günkü veriyi gösterdiğinden kırpımlar gözden geçirilmelidir.

## Fotoğraflar

Yalnızca kaynağı `GORSEL-KAYNAKLARI.md` dosyasında yazılı Unsplash fotoğrafları kullanılır. Yapay zekâ ile hazırlanmış `sector-*.webp` ve `sector-*-2.webp` görselleri kullanılmaz. `sector-beauty-4.webp` de kullanılmaz: kaynağı Unsplash olarak kayıtlıdır, ancak ürün etiketlerindeki yazılar bozuktur ve görsel yapay üretim izlenimi verir.

| Görsel | Etiket | Fotoğraf | Fotoğrafçı |
|---|---|---|---|
| 1–2 | Kuaför | `public/sector-hair-5.webp` | Tile Merchant Ireland |
| 2–3 | Manikür | `public/sector-nails-7.webp` | Chelson Tamares |
| 3–4 | Güzellik | `public/sector-beauty-7.webp` | William Shu |
| 4 | Berber | `public/sector-barber-3.webp` | Waves Barbershop |
| 4–5 | Spa | `public/sector-spa-8.webp` | Chelsea shapouri |
| 5 | – | `public/sector-hair-6.webp` | Giorgio Trovato |

## Yeniden üretmek

Metin ve yerleşim `kaynak/slaytlar.html` dosyasındadır. Beş görsel tek tuvalde (5400×1350) yan yana durur: her `<article class="p">` bir görselin metnidir, `.rib` içindekiler alttaki şerittir (konumları tuvale göredir), sondaki `<section class="slide">` satırları kesim pencereleridir. Değişiklikten sonra:

```bash
pazarlama/instagram/musteriler-icin/kaynak/uret.sh
```

Gerekenler: Node 20+, Playwright (Chromium), Python 3 ile Pillow ve NumPy. Betik fotoğrafları `public/` altından hazırlar, görselleri çizer ve `gorseller/` ile `onizleme.jpg` dosyalarını yeniden yazar. Ekran görüntülerini yenilemez.

Şeritteki fotoğraflar iki görselin sınırından (1080’in katları) bilerek geçer. Yazı içeren parçalar (etiketler, telefonlar, arayüz kartı) sınırdan bölünmemelidir; her görsel tek başına da okunabilmelidir.

Ortak stil (`temel.css`), yazı tipleri ve üretim betikleri `pazarlama/instagram/arac/` klasöründedir; “İşletmeler için” gönderisiyle aynı araçlar kullanılır.

Yazı tipleri uygulamadakiyle aynıdır (Newsreader, Figtree). İkisi de SIL Open Font License 1.1 ile dağıtılır; lisans metinleri `pazarlama/instagram/arac/fonts/` klasöründedir.
