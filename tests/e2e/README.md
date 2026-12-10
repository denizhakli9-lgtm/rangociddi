# Tarayıcı senaryoları (taklit Supabase)

7 Aralık 2026 özelliklerinin dört doğrulama senaryosu, gerçek ön yüz Chromium'da çalıştırılarak denenir.
Supabase'e giden her istek (REST, RPC, Auth, Edge Function) `harness.cjs` içinde taklit edilir; gerçek
veritabanına, PayTR'ye, Google'a veya Apple'a bağlanılmaz.

| Dosya | Senaryo |
|---|---|
| `s1_campaign_booking.cjs` | "Saç Boyama" kategorisine %20: profilde ve ödemede 1000 → 800 ₺, ödeme sırasında fiyat değişince onay |
| `s1b_variants.cjs` | Test modu ödemesi ve randevu adımında fiyat değişimi |
| `s2_search_bulk.cjs` | 120 hizmet: telefonda "ombre" araması ve randevuya geçiş, işletme panelinde toplu kategori taşıma |
| `s3_chat.cjs` | Ödeme sonrası sohbet, işletme telefonunun sayfada görünmemesi, başka müşterinin erişememesi |
| `s4_social.cjs` | Google/Apple ile kayıt, çıkış ve aynı hesaba tekrar giriş, Apple gizli e-posta, randevuya dönüş, e-posta koduyla hesap bağlama |
| `s6_works.cjs` | Çalışmalarımız: işletme sahibi iş fotoğrafı ekler, açıklama yazar ve siler; müşteri işletme sayfasındaki “Çalışmalar” sekmesinde görür ve büyütür; tablo okunamazsa sayfa sekmesiz çalışır |
| `s7_scroll.cjs` | Sayfanın açıldığı yer: yeni adres en üstten açılır ve eski kaydırma konumunda hiç çizilmez; alt bilgideki sektör bağlantısı kategoriler sayfasını o sektörde açar; açık olan sayfaya giden bağlantı (aynı sektöre tekrar basmak, kategoriler sayfasında “Kategoriler”, ana sayfada logo) boşa gitmez, yerine götürür |
| `s8_cart.cjs` | Sepet: işletme sayfasında birden fazla hizmet eklenir ve çıkarılır, toplam süre ve tutar görünür, ortak uzmanı olmayan hizmet eklenemez; randevu adımlarında yalnızca hepsini veren uzman listelenir, saatler `get_cart_slots` ile gelir, özet her hizmeti ve toplamı gösterir, randevu `create_cart_appointment` ile tek kayıt olur; ilk adımdaki çoklu seçim, randevu sırasında fiyat değişimi, sepet randevusunu erteleme ve telefonda alt çubuk |
| `s5_skin.cjs` | Görünüm ve tema: her ziyaret yeni görünümle ve aydınlık başlar, eski `?skin=` anahtarı etkisizdir, karanlık mod seçimi hatırlanır ve sektör renkleri temaya uyar (TEMA-REHBERI.md) |
| `s9_education.cjs` | Eğitim ve Dersler sektörü ilk eğitmeni gelmeden açık: ana sayfa ve menü sektör sayfasına götürür; sayfa bütün ders kategorilerini gösterir ve önce eğitmenleri kayda çağırır; ders kategorisi sayfaları "eğitmen" der; kategoriler sayfası yönetim panelinden eklenen kategoriyi de veritabanındaki sektörüyle gösterir; eğitmen işletme oluştururken dersleri sektörünün altında bulur; telefon görünümü |

Çalıştırma (proje klasöründe):

```bash
npm i -g playwright && npx playwright install chromium   # bir kere
bash tests/e2e/run_all.sh
```

Betik geliştirme sunucusunu sahte Supabase adresiyle kendisi başlatır ve sonunda kapatır. Son satır `exit=0` ise
tüm senaryolar geçmiştir. Veritabanı testleri ayrıdır: `supabase/tests/run.sh`.
