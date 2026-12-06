# Instagram · “Randevunuzu neden Rango’dan almalısınız?”

Müşterilere yönelik 5 görsellik kaydırmalı gönderi. Oran 4:5, dosyalar 2160×2700 px JPEG.

| Dosya | İçerik |
|---|---|
| `gorseller/` | Yüklenecek görseller. Dosya adındaki sırayla seçilir. |
| `gonderi-metni.txt` | Gönderi açıklaması ve etiketler. |
| `onizleme.jpg` | Tüm görseller tek bakışta. |
| `kaynak/` | Görsellerin üretildiği dosyalar. |

## Görseller

| No | Dosya | Başlık | Konu |
|---|---|---|---|
| 1 | `01-kapak` | Berber de kuaför de her yerde. Peki iyisi hangisi? | Kapak |
| 2 | `02-neden-rango` | 01 · Koltuğa oturmadan bilirsiniz. | Neden Rango |
| 3 | `03-imkanlar` | 02 · Her adım elinizin altında. | Sunulan imkânlar |
| 4 | `04-farkimiz` | 03 · Farkımız sözde değil, kuralda. | Farkımız |
| 5 | `05-emin-olun` | İyisini bulun. Bulduğunuzdan emin olun. | Kapanış ve çağrı |

2, 3 ve 4 numaralı görseller 01–02–03 diye numaralıdır; biri çıkarılırsa numaralar tutmaz.

## Metin kuralı

Görsellerdeki her ifade, sitedeki metinlerle (`src/lib/seo/pages/common.ts`, `src/lib/seo/pages/faq.ts`) ve müşteri tarafında gerçekten bulunan özelliklerle sınırlıdır: rakam, üstünlük iddiası ve garanti yoktur. Metin değiştirilirse aynı kural geçerlidir.

“Farkımız” görseli başka uygulamalarla karşılaştırma yapmaz, ad vermez; yalnızca Rango’nun kendi kurallarını anlatır. Başka bir uygulamada neyin olup olmadığını doğrulayamayız.

3 numaralı görseldeki uzman adı, saat ve tutarlar temsilidir.

## Fotoğraflar

Yalnızca kaynağı `GORSEL-KAYNAKLARI.md` dosyasında yazılı Unsplash fotoğrafları kullanılır. Yapay zekâ ile hazırlanmış `sector-*.webp` ve `sector-*-2.webp` görselleri kullanılmaz.

| Görsel | Fotoğraf | Fotoğrafçı |
|---|---|---|
| 1 | `public/sector-hair-6.webp` | Giorgio Trovato |
| 5 | `public/sector-nails-3.webp` | Stefan Lehner |

## Yeniden üretmek

Metin ve yerleşim `kaynak/slaytlar.html` dosyasındadır; her `<section class="slide">` bir görseldir. Değişiklikten sonra:

```bash
pazarlama/instagram/musteriler-icin/kaynak/uret.sh
```

Gerekenler: Node 20+, Playwright (Chromium), Python 3 ile Pillow ve NumPy. Betik fotoğrafları `public/` altından hazırlar, görselleri çizer ve `gorseller/` ile `onizleme.jpg` dosyalarını yeniden yazar.

Ortak stil (`temel.css`), yazı tipleri ve üretim betikleri `pazarlama/instagram/arac/` klasöründedir; “İşletmeler için” gönderisiyle aynı araçlar kullanılır.

Yazı tipleri uygulamadakiyle aynıdır (Newsreader, Figtree). İkisi de SIL Open Font License 1.1 ile dağıtılır; lisans metinleri `pazarlama/instagram/arac/fonts/` klasöründedir.
