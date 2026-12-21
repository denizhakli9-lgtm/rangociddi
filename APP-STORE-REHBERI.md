# Rango – App Store'da yayınlama rehberi (M1 MacBook ile)

Bu rehber, Rango'nun iPhone uygulamasını sıfırdan App Store'a çıkarmak için gereken her adımı sırayla anlatır.
Kodla ilgili hazırlıklar tamam: `ios/` projesi, izin metinleri, gizlilik bildirimi, çentik/klavye ayarları,
şikâyet/engelleme, yapay zekâ onayı ve uygulama içi hesap silme depoda hazır.
Senin yapacakların: Apple hesabı, veritabanı güncellemesi, Mac'te derleme, App Store Connect formları ve gönderim.

> **Depo herkese açık.** Bu dosyaya ya da başka bir dosyaya **şifre, demo hesap şifresi, Apple kimlik bilgisi yazma.**
> Bunlar yalnızca App Store Connect'teki ilgili kutulara girilir.

Süre tahmini: Apple üyelik onayı 1–3 gün (şirket hesabında D-U-N-S ile 1–2 hafta), senin işin 1 gün,
Apple incelemesi genelde 1–2 gün.

---

## Yeni sürüm: "Mahallende neler var?", Instagram ve mobil düzeltmeler (21 Aralık 2026)

Yeni yerel eklenti yok, veritabanı değişikliği yok; değişikliklerin hepsi uygulamanın içindeki sitede. Mağazadaki kullanıcıların görmesi için **yeni derleme** gerekir. Ayrıntılar: `YAYINLAMA-REHBERI.md` → "Mobil arayüz düzeltmeleri…".

**Mac'te:**
```bash
git pull && npm ci
```
```bash
VITE_GOOGLE_IOS_CLIENT_ID=<Google iOS istemci kimliği> IOS_VERSION=1.2.0 IOS_BUILD_NUMBER=<öncekinden büyük> npm run ios
```
- Sonra Adım 7 (Arşivle ve yükle) ve Adım 8 (TestFlight'ta dene). Telefonda özellikle dene:
  - Keşfet → üstteki konum → "Göztepe" ara ve seç → aşağıda "Mahallende neler var?" ve süzgeçler.
  - Profil → "Instagram'da takip edin" → Instagram açılıyor.
  - İşletme panelinde "Hizmet ekle" → "Açıklama" alanına dokun: pencere başlığı ve Kaydet ekranda kalmalı.
- App Store Connect → iOS App'in yanındaki **+** → `1.2.0` → derlemeyi seç.
- **Ekran görüntüleri:** eski görselleri sil, `magaza/ios/ekran-goruntuleri/` içindeki 8 görseli sırayla yükle (aşağıda "Ekran görüntüleri").
- **Başlık ve arama sonuçları (isteğe bağlı):** `magaza/ios/baslik-ve-arama/` içindeki iki görsel (aşağıda "Başlık ve arama sonuçları görselleri").
- **Simge:** App Store'daki simge derlemeden gelir, ayrıca yüklenmez. `assets/icon.png` (Google Play'deki gibi beyaz R ve beş renkli nokta) `npm run ios` ile derlemeye girer; TestFlight'ta derlemenin yanındaki simgeden kontrol et.

**Bu sürümdeki yenilikler (What's New) – Türkçe:**
```
Bu sürümde:
• Yeni "Mahallende neler var?" bölümü: Keşfet'te semtinize yakın işletmeler; mesafe, yürüme süresi ve bugünkü ilk boş saatle birlikte.
• "Bugün boş saat", "Şu an açık" ve "Yeni" süzgeçleri; "Tümünü gör" aramayı mesafeye göre sıralı açar.
• "Konumumu kullan" en yakın semtinizi bulur; tam konumunuz saklanmaz.
• Bizi Instagram'da takip edin: @rangorandevu (Profil sayfasında).
• Klavye açıkken pencereler, şehir seçimi ve sohbet ekranda kalır; Kaydet ve Gönder düğmeleri görünür.
• Hata düzeltmeleri ve iyileştirmeler.
```
**İngilizce (mağaza sayfasında İngilizce de varsa):**
```
In this version:
• New "What’s in your neighbourhood?" section on Discover: businesses near your area, with distance, walking time and today’s first free time.
• "Free today", "Open now" and "New" filters; "See all" opens search sorted by distance.
• "Use my location" finds your nearest area; your exact location is never stored.
• Follow us on Instagram: @rangorandevu (on your Profile page).
• With the keyboard open, sheets, the city picker and chat stay on screen, with Save and Send visible.
• Bug fixes and improvements.
```
Metinlerde Android ve Google Play geçmez (Apple başka platform adını kabul etmez). Mesafeler 5 km'ye kadar çıkabildiği için "yürüme mesafesi" denmiyor, satırda görünen yürüme süresi söyleniyor.

**İnceleme notlarına (Notes) ekle** (eski metnin başına; eski "New in this version" bloğunu bununla değiştir):
```
New in this version:
- "What's in your neighbourhood?" ("Mahallende neler var?") on the Discover (Keşfet) tab: businesses near the chosen area, with distance, walking time, today's first free time and filters.
- Instagram: Profile tab -> "Follow us on Instagram" ("Instagram'da takip edin"), opens @rangorandevu.

All businesses are in İzmir for now. To see the new section: on first launch the app asks for your city. Type "Göztepe" in the search field and choose "Göztepe" (İzmir province). You can change it later from the location link at the top of Discover. Then scroll down on Discover to "What's in your neighbourhood?".
"Use my location" only works inside Türkiye, so please pick Göztepe from the list instead.
To find the demo salon, search for "Rango Demo" in the "Ara" (Search) tab (test salons are hidden from the lists).
```
**Neden:** inceleyici Türkiye dışında. "Konumumu kullan" Türkiye dışında şehir bulamaz; yalnızca şehir seçerse bölüm işletme yerine konum kartı gösterir. Göztepe'de 5 km içinde 5 işletme var.

---

## Yeni sürüm: aranan hizmetin fiyatı, ilk boş saat, tarih/saat araması, paket önerisi (14 Aralık 2026)

Yeni yerel eklenti yok; değişiklikler uygulamanın içindeki sitede. Yine de mağazadaki kullanıcıların görmesi için **yeni derleme** gerekir.
Veritabanı 14 Aralık 2026'da güncellendi (`YAYINLAMA-REHBERI.md`), eski sürüm de çalışmaya devam ediyor.

**Mac'te:**
```bash
git pull && npm ci
```
```bash
VITE_GOOGLE_IOS_CLIENT_ID=<Google iOS istemci kimliği> IOS_VERSION=<yeni sürüm> IOS_BUILD_NUMBER=<öncekinden büyük> npm run ios
```
- `IOS_VERSION`: App Store Connect'te yayındaki sürümden büyük olmalı (ör. yayındaki 1.0.1 ise `1.1.0`).
  `IOS_BUILD_NUMBER`: App Store Connect → TestFlight'taki en büyük derleme numarasından büyük olmalı.
- Sonra Adım 7 (Arşivle ve yükle) ve Adım 8 (TestFlight'ta dene). Telefonda özellikle dene:
  - Ara → "Saç kesimi" → kartta "Saç Kesimi ₺550" (Sosa Barber Club), kartlarda "İlk müsait: …".
  - "Ne zaman?" → Bugün / Yarın + Akşam: liste değişiyor.
  - Fiyat filtresi ₺500 + "Saç kesimi": "En uygun fiyat: ₺550" ve "Fiyat filtresini kaldır".
  - Ara → "Rango Demo" → demo salon çıkıyor; ana sayfada ve aramada örnek işletmeler yok.
- App Store Connect → **+ Sürüm** (iOS) → yukarıdaki sürüm numarası → derlemeyi seç.

**Bu sürümdeki yenilikler (What's New) – Türkçe:**
```
Bu sürümde:
• Aradığınız hizmetin fiyatı kartta görünür, fiyat filtresi de bu fiyata göre çalışır.
• Her işletmenin gerçek ilk boş saati: "İlk müsait: Bugün 18:30".
• Tarih ve saatle arama: ör. "Bugün 17:00–20:00".
• Ayrı ayrı seçtiğiniz hizmetler bir pakette daha uygunsa paket önerilir.
• Yalnızca aramanızla ilgili kategoriler ve randevu alınabilen işletmeler listelenir.
• Hata düzeltmeleri ve iyileştirmeler.
```
**İngilizce (mağaza sayfasında İngilizce de varsa):**
```
In this version:
• Cards show the price of the service you searched for, and the price filter uses it.
• Each salon's real first free time: "First available: Today 18:30".
• Search by date and time, e.g. "Today 17:00–20:00".
• If services you picked separately are cheaper as a package, the package is suggested.
• Only relevant categories and bookable salons are listed.
• Bug fixes and improvements.
```

**İnceleme notlarına (Notes) ekle** (eski metnin başına; "search for it in the Ara tab" cümlesini bununla değiştir):
```
New in this version:
- Search shows the price of the searched service and each salon's first free time.
- Search by date and time: "Ne zaman?" (When?) on the search screen.
- Package suggestion in the cart when separately chosen services are cheaper as a package.

On first launch the app asks for your city: please choose "İzmir" (all salons are in İzmir for now).
To find the demo salon, search for "Rango Demo" in the "Ara" tab (test salons are hidden from the lists).
```
**Neden:** uygulama ilk açılışta şehir soruyor. İnceleyici başka bir şehir seçerse hiç işletme görmez; demo salon da artık listelerde değil, yalnızca adıyla ("Rango Demo") aranınca çıkıyor.

---

## Yeni sürüm: Google/Apple ile giriş, kampanyalar, kategoriler, ödeme sonrası mesajlaşma (7 Aralık 2026)

Bu sürüm **yeni bir derleme ister**, çünkü uygulamaya yerel giriş eklentisi (`@capgo/capacitor-social-login`) ve Sign in with Apple yetkisi eklendi. Eski sürüm yeni sunucuyla çalışmaya devam eder.

**Göndermeden önce, sırayla:**
1. `YAYINLAMA-REHBERI.md` → "Kampanyalar, hizmet kategorileri, ödeme sonrası mesajlaşma, Google/Apple ile giriş (7 Aralık 2026)" bölümündeki veritabanı, Edge Function ve **Apple, Google, Supabase panel ayarlarını** tamamla.
2. Mac'te:
   ```bash
   git pull && npm ci
   VITE_GOOGLE_IOS_CLIENT_ID=<Google iOS istemci kimliği> IOS_BUILD_NUMBER=<öncekinden büyük> npm run ios
   ```
   `npm run ios`, `Info.plist` içine Google URL şemasını yazar, `App.entitlements` dosyasını bağlar ve eklentiyi Swift Package Manager ile ekler.
3. Xcode → App target → **Signing & Capabilities**: listede **Sign in with Apple** görünmeli. Görünmüyorsa "+ Capability" ile ekle.
4. Gerçek iPhone'da dene:
   - Apple ile kayıt ol ("E-postamı gizle" seçeneğiyle de dene), çıkış yap, tekrar gir. Aynı hesap ve randevular görünmeli.
   - Aynısını Google ile dene.
   - Randevu sırasında girişe yönlendirildiğinde aynı hizmete ve adıma dönmeli.
   - Hesabı sil. Ayarlar → Apple Kimliği → Apple ile Giriş listesinden Rango kalkmalı.
5. Değişen `ios/App/App/Info.plist`, `project.pbxproj`, `App.entitlements` ve `CapApp-SPM/Package.swift` dosyalarını commit et. Gerçek istemci kimliği gizli değildir; Info.plist'te kalabilir.

**Apple kuralları:**
- **4.8 (Login Services):** Google ile girişin yanında Apple ile giriş de sunuluyor. Apple düğmesi Apple'ın renk ve logo kurallarına uygun (açık temada siyah, koyu temada beyaz) ve Google'dan önce. E-postayı gizleme desteklenir; ek form istenmez.
- **5.1.1(v) (hesap silme):** Apple ile açılmış hesap silinince Apple yetkisi sunucudan iptal edilir (`apple-revoke`).
- **App Privacy:** yeni veri türü yok. Google/Apple'dan yalnızca ad ve e-posta alınır; bunlar zaten "Contact Info → Name, Email Address" altında beyan edildi. Kampanya ve mesaj verisi mevcut "Purchase History" ve "Emails or Text Messages" kalemlerine girer. Formu değiştirmen gerekmez.

**Inceleme notlarına (Notes) ekle** (İngilizce):
```
New in this version:
- Sign in with Apple and Google for customers ("Apple ile devam et" / "Google ile devam et" on the sign-in screen).
  Hide My Email is supported. Deleting an account that signed in with Apple revokes the Apple token.
- Campaigns (discounts) shown per service on the salon page and in the payment summary.
- Chat with the salon opens after the deposit is paid: Randevularım > booking > "İşletmeye mesaj gönder".
  The existing demo booking already has an open chat; the demo salon takes no deposit, so new demo
  bookings do not open a new chat.
```

---

## Adım 1 – Apple Developer Program üyeliği (hemen başlat, onay bekletir)

**Bireysel mi, şirket mi?**

| | Bireysel (Individual) | Şirket (Organization) |
|---|---|---|
| App Store'da satıcı adı | Adın soyadın | "Rango Bilgisayar ve Yazılım…" |
| Gerekenler | Apple hesabı, kimlik | Tüzel kişilik, **D-U-N-S numarası**, şirket alan adlı e-posta (`@rango.com.tr` var), imza yetkisi |
| Süre | Genelde 1–2 gün | D-U-N-S yoksa 1–2 hafta daha |

- Şirket **Ltd./A.Ş. gibi tüzel kişiyse** → **Organization** önerilir. Mağazada şirket adı görünür, yasal metinlerle uyumlu olur.
  D-U-N-S numaranı Apple'ın sayfasından sorgula ya da ücretsiz al: https://developer.apple.com/support/D-U-N-S/
- **Şahıs şirketiysen** Apple seni bireysel sayar → **Individual**.
- Ücret: yıllık 99 USD (Türkiye'de TL karşılığı gösterilir). Yurt dışı internet alışverişine açık bir kart gerekir.

**Kayıt:**
1. Apple hesabında **iki adımlı doğrulama** açık olsun. Hesaptaki ad soyad, kimliğindekiyle aynı olmalı.
2. iPhone'a App Store'dan **Apple Developer** uygulamasını kur → **Account → Enroll Now**.
3. Kimlik doğrulaması (TC kimlik kartı olmazsa pasaport), açık adres, ödeme.
4. 24 saatte "Welcome" e-postası gelmezse: https://developer.apple.com/contact/ (Enrollment ID ile).
5. Onay gelince https://developer.apple.com/account adresinden **Team ID**'ni not et (10 karakter). Bu gizli bir bilgi değil. Rango'nunki `VYVFYV3996`; projeye işlendi.

---

## Adım 2 – Mac'i hazırla

1. **macOS'i güncelle:** Sistem Ayarları → Genel → Yazılım Güncelleme → en güncel **macOS Tahoe 26.x**. M1 bunu çalıştırır.
   Apple 28 Nisan 2026'dan beri yalnızca **Xcode 26 veya üstü** ile derlenen uygulamaları kabul ediyor. Capacitor 8 de en az Xcode 26 istiyor.
2. Mac App Store'dan **Xcode**'u kur (büyük dosya, uzun sürer). Bir kez aç, iOS bileşenlerini indirmesine izin ver.
   Xcode → Settings → **Accounts** → `+` → Apple hesabınla giriş yap.
3. Terminal'i aç (Spotlight: "Terminal"), komut satırı araçlarını seç:
   ```bash
   sudo xcode-select -s /Applications/Xcode.app
   ```
4. **Node.js 22 LTS**'i kur: https://nodejs.org (macOS Installer, .pkg).
5. Projeyi indir (GitHub'a giriş ister):
   ```bash
   cd ~/Documents && git clone https://github.com/denizhakli9-lgtm/rangociddi.git && cd rangociddi
   ```
6. `.env` dosyası sitedekiyle aynı olmalı (`MOBIL-REHBERI.md` 1. bölüm). Yoksa varsayılan değerler kullanılır; yine de koy.

---

## Adım 3 – Veritabanı ve sunucu (uygulamayı göndermeden ÖNCE)

Yeni özellikler (şikâyet/engelleme, yapay zekâ onayı, hesap silme talebi) iki yeni migration ister. İkisi de **yalnızca ekleme** yapar; yayındaki site etkilenmez.

**28 Kasım 2026'da yapıldı** (Frankfurt projesi, Supabase bağlantısıyla):

1. ✅ `supabase/migrations/20261127140000_content_reports_and_chat_blocks.sql`
2. ✅ `supabase/migrations/20261127150000_support_ai_consent_and_deletion_requests.sql`
3. ✅ **support-ai** Edge Function'ı yeniden yayınlandı (sürüm 3; yayındaki dosya depodakiyle bayt bayt aynı).
4. ✅ Supabase → Advisors → Security: yeni tablolar için uyarı yok (yalnızca `private` şemasındaki PayTR tabloları için bilinen 3 bilgi notu).
5. Bu dal `main`'e alınıp site yayınlanır. Uygulama ile site aynı kodu kullanır; App Review site üzerinden de bakabilir.

Uygulamadan önce kontrol edildi: değiştirilen fonksiyonlar (`send_appointment_message`, `run_retention`,
`support_claim_ai`, `support_action`) ve `appointment_messages` okuma kuralı canlıdaki hâlleriyle aynı temelden geliyor;
eski sürümler (Play'deki Android 1.45 ve eski site) çalışmaya devam ediyor. Onları kullananların destek konuşmaları
yapay zekâ yerine doğrudan bir kişiye gider.

Sonra:
- En az bir yönetici **Yönetim → Şikâyetler** sayfasına her gün baksın. Apple şikâyetlere **24 saat** içinde işlem yapılmasını bekliyor; Kullanım Koşulları artık bunu taahhüt ediyor.
- **Yönetim → Hesap silme talepleri**: işletme/yönetici silme talepleri en geç 30 gün içinde sonuçlandırılır.
- Kullanım Koşulları'na madde eklendiği için `src/lib/legal.ts` içindeki `LEGAL_VERSIONS.terms` ve `LEGAL_UPDATED_AT` değerlerini güncellemeyi düşün.

---

## Adım 4 – App Review'un uygulamayı deneyebilmesi (en sık ret sebebi)

Apple inceleme ekibi uygulamada **bir randevuyu baştan sona alabilmeli.** Şu an durum:
- Canlı veritabanında 24 işletmenin **19'u "Örnek işletme / randevu alınamaz"**, kategorilerin çoğu **"Yakında"**. İnceleme ekibi bunu yarım içerik (kural 2.1) sayabilir.
- Ödeme **canlı modda** (PayTR). İnceleme ekibi gerçek kartla ödeme yapmaz; gerçek bir salona sahte randevu da düşmemeli.

**28 Kasım 2026'da yapıldı:**
1. ✅ **Demo işletme "Rango Demo Kuaför"** (`rango-demo-kuafor`, Kuaför, Alsancak / İzmir): onaylı, **kapora 0**, otomatik onay;
   4 hizmet (Saç Kesimi, Fön, Saç Boyama, Sakal Tıraşı), 2 çalışan, Pzt–Cmt 09:00–20:00. Açıklamasında gerçek bir salon
   olmadığı yazıyor. `TEST_BUSINESS_SLUGS` içinde olduğu için ana sayfa listelerinde ve SEO sayfalarında görünmez;
   **Ara** sekmesinde adıyla bulunur. Fotoğrafı yok (sektör görseli gösterilir); istersen işletme panelinden ekleyebilirsin.
2. ✅ **İki demo hesap** (e-postası onaylı, süresi dolmayan): `appreview.musteri@rango.com.tr` (müşteri) ve
   `appreview.isletme@rango.com.tr` (demo işletmenin sahibi). **Şifreler bu depoda yok**; yalnızca App Store Connect'e yazılır.
   Müşteri hesabıyla 3 Aralık 2026 11:00 için onaylı bir Saç Kesimi randevusu alındı ve iki taraf birer mesaj yazdı
   (inceleyici sohbeti, şikâyeti ve engellemeyi görebilsin).
3. ✅ **19 örnek işletme gizlendi** (`owner_id IS NULL`, durum `suspended`). Geri açmak için:
   `UPDATE businesses SET status = 'approved' WHERE owner_id IS NULL AND status = 'suspended';`
   Hizmeti olmayan gerçek işletmeler (ör. hizmet eklenmemiş onaylı işletmeler) listede boş görünür; hizmet eklenene kadar
   gizlemeyi düşün. Boş kategorileri ("Yakında") listede alta al ya da gizle.
4. **İletişim bilgisi:** `src/lib/legal.ts` → `COMPANY.address` açık adresle dolduruldu (28 Kasım 2026); `phone` hâlâ boş.
   Apple'ın **Support URL** kuralı açık adres, e-posta ve telefon istiyor. Bir telefon numarası da yaz.
   Bunlar https://rango.com.tr/yasal/kunye sayfasında görünür; o adres Support URL olarak kullanılacak.

---

## Adım 5 – Uygulamayı Mac'te derle ve dene

```bash
npm ci
```
```bash
npm run ios
```
Bu komut siteyi derler; `ios/` projesini hazırlar (simge, açılış ekranı, izin metinleri, gizlilik bildirimi, sürüm) ve Xcode'u açar.
Rango'nun Team ID'si (`VYVFYV3996`) projeye işlendi; ayrıca yazman gerekmez. Xcode'da **App** projesi → **App** hedefi →
**Signing & Capabilities** altında "Automatically manage signing" işaretli ve **Team** Apple hesabın olmalı; Xcode bir kez
Apple hesabınla giriş yapmanı isteyebilir (Xcode → Settings → Accounts). Bundle Identifier `tr.com.rango.app` olmalı, **değiştirme**.

**Simülatörde dene:** Xcode üst çubuğunda cihaz olarak **iPhone 17 Pro Max**'i seç → ▶ (Run).
**Kendi iPhone'unda dene (önerilir):** iPhone'u kabloyla bağla. iPhone'da Ayarlar → Gizlilik ve Güvenlik → **Geliştirici Modu**'nu aç. Xcode'da cihazı seç → ▶.

Kontrol listesi. Hepsini en az bir kez dene:
- [ ] Üst başlık saat/Dynamic Island'ın altında, alt sekme çubuğu ana ekran çizgisinin üstünde. Açılışta siyah şerit yok.
- [ ] Bir forma dokununca ekran **yakınlaşmıyor**. Klavye açılınca alt çubuklar gizleniyor, kapanınca geri geliyor.
- [ ] Ekranın sol kenarından sağa kaydırınca bir önceki sayfaya dönülüyor.
- [ ] "Konumumu kullan": izin penceresi çıkıyor, yükleniyor simgesi takılı kalmıyor. "İzin Verme" deyince Ayarlar'a yönlendiren mesaj çıkıyor.
- [ ] İşletme sayfası → **Yol tarifi al** → Apple Haritalar açılıyor. **Paylaş** → iPhone paylaşım menüsü açılıyor.
- [ ] Yasal metin linki uygulama içi tarayıcıda açılıyor; **Bitti** deyince saat/pil simgeleri okunur kalıyor.
- [ ] Demo müşteriyle randevu al → onay ekranı → **Takvime ekle** çalışıyor.
- [ ] (Test kartıyla, test modunda) PayTR ödemesi → sayfa kapanıyor ya da **Bitti** sonrası onay ekranına geçiliyor.
- [ ] İşletme hesabıyla kapak fotoğrafı: **Fotoğraf Çek** (kamera izni soruluyor, uygulama kapanmıyor) ve **Fotoğraf Arşivi**. Büyük iPhone fotoğrafı da yükleniyor.
- [ ] Bir yorumda **Şikâyet et**, randevu sohbetinde mesaj bayrağı ve **Engelle / Engeli kaldır** çalışıyor. Şikâyet yönetimde görünüyor.
- [ ] Yardım ve Destek → konuşma başlat → **yapay zekâ onay penceresi** çıkıyor. "Hayır" seçilince yapay zekâ yanıt vermiyor.
- [ ] Profil → Verilerim ve gizlilik → **Verilerimin kopyasını al** paylaşım menüsünü açıyor. **Hesabımı sil**: müşteride hemen siliyor, işletmede talep oluşturup oturumu kapatıyor.
- [ ] Koyu tema ve İngilizce (EN) seçenekleri düzgün.

---

## Adım 6 – App Store Connect'te uygulama kaydı

https://appstoreconnect.apple.com

1. **Business** (Agreements): bekleyen sözleşmeyi kabul et. Uygulama ücretsiz ve uygulama içi satış yok; ücretli uygulama sözleşmesi, banka ve vergi formu **gerekmez**.
2. **Apps → `+` → New App:**
   - Platform: **iOS**
   - Name: **Rango** (alınmışsa `Rango: Kuaför & Berber Randevu`. Telefonda simgenin altında yine "Rango" yazar.)
   - Primary Language: **Turkish**
   - Bundle ID: **tr.com.rango.app** (Xcode'da ilk derlemeden sonra listede çıkar; çıkmazsa developer.apple.com → Identifiers'dan ekle)
   - SKU: `rango-ios-001` (sana özel, değişmez, mağazada görünmez)
   - User Access: Full Access
3. **App Information:**
   - Category: **Lifestyle** (birincil), **Business** (ikincil)
   - Content Rights: üçüncü taraf içerik yok. İşletme fotoğrafları işletmelerin kendi yüklemesi; "does not contain…" seçeneğini işaretle.
   - Age Rating → **Edit**: dürüstçe cevapla. **User-Generated Content: Evet** (yorumlar, işletme yanıtları, fotoğraflar, mesajlaşma).
     Şiddet, kumar, alkol, tıbbi içerik: **Hayır**. **Unrestricted Web Access: Hayır.** Sonuç büyük olasılıkla 13+ ya da benzeri çıkar; sorun değil.
4. **Pricing and Availability:** Ücretsiz. **Availability: yalnızca Türkiye.** AB ülkeleri seçilirse kişisel adres/telefon AB sayfalarında yayınlanır (DSA).
   **Apple silicon Mac** ve **Apple Vision Pro**'da sunma seçeneklerinin işaretini kaldır.
5. **Business → Compliance (DSA):** trader durumu sorulur. Yalnızca Türkiye'de dağıtıyorsan **AB'de trader değilim** seçeneği uygundur.

### Mağaza metinleri (Türkçe, 1.0 sürüm sayfası)

**Subtitle (30 karakter):**
```
Kuaför, berber, güzellik
```

**Promotional Text (170 karakter, inceleme olmadan değiştirilebilir):**
```
İzmir'deki kuaför, berber ve güzellik salonlarını keşfedin; hizmetleri ve fiyatları karşılaştırın, uygun saati seçip saniyeler içinde randevunuzu alın.
```

**Description:**
```
Rango ile kuaför, berber ve güzellik randevusu almak telefon trafiği olmadan, birkaç dokunuşla biter.

İzmir'deki salonları keşfedin
• Kuaför, berber, manikür-pedikür, cilt bakımı, spa ve masaj işletmelerini tek yerde görün.
• "Konumumu kullan" ile size en yakın salonları mesafeye göre sıralayın.
• Hizmetleri, fiyatları, çalışanları, çalışma saatlerini ve müşteri yorumlarını inceleyin.

Saatinizi seçin, randevunuz hazır
• Hizmeti ve dilerseniz çalışanı seçin, uygun saatlerden birine dokunun.
• Kapora isteyen işletmelerde ödemeyi güvenli PayTR ödeme sayfasıyla yapın.
• Randevularınızı tek ekranda görün, takviminize ekleyin, işletmeyle mesajlaşın.

İşletmeniz için
• Salonunuzu Rango'ya ekleyin; hizmetlerinizi, çalışanlarınızı ve saatlerinizi yönetin.
• Gelen randevuları onaylayın, takviminizi ve kazançlarınızı takip edin.

Güven ve gizlilik
• Uygunsuz içerikleri tek dokunuşla şikâyet edebilir, rahatsız eden kullanıcıları engelleyebilirsiniz.
• Reklam veya izleme yoktur. Hesabınızı ve verilerinizi uygulama içinden silebilirsiniz.

Rango şu anda İzmir'de hizmet veriyor.
```

**Keywords (en fazla 100 bayt; Türkçe harfler 2 bayt sayılır, virgülle, boşluksuz):**
```
kuaför,berber,randevu,güzellik,manikür,pedikür,cilt bakımı,spa,masaj,salon,izmir,saç,sakal
```

- **Support URL:** `https://rango.com.tr/yasal/kunye` (önce Adım 4.4'teki adres/telefonu doldur)
- **Marketing URL:** `https://rango.com.tr`
- **Privacy Policy URL** (App Privacy bölümünde): `https://rango.com.tr/yasal/aydinlatma-metni`
- **Copyright:** `2026 Rango Bilgisayar ve Yazılım Şirketi`

### Ekran görüntüleri

`magaza/ios/ekran-goruntuleri/` klasöründe 8 hazır görsel var (21 Aralık 2026). Hepsi **1320 × 2868** (6,9" iPhone), PNG, saydamlık yok.
Üstte başlık, ortada iPhone çerçevesinde uygulamanın gerçek iOS görünümü (İzmir / Göztepe, canlı veriler), 01–06 ve 08'de bir öğe büyütülüp öne çıkarılmış.
Ekranlar `main`'deki güncel arayüzden alındı: "Mahallende neler var?" bölümü, ilk boş saatleri gösteren kartlar ve yeni hizmet listesi. Bu yüzden görseller bu arayüzü taşıyan sürümle (mobil arayüz düzeltmeleri, "Mahallende neler var?" ve Instagram, `YAYINLAMA-REHBERI.md`) yüklenir; yayındaki 1.1.0'da bu bölüm yok, görselleri de zaten kilitli.
Metinler Google Play görselleriyle (`magaza/android/ekran-goruntuleri/`) aynı, tek fark 02: burada "Mahallende neler var?" ekranı, Play'de işletme kartları ("İlk boş saati kartta gör"; ikisi de yakındaki işletmeleri ve ilk boş saati anlatıyor, App Store'da yeni bölüm öne alındı). Apple başka platformun cihaz görselini kabul etmediği için Android çerçeveli Play görselleri burada kullanılmaz.
Konum Göztepe, çünkü "Mahallende neler var?" seçili semtin 5 km'sine kadar bakar: çekim günü Göztepe'nin çevresinde 5 işletme vardı, Alsancak'ın yalnızca 1. 02'nin başlığı ("Hem yakın hem müsait") bu yüzden "yürüme mesafesi" demiyor: 2 km'de üçten az işletme olduğunda bölüm 5 km'ye genişliyor.
01'in sloganı ("Hayat yoğun, randevu kolay") bilerek tek bir sektörün adını anmaz; alt yazısı ("Kuaförden masaja, manikürden kişisel gelişime") yalnızca bugün uygulamada randevu alınabilen kategorileri sayar. Sağlık, spor, eğitim ve evcil hayvanda henüz randevu alınabilecek işletme yok (uygulama sağlık, spor ve evcil hayvanı "yakında" gösteriyor; eğitimde eğitmen kaydı açık); bunları mağaza görsellerinde "var" diye gösterme: mağaza metni uygulamada olmayan bir şeyi vaat ederse Apple 2.3 maddesinden reddeder.
08 hizmet verenlere seslenir: "Katılmak ücretsiz" doğru (üyelik ya da aylık ücret yok), ama "hizmet vermek ücretsiz" deme: tamamlanan randevulardan komisyon alınıyor.

| Sıra | Dosya | Üst yazı | Başlık | Büyütülen yer |
|---|---|---|---|---|
| 1 | `01-kesfet.png` | Keşfet | Hayat yoğun, randevu kolay | kategori düğmeleri |
| 2 | `02-mahallende.png` | Çevrende | Hem yakın hem müsait | "Mahallende neler var?" listesinin ilk satırı (uzaklık, bugünkü ilk boş saat) |
| 3 | `03-arama.png` | Ara | Aradığın hizmeti hemen bul | "Saç kesimi" aramasında işletme kartı |
| 4 | `04-isletme.png` | İşletme sayfası | Gitmeden önce her şeyi bil | ilk müsait saat satırı |
| 5 | `05-hizmetler.png` | Hizmetler | Fiyatlar baştan belli | süre, fiyat ve kapora |
| 6 | `06-saat-sec.png` | Randevu | Boş saati seç, randevun hazır | boş saatler |
| 7 | `07-arama-koyu.png` | Koyu tema | Gece de göz yormaz | (büyüteç yok) |
| 8 | `08-isletme-ol.png` | Hizmet verenler için | İşinde iyiysen, yerin Rango’da | işletme kaydının üç adımı |

**Yükleme:** Görseller yalnızca düzenlenebilir bir sürümde değişir. Yeni sürümü aç: App Store Connect → Apps → Rango → sol menüde **iOS App** yanındaki **+** → sürüm numarası (ör. 1.2.0). Apple önceki sürümün görsellerini yeni sürüme kopyalar.
Yeni sürümün sayfasında **Previews and Screenshots** → **iPhone 6.9" Display**: eski görsellerin her birinin üstüne gelip çarpıya bas, sonra yeni 8 görseli tabloda yazan sırayla kutuya sürükle (sırayı sürükleyerek değiştirebilirsin). Aynı sayfada derlemeyi seç (7. adım), **Add for Review** → **Submit to App Review**.
Daha küçük iPhone ekranları için Apple 6,9" görsellerini kendisi küçültür. iPad görseli gerekmez; uygulama yalnızca iPhone için.

**Sürüm incelemedeyse ("Waiting for Review" / "In Review"):** görseller yalnızca sürüm düzenlenebilir durumdayken değişir, yani kutu kilitlidir.
Önce gönderimi geri çek: sol menüde **App Review** → **Submissions** altında gönderimi aç → sayfanın altındaki **Cancel Submission**
(Account Holder, Admin ya da App Manager rolü gerekir). Sürüm yeniden düzenlenebilir olur: görselleri değiştir → **Add for Review** → **Submit to App Review**.
Derleme aynı kalır, inceleme sırası baştan başlar (genelde 1 gün içinde sonuçlanır). Onaylanmış bir sürümün görselleri değiştirilemez; o zaman bir sonraki sürümle yüklenir.

**Yeniden üretmek:** `magaza/uret/` içindeki betikler görselleri yeniden üretir: önce `yakala.cjs ios` uygulamadan ham ekranları alır, sonra `birlestir-ios.cjs` çerçeve ve başlıkları ekler (kurulum ve komutlar `yakala.cjs`'nin başında). Kaydırma payları ve büyüteçlerin kırpma değerleri 21 Aralık çekimine göre elle ayarlandı. İki betik de kusurları kendisi yazar: `yakala.cjs` başlığın ya da alttaki çubukların kestiği yazıları `KESİLEN`, `birlestir-ios.cjs` büyüteç kenarının kestiği ya da kenara yapışan yazıları `UYARI` diye. Yeni çekimden sonra bunları gider, her görseli açıp büyüteçlerin doğru öğeyi gösterdiğini de kontrol et (ayrıntı `birlestir-ios.cjs`'nin başında).

### Başlık ve arama sonuçları görselleri

iOS 27 ile (Ekim 2026) ürün sayfasına iki isteğe bağlı görsel geldi: sayfanın en üstündeki geniş **başlık** ve aramada ekran görüntülerinin yerine çıkan **arama sonucu** görseli. Yüklenmezse aramada ekran görüntüleri görünür.
`magaza/ios/baslik-ve-arama/` klasöründe hazır (21 Aralık 2026), hepsi PNG, saydamlık yok:

| Dosya | Yer | Boyut | Ne gösteriyor |
|---|---|---|---|
| `baslik.png` (Türkçe), `baslik-en.png` (İngilizce) | Başlık | 3840 × 1646 | Koyu zeminde seçili "14:00" saati, "Boş saati gör, randevunu al." ("See an open slot, book it."), altında simgedeki beş renkli nokta |
| `arama-sonuclari.png`, `arama-sonuclari-en.png` | Arama Sonuçları | 3840 × 2560 | "Çevrende / Hem yakın hem müsait" ("Around you / Close by, open today.") ve "Mahallende neler var?" ekranı (02 numaralı ekran görüntüsüyle aynı aile) |

**Apple'ın kuralları** ([Creative assets specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/creative-assets-specifications/), [Asset best practices](https://developer.apple.com/app-store/asset-best-practices/)):
- Başlık 21:9, 3840 × 1646, PNG. Önemli her şey ortadaki 1646 × 661 piksellik "güvenli alanda" olmalı (x 1097, y 493); cihazlar görselin farklı yerlerini kırpar. Başlık kutusu 5244 × 2950'lik "evrensel" görseli de kabul eder.
- Arama sonucu 3:2, en az 1920 × 1280, en çok 3840 × 2560, PNG ya da JPEG. Güvenli alan ortadaki 2168 × 1030 (x 836, y 765).
- Saydamlık olamaz. Fiyat, indirim, internet adresi, telif işareti, başka platformların logoları, doğrulanamayan ödül iddiaları olamaz; 4+ yaş sınırına uymalı. Yazı varsa kısa olmalı ve uygulamanın her dili için ayrı yüklenmeli.
- App Review inceler. Uygulama yayındaysa onaylanmış görseller yeni sürüm göndermeden de değiştirilebilir (Asset Library → tek başına gönderim).

**Yükleme:** sürüm sayfasında **Ürün Sayfası Bilgileri** → **Başlık ve Arama Sonuçları** sekmesi:
1. Sağ üstteki dil seçicide **Türkçe** seçiliyken **Başlık** kutusuna `baslik.png`, **Arama Sonuçları** kutusuna `arama-sonuclari.png` sürükle.
2. **Önizleme** düğmesiyle iPhone ve iPad'de, dikey ve yatayda nasıl göründüğüne bak.
3. Dil seçicide **English** seç, `-en` dosyalarını aynı kutulara yükle. (İngilizce arama görselinde telefon ekranı Türkçe; yalnızca başlık yazısı İngilizce.)
4. **Kaydet**. Görseller sürümle birlikte incelemeye gider.

**Yeniden üretmek:** `node magaza/uret/birlestir-baslik.cjs`, `yakala.cjs ios`'un ham ekranlarından dört görseli de üretir (ayrıntı ve denetimler betiğin başında). Yeni çekimden sonra arama görselindeki büyütecin ve listenin yerini kontrol et.

### App Privacy (Uygulama Gizliliği) cevapları

Uygulamanın içindeki gizlilik bildirimi (`scripts/ios/PrivacyInfo.xcprivacy`) bu cevaplarla birebir aynı.
"Do you or your third-party partners collect data from this app?" → **Yes**. "Used for tracking?" → **No** (hiçbirinde).

| Veri türü | Toplanıyor | Kimliğe bağlı | Amaç |
|---|---|---|---|
| Contact Info → Name, Email Address, Phone Number | Evet | Evet | App Functionality |
| Contact Info → Physical Address (işletme adresi) | Evet | Evet | App Functionality |
| Location → Coarse Location (müşterinin semti) | Evet | Evet | App Functionality |
| Location → Precise Location (işletmenin harita pini) | Evet | Evet | App Functionality |
| Financial Info → Payment Info (işletmenin IBAN'ı) | Evet | Evet | App Functionality |
| Financial Info → Other Financial Info (kazanç, komisyon) | Evet | Evet | App Functionality |
| Purchases → Purchase History (randevu/ödemeler) | Evet | Evet | App Functionality |
| Identifiers → User ID | Evet | Evet | App Functionality |
| User Content → Photos or Videos (işletme fotoğrafları) | Evet | Evet | App Functionality |
| User Content → Emails or Text Messages (randevu sohbeti) | Evet | Evet | App Functionality |
| User Content → Customer Support (destek; onayla OpenAI'ye) | Evet | Evet | App Functionality |
| User Content → Other User Content (yorumlar, notlar, favoriler) | Evet | Evet | App Functionality |
| Other Data → Other Data Types (isteğe bağlı cinsiyet) | Evet | Evet | App Functionality |

Diğer her şey (sağlık, kişiler, arama geçmişi, tarama geçmişi, cihaz kimliği, reklam verisi, çökme/analitik…) → **toplanmıyor**.
Kart numarası PayTR'nin sayfasında girilir; Rango toplamaz.

---

## Adım 7 – Arşivle ve yükle

1. Kodda değişiklik olduysa:
   ```bash
   npm run ios
   ```
2. Xcode üst çubuğunda cihaz: **Any iOS Device (arm64)**.
3. **Product → Archive.** Bitince **Organizer** açılır.
4. Arşivi seç → **Distribute App** → **App Store Connect** → **Distribute**. Otomatik imzalama ve sembol yükleme açık kalsın.
5. 10–30 dakika içinde "processing completed" e-postası gelir. Uyarı e-postası (ITMS-…) gelirse içeriğini bana ilet.
   İstersen Organizer'da arşive sağ tıklayıp **Generate Privacy Report** ile gizlilik raporunu da kontrol et.

**Sonraki her yüklemede** derleme numarasını artır (aynı numara ikinci kez kabul edilmez):
```bash
IOS_BUILD_NUMBER=2 npm run ios
```
Yeni sürüm (ör. 1.0.1) için `IOS_VERSION=1.0.1 IOS_BUILD_NUMBER=3 …`.

---

## Adım 8 – TestFlight'ta dene

1. App Store Connect → uygulama → **TestFlight** → **Internal Testing** → `+` → grup oluştur, kendini ekle, derlemeyi seç.
2. iPhone'a **TestFlight** uygulamasını kur → daveti kabul et → Rango'yu yükle.
3. Adım 5'teki kontrol listesini gerçek mağaza derlemesinde bir kez daha geç. PayTR ve konumu mutlaka gerçek telefonda dene.

---

## Adım 9 – İncelemeye gönder

Sürüm sayfasında (iOS App 1.0):
- **Build:** TestFlight'ta denediğin derlemeyi seç.
- **App Review Information → Sign-in required:** demo **müşteri** hesabının e-posta/şifresi.
- **Contact Information:** adın, telefonun, e-postan (Apple ulaşamazsa reddeder).
- **Notes** (İngilizce yaz; şifreleri buraya da yazabilirsin, burası gizli):

```
Rango is a booking marketplace for hair, barber and beauty salons in İzmir, Türkiye.
The UI is Turkish by default; tap "EN" in the top bar to switch to English.

Demo accounts (non-expiring):
- Customer (Sign-in section above): browse, book "Rango Demo Kuaför" (search for it in the "Ara" tab), see bookings and chat.
- Business owner: appreview.isletme@rango.com.tr / <şifre> – manages the demo salon (services, staff, hours, calendar).
Browsing salons works without an account (tap "Atla" / "Browse without an account").

Booking: the demo salon takes no deposit, so a booking is confirmed without payment.
Some salons ask for a deposit; it is paid by card on PayTR's secure page (Turkish payment provider)
and is for an in-person service at the salon (guideline 3.1.3(e)), so In-App Purchase does not apply.

User-generated content (guideline 1.2): reviews, owner replies, business pages and chat messages
can be reported with "Şikâyet et / Report"; users can block each other in the booking chat
("Engelle / Block"). Reports reach our moderators, who act within 24 hours (Terms, section 4).

Support chat: messages are sent to an AI assistant (OpenAI) only after the user gives explicit
in-app consent; otherwise they go to a human agent.

Account deletion: Profile > Verilerim ve gizlilik > Hesabımı sil. Customer accounts are deleted
immediately; business accounts start the deletion in-app and it is completed within 30 days.

Native features: location (nearest salons; the business owner's shop pin), native share sheet,
Apple Maps directions, add to calendar, photo upload with camera/library, edge-swipe back.
Admin and field-staff tools are internal and not part of the reviewed experience.
```
- **Version Release:** ilk sürüm için **Manually release this version**. Onay gelince yayın düğmesine sen basarsın.
- **Add for Review → Submit.**

---

## Ret gelirse

Apple'ın mesajını (Resolution Center) olduğu gibi bana ilet. Sık görülenler ve hazır karşılıkları:

| Kural | Neden | Yapılacak |
|---|---|---|
| 2.1 Information Needed / Completeness | Demo hesap çalışmadı, randevu alınamadı | Hesapları ve demo işletmeyi kontrol et, notu netleştir |
| 4.2 Minimum Functionality ("web sitesi kopyası") | Uygulama siteye çok benziyor | Sıradaki adım **anlık bildirimler** (randevu onayı, hatırlatma, yeni mesaj). Yanıtta mevcut yerel özellikleri listele |
| 1.2 UGC | Şikâyet/engelleme bulunamadı | Nerede olduklarını ekran görüntüsüyle yanıtla |
| 5.1.1 | İzin metni belirsiz ya da üyelik zorunlu görünüyor | Metinler hazır; gerekirse birlikte değiştiririz |
| 2.3 Metadata | Ekran görüntüsü/metin uygulamayla uyuşmuyor | Görüntüleri güncel derlemeden yeniden al |
| 5.1.2(i) "çerez topluyorsunuz ama ATT kullanmıyorsunuz" | Uygulamada çerez bildirimi görüldü (1.0 (1), Aralık 2026) | Uygulamada çerez bildirimi ve "Çerez Politikası" bağlantısı artık gösterilmiyor (yalnızca sitede). Uygulamanın kendi tarayıcı penceresinde açtığı site sayfaları (sözleşmeler, işletme sayfası) `?app=1` ile açılır ve onlarda da gösterilmez. App Privacy'de "tracking: No" kalmalı; ATT **eklenmez**. Yeni derleme yükle ve Resolution Center'a izleme yapılmadığını açıklayan yanıtı yaz |

---

## Sonraki adımlar (isteğe bağlı)

- **Anlık bildirimler** (APNs): 4.2 riskini en çok azaltan özellik; ilk sürümden sonra eklenebilir.
- **Universal Links:** `rango.com.tr` linklerinin (e-posta onayı, şifre sıfırlama, paylaşılan işletme linkleri) doğrudan uygulamada açılması.
  Team ID'yi verince siteye `/.well-known/apple-app-site-association` dosyasını ve uygulamaya Associated Domains ayarını ekleriz.
- **GitHub'dan otomatik TestFlight yüklemesi:** App Store Connect API anahtarıyla, Android'deki gibi. İlk elle yüklemeden sonra kurulabilir.

---

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| Xcode "Missing package product" / paketler çözülmüyor | Önce `npm ci` ve `npm run ios`; olmazsa Xcode → File → Packages → **Reset Package Caches** |
| "No Account for Team" / "Signing requires a development team" | Xcode → Settings → Accounts'ta giriş yap, Signing & Capabilities'te Team seç |
| "Failed to register bundle identifier" | `tr.com.rango.app` başka bir hesapta kayıtlı olabilir; bana yaz |
| Yüklemede "Redundant Binary" / build number hatası | `IOS_BUILD_NUMBER`'ı artır |
| ITMS-90683 (Missing purpose string) | `scripts/ios-prepare.mjs` içindeki izin metinlerine bak; e-postayı bana ilet |
| ITMS-91053 (privacy manifest) | `scripts/ios/PrivacyInfo.xcprivacy`'ye istenen API nedeni eklenir; e-postayı bana ilet |
| Uygulama açılışta beyaz/siyah ekranda kalıyor | `npm run ios` çalıştırılmadan Xcode'dan derlenmiş olabilir (web dosyaları kopyalanmamış) |
