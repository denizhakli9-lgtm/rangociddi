# Rango – Mobil Uygulama Rehberi (Android & iOS)

Rango'nun mobil uygulaması **Capacitor** ile yapılır. Sitenin React kodu (`src/`) olduğu gibi telefona gömülür.
Site ile uygulama **aynı kodu** kullanır: bir şeyi düzelttiğinde ikisinde birden düzelir.

Uygulama kimliği: **`tr.com.rango.app`** (`capacitor.config.ts`). Mağazaya yüklendikten sonra değiştirilemez.

**iPhone / App Store için adım adım rehber: [`APP-STORE-REHBERI.md`](APP-STORE-REHBERI.md).** Bu dosyadaki iOS notları özet niteliğindedir.

---

## 0. Bir kerelik hazırlık

| Ne | Neden | Nereden |
|---|---|---|
| Node.js 22 | Kodu derlemek için | nodejs.org |
| Android Studio | Android uygulamasını derlemek için | developer.android.com/studio |
| Mac + Xcode (yalnızca iOS) | iPhone uygulaması için zorunlu | Mac App Store |
| Google Play Console hesabı | Play Store'a yüklemek için (tek seferlik 25$) | play.google.com/console |
| Apple Developer hesabı | App Store'a yüklemek için (yıllık 99$) | developer.apple.com |

> Mac'in yoksa iOS derlemesini bulut servisleriyle (Ionic Appflow, Codemagic vb.) yapabilirsin. Android'i Windows'ta yaparsın.

---

## 1. Kurulum (proje klasöründe, bir kere)

```bash
npm install
```

Bu komut Capacitor paketlerini yükler ve `package-lock.json` dosyasını günceller.
**Güncellenen `package-lock.json` dosyasını GitHub'a da gönder.** Yoksa Hostinger'daki site derlemesi hata verebilir.

`.env` dosyası sitedekiyle aynı olmalı: `VITE_SUPABASE_URL` ve projenin `sb_publishable_` ile başlayan anahtarı. Anahtar `VITE_SUPABASE_PUBLISHABLE_KEY` ya da eski adıyla `VITE_SUPABASE_ANON_KEY` değişkenine yazılabilir. `.env` yoksa `vite.config.ts` içindeki varsayılan değerler kullanılır (o da `sb_publishable_` anahtarı).
Uygulamaya hiçbir yoldan eski (legacy) JWT anahtarı giremez. `.env`'de Rango projesinin eski anahtarı kalmışsa derleme yerine yayınlanabilir anahtarı kullanır ve `[rango] UYARI` yazar; yine de `.env`'yi güncelle. Başka bir projenin eski anahtarı ya da gizli bir anahtar varsa `npm run android` / `npm run ios` hata verip durur.
İstersen `VITE_SITE_URL=https://rango.com.tr` de ekleyebilirsin. Eklemezsen bu adres zaten varsayılan.

Sonra telefon projelerini oluştur:

```bash
npx cap add android
npx cap add ios        # yalnızca Mac'te
```

`android/` git'te tutulmaz; her derlemede `scripts/android-prepare.mjs` ile yeniden oluşturulur (bkz. 3b). `ios/` ise git'te **hazır** durur (Xcode imza ayarını orada saklar). `npx cap add ios` çalıştırmana gerek yok: `npm run ios` her seferinde `scripts/ios-prepare.mjs` ile projeyi günceller.

---

## 2. Konum izni (bir kere, zorunlu)

Uygulama "Konumumu kullan" düğmesi için telefonun konumunu kullanır.

**Android:** `android/app/src/main/AndroidManifest.xml` dosyasında, `</manifest>` satırının hemen üstüne ekle:

```xml
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
```

**iOS:** elle bir şey ekleme. Konum (`NSLocationWhenInUseUsageDescription` ve eklentinin istediği `NSLocationAlwaysAndWhenInUseUsageDescription`), kamera ve fotoğraf izin metinlerini `scripts/ios-prepare.mjs` her derlemede `Info.plist`'e yazar. Metni değiştirmek için o dosyadaki `PLIST` bölümünü düzenle.

---

## 3. Uygulamayı çalıştırma / derleme

```bash
npm run android     # derler, Android Studio'yu açar
npm run ios         # derler, Xcode'u açar (Mac)
```

- Android Studio'da yeşil ▶ düğmesi telefonda/emülatörde çalıştırır.
- Play Store dosyası için: **Build → Generate Signed App Bundle / APK → Android App Bundle (.aab)**.
  Oluşturduğun **imza anahtarını (keystore) ve şifresini kaybetme.** Kaybedersen uygulamayı bir daha güncelleyemezsin.
- iOS: Xcode'da **Product → Archive → Distribute App** (ayrıntı: `APP-STORE-REHBERI.md` 7. adım; her yüklemede `IOS_BUILD_NUMBER`'ı artır).

Kodda değişiklik yaptıktan sonra yeniden `npm run android` veya `npm run ios` çalıştırman yeterli.

---

## 3a. Supabase anahtarı ve mağaza sürümleri (önemli)

Supabase anahtarı derleme anında uygulamanın içine gömülür. Telefondaki bir sürümün anahtarı sonradan değiştirilemez; ancak yeni sürüm yayınlanarak değişir.

- **Bu geçişten önceki kodla derlenen her sürüm** (GitHub'daki Kasım 2026 öncesi `main`, ya da `.env`'inde `eyJ…` ile başlayan anahtar olan bir bilgisayar) Supabase'in eski (legacy) anon anahtarını içerir. Supabase eski anahtarları kapattığında (en geç 2026 sonu ya da `YAYINLAMA-REHBERI.md` 0. bölümdeki 6. adımda sen kapattığında) bu sürümler **hiçbir şey yükleyemez**: giriş, randevu ve ödeme çalışmaz.
- **23 Kasım 2026 durumu:** Supabase günlüklerinde eski anahtarla çalışan bir Android sürümü görülüyor. Türkiye'de birkaç telefonda kullanılıyor ve bazılarında hesaplarla giriş yapılmış. ABD'deki cihazlar Google Play'in yayın öncesi testlerine benziyor, yani büyük olasılıkla Play Console'a yüklenmiş eski bir sürüm var.
- **Yapılacak:** GitHub'daki son `main` ile yeni bir sürüm derle. `android/app/build.gradle` içinde `versionCode`'u artır. Ardından Play Console'da mevcut sürümün bulunduğu kanal(lar)a yükle. iOS'ta bir sürüm yayınladıysan onu da yenile.
- Yeni sürümün yeni anahtarı içerdiğini derlemeden sonra kontrol et. İlk komut en az 1, ikincisi 0 vermeli:
  ```bash
  grep -c sb_publishable_ dist/assets/index-*.js
  ```
  ```bash
  grep -c eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 dist/assets/index-*.js
  ```
- Eski anahtarları ancak eski sürümlerin trafiği bittikten sonra kapat. Uygulama istekleri Supabase günlüklerinde `https://localhost/` kaynağıyla görünür; `YAYINLAMA-REHBERI.md` 0. bölüm, 5. adım.

---

## 3b. Otomatik derleme (GitHub Actions) – önerilen yol

`.github/workflows/android.yml`: GitHub'a (`main`) her kod gönderildiğinde uygulama GitHub'ın kendi bilgisayarında derlenir. Android Studio açmana gerek kalmaz.

- `android/` klasörü artık git'te tutulmaz. Her derlemede `scripts/android-prepare.mjs` onu sıfırdan oluşturur. Bu betik simge ve açılış ekranını `assets/` klasöründen üretir, konum izinlerini ekler, `MainActivity.java` dosyasını yazar (telefonu dikey ekrana kilitler, tablet serbest döner; yazı boyutu sınırı ve Android 14 ve öncesinde gezinme çubuğunun rengi, bkz. 5) ve sürüm numarasını yazar. Bilgisayarında da aynısı `npm run android` ile olur.
- **Sürüm kodu** `100000 + çalıştırma numarası` olur (ör. 100007). Böylece daha önce elle yüklediğin sürümlerin (1, 2, 3…) hep üstünde kalır. Bundan sonra elle derleyeceksen `build.gradle`'daki kodu Play'deki en büyük koddan büyük yap.
- Derlenen dosyalar: GitHub → **Actions** → "Android uygulaması" → son çalıştırma → **Artifacts** (30 gün durur).
- **Yalnızca `main` imzalanır.** Diğer dallardaki derlemeler (ör. `claude/...`) Play anahtarıyla imzalanmaz, yalnızca deneme APK'sı üretir; depo herkese açıkken bu dosyalar herkes tarafından indirilebilir. İmza anahtarı dosyası derlemeden hemen sonra silinir.

**Bir kerelik: imza anahtarını GitHub'a tanıt.** Play'e yüklenen her sürüm, ilk sürümü imzaladığın anahtarla (keystore, `.jks`) imzalanmalı. Anahtar dosyasını metne çevir:

- Windows (PowerShell, `.jks` dosyasının olduğu klasörde):
  ```powershell
  [Convert]::ToBase64String([IO.File]::ReadAllBytes("rango.jks")) | Set-Content rango-jks.txt
  ```
- Mac / Linux:
  ```bash
  base64 -i rango.jks -o rango-jks.txt
  ```

GitHub'da depo → **Settings → Secrets and variables → Actions → New repository secret** ile şu dördünü ekle:

| Ad | Değer |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `rango-jks.txt` dosyasının içeriğinin tamamı |
| `ANDROID_KEYSTORE_PASSWORD` | keystore şifresi |
| `ANDROID_KEY_ALIAS` | anahtar adı (alias; Android Studio'da imzalarken seçtiğin, ör. `key0`) |
| `ANDROID_KEY_PASSWORD` | anahtar şifresi (çoğu zaman keystore şifresiyle aynı) |

Sonra `rango-jks.txt` dosyasını sil. Şifreleri sohbet, e-posta ya da kod içine yazma; yalnızca bu ekrana gir. Sırlar tanımlı değilse iş akışı yine çalışır, ama yalnızca telefona kurulup denenebilen **imzasız deneme APK'sı** üretir.

GitHub → **Actions** → "Android uygulaması" → **Run workflow** ile elle de başlatabilirsin.

**İsteğe bağlı: Play'e kendiliğinden yükleme.** Play Console → **Kurulum → API erişimi** bölümünden bir hizmet hesabı (service account) oluştur ve ona "Sürümleri yayınla" izni ver. JSON anahtarının içeriğini `PLAY_SERVICE_ACCOUNT_JSON` adlı sır olarak ekle. Bundan sonra her `main` derlemesi Play'in **dahili test** kanalına kendiliğinden yüklenir. Başka bir kanal için depo değişkeni `PLAY_TRACK` tanımla (`alpha`, `beta`, `production`). Uygulama Play'de henüz hiç yayınlanmadıysa ilk sürümü elle yükle.

---

## 3c. Google ve Apple ile giriş: derleme ayarları (7 Aralık 2026)

Uygulamadaki "Google ile devam et" ve "Apple ile devam et" düğmeleri telefonun kendi giriş penceresini açar (`@capgo/capacitor-social-login`). Derlemede iki **gizli olmayan** değer gerekir. Panel ayarları için: `YAYINLAMA-REHBERI.md` → 7 Aralık 2026 bölümü.

| Değişken | Nerede gerekli | Nereden |
|---|---|---|
| `VITE_GOOGLE_IOS_CLIENT_ID` | iOS (Google girişi + URL şeması) | Google Cloud → Credentials → iOS istemcisi |
| `VITE_GOOGLE_WEB_CLIENT_ID` | Android (Google girişi) | Google Cloud → Credentials → Web istemcisi |

- **iOS:** `VITE_GOOGLE_IOS_CLIENT_ID=… npm run ios`. Değer yoksa Apple ile giriş çalışır, Google düğmesi gizlenir.
- **Android (GitHub Actions):** depo → Settings → Secrets and variables → Actions → **Variables** → `VITE_GOOGLE_WEB_CLIENT_ID`. Android'de Apple ile giriş sunulmaz; Apple'ın Android için yerel girişi yok.
- Düğmeler ayrıca Supabase'te sağlayıcı açılana kadar görünmez. Uygulama bunu açılışta sunucuya sorar.

---

## 3d. Yeni sürüm: Google Play (14 Aralık 2026)

Bu sürüm (aranan hizmetin fiyatı, ilk boş saat, tarih/saat araması, paket önerisi) `main`'e birleştirilince GitHub Actions imzalı `.aab` dosyasını kendiliğinden derler. **Play'e kendisi yüklemez:** `PLAY_SERVICE_ACCOUNT_JSON` sırrı tanımlı değil (3b, "İsteğe bağlı").

1. GitHub → **Actions** → "Android uygulaması" → `main` üzerindeki son çalıştırma → **Artifacts** → `rango-android-1.N` (zip) → içindeki `rango-1.N.aab`.
2. Play Console → Rango → **Test ve yayınla → Üretim** (ya da önce **Dahili test**) → **Yeni sürüm oluştur** → `.aab` dosyasını yükle.
3. Sürüm notları (Türkçe, en çok 500 karakter):
   ```
   Bu sürümde:
   • Aradığınız hizmetin fiyatı kartta görünür, fiyat filtresi de bu fiyata göre çalışır.
   • Her işletmenin gerçek ilk boş saati: "İlk müsait: Bugün 18:30".
   • Tarih ve saatle arama: ör. "Bugün 17:00–20:00".
   • Ayrı ayrı seçtiğiniz hizmetler bir pakette daha uygunsa paket önerilir.
   • Yalnızca aramanızla ilgili kategoriler ve randevu alınabilen işletmeler listelenir.
   • Hata düzeltmeleri ve iyileştirmeler.
   ```
4. **İncelemeye gönder.** Play incelemesi genelde birkaç saat – birkaç gün sürer.
5. Play Console → **Uygulama içeriği → Uygulama erişimi** notunda demo salon için "Ara sekmesinde *Rango Demo* arayın, şehir olarak İzmir'i seçin" yaz (App Store notuyla aynı sebep).

Bundan sonra her sürümü elle yüklemek istemezsen 3b'deki hizmet hesabını kur; her `main` derlemesi Play'e kendiliğinden gider.

## 3e. Play mağaza görselleri ("Mahallende neler var?" sürümü, 21 Aralık 2026)

`magaza/android/` klasöründe mağaza görselleri var. Hepsi uygulamanın kendisinden (21 Aralık 2026'daki `main`),
Android görünümünde ve canlı verilerle (İzmir, Göztepe) alındı; çizim ya da yapay zekâ görseli yok. Metinler ve
ekranlar App Store görselleriyle aynı, 02 dahil ("Mahallende neler var?"). Göztepe seçildi, çünkü bölüm seçili
semtin 5 km'sine kadar bakıyor: çekim günü Göztepe'nin çevresinde 5 işletme vardı, Alsancak'ın yalnızca 1. Bu
görseller 3f'deki sürümle (1.183) birlikte yüklenmeli; eski sürümde "Mahallende neler var?" yok.

- `ekran-goruntuleri/01…08.png`: Play'e yüklenecek görseller, **1080 × 1920** (9:16; Play'in öne çıkarma için
  istediği boyut). Her birinde kısa bir başlık ve açıklama, telefon çerçevesinde uygulama ekranı ve önemli yerin
  büyütülmüş hali var. Renkler temanın sektör renkleri (08'de altın), yazı tipi Figtree. Sırasıyla:

  | # | Üst yazı | Başlık | Büyütülen yer |
  |---|---|---|---|
  | 01 | Keşfet | Hayat yoğun, randevu kolay | kategori düğmeleri |
  | 02 | Çevrende | Hem yakın hem müsait | "Mahallende neler var?" listesinin ilk satırı |
  | 03 | Ara | Aradığın hizmeti hemen bul | "Saç kesimi" aramasında işletme kartı |
  | 04 | İşletme sayfası | Gitmeden önce her şeyi bil | ilk müsait saat ve "Randevu al" çubuğu |
  | 05 | Hizmetler | Fiyatlar baştan belli | ilk hizmetin süresi, fiyatı ve kaporası |
  | 06 | Randevu | Boş saati seç, randevun hazır | seçili saatin satırı |
  | 07 | Koyu tema | Gece de göz yormaz | (büyüteç yok) |
  | 08 | Hizmet verenler için | İşinde iyiysen, yerin Rango’da | işletme kaydının üç adımı |

  Slogan ("Hayat yoğun, randevu kolay") bilerek tek bir sektörün adını anmıyor; Rango'yu yalnızca güzellik
  uygulaması gibi göstermesin diye. 01'in alt yazısı ("Kuaförden masaja, manikürden kişisel gelişime") ve öne
  çıkan grafikteki düğmeler ise yalnızca bugün uygulamada gerçekten randevu alınabilen kategorileri sayıyor.
  Örnek işletmeler (sahibi olmayanlar, uygulamada gizli) ve hiç hizmeti olmayan işletmeler sayılmaz: bu yüzden
  Spa (yalnızca örnek işletme var) ve Pet Kuaför (işletmenin henüz hizmeti yok) yok. Sağlık, spor ve evcil hayvan
  uygulamada "yakında" görünüyor; eğitim açık (eğitmen kaydı alınıyor) ama henüz randevu alınabilecek eğitmen yok.
  "Kişisel Gelişim" tek bir işletmeye dayanıyor (kategorisi Güzellik sektöründe; masaj ve biyoenerji hizmeti
  veriyor): o işletme ayrılırsa ya da hizmetlerini kaldırırsa bu kategoriyi metinden çıkar. Bir kategoride randevu
  alınabilir işletme açılınca düğmelere eklemek yeterli.

  08 müşterilere değil hizmet verenlere sesleniyor (telefonda "İşletme" seçili kayıt ekranı). "Katılmak ücretsiz"
  doğru: üyelik ya da aylık ücret yok. Ama "hiçbir ücret yok" ya da "ücretsiz hizmet ver" yazma: Rango tamamlanan
  randevulardan komisyon alıyor ("İşletmeler için" sayfası da komisyonla çalışıldığını söylüyor; oran şu an %10, sayfada
  rakam verilmiyor). Komisyon kaldırılırsa
  metin güçlendirilebilir. 08 App Store görsellerinde de var (`APP-STORE-REHBERI.md`).
- `sade-ekranlar/01…08.png`: aynı ekranların başlıksız, çerçevesiz hali (aynı boyut, Android durum çubuğu ve alt
  çubuk dahil).
- `one-cikan-grafik.png`: öne çıkan grafik, **1024 × 500**: logo, "Semtindeki hizmetler", "Hayat yoğun, randevu
  kolay", randevu alınabilen beş kategori (Kuaför, Berber, Manikür, Masaj, Kişisel Gelişim) ve "ve daha
  fazlası", yan yana iki telefon (solda saat seçimi, sağda "Mahallende neler var?") ve büyütülmüş ilk mahalle
  satırı (mesafe ve bugünkü boş saat).
- Kısa açıklama önerisi (isteğe bağlı, sloganla uyumlu; Play'de en çok 80 karakter, bu 75): "Hayat yoğun, randevu
  kolay: kuaför, berber, manikür, masaj ve daha fazlası." Yeri: Ana mağaza girişi → Uygulama ayrıntıları → Kısa
  açıklama.

Yüklemek (3f'deki sürüm yayına çıkınca ya da onunla birlikte; görseller yeni arayüzü gösteriyor):
1. Play Console → Rango → **Büyüme → Mağaza girişi → Ana mağaza girişi** → **Grafikler**.
2. Öne çıkan grafiği "Öne çıkan grafik" kutusuna, ekran görüntülerini sırayla (01'den 08'e) "Telefon ekran
   görüntüleri" kutusuna sürükle (en az 2, en çok 8); eskilerini (eski 02 "İlk boş saati kartta gör" dahil) sil → **Kaydet**.
3. **Kaydet tek başına yetmez:** sol menüde **Yayınlama özeti** (Publishing overview) → "İncelemeye gönderilmeye
   hazır değişiklikler" altında mağaza girişi değişikliğini gör → **Değişiklikleri incelemeye gönder**. Gönderilmeyen
   değişiklik incelemeye girmez ve yayına çıkmaz. Onaydan sonra kendiliğinden yayına çıkar (Yönetilen yayınlama
   açıksa oradan ayrıca **Yayınla** demek gerekir).

**Yeniden üretmek** (uygulama ekranları değişince): görseller `magaza/uret/` altındaki iki adımlı betikle
üretilir: önce `yakala.cjs android` uygulamanın ham ekranlarını alır (yalnızca bazılarını yenilemek için
`yakala.cjs android 03,05` gibi), sonra `birlestir-android.cjs` görselleri, sade ekranları ve öne çıkan grafiği
yazar. Komutlar ve kurulum `magaza/uret/yakala.cjs` dosyasının başında. Ekranların kaydırma yerleri ve
büyüteçlerin kesim yerleri 21 Aralık 2026 çekimine göre ayarlı. İki betik kendini denetler: `yakala.cjs` bir
çubuğun ya da başlığın kestiği yazıyı `KESİLEN`, `birlestir-android.cjs` büyütecin kestiği ya da kenarına
yapışan yazıyı `UYARI` diye yazar (ikisi de hata koduyla biter; `DRY=1` ile yalnızca uyarılar). Yeni çekimden
sonra uyarıları gider ve her görseli, öne çıkan grafik dahil, açıp kontrol et.

---

## 3f. Yeni sürüm: Google Play – "Mahallende neler var?", Instagram, Android düzeltmeleri (21 Aralık 2026)

`main`'deki son "Android uygulaması" çalıştırmasının `.aab` dosyasını 3d'deki gibi indirip Play Console → **Üretim** → **Yeni sürüm oluştur** ile yükle. Yazı boyutu sınırı, ekran yönü ve gezinme çubuğu rengi yalnızca bu yeni derlemeyle telefona ulaşır.

Sürüm notları (Türkçe, 390 karakter; sınır 500):
```
Bu sürümde:
• Yeni "Mahallende neler var?": Keşfet'te semtinize yakın işletmeler; mesafe, yürüme süresi ve bugünkü boş saatle.
• "Bugün boş saat", "Şu an açık" ve "Yeni" süzgeçleri.
• Bizi Instagram'da takip edin: @rangorandevu
• Klavye açıkken alt çubuklar gizlenir, yazdığınız alan görünür kalır.
• Keşfet'te alt menünün ekrandan kayması düzeltildi.
• Hata düzeltmeleri ve iyileştirmeler.
```
İngilizce (Play sayfasında İngilizce de varsa, 405 karakter):
```
In this version:
• New "What’s in your neighbourhood?" on Discover: businesses near your area, with distance, walking time and today’s free times.
• "Free today", "Open now" and "New" filters.
• Follow us on Instagram: @rangorandevu
• With the keyboard open, the bottom bars hide so the field you type in stays visible.
• Fixed the bottom menu sliding off screen on Discover.
• Bug fixes and improvements.
```
Play metinlerinde iPhone, iOS ve App Store geçmez. Mağaza görsellerini de bu sürümle değiştir (3e: yeni arayüzden, 21 Aralık).

## 3g. Telefon bildirimleri (push) kurulumu (22 Aralık 2026)

Uygulamadaki her bildirim (yeni randevu, onay, iptal, mesaj, yöneticinin duyurusu) telefona da gider: iPhone'a Apple (APNs), Android'e Google (Firebase) üzerinden. Bunun için bir kerelik üç ayar gerekir. Ayarlar yapılmadan da site ve uygulama eskisi gibi çalışır, yalnızca telefona bildirim gitmez.

**A) Android – Firebase**

1. [console.firebase.google.com](https://console.firebase.google.com) → **Proje ekle**. Google ile giriş için kullandığın Google Cloud projesini seçebilirsin. Google Analytics'i **kapalı** bırak (uygulama analitik kullanmıyor; mağaza beyanları buna göre).
2. Projede **Android uygulaması ekle** → paket adı `tr.com.rango.app` → **google-services.json** dosyasını indir. Sonraki adımları ("SDK ekle" vb.) geç, kod hazır.
3. GitHub'da depo → **Settings → Secrets and variables → Actions → New repository secret** → ad `GOOGLE_SERVICES_JSON`, değer dosyanın içeriğinin tamamı. (Bilgisayarında derliyorsan dosyayı proje klasörüne koy; git'e girmez.)
4. Firebase → ⚙ **Proje ayarları → Hizmet hesapları → Yeni özel anahtar oluştur**. İnen JSON **gizlidir**: yalnızca aşağıdaki C adımına gir, sonra sil.

**B) iPhone – Apple**

1. [developer.apple.com](https://developer.apple.com/account/resources/authkeys/list) → **Keys → +** → ad `Rango Push`, **Apple Push Notifications service (APNs)** kutusunu işaretle (ortam: Sandbox & Production) → Continue → Register → **.p8** dosyasını indir (bir kez indirilebilir) ve **Key ID**'yi not et.
2. Uygulama kimliğindeki **Push Notifications** yetkisini Xcode ilk arşivde kendisi açar (`App.entitlements` hazır).

**C) Supabase – gizli anahtarlar**

Supabase → proje → **Edge Functions → Secrets**:

| Ad | Değer |
|---|---|
| `FCM_SERVICE_ACCOUNT` | A4'teki JSON dosyasının içeriğinin tamamı |
| `APNS_KEY_ID` | B1'deki Key ID (10 karakter) |
| `APNS_PRIVATE_KEY` | `.p8` dosyasının içeriğinin tamamı |

`APPLE_TEAM_ID` (`RB4H4UYU2R`) Apple ile giriş için zaten tanımlı olmalı; yoksa onu da ekle.

**Sonra:** yeni Android ve iOS sürümünü çıkar. Bildirim yalnızca bu sürümü kuran ve izin veren kişiye gider; eski sürümde çalışmaz.

**Mağaza beyanları:** App Store Connect → App Privacy'ye **Identifiers → Device ID** ekle (`APP-STORE-REHBERI.md`'deki tablo). Play Console → Veri güvenliği'nde **Cihaz veya diğer kimlikler**: toplanıyor, uygulama işlevselliği için.

**Bildirim gelmiyorsa:** Supabase → Edge Functions → `push-send` → Logs. `no service configured`: C adımı eksik. `APNs answered 403`: Key ID, .p8 ya da Team ID yanlış. `android sign-in failed`: `FCM_SERVICE_ACCOUNT` yanlış. Hiç kayıt yoksa o hesabın kayıtlı telefonu yoktur (yeni sürümü açıp izin vermeli).

---

## 4. Simge ve açılış ekranı

Android'de bu adım `scripts/android-prepare.mjs` ile kendiliğinden yapılır. `assets/` klasöründe 1024×1024 `icon.png`, 2732×2732 `splash.png` (açık zemin `#f8f7f3`) ve `splash-dark.png` (koyu tema) var. Değiştirmek için bu dosyaları aynı boyutta yenileriyle değiştir.

Simge, Google Play'deki mağaza simgesiyle aynıdır: koyu zemin (`#131519`), beyaz "R" ve altında sektör renklerinde beş nokta (pembe `#F58DB4`, turkuaz `#5FCFC9`, turuncu `#F9A56F`, mavi `#92B1FF`, yeşil `#7FD69D`). Vektör kaynağı `magaza/uygulama-simgesi.svg`; Play'deki 512 × 512 simgeden ölçülerek çizildi (21 Aralık 2026). `icon.png` saydamlık içermez (App Store şartı). Android'in uyarlanabilir simgesinde tüm simge görünür alana sığdırılır, yuvarlak ve köşeli maskelerde noktalar kesilmez.
iOS'ta da aynı dosyalardan `scripts/ios-prepare.mjs` üretir (`npm run ios`).

---

## 5. Mobil için kodda neler değişti

| Konu | Ne yapıldı |
|---|---|
| E-posta linkleri (kayıt onayı, şifre sıfırlama) | Uygulamadan gönderilse de her zaman `https://rango.com.tr/...` adresine gider (`src/lib/platform.ts`) |
| Paylaş düğmesi | Telefonun kendi paylaşım menüsünü açar, link `rango.com.tr` olur |
| Konum | Telefonun konum servisini kullanır, net bir izin sorusu gösterir |
| Yol tarifi | Google/Apple/Yandex Haritalar uygulamasını doğrudan açar |
| Yasal metin linkleri (kayıt formu vb.) | Uygulama içi tarayıcıda açılır. Yarım kalan form silinmez |
| Android geri tuşu | Önce açık pencereyi kapatır, sonra bir önceki sayfaya döner, ilk sayfada uygulamadan çıkar |
| Durum çubuğu (Android'de gezinme çubuğu da) | Simgeler açık/koyu temaya uyar. Tanıtım ekranında fotoğrafın üstünde açık renkli simgeler kullanılır. Gezinme çubuğu yalnızca sayfa altına çizildiğinde (Android 15+, güncel WebView) uygulamanın temasına uyar; çizilmediğinde (Android 14 ve öncesi, eski WebView) çubuk da simgeleri de telefonun açık/koyu ayarına uyar, koyu çubukta koyu simge kalmaz |
| Klavye | Klavye açıkken alttaki sekme çubuğu ve Kaydet / Randevu al çubukları gizlenir, yazılan alan görünür kalır (`src/lib/keyboard.ts`). iPhone/iPad'de sayfa klavye için küçülmez (Keyboard eklentisi yok), bu yüzden alttan açılan pencereler, şehir seçimi ve tam ekran sohbet klavyenin üstünde kalan alana sığdırılır: başlık ve Kaydet düğmesi ekranda kalır (`html.kb-fit`, `--vvh` / `--vv-top`, `data-vv-fit`). Android'de WebView kendisi küçülür |
| Alt çubuklar | Sekme çubuğunun gerçek yüksekliği `--tabbar-h` olarak ölçülür (`src/components/layout/tabBar.ts`). Sekme çubuğunun üstüne oturan yeni bir çubuk 60px yazmak yerine `onTabBar` / `customerStickyBar` / `dashboardStickyCard` sınıflarını kullanmalı |
| Geri kaydırma (iOS) ve geri tuşu | Tanıtım ekranı bitince geçmişten silinir; geri kaydırınca tanıtım yeniden açılmaz |
| Dokunma alanları | Simge düğmeleri ve küçük bağlantılar en az 44px dokunma alanına sahiptir; çoğu görünüşü değiştirmeyen görünmez bir alanla büyütüldü |
| Ekran yönü (Android) | iPhone/iPad'deki gibi: telefonda yalnızca dikey; tablet, açılmış katlanabilir telefon ve Chromebook her yöne döner (en kısa kenarı 600dp ve üstü, `MainActivity.java`). Kilit manifestte değildir, çünkü orada Android 15 ve öncesinde tableti de kilitler |
| Yazı boyutu (Android) | Telefonun yazı boyutu ayarı uygulanır, ama en çok %130'a kadar (aşağıda) |
| Açılış ekranı | Uygulama hazır olunca kapanır |

Bunların hepsi **sitede eskisi gibi çalışır**. Mobil davranışlar yalnızca uygulamanın içinde devreye girer.

**Yazı boyutu (Android).** Android WebView sayfadaki bütün yazıları telefonun yazı boyutu ayarıyla büyütür (Samsung'da "büyük" yaklaşık %130, Android 14 ve sonrasında %200'e kadar). px ile çizilen kutular ise büyümez, bu yüzden %130'un üstünde sekme çubuklarındaki yazılar ve düğmeler birbirine biner. `scripts/android-prepare.mjs` her derlemede `MainActivity.java` dosyasını yazar ve yazı büyütmeyi %130 ile sınırlar: %130'a kadar her ayar (küçük yazı da) olduğu gibi uygulanır, daha büyüğü %130'da kalır. Bedeli şu: uygulamada iki parmakla yakınlaştırma kapalı olduğundan az gören kullanıcı yazıyı %130'dan fazla büyütemez (erişilebilirlik ölçütü WCAG 1.4.4 %200 ister). Ekranlar daha büyük yazıya hazırlandıkça bu sınırı (`MAX_FONT_SCALE`) yükseltin. Ayarı tamamen yok saymak (`setTextZoom(100)`) ya da CSS'te `text-size-adjust: none` kullanmak doğru olmaz.

---

## 6. (İsteğe bağlı, sonra) Linklerin uygulamada açılması

Biri WhatsApp'tan `rango.com.tr/i/salon-adi` linkine tıkladığında site yerine uygulamanın açılmasını istiyorsan
Android App Links ve iOS Universal Links ayarlanmalı. Bunun için siteye iki doğrulama dosyası eklenir:
`/.well-known/assetlinks.json` ve `/.well-known/apple-app-site-association`.
Uygulama tarafı hazır (`src/lib/native.ts`). Uygulamayı imzaladıktan sonra imza bilgileriyle bu dosyaları birlikte oluşturalım.

Bu dosyalarda yalnızca uygulamanın gerçek adresleri (ör. `/i/*`) uygulamaya bağlanmalı. `rango.com.tr/tugbakaracuha` gibi
kısa adresleri sunucu yönlendirir (YAYINLAMA-REHBERI.md, "Kısa bağlantılar"). Bunlar uygulamaya bağlanırsa, uygulaması yüklü
telefonda kısa adres işletme yerine uygulamanın ana sayfasını açar.

---

## 7. Mağaza incelemesi için notlar

- **Hesap silme** uygulamada var (Profil → Verilerim ve gizlilik → Hesabımı sil). Müşteri hesabı hemen silinir; işletme/yönetici hesabı silmeyi uygulama içinden başlatır, Yönetim → Hesap silme talepleri'nden 30 gün içinde tamamlanır. İki mağaza da bunu zorunlu tutuyor.
- **Kullanıcı içeriği:** yorumlar, işletme yanıtları, işletme sayfaları ve mesajlar "Şikâyet et" ile bildirilebilir, sohbette "Engelle" var; şikâyetler Yönetim → Şikâyetler'de 24 saat içinde incelenir (Apple 1.2).
- **Ödeme:** Fiziksel hizmet (kuaför randevusu) ödemeleri Apple/Google uygulama içi satın alma kuralına girmez. iyzico/PayTR kullanılabilir.
- **Gizlilik politikası linki:** Mağaza formlarına `https://rango.com.tr/yasal/aydinlatma-metni` yaz.
- **Test hesabı:** Apple inceleme ekibi için bir müşteri hesabı ve bir işletme hesabı hazırla, bilgilerini inceleme notuna yaz.
- **Apple 4.2 kuralı ("site kopyası"):** Apple bazen yalnızca siteyi gösteren uygulamaları reddedebilir. Rango'nun yerel konum, paylaşım ve harita entegrasyonu
  bu riski azaltır. Ret gelirse sıradaki adım **anlık bildirim** (randevu hatırlatma) eklemek olur. Kenardan kaydırarak geri gitme, takvime ekleme ve paylaşım menüsüyle veri dışa aktarma da uygulamaya özgü özelliklerdir.
