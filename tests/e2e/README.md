# Tarayıcı senaryoları (taklit Supabase)

Senaryolar gerçek ön yüz Chromium'da çalıştırılarak denenir.
Supabase'e giden her istek (REST, RPC, Auth, Edge Function) `harness.cjs` içinde taklit edilir; gerçek
veritabanına, PayTR'ye, Google'a veya Apple'a bağlanılmaz.

| Dosya | Senaryo |
|---|---|
| `s1_campaign_booking.cjs` | "Saç Boyama" kategorisine %20: profilde ve ödemede 1000 → 800 ₺, ödeme sırasında fiyat değişince onay |
| `s1b_variants.cjs` | Test modu ödemesi ve randevu adımında fiyat değişimi |
| `s2_search_bulk.cjs` | 120 hizmet: telefonda "ombre" araması ve randevuya geçiş, işletme panelinde toplu kategori taşıma |
| `s3_chat.cjs` | Ödeme sonrası sohbet, işletme telefonunun sayfada görünmemesi, başka müşterinin erişememesi |
| `s4_social.cjs` | Google/Apple ile kayıt, çıkış ve aynı hesaba tekrar giriş, Apple gizli e-posta, randevuya dönüş, e-posta koduyla hesap bağlama; giriş ekranındaki işletme sahibi notu, ilk Google girişinden sonra "Yeni müşteri hesabınız açıldı" penceresi (eski hesapta ve randevu için girişte çıkmaz, `/isletme`'den gelince çıkar, "Çıkış yap, işletme hesabıyla gir"), pencere şehir sorusuyla birlikte açılıp kapanınca sayfanın yeniden kayması |
| `s6_works.cjs` | Çalışmalarımız: işletme sahibi iş fotoğrafı ekler, açıklama yazar ve siler; müşteri işletme sayfasındaki “Çalışmalar” sekmesinde görür ve büyütür; tablo okunamazsa sayfa sekmesiz çalışır |
| `s7_scroll.cjs` | Sayfanın açıldığı yer: yeni adres en üstten açılır ve eski kaydırma konumunda hiç çizilmez; alt bilgideki sektör bağlantısı kategoriler sayfasını o sektörde açar; açık olan sayfaya giden bağlantı (aynı sektöre tekrar basmak, kategoriler sayfasında “Kategoriler”, ana sayfada logo) boşa gitmez, yerine götürür |
| `s8_cart.cjs` | Sepet: işletme sayfasında birden fazla hizmet eklenir ve çıkarılır, toplam süre ve tutar görünür, ortak uzmanı olmayan hizmet eklenemez; randevu adımlarında yalnızca hepsini veren uzman listelenir, saatler `get_cart_slots` ile gelir, özet her hizmeti ve toplamı gösterir, randevu `create_cart_appointment` ile tek kayıt olur; ilk adımdaki çoklu seçim, randevu sırasında fiyat değişimi, sepet randevusunu erteleme ve telefonda alt çubuk |
| `s5_skin.cjs` | Görünüm ve tema: her ziyaret yeni görünümle ve aydınlık başlar, eski `?skin=` anahtarı etkisizdir, karanlık mod seçimi hatırlanır ve sektör renkleri temaya uyar (TEMA-REHBERI.md) |
| `s9_education.cjs` | Eğitim ve Dersler sektörü ilk eğitmeni gelmeden açık: ana sayfa ve menü sektör sayfasına götürür; sayfa bütün ders kategorilerini gösterir ve önce eğitmenleri kayda çağırır; ders kategorisi sayfaları "eğitmen" der; kategoriler sayfası yönetim panelinden eklenen kategoriyi de veritabanındaki sektörüyle gösterir; eğitmen işletme oluştururken dersleri sektörünün altında bulur; telefon görünümü |
| `s10_cards_home.cjs` | Kartlar ve ana sayfa: her kart ilk boş saati gösterir ("İlk müsait: Bugün 18:30", "Bugün dolu · ilk boş: Yarın 10:00", "7 gün içinde boş saat yok"), liste başına tek `first_free_slots` isteği ve hiç `get_available_slots` yok; örnek profiller listelenmez; 5 dakikalık yenileme sessizdir (iskelet yok, hata eski saatleri korur); `first_free_slots` yoksa "Şu an açık" görünür; boş şehirde sektör kutusu çizilmez; "Bugün müsait olanlar" kısayolu; aramada kart aranan hizmetin fiyatını gösterir ("Saç Kesimi ₺550") ve aranan hizmetten başka bir hizmetin ilk boş saatini göstermez; telefonda bugünkü saatleri olan kart yan listede ekranın dışında başlasa da sayfa ekrandan genişlemez ve alt çubuk görünür kalır |
| `s11_search.cjs` | Arama sayfası: "Saç kesimi" için yalnızca ilgili kategoriler (Kuaför, Berber, Güzellik Merkezi); "Ne zaman?" satırları (Bugün, Yarın, Hafta sonu, tarih seç; sabah, öğleden sonra, akşam, saat aralığı) ve `gun`/`saat` adres parametreleri, eski `?bugun=1` bağlantısı, geçersiz değerlerin temizlenmesi; fiyat filtresi aranan hizmetin fiyatına bakar ve hiçbir sonuç kalmazsa "En uygun fiyat: ₺550" ile "Fiyat filtresini kaldır" gösterir; filtre penceresi; İngilizce |
| `s12_business_page.cjs` | İşletme sayfası: sepetteki ayrı hizmetler yerine daha uygun paket önerisi (Paketle değiştir / Sepetten çıkar), ilk müsait saat ve özete giden bağlantı, saat seçicinin ilk müsait güne geçmesi, stok fotoğraf yerine temsili sektör görseli (çalışma fotoğrafları kendi sekmesinde), telefonda çerez notunun alt çubukla çakışmaması |
| `s13_home_sectors.cjs` | Ana sayfa sektörleri: açık sektörler ince kartlar, diğerleri tek satırda "Yakında: Sağlık · Spor · Evcil hayvan"; masaüstünde ve telefonda kısa bölüm, işletmesi olan sektörün karta dönüşmesi, İngilizce, kendi sayfası olmayan şehir |
| `s14_owner.cjs` | Paket hizmetler ve gerçek fotoğraflar: işletme sahibi bir hizmeti paket yapar (anlık karşılaştırma, 2–6 kuralı, sunucu kuralı, kart, silme uyarısı, paketteki hizmet paket olamaz, "Paket mi?" önerisi kendiliğinden kaydedilmez); yönetici yalnızca değişeni gönderir; panelde hazır kapak fotoğraf sayılmaz ve çalışma fotoğrafı önerilir; profil önizlemesi müşteri kuralını izler ve hazır görseller katlanır |
| `s15_neighborhood.cjs` | "Mahallende neler var?": seçili semtte 2 km içindeki işletmeler (mesafe, yürüme süresi, bugünkü boş saat, "Şu an açık", "Yeni"), süzgeçler ve "Tümünü gör"ün süzgeci taşıması, 2 km'de üçten az işletme varsa 5 km'ye genişleme, yalnızca şehir seçiliyken konum isteyen kart ve "Konumumu kullan" (en yakın semt kaydedilir, tam konum değil), telefonda sayfanın ekrandan geniş olmaması (alt menünün ekran dışına kayması hatası), Instagram (@rangorandevu): Profil menüsünde satır, Keşfet sonunda kart yalnızca uygulamada |
| `s16_push.cjs` | Telefon bildirimleri ve müşterilere duyuru: yönetici tüm müşterilere ya da seçtiklerine gönderir; uygulamada girişten sonra bir kez izin sorulur, telefon hesaba kaydedilir, bildirime dokununca sayfası açılır ve okundu olur, çıkışta kayıt silinir; izin kapalıysa Bildirimler sayfası nasıl açılacağını söyler; sitede hiçbir şey sorulmaz |

Çalıştırma (proje klasöründe):

```bash
npm i -g playwright && npx playwright install chromium   # bir kere
bash tests/e2e/run_all.sh
```

Betik geliştirme sunucusunu sahte Supabase adresiyle kendisi başlatır ve sonunda kapatır. Son satır `exit=0` ise
tüm senaryolar geçmiştir. Veritabanı testleri ayrıdır: `supabase/tests/run.sh`.
