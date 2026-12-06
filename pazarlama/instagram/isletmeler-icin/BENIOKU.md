# Instagram · “İşletmeniz neden Rango’da olmalı?”

İşletme sahiplerine yönelik 13 görsellik kaydırmalı gönderi. Oran 4:5, dosyalar 2160×2700 px JPEG.

| Dosya | İçerik |
|---|---|
| `gorseller/` | Yüklenecek görseller. Dosya adındaki sırayla seçilir. |
| `gonderi-metni.txt` | Gönderi açıklaması ve etiketler. |
| `onizleme.jpg` | Tüm görseller tek bakışta. |
| `kaynak/` | Görsellerin üretildiği dosyalar. |

## Görseller

| No | Dosya | Başlık |
|---|---|---|
| 1 | `01-kapak` | Müşteri iyisini arıyor. |
| 2 | `02-bulmak-kolay` | Bulmak kolay. Zor olan, iyisini bulmak. |
| 3 | `03-misyon` | Misyonumuz |
| 4 | `04-alti-neden` | İyi olduğunuzu siz biliyorsunuz. Rango, müşterinin de bilmesini sağlar. |
| 5 | `05-onayli-isletme` | 01 · Önce güven, sonra randevu. |
| 6 | `06-gercek-yorumlar` | 02 · Yorumu yalnızca koltuğunuza oturan yazar. |
| 7 | `07-isletme-sayfasi` | 03 · Müşteri sizi gelmeden tanır. |
| 8 | `08-canli-takvim` | 04 · Siz makas başındayken de randevu alırsınız. |
| 9 | `09-kurallar-sizde` | 05 · Kapora da, iptal süresi de sizin kararınız. |
| 10 | `10-musteri-defteri` | 06 · Özel hissettirmek, tanımakla başlar. |
| 11 | `11-ucret` | Kazandığınızda kazanırız. |
| 12 | `12-uc-adim` | Başlamak üç adım. |
| 13 | `13-sizi-bulsun` | Müşteri iyisini arıyor. Sizi bulsun. |

Görsellerde sayfa numarası yoktur; 2, 11 ve 12 numaralı görseller çıkarılarak daha kısa bir gönderi de paylaşılabilir. 5–10 arasından biri çıkarılırsa 4 numaradaki “altı neden” listesi tutmaz.

## Metin kuralı

Görsellerdeki her ifade, `src/lib/seo/pages/forBusiness.ts` sayfasındaki metinle ve işletme panelinde gerçekten bulunan özelliklerle sınırlıdır: komisyon oranı, rakam, üstünlük iddiası ve garanti yoktur. Metin değiştirilirse aynı kural geçerlidir.

Arayüz örneklerindeki işletme adı, fiyatlar ve müşteri adları temsilidir; “Onaylı işletme” rozeti yalnızca doğrulanan işletmelerde görünür.

## Fotoğraflar

Yalnızca kaynağı `GORSEL-KAYNAKLARI.md` dosyasında yazılı Unsplash fotoğrafları kullanılır. Yapay zekâ ile hazırlanmış `sector-*.webp` ve `sector-*-2.webp` görselleri kullanılmaz.

| Görsel | Fotoğraf | Fotoğrafçı |
|---|---|---|
| 1 | `public/sector-barber-6.webp` | Chris Knight |
| 3 | `public/sector-spa-8.webp` | Chelsea shapouri |
| 5 | `public/sector-barber-3.webp` | Waves Barbershop |
| 6 | `public/sector-hair-3.webp` | Giorgio Trovato |
| 10 | `public/sector-nails-7.webp` | Chelson Tamares |
| 13 | `public/sector-hair-7.webp` | Giorgio Trovato |

## Yeniden üretmek

Metin ve yerleşim `kaynak/slaytlar.html` dosyasındadır; her `<section class="slide">` bir görseldir. Değişiklikten sonra:

```bash
pazarlama/instagram/isletmeler-icin/kaynak/uret.sh
```

Gerekenler: Node 20+, Playwright (Chromium), Python 3 ile Pillow ve NumPy. Betik fotoğrafları `public/` altından hazırlar, görselleri çizer ve `gorseller/` ile `onizleme.jpg` dosyalarını yeniden yazar.

Ortak stil (`temel.css`), yazı tipleri ve üretim betikleri `pazarlama/instagram/arac/` klasöründedir; “Müşteriler için” gönderisiyle aynı araçlar kullanılır.

Yazı tipleri uygulamadakiyle aynıdır (Newsreader, Figtree). İkisi de SIL Open Font License 1.1 ile dağıtılır; lisans metinleri `pazarlama/instagram/arac/fonts/` klasöründedir.
