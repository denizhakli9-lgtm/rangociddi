# Rango – Yayınlama Rehberi

Bu paket; bağımlılık güvenlik açıkları kapatılmış, güvenlik ve hata düzeltmeleri yapılmış, KVKK uyum ekranları eklenmiş Rango uygulamasıdır.
Aşağıdaki adımları **sırayla** uygulayın.

---

## Telefon bildirimleri ve müşterilere duyuru (22 Aralık 2026) – ⏳ SUNUCU VE SİTE CANLIDA, ANAHTARLAR VE UYGULAMALAR BEKLİYOR

**Neden:** Bildirimler yalnızca uygulamanın içinde, zil simgesinde görünüyordu; uygulama kapalıyken kimsenin haberi olmuyordu. Yönetici duyurusu da yalnızca işletmelere gönderilebiliyordu.

**Ne değişti:**

- **Telefona bildirim (Android ve iOS uygulaması):** `notifications` tablosuna yazılan her bildirim, alıcının giriş yaptığı telefonlara da gider. Dokununca ilgili sayfa açılır ve bildirim okundu olur. Girişten sonra bir kez izin sorulur; izin kapalıysa Bildirimler sayfası nasıl açılacağını söyler. Çıkış yapınca telefonun kaydı silinir. Kod: `src/lib/push.ts`, `supabase/functions/push-send`.
- **Müşterilere duyuru:** Yönetim → Bildirim gönder → **Müşteriler**: tüm müşteriler ya da seçilenler. "Son gönderilenler"deki **Metni kullan** aynı metni diğer gruba da göndermeyi kolaylaştırır.
- **Aydınlatma metni:** Telefonun bildirim adresi ve Apple/Google aktarımı eklendi (`privacy` sürümü 2026-12-22). Yayından önce okuyun.

### Yayın sırası

1. ✅ **Veritabanı (22 Aralık 2026'da kuruldu):** `supabase/migrations/20261222090000_push_notifications.sql`. Yalnızca ekleme yapar, eski sürümler etkilenmez.
2. ✅ **Edge Function (22 Aralık 2026'da kuruldu):** `push-send` (`verify_jwt` kapalı; çağrıyı veritabanının gizli anahtarı doğrular).
3. ✅ **Site (22 Aralık 2026):** `main`'e birleştirme. Müşteri duyurusu bununla açılır. 1. adımdan önce yapılırsa müşteriye gönderim hata verir.
4. **Anahtarlar:** Firebase ve Apple ayarları, `MOBIL-REHBERI.md` 3g.
5. **Uygulamalar:** Yeni Android ve iOS sürümü. `GOOGLE_SERVICES_JSON` sırrı derlemeden önce eklenmiş olmalı.

### Yayından sonra test edin

- Yeni sürümde giriş yapın, izin verin, uygulamayı kapatın. Yönetimden "Seçtiklerim" ile yalnızca kendi hesabınıza duyuru gönderin: birkaç saniyede telefona gelmeli, dokununca seçtiğiniz sayfa açılmalı.
- Çıkış yapıp yeniden gönderin: telefona gelmemeli.

### Bilinen sınırlar

- Web sitesini tarayıcıdan kullananlara telefon bildirimi gitmez; uygulama gerekir.
- **Reklam içerikli duyuru:** Kampanya/indirim bildirimi için müşterinin önceden onayı gerekir (İYS, KVKK, App Store 4.5.4). Böyle bir onay kutusu henüz yok; ekranda uyarı var.
- **Randevu hatırlatması** bugün yalnızca müşteri Bildirimler sayfasını açınca oluşuyor (`generate_my_reminders`), bu yüzden telefona kendiliğinden gitmez.
- Telefona giden metin Türkçedir; uygulama içindeki İngilizce çeviri telefonda uygulanmaz.
- Telefona bir saat içinde gönderilemeyen bildirim yalnızca uygulamada kalır.

### Testler

`supabase/tests/run.sh` (kuyruk, yetkiler, müşteri duyurusu), `supabase/tests/push_send_test.ts` (taklit Apple/Google) ve `tests/e2e/s16_push.cjs`. Veritabanı testleri, aynı çalışan kimliği iki kez kullanıldığı için yarıda duruyordu; düzeltildi. Gerçek telefonda deneme anahtarlar girilince yapılabilir.

---

## Hostinger güvenlik uyarıları: `plist` ve `flatted` (22 Aralık 2026) – ✅ MAIN'DE

**Neden:** Hostinger → Güvenlik → Güvenlik Açıkları iki npm paketi bildirdi: `plist` 3.1.1 (yüksek, CVE-2026-124078 /
GHSA-rwwr-mcmf-whxp: ikili plist çözümleyicisinde sınırsız özyineleme) ve `flatted` 3.5.1 (GHSA-w3xw-5r53-33f3; açık
paketin Go sürümünde, JavaScript sürümünü etkilemiyor). İkisi de yalnızca geliştirme araçlarında: `plist`
Capacitor'ın komut satırı aracında (`npx cap sync`, `Info.plist` okuma/yazma), `flatted` ESLint'in önbelleğinde.
Sitenin dosyalarına (`dist/`) ve uygulamaların içine girmiyorlar; gerçek risk yoktu, uyarı paket dosyasından geliyordu.

**Ne değişti (yalnızca `package.json` ve `package-lock.json`):**
- `flatted` 3.6.1 (izin verilen aralıkta küçük güncelleme).
- `plist` 5.2.2: `package.json` → `overrides` ile zorlandı. Capacitor (9.2 dahil) hâlâ `plist` 3 istiyor; Capacitor
  `plist`'i kendisi güncelleyince bu satır silinebilir. `plist` 5 yalnızca ES modülü olduğu için Capacitor'ın aracı
  onu Node'un `require(esm)` desteğiyle yükler: **Node 20.19 ya da 22.12 ve üstü gerekir** (`engines` zaten
  `>=20.19.0`; rehberdeki Node.js 22 LTS yeterli). Mac'te `node -v` ile bakılabilir.

**Denendi:** `npm audit` 0 açık; `npm run typecheck`, `npx eslint .` (0 hata), `npm run build` temiz; `npx cap sync ios`
`plist` 5 ile sorunsuz; Capacitor'ın `plist` kullanan üç yolu (`spm.js`, `cordova.js`, `simple-plist`) yükleniyor ve
`plist.parse`/`plist.build` çalışıyor. Android derlemesi GitHub Actions'ta (Node 22) doğrulanır.

**Mac'te sonraki derlemede:** `git pull && npm ci`. `npx cap sync` "ERR_REQUIRE_ESM" verirse Node eski demektir:
nodejs.org'dan güncel Node.js 22 LTS'i kur.

**Geri alma:** `package.json`'daki `"plist": "^5.0.1"` satırını sil, `npm install`.

---

## Mobil arayüz düzeltmeleri (Android ve iOS), "Mahallende neler var?" ve Instagram (20 Aralık 2026) – ✅ YAYINDA (site; mağaza sürümleri bekliyor)

**Canlı yayın kaydı (20 Aralık 2026):** `main`'e birleştirildi (PR 66), Hostinger yayınladı. Canlıda kontrol edildi: `rango.com.tr/kesfet` açılıyor (200); statik sayfada "Mahallende neler var?" kartı var; canlı paket Instagram bağlantısını (@rangorandevu) içeriyor; iPhone 13 görünümünde sayfa ekran genişliğinde (390 px, yana kayma yok). Android ve iOS uygulamaları değişiklikleri yeni mağaza sürümüyle alır (aşağıdaki yayın sırası 2 ve 3).

**Neden:** Android bir telefonda uygulama içi görüntüde hatalar fark edildi. Uygulamanın arayüzü telefon ve tabletlerde baştan sona denetlendi: önce Android'de (69 bulgu, 66'sı gerçek), sonra iPhone ve iPad'de (36 bulgu, hiçbiri yüksek önemde değil). Aynı sürümde iki istek de eklendi: uygulamaya Instagram hesabı ve siteyle uygulamada "Mahallende neler var?" bölümü.

**Ne değişti (yalnızca site ve uygulama kodu, veritabanı değişikliği yok):**

- **"Mahallende neler var?" (site ve uygulama, Keşfet sayfası):** Seçili semtin 2 km yakınındaki işletmeler; 2 km'de üçten az işletme varsa alan 5 km'ye genişler. Satırlarda mesafe, yürüme süresi, bugünkü ilk boş saat, "Şu an açık" ve son 30 günde katılanlar için "Yeni" görünür. "Tümü / Bugün boş / Şu an açık / Yeni" süzgeçleri var; "Tümünü gör" aramayı mesafeye göre sıralı açar ve seçili süzgeci taşır. Yalnızca şehir seçiliyse bölüm "Konumumu kullan" kartını gösterir: telefonun konumundan en yakın semt bulunup kaydedilir, tam konum kaydedilmez. JavaScript'siz statik sayfada (`seo/prerender.ts`) aynı kart konum sayfasına götürür. Kod: `src/components/home/NeighborhoodSection.tsx`.
- **Instagram (@rangorandevu):** Profil menüsünde Destek bölümünde WhatsApp'ın altında "Instagram'da takip edin" satırı (site ve uygulama), Keşfet sayfasının sonunda "Rango Instagram'da" kartı (yalnızca uygulama). Dokununca telefonun Instagram uygulaması, yoksa tarayıcı açılır. Hesap adı tek yerde: `src/lib/contact.ts` → `INSTAGRAM_HANDLE`.
- **Telefonda alt menünün ekran dışına kayması (site de etkileniyordu):** Keşfet sayfasında yatay kaydırılan kart satırındaki görünmez bir "Bugün" etiketi satırın dışına taşıyor, sayfayı yaklaşık üç ekran genişliğine çıkarıyordu. Telefon tarayıcısı ve Android WebView sayfayı buna göre küçültünce alttaki sekme menüsü ekranın dışına kayıyordu. Düzeltildi (`src/pages/customer/HomeSections.tsx`); bu düzeltme site için birleştirmeyle hemen yayına girer.
- **Android'de:**
  - **Klavye:** Klavye açıkken sekme çubuğu ve Kaydet / Randevu al çubukları gizlenir, yazılan alan görünür kalır.
  - **Sistem çubukları:** Durum ve gezinme çubuğu simgeleri temaya uyar. Android 14 ve öncesinde gezinme çubuğu telefonun açık/koyu ayarına göre boyanır.
  - **Yazı boyutu:** Telefonun yazı boyutu ayarı en çok %130'a kadar uygulanır (`MOBIL-REHBERI.md` 5. bölüm).
  - **Ekran yönü:** Telefon yalnızca dikey çalışır; tablet ve açılmış katlanabilir telefon her yöne döner.
  - **Diğer:** Uygulamada site alt bilgisi yerine yalnızca yasal bağlantılar görünür. Pencereler, panel tabloları, sekme yazıları, para tutarları ve taşan satırlar düzeltildi.
- **iPhone ve iPad'de:**
  - **Klavye ve pencereler:** iPhone'da sayfa klavye için küçülmediğinden, klavye açılınca alttan açılan pencereler (hizmet, çalışan, kampanya, şikâyet, randevu sohbeti), şehir seçimi ve tam ekran sohbet yukarı kayıyordu: başlık ekranın üstünden çıkıyor, Kaydet/Gönder klavyenin arkasında kalıyordu. Artık pencere klavyenin üstünde kalan alana sığar.
  - **Tanıtım ekranı:** Geçmişten silinir; Android'de geri tuşu, iPhone'da kenardan geri kaydırma tanıtımı yeniden açmaz.
  - **WhatsApp düğmesi:** Tablet ve bilgisayar genişliğinde "Randevu al", "Kaydet" ve toplu işlem düğmelerinin üstüne binmez.
  - **Yönetici tabloları:** iPad dikeyde ve dar bilgisayar ekranlarında kesilmez; sığmadıkları genişlikte kart görünümü kullanılır. Yönetici menüsü uzun olduğunda altta bir kaydırma ipucu görünür.
  - **Yasal bağlantılar:** Randevu ve ödeme adımlarındaki yasal bağlantılar yeni sekmede (uygulamada uygulama içi tarayıcıda) açılır, yazılan not ve form silinmez.
  - **Giriş ekranı:** Durum çubuğunun altında düz bir şerit var; kaydırılan yazılar saat ve pil göstergesinin altına girmez.
  - **Yasal sayfalar:** Uygulamada "Çerez Politikası" bağlantısı gösterilmez (App Store incelemesi).
  - **iOS 15:** Açık pencerenin arkasındaki sayfa kaymaz; sohbette Return tuşu mesajı gönderir; tarih ve saat alanları sola hizalıdır.
  - **Dokunma alanları:** Simge düğmeleri ve küçük bağlantılar en az 44px dokunma alanına sahiptir; çoğu görünüşü değiştirmeyen görünmez bir alanla büyütüldü.

### Yayın sırası

1. **Site:** `main`'e birleştirme (Hostinger yayınlar). Veritabanı ve Supabase fonksiyonu değişikliği yoktur.
2. **Android:** Yeni sürüm (AAB) gerekir. Yazı boyutu sınırı, ekran yönü ve gezinme çubuğu rengi `scripts/android-prepare.mjs`'in derlemede ürettiği `MainActivity.java` ile, durum çubuğu ayarı `capacitor.config.ts` ile gelir; bunlar yalnızca yeni derlemeyle telefona ulaşır. Sürüm kodunu artırıp `MOBIL-REHBERI.md` 3b/3d'deki gibi derleyin.
3. **iOS:** Yeni sürüm gerekir (`ios/` klasöründe değişiklik yok, değişikliklerin hepsi web kodunda). Yenilikler metni ve inceleme notu: `APP-STORE-REHBERI.md` → "Yeni sürüm: Mahallende neler var?…" bölümü; Play sürüm notları: `MOBIL-REHBERI.md` 3f. Mac'te `npm run ios`, sonra Xcode'da Product → Archive (`IOS_BUILD_NUMBER`'ı artırın, `APP-STORE-REHBERI.md` 7. adım). Yeni sürümün App Store sayfasında ekran görüntülerini de değiştirin: `magaza/ios/ekran-goruntuleri/` içindeki 8 görsel bu sürümün arayüzünden alındı ("Mahallende neler var?" dahil; `APP-STORE-REHBERI.md` → Ekran görüntüleri).

Uygulamalar mağaza sürümü çıkana kadar eski görünümle çalışır; Instagram satırı ve "Mahallende neler var?" sitede birleştirmeyle hemen görünür.

### Yayından sonra test edin

- Telefonda `rango.com.tr/kesfet`: sayfa yana kaymamalı, alt menü ekranda olmalı; semt seçiliyse "Mahallende neler var?" görünmeli.
- Yeni sürümü gerçek bir iPhone'da açın: işletme panelinde "Hizmet ekle" penceresinde "Açıklama" alanına dokunun; pencere başlığı ve Kaydet ekranda kalmalı. Şehir seçiminde "ka" yazıp listenin sonuna kaydırın.
- Android'de telefonun yazı boyutunu en büyüğe alın: sekme yazıları birbirine binmemeli.
- Profil → Destek → "Instagram'da takip edin" Instagram'ı açmalı.

### Bilinen sınırlar

- **Yazı boyutu:** Android'de yazı boyutu %130'da sınırlı; az gören bir kullanıcı daha büyütemez (gerekçe `MOBIL-REHBERI.md`'de).
- **iOS geri kaydırma:** Açık bir pencere varken iPhone'da kenardan geri kaydırmak sayfayı değiştirir ve pencerede yazılanlar kaybolur (Android'de geri tuşu önce pencereyi kapatır). Düzeltmek için pencerelerin tarayıcı geçmişine kayıt eklemesi gerekir. Sayfa geçişlerini bozma riski yüksek olduğu için bu sürümde yapılmadı.
- **Kalan küçük hedefler:** İşletme sayfası alt çubuğundaki ilk boş saat bağlantısı 38px, `/ara` süzgeç çipleri 40px; birkaç metin içi bağlantı 44px'in altında.
- **Yönetici tabloları:** Yedi basamaklı tutarlar (1.234.567,89 TL) geçiş genişliğinin hemen üstünde tabloyu birkaç piksel taşırır; tablo yine yana kaydırılabilir.
- **Denetimin yöntemi:** Denetimler bilgisayarda Chromium ile taklit edilen telefonlarda yapıldı (çentik ve ana ekran çizgisi, klavye, yazı boyutu, açık ve koyu tema). Gerçek cihazda yukarıdaki kısa deneme önerilir.

### Testler

`tests/e2e/s15_neighborhood.cjs` eklendi ("Mahallende neler var?", konum kartı, telefonda sayfa genişliği, Instagram). `s10_cards_home.cjs` yeni bölümdeki işletme bağlantılarını ayırt edecek şekilde güncellendi. `s4_social.cjs` artık `E2E_PORT`'u kullanıyor. `npm run typecheck`, `npx eslint .` ve `npm run build` temiz. `bash tests/e2e/run_all.sh`: 16 senaryonun hepsi geçti (`exit=0`).

---

## Google/Apple ile girişte işletme sahibi uyarısı (19 Aralık 2026) – ✅ YAYINDA

**Canlı yayın kaydı (19 Aralık 2026):** `main`'e birleştirildi (PR 61), Hostinger yayınladı. Canlıda kontrol edildi: `rango.com.tr/giris` açılıyor (200), canlı paket "İşletme sahibi misiniz" notunu ve tek seferlik pencerenin kaydını içeriyor, telefon görünümünde giriş ekranında not Google/Apple düğmelerinin altında görünüyor. Uygulamalar (Android/iOS) değişikliği bir sonraki mağaza sürümüyle alır.

**Neden:** Telefon numarasıyla açılmış bir işletme hesabının sahibi giriş ekranında "Google ile devam et"e bastı. Google ve Apple ile giriş yalnızca müşteri hesabı açar ya da müşteri hesabına girer, bu yüzden sistem ona yeni ve boş bir müşteri hesabı açtı. İşletme sahibi işletme panelini, dolayısıyla onayını bekleyen aynı gün randevusunu göremedi.

**Ne değişti (yalnızca site ve uygulama kodu):**

- **Giriş ekranı:** Google/Apple düğmelerinin altında kısa bir not var: "İşletme sahibi misiniz? Google ve Apple ile giriş yeni bir müşteri hesabı açar, işletme hesabına girmez. İşletme hesabınıza aşağıdan telefon numaranız veya e-postanız ve şifrenizle girin." Not yalnızca düğmeler görünürken çıkar.
- **İlk Google/Apple girişinden sonra tek seferlik pencere:** Giriş yeni bir müşteri hesabı açtıysa "Yeni müşteri hesabınız açıldı" penceresi açılır. Pencerede iki düğme var: "Müşteri olarak devam et" ve "Çıkış yap, işletme hesabıyla gir". "Şifrenizi bilmiyor musunuz? WhatsApp'tan yazın" bağlantısı da var. Pencere nasıl kapatılırsa kapatılsın bir daha açılmaz.
  - Hesabın yeni olduğu sunucunun kendi zamanlarından anlaşılır: ilk girişte `created_at` ile `last_sign_in_at` aynı anda yazılır. Daha önce açılmış hesaplarda ve kayıt formuyla açılıp sonradan Google bağlanan hesaplarda pencere çıkmaz.
  - Müşteri randevu, ödeme, favori, randevularım ya da işletme sayfası için giriş yaptıysa pencere çıkmaz. Böylece randevu adımı kesilmez.
  - `/isletme` adresinden giriş ekranına gelinip Google ile girildiyse pencere çıkar. İşletme sahibinin yaşadığı durum budur.
- **Üst üste açılan pencerelerde sayfa kilitli kalmıyor:** Yeni hesapta şehir sorusu da aynı anda açılır. Önceden her pencere sayfa kaydırmasını kendisi kilitleyip açıyordu. İki pencere üst üste açılınca, kapanma sırasına göre sayfa kaydırılamaz kalabiliyordu. Artık bütün pencereler ortak bir kilit kullanıyor (`lockBodyScroll`, `src/lib/scroll.ts`): sayfa, son pencere kapanınca yeniden kayar. Randevu sohbeti üstünde açılan pencereler de aynı kilidi kullanır.

**Testler:** `tests/e2e/s4_social.cjs` içinde 4.7 (ilk Google girişinde pencere, yenilemede kalması, "Müşteri olarak devam et" ile bitmesi) ve 4.8 (telefonda `/isletme` → Google → pencere → "Çıkış yap, işletme hesabıyla gir" → giriş ekranı) eklendi. 4.9 (pencere ve şehir sorusu birlikte; üç kapatma yolunda da sayfa yeniden kayıyor) eklendi. 4.2 (eski hesapta pencere yok) ve 4.5 (randevu için açılan yeni hesapta pencere yok) genişletildi.

**Yayın:** `main`'e birleştirme (Hostinger yayınlar). Veritabanı değişikliği yoktur. Android ve iOS uygulamaları değişikliği bir sonraki mağaza sürümüyle alır; o zamana kadar uygulamada eski giriş ekranı görünür.

---

## Kısa bağlantılar: Instagram profili için `rango.com.tr/<kısa-ad>` (18 Aralık 2026) – ✅ YAYINDA

**Canlı yayın kaydı (18 Aralık 2026):** `main`'e birleştirildi (PR 59), Hostinger yaklaşık 35 saniyede yayınladı. Canlıda kontrol edildi: `/tugbakaracuha`, `/tugbakaracuha/`, `/TugbaKaracuha` ve `?fbclid=…` ekli adres tek 302 ile `/i/tugba-karacuha-beauty-lcwa` sayfasına gidiyor (ek korunuyor). `/tugbaspiritualizm` ve `/tugbaspiritualizm/` `/i/tugba-karacuha-spiritualizm-fvo7` sayfasına gidiyor. `http://` ile açılan kısa adres önce `https://`'e yönleniyor. iPhone 13 görünümünde kısa adres işletme sayfasını açıyor, "Randevu al" randevu adımına götürüyor. Sayfada hata ve başarısız istek yok. `/tugbakaracuhax`, `/tugba`, ana sayfa, `/izmir`, `/izmir/` (301), `/giris` ve `/.env` (403) eskisi gibi.

İşletmenin Instagram profiline (ya da kartvizitine) konacak kısa adres. Kısa adres, işletmenin sayfasını açar. Sayfada "Randevu al" düğmesi ve ilk boş saat görünür.

| Kısa bağlantı | Açılan sayfa |
| --- | --- |
| `rango.com.tr/tugbakaracuha` | TUĞBA KARAÇUHA BEAUTY: `/i/tugba-karacuha-beauty-lcwa` |
| `rango.com.tr/tugbaspiritualizm` | Tuğba Karaçuha Spiritüalizm: `/i/tugba-karacuha-spiritualizm-fvo7` |

- Yönlendirmeyi sunucu yapar (`public/.htaccess`, "Kısa bağlantılar" bloğu). Yönlendirme 302 (geçici) olduğu için hedef sonradan değiştirilebilir.
- Büyük/küçük harf ve sondaki `/` fark etmez. Instagram'ın eklediği `?fbclid=…` gibi ekler hedefe aynen geçer.
- **Yeni kısa adresi yayından önce Instagram'a koymayın:** kuralı canlıya çıkmamış kısa adres, işletme sayfasını değil ana sayfayı açar.

**Yayın:** `main`'e birleştirme (Hostinger yayınlar). Veritabanı değişikliği yoktur.

**Yayından sonra kontrol:**

```
for k in tugbakaracuha tugbaspiritualizm; do curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" https://rango.com.tr/$k; done
```

Beklenen iki satır: `302 https://rango.com.tr/i/tugba-karacuha-beauty-lcwa` ve `302 https://rango.com.tr/i/tugba-karacuha-spiritualizm-fvo7`. Telefonda kısa adres açılınca işletme sayfası gelmeli.

**Yeni kısa bağlantı eklemek:** `public/.htaccess`'teki "Kısa bağlantılar" bloğuna bir satır ekleyip `main`'e alın. Örnek (`rango.com.tr/kisaad` → TUĞBA KARAÇUHA BEAUTY):

```
RewriteRule ^kisaad/?$ /i/tugba-karacuha-beauty-lcwa [NC,R=302,L]
```

- `/i/`'den sonraki kısım işletmenin sayfa adresinden alınır: Yönetim → İşletmeler → işletme → "Sayfayı gör". Örneğin `https://rango.com.tr/i/tugba-karacuha-beauty-lcwa` için `tugba-karacuha-beauty-lcwa`.
- Kısa ad yalnızca küçük harf (Türkçe harf olmadan), rakam ve `-` içermeli.
- Kısa ad uygulamanın bir adresi olamaz: `hosgeldin`, `giris`, `kayit`, `sifremi-unuttum`, `sifre-yenile`, `kesfet`, `konum`, `ara`, `kategoriler`, `sss`, `isletmeler-icin`, `i`, `odeme`, `onay`, `randevularim`, `favoriler`, `destek`, `profil`, `bildirimler`, `yasal`, `isletme`, `yonetim`, `saha`, `assets`, `_seo` ve 81 il adı (`izmir`, `istanbul`, `ankara`…). Böyle bir ad seçilirse o sayfa açılmaz, herkes işletmeye yönlendirilir.
- Bloğun hemen üstündeki 403 listesindeki adlar da olamaz (`supabase`, `src`, `scripts`, `seo`, `ios`, `android`, `node_modules`, `wordpress`, `phpmyadmin`, `wp-` ile başlayanlar…). Bu adlar yönlendirme yerine 403 hatası verir.

**Mobil uygulama notu:** ileride Android App Links / iOS Universal Links kurulursa (MOBIL-REHBERI.md, 6. bölüm) yalnızca uygulamanın gerçek adresleri (ör. `/i/*`) uygulamaya bağlanmalı. Kısa adresler bağlanırsa, uygulaması yüklü telefonda kısa adres işletme yerine uygulamanın ana sayfasını açar.

**Geri alma:** satırı silip `main`'e alın. Kısa adres yeniden ana sayfayı açar; işletme sayfaları etkilenmez.

---

## Müşteri testi düzeltmeleri: aranan hizmetin fiyatı, gerçek ilk boş saat, paket önerisi, tarih/saat araması (14 Aralık 2026) – ✅ YAYINDA (site ve veritabanı; mağaza sürümleri bekliyor)

**Canlı yayın kaydı – veritabanı (14 Aralık 2026):** iki değişiklik canlıya uygulandı (Supabase → Database → Migrations: `search_businesses_v2`, `service_packages`). Kontrol edildi: canlıdaki fonksiyon tanımları ve yetkileri (anon, authenticated, service_role) yerelde test edilenlerle birebir aynı; yalnızca 17 parametreli `search_businesses` kaldı. Eski uygulamaların 12 parametreli çağrısı 6 gerçek işletme döndürüyor (önceden 28: 19 örnek işletme, Black Blade ve Rango Demo Kuaför artık listede yok). "Saç kesimi" + İzmir: 4 işletme, aranan hizmetin fiyatıyla (Sosa Barber Club ₺550); ₺500 sınırıyla 0. "demo" araması demo salonu buluyor. `first_free_slots` 6 işletmenin hepsine ilk boş saat veriyor. `services.package_items` eklendi (310 hizmetin hiçbiri henüz paket değil).

**Canlı yayın kaydı – site (14 Aralık 2026):** `main`'e birleştirildi (PR 56), Hostinger yayınladı. Canlıda iPhone 13 görünümüyle kontrol edildi: "Saç kesimi" araması 4 kart, Sosa Barber Club kartında "İlk müsait: Yarın 13:00 · Saç Kesimi ₺550"; ₺500 sınırıyla "₺500 ve altında “Saç kesimi” bulunamadı", "En uygun fiyat: ₺550." ve "Fiyat filtresini kaldır"; yarın 17:00–20:00 araması 5 işletme; "demo" araması Rango Demo Kuaför'ü buluyor; ana sayfada "Örnek profiller" yok, 6 kartta ilk boş saat var; sayfada hata ve başarısız istek yok. Android: GitHub Actions imzalı `rango-1.156.aab` (sürüm kodu 100156) üretti; Play'e elle yüklenecek (`PLAY_SERVICE_ACCOUNT_JSON` tanımlı değil).

**Mağaza sürümleri:** iPhone için `APP-STORE-REHBERI.md` → "Yeni sürüm … (14 Aralık 2026)", Android için `MOBIL-REHBERI.md` → "3d".

İzmir'de yapılan müşteri testinde ("Saç kesimi" araması, fiyat filtresi, Sosa Barber Club) görülen sorunların düzeltmesi.

### Ne değişti

- **Kartta aranan hizmetin fiyatı:** "Saç kesimi" arandığında kart işletmenin en ucuz hizmetini (Sakal Kesimi ₺350) değil, aranan hizmeti ve fiyatını gösterir ("Saç Kesimi ₺550"). Arama yoksa eskisi gibi "₺X'den".
- **Fiyat filtresi aranan hizmete bakar:** "₺500 ve altı" + "Saç kesimi" artık saç kesimi ₺550 olan işletmeyi listelemez. Hiç sonuç kalmazsa "En uygun fiyat: ₺550" ve "Fiyat filtresini kaldır" düğmesi çıkar. "En uygun fiyat" sıralaması da aranan hizmetin fiyatına göredir.
- **Paket önerisi:** işletme sahibi bir hizmeti paket olarak işaretleyip içeriğini seçer (Hizmetler → hizmeti düzenle → "Bu hizmet bir paket"; 2–6 hizmet, anlık "Müşteri ₺200 kazanır" karşılaştırması). Müşteri sepete paketteki hizmetleri ayrı ayrı eklerse, paket daha ucuzsa sepette ve randevu adımında "“Saç ve Sakal Tıraşı” paketi ₺700 — ₺200 daha uygun · Paketle değiştir" önerisi çıkar. Paketi zaten sepetteyken içindeki bir hizmeti eklerse "Sepetten çıkar" önerilir.
- **İlgili kategori çipleri:** aramada yalnızca aranan metne uyan işletmelerin kategorileri gösterilir ("Saç kesimi" → Kuaför, Berber, Güzellik Merkezi; matematik, yazılım, müzik yok). Arama yoksa yalnızca şehirde randevu alınabilen kategoriler.
- **Örnek ve deneme işletmeleri listelenmez:** sahipsiz örnek işletmeler, hizmeti olmayan işletmeler ve deneme işletmeleri (Black Blade, Rango Demo Kuaför) arama ve ana sayfada görünmez. App Store incelemesi için "Rango Demo Kuaför" içinde "demo" geçen aramayla bulunur. Ana sayfadaki "Örnek profiller" bölümü kaldırıldı.
- **Stok fotoğraflar:** hazır (Pexels) fotoğraflar artık işletmenin kendi fotoğrafı gibi gösterilmez; yerine "Temsili görsel" etiketli sektör görseli gelir (çalışma fotoğrafları işletme sayfasının "Çalışmalar" sekmesinde). İşletme panelinde (Genel bakış, Profil, İşletme oluşturma, Çalışmalarımız) ve saha ekibinin günlük planında gerçek fotoğraf yükleme önerileri var. Site güvenlik başlığından (CSP) `images.pexels.com` çıkarıldı.
- **Gerçek ilk boş saat:** kartlarda ve işletme sayfasında "Şu an açık" yerine gerçek boş saat: "İlk müsait: Bugün 18:30", "Bugün dolu · ilk boş: Yarın 10:00", "7 gün içinde boş saat yok". Saat, randevu adımlarının kabul edeceği saattir. Arama yapıldıysa aranan hizmete bakılır: birden fazla hizmet eşleşirse randevuya açık olan (uzmanı atanmış) önce gelir; hiçbirinin uzmanı yoksa "boş saat yok" denir, başka hizmetin saati gösterilmez. Arama yoksa her uzmanın en kısa hizmetine bakılır. "Bugün dolu" yalnızca bugün hâlâ randevu başlatılabilecekken söylenir; kapanışa az kala, kalan saatlerin hepsi moladaysa ya da kapalı günde "İlk müsait: Yarın …" yazar. İşletme sayfasındaki "İlk müsait saat" bağlantısı randevu özetini o saatle açar. Saat seçici, ilk gün doluysa kendiliğinden ilk boş güne geçer (en çok 7 gün) ve bunu söyler; hizmet ya da uzman değişince, müşteri kendisi bir gün seçmediyse ilk boş günü yeniden arar. Ana sayfa saatleri her 5 dakikada sessizce yeniler.
- **Tarih/saat ile arama:** arama sayfasında "Ne zaman?" satırları: Her zaman, Bugün, Yarın, Hafta sonu, Tarih seç…; Tüm gün, Sabah, Öğleden sonra, Akşam, Saat aralığı… (ör. "Bugün 17:00–20:00"). Adres: `/ara?gun=bugun&saat=17:00-20:00`. Yalnızca o aralıkta gerçekten boş saati olan işletmeler listelenir. Eski `?bugun=1` bağlantıları çalışır. Ana sayfada "Bugün müsait olanlar" kısayolu var.
- **Ana sayfa sektörleri:** açık sektörler (Güzellik, Eğitim) ince kartlar; diğerleri tek satırda "Yakında: Sağlık · Spor · Evcil hayvan". Masaüstünde bölüm 331 px'ten 182 px'e indi. İşletmesi olmayan şehirde sektör kutusu çizilmez.

### Yayın sırası

1. **Önce veritabanı** (iki dosya, bu sırayla):
   - `supabase/migrations/20261213090000_search_businesses_v2.sql`: `search_businesses` 13 → 17 parametre (yeni parametrelerin hepsinin varsayılanı var, eski uygulama sürümlerinin çağrıları aynen çalışır; eski 13 parametreli sürüm silinir), yeni `first_free_slots` fonksiyonu.
   - `supabase/migrations/20261213100000_service_packages.sql`: `services.package_items` sütunu (varsayılan boş) ve paket kuralı (aynı işletmenin hizmetleri, 2–6 hizmet, paketin içinde paket yok).
2. **Sonra site:** `main`'e birleştirme (Hostinger yayınlar).

Site veritabanından önce yayınlanırsa da çalışır: kartlar aranan hizmetin fiyatı yerine "₺X'den" ve "Şu an açık" gösterir, tarih/saat araması hata verir, paket önerisi çıkmaz, hizmet kaydetme paketsiz çalışır. Bu yüzden sıra önemlidir: önce veritabanı.

Mağazadaki eski uygulama sürümleri yeni veritabanıyla çalışır: arama aynı parametrelerle cevap verir (örnek ve deneme işletmeleri listede olmaz), yeni alanları görmezden gelir.

### Yayından sonra yapılacaklar

- **Paket içerikleri:** öneri, işletme paket içeriğini işaretlemeden çıkmaz. Sosa Barber Club'ın "Saç ve Sakal Tıraşı" (= Saç Kesimi + Sakal Kesimi) ve "Profesyonel Bakım ve Saç Sakal Tıraşı" hizmetleri işletme sahibi tarafından (ya da onayıyla yönetici/saha ekibi tarafından) Hizmetler sayfasında işaretlenmeli.
- **Black Blade:** aramada görünmez ama `/i/black-blade` adresinden gerçek ₺100 kapora ile randevu alınabilir; askıya alma ya da kaporayı sıfırlama kararı bekliyor.

### Geri alma

- Site: `main`'de bu birleştirmeyi geri alan commit (Hostinger eski siteyi yayınlar).
- Veritabanı: her iki dosyanın sonunda/başında geri alma adımları yazılı (`search_businesses`'ın eski 13 parametreli tanımı dosyada saklı). Önce siteyi, sonra veritabanını geri alın; paket sütunu silinirse işaretlenen paket içerikleri kaybolur.

### Bilinen sınırlar

- Fiyatlar liste fiyatıdır; kampanya indirimi kartta ve filtrede hesaba katılmaz (işletme sayfasında ve ödemede katılır).
- İlk boş saat en çok 7 gün ileriye bakar; aranan hizmet yoksa her uzmanın en kısa hizmetine bakar (en çok 6 hizmet).
- Tarih/saat filtresi her aramada işletmelerin boş saatini tek tek hesaplar. Bugünkü işletme sayısında hızlıdır; bir şehirde yüzlerce işletme olduğunda hızlandırılması gerekir.
- Kategori çipleri, aramaya uyan işletmelerin bütün kategorilerini gösterir ("Saç kesimi" → Kuaför, Berber, Güzellik Merkezi ama o salonlar ek kategori olarak seçtiyse Masaj, Manikür gibi kategoriler de). Hizmetlerin platform kategorisi olmadığı için daha dar süzülemez.
- Gizlilik metninde Pexels'ten bahseden cümleler şimdilik duruyor: mağazadaki eski uygulama sürümleri veritabanındaki örnek Pexels adreslerini hâlâ gösterebilir.

### Testler

- Veritabanı: `supabase/tests/10_features_test.sql` içinde "arama v2" ve "paket hizmetler" bölümleri.
- Tarayıcı: `tests/e2e/s10_cards_home.cjs` – `s14_owner.cjs` (`bash tests/e2e/run_all.sh`).

---

## 81 il: her şehirden işletme kaydı, müşteriye şehir sorusu, şehre göre listeleme (12 Aralık 2026) – ✅ YAYINDA

**Canlı yayın kaydı (12 Aralık 2026):** veritabanı değişikliği canlıya uygulandı (Supabase → Database → Migrations: `search_businesses_city`). Kontrol edildi: yalnızca 13 parametreli `search_businesses` (public ve private) kaldı, yetkiler eskisiyle aynı (anon, authenticated, service_role); `p_city = 'İzmir'` 28 işletme, `p_city = 'Antalya'` 0 işletme döndürüyor; eski uygulamaların 12 parametreli çağrısı 28 işletmeyi döndürüyor. Site `main`'e birleştirildi (PR 54), Hostinger yaklaşık 20 saniyede yayınladı. Canlıda kontrol edildi: ilk ziyarette şehir penceresi açılıyor, İzmir seçilince 12 işletme listeleniyor, Antalya seçilince "yeni geliyor" ekranı çıkıyor, arama isteği `p_city` ile 200 dönüyor, sayfada hata yok.

İşletmeler Türkiye'nin 81 ilinden kayıt olabilir. Siteye ilk kez gelen müşteriye "Hangi şehirde yaşıyorsunuz?" diye sorulur; ana sayfa, arama ve kategoriler o şehrin işletmelerini listeler.

### Ne değişti

- **81 il ve 973 ilçe:** `src/lib/provinces.ts` (kaynak: MIT lisanslı `memleketim-tr-cities` 1.0.0, ilçe adları `turkey-neighbourhoods` 4.0.3 ile karşılaştırıldı, fark yok). İstanbul, Ankara, İzmir ve Bursa'nın elle hazırlanmış semt listesi (konumlarıyla) korunur, diğer resmî ilçeler arkasından eklenir. Konumu bilinmeyen ilçeler `approx` işaretlidir: bu ilçelerdeki işletmelere pin eklenmedikçe koordinat yazılmaz, mesafe gösterilmez.
- **İlk ziyarette şehir sorusu:** yalnızca listeleme sayfalarında (`/`, `/kesfet`, `/ara`, `/kategoriler`) ve şehir seçilmemişse açılır. Arama motorlarına ve link önizlemelerine gösterilmez. Kapatılırsa o ziyarette tekrar sorulmaz. "Konumumu kullan" en yakın şehri (ve biliniyorsa semti) bulur; tam konum saklanmaz.
- **`/konum` sayfası:** önce şehir (arama: şehir, ilçe ya da plaka), sonra semti bilinen şehirlerde isteğe bağlı semt ("Tüm İstanbul" ya da "Kadıköy").
- **Şehre göre listeleme:** yalnızca şehir seçildiyse sıralama "en popüler"dir ve mesafe gösterilmez; semt ya da cihaz konumu seçildiyse "en yakın". İşletmesi olmayan şehirde "Rango {şehir}'e yeni geliyor" ekranı ve işletmeleri kayda çağıran düğme çıkar.
- **İşletme formları:** şehir listesi 81 il, alfabetik; ilçe listesi alfabetik. Pin eklenince şehir (ve konumu biliniyorsa ilçe) otomatik seçilir.
- **Metinler:** SSS, "İşletmeler için" sayfası, karşılama slaytları ve alt bilgi "yalnızca İzmir" demiyor. SEO başlıkları ve İzmir şehir sayfaları değişmedi (dizine giren sayfalar hâlâ İzmir'inkiler).

### Yayın sırası

1. **Önce veritabanı:** `supabase/migrations/20261212120000_search_businesses_city.sql`. `search_businesses` fonksiyonuna sona `p_city` parametresi ekler (varsayılan boş; boşken davranış aynı). Eski 12 parametreli sürümü kaldırır: mağazadaki eski uygulama sürümleri `p_city` göndermediği için etkilenmez. Fonksiyonun canlı tanımından yamalanır; beklenen tanım değilse hiçbir şey değiştirmeden durur. Geri alma adımları dosyanın başındadır.
2. **Sonra site:** `main`'e birleştirme (Hostinger yayınlar).

Site veritabanından önce yayınlanırsa da çalışır: fonksiyon `p_city`'yi tanımazsa site eski çağrıya döner ve şehri kendisi süzer (tüm işletmeler İzmir'deyken doğru sonuç verir).

### Bilinen sınırlar

- Cihaz konumundan şehir bulma en yakın il merkezine bakar; il sınırına yakın yerlerde ve büyük illerin uç ilçelerinde komşu ili önerebilir (ör. Gazipaşa → Karaman). Müşteri ve işletme sahibi seçimi değiştirebilir.
- İzmir dışındaki şehirlerin kendi SEO sayfaları yok; bir şehirde işletmeler çoğalınca `src/lib/seo/places.ts` içindeki `CITIES_WITH_PAGES` listesine eklenebilir.

### Testler

- Veritabanı: `supabase/tests/10_features_test.sql` içinde "şehre göre listeleme (81 il)" bölümü.

---

## Eğitim ve Dersler sektörü açıldı (10 Aralık 2026) – ✅ YAYINDA

**Canlı yayın kaydı (10 Aralık 2026):** veritabanı değişikliği canlıya uygulandı (Supabase → Database → Migrations: `education_sector`; 25 kategori, 12'si `egitim`, "Pet Kuaför" `evcil`). Site `main`'e birleştirildi (PR 51), Hostinger yayınladı. Canlıda kontrol edildi: ana sayfa kartı ve "Sektörler" menüsü sektör sayfasına götürüyor, sayfa 12 ders kategorisini ve eğitmen çağrısını gösteriyor, kategoriler sayfası 12 dersi "Eğitmen kaydı açık" notuyla listeliyor, güzellik sayfaları ve işletme sayfaları değişmeden çalışıyor.

Özel ders veren eğitmenler Rango'ya kayıt olup profil açabilir. Sektör, ilk eğitmeni gelmeden de açıktır: ana sayfadaki ve "Sektörler" menüsündeki kartı "Yakında" demez, sektörün sayfasına götürür.

### Ne değişti

- **Kategorinin sektörü veritabanında:** `categories.sector` sütunu (`guzellik`, `saglik`, `spor`, `egitim`, `evcil`; varsayılan `guzellik`). Site sektörü önce bu sütundan, sütun yoksa eskisi gibi kategorinin kısa adından (slug) bulur. "Pet Kuaför" (`gromming`) kategorisi `evcil` olarak işaretlendi.
- **12 ders kategorisi:** Özel Ders, Matematik, Fen Bilimleri, Türkçe ve Edebiyat, Sosyal Bilimler, İngilizce, Yabancı Dil, Sınav Hazırlık, İlkokul Dersleri, Müzik Dersi, Yazılım ve Kodlama, Resim ve Sanat. Hepsi aktif; sıra numaraları 20-31.
- **Sektör sayfası (`/izmir/egitim-ve-dersler`):** eğitmen gelene kadar "alan açıldı, henüz eğitmen yok" der, bütün ders kategorilerini gösterir ve en başta eğitmenleri kayda çağırır ("İzmir'de özel ders mi veriyorsunuz?" → "Eğitmen hesabı oluştur"). İlk eğitmen onaylanıp randevu alınabilir olduğunda liste kendiliğinden görünür.
- **Ders kategorisi sayfaları (`/izmir/matematik` gibi):** "işletme" yerine "eğitmen" der.
- **Kategoriler sayfası:** eğitmeni olmayan ders kategorisinde "Yakında" yerine "Eğitmen kaydı açık" yazar.
- **Kayıt ve işletme oluşturma:** hesap türü metni eğitmenleri de kapsar; "Ana kategori" listesi sektörlere göre gruplanır; ek kategorilerde önce aynı sektörün kategorileri gelir ("Diğer sektörlerin kategorilerini göster" ile hepsi açılır).
- **Yönetim paneli → Kategoriler:** kategori eklerken/düzenlerken "Sektör" seçilir.

Eğitmen, panelde bir işletme gibi çalışır: kendini uzman olarak ekler, derslerini hizmet olarak (ad, süre, ücret) tanımlar, çalışma saatlerini girer. Onay, kapora, iptal ve ödeme kuralları diğer işletmelerle aynıdır.

### Yayın sırası

1. **Önce veritabanı:** `supabase/migrations/20261211100000_education_sector.sql`. Yalnızca ekleme yapar (bir sütun, 12 satır). Site kodu kategorilerle birlikte `sector` sütununu da ister; sütun olmadan yeni site işletme listelerini yükleyemez.
2. **Sonra site:** `main`'e birleştirme (Hostinger yayınlar).

Eski site ve eski mağaza sürümleri yeni sütunu görmezden gelir, çalışmaya devam eder.

### Yeni ders kategorisi eklemek

Yönetim paneli → Kategoriler → Yeni kategori: ad, kısa ad (ör. `almanca`), açıklama, simge ve **Sektör: Eğitim ve Dersler**. Kod değişikliği gerekmez; kategori sitede hemen sektörünün altında görünür. İngilizce adı için `src/i18n/categories.ts` dosyasına satır eklenebilir (eklenmezse Türkçe adı gösterilir).

### Başka bir sektörü açmak

`src/lib/sectors.ts` içinde sektörün `status` değerini `open` yapın ve kategorilerini `sector` değeriyle `categories` tablosuna ekleyin. Sektörde "işletme" sözcüğü uymuyorsa `provider` ve `emptyNote` alanlarını doldurun (Eğitim ve Dersler örnek alınabilir).

### Bilinen sınırlar

- Mağazadaki eski uygulama sürümleri sektörü kısa addan bulur: yeni ders kategorilerinden yalnızca Özel Ders, Yabancı Dil ve Müzik Dersi'ni eğitim altında gösterir, diğerlerini Güzellik ve Bakım altında listeler. Yeni uygulama sürümüyle düzelir.
- Ders kategorisi sayfalarında kategoriye özel sık sorulan sorular (fiyat aralığı, pazar günü açık olanlar) yoktur; o sorular işletmelere göre yazılmıştır.
- Sektör sayfası, listelenecek eğitmen olana kadar arama motorlarına kapalıdır (boş liste sayfaları dizine eklenmez).

### Testler

- Veritabanı: `supabase/tests/10_features_test.sql` içinde "Eğitim sektörü" bölümü.
- Tarayıcı: `tests/e2e/s9_education.cjs`.

---

## Sepet: tek randevuda birden fazla hizmet (10 Aralık 2026) – ✅ YAYINDA (mobil uygulamalarda bir sonraki sürümle)

**Canlı yayın kaydı (10 Aralık 2026):**
- **Veritabanı:** uygulandı. Supabase → Database → Migrations listesinde sırasıyla `appointment_cart_part1_lines_slots`, `appointment_cart_part2_booking`, `appointment_cart_part3_payment_reschedule`: `20261211090000_appointment_cart.sql` dosyasının üç parçası; parçaların toplamı dosyanın kendisidir.
  - Her parça uygulanırken kendini denetledi: fonksiyon gövdelerinin özeti test veritabanındakiyle aynı değilse parça tümüyle geri alınacaktı (önce hata veren bir denemeyle geri almanın çalıştığı görüldü). Üçü de geçti.
  - Sonrasında canlı ile test veritabanı 12 başlıkta karşılaştırıldı (sütunlar, kısıtlar, dizinler, RLS, politikalar, tablo ve sütun yetkileri, tetikleyiciler, fonksiyon özellikleri ve çalıştırma yetkileri): hepsi aynı.
  - Gerçek bir işletmede salt okunur deneme: tek hizmette `get_cart_slots` ile `get_available_slots` aynı saatleri verdi (7 günde 88 = 88, fark 0); iki hizmette (toplam 90 dk) 82 saat; yinelenen hizmet ve boş liste 0.
  - Uygulama anında ödeme bekleyen randevu yoktu.
- **Site:** `main`'e birleştirildi; Hostinger yayınladı.
- **Bekleyen:** yeni iOS/Android sürümü (sepet uygulamalara o sürümle gelir).

Müşteri işletme sayfasındaki hizmet listesinde **Ekle** ile birden fazla hizmet seçer; altta (masaüstünde sağdaki kartta) hizmet sayısı, toplam süre ve toplam tutar görünür. **Randevu al** ile uzman ve saat seçilir; hepsi **tek randevu** olur. Randevu adımlarının ilk adımında da aynı çoklu seçim vardır.

**Kurallar:**
- Hizmetler **aynı uzmanda art arda** yapılır. Uzman listesinde yalnızca seçilen hizmetlerin hepsini veren uzmanlar çıkar. Ortak uzmanı olmayan hizmet sepete eklenemez; satırında nedeni yazar (ayrı randevu alınabilir).
- Süre ve fiyat toplanır. Kampanya her hizmete ayrı uygulanır (her hizmet kendi en yüksek indirimini alır). Kapora **toplam** tutar üzerinden hesaplanır.
- Bir sepette en fazla 6 hizmet olur. Tek hizmet seçilirse her şey eskisi gibidir (aynı fonksiyonlar çağrılır).
- Randevu listelerinde ve bildirimlerde hizmet adı `Ombre + Saç Kesimi` biçiminde görünür.
- Erteleme toplam süreye göre boş saat arar. İptal, kapora, yorum ve mesajlaşma tek randevudaki gibidir.
- Komisyon: Rango kampanyasının katkısı yalnızca Rango kampanyalı hizmetlerin indirimi kadardır; işletmenin kendi kampanyası Rango katkısı sayılmaz.

**Sıra:**
1. Veritabanı: `supabase/migrations/20261211090000_appointment_cart.sql`.
   - Yeni: `appointment_services` tablosu (sepetle alınan randevunun hizmet satırları; tek hizmetli randevuda satır yoktur), `get_cart_slots`, `create_cart_appointment`, PayTR sipariş kaydına satır indirimlerini ekleyen tetikleyici.
   - Değişen 4 fonksiyon: `reprice_pending_appointment`, `reschedule_appointment`, `commission_platform_campaign`, `apply_order_price_snapshot`. Hepsi satırı olmayan (tek hizmetli) randevuda eskisiyle aynı çalışır.
   - `create_appointment` ve `get_available_slots` değişmez: mağazalardaki eski uygulama sürümleri aynen çalışır.
2. Site kodu: veritabanından **sonra** main'e alınır. Kod önce yayına girerse tek hizmetli randevu çalışır ama birden fazla hizmet seçen müşteri saat adımında hata görür.
3. Mobil uygulamalar: sepet bir sonraki uygulama sürümüyle gelir. Eski sürüm sepetle alınmış randevuyu listeler, iptal eder ve mesajlaşır; ertelemede yalnızca ilk hizmetin süresine göre saat gösterir, sunucu toplam süreye sığmayan saati reddeder.

**Denetim:** `supabase/tests/run.sh` (41 yeni kontrol: saatler, uzman kuralı, fiyat ve kapora, kimin gördüğü, ödeme sırasında kampanya değişimi, PayTR anlık görüntüsü, komisyon, erteleme) ve `tests/e2e/s8_cart.cjs`.

**İlk sürümün sınırları:**
- Sepetteki hizmetler farklı uzmanlara bölünemez.
- İşletme panelindeki hizmet bazlı sayımlarda sepet randevusu birleşik adıyla tek satır görünür.
- Geçmiş randevudaki "Tekrar al" yalnızca ilk hizmeti seçili açar; diğerleri ilk adımdan eklenir.

## Çalışmalarımız: işletmelerin iş fotoğrafları (10 Aralık 2026) – ✅ YAYINDA (mobil uygulamalarda bir sonraki sürümle)

**Canlı yayın kaydı (10 Aralık 2026):** veritabanı değişikliği uygulandı (Supabase → Database → Migrations: `business_works`; uygulama anı denetimi geçti, tablo/politika/yetki yapısı test veritabanıyla aynı). `business-media` deposunun var olan kuralları yeterli: işletme sahibi kendi klasörüne yükler (JPEG/PNG/WebP, en fazla 5 MB). Site `main`'e birleştirildi; Hostinger yayınladı.

İşletme sahibi panelindeki **Çalışmalarımız** sayfasından yaptığı işlerin fotoğraflarını ekler (en fazla 30, her birine isteğe bağlı 80 karakterlik açıklama). Fotoğraflar onaylı işletmenin sayfasında **Çalışmalar** sekmesinde görünür; fotoğrafı olmayan işletmede sekme çıkmaz. Yöneticiler işletme düzenleme ekranındaki **Çalışmalar** sekmesinden uygunsuz fotoğrafı kaldırabilir. Genel galeri (İşletme profili, 8 görsel) aynen duruyor.

**Sıra:**
1. Veritabanı: `supabase/migrations/20261210090000_business_works.sql` (yeni tablo `business_works`, RLS ve yetkiler). Var olan tablo ve verilere dokunmaz.
2. Site kodu: main'e alınınca Hostinger kendisi yayınlar. Kod veritabanından önce yayına girerse sorun çıkmaz: işletme sayfası sekmesiz açılır, panel sayfası "yüklenemedi" der.
3. Mobil uygulamalar: özellik bir sonraki uygulama sürümüyle gelir (web kodu uygulamanın içinde paketli).

**Denetim:** `supabase/tests/run.sh` (17 yeni kontrol: kim ekler, kim görür, dış adres ve başka işletmenin dosyası reddedilir, 30 sınırı) ve `tests/e2e/s6_works.cjs`.

**Not:** Müşterinin tanınabildiği fotoğraflar için izin almak işletmenin sorumluluğundadır; panelde bu hatırlatma yazıyor. Kullanım Koşulları'na ayrı bir madde eklenmedi.

## Kampanyalar, hizmet kategorileri, ödeme sonrası mesajlaşma, Google/Apple ile giriş (7 Aralık 2026) – ✅ YAYINDA (Google/Apple panel ayarları ve yeni mobil sürüm bekliyor)

**Canlı yayın kaydı (7 Aralık 2026):**
- **Veritabanı (Adım 2):** yapıldı. Supabase → Database → Migrations listesinde sırasıyla:
  - `backup_before_20261207_features`: değişen 10 fonksiyonun ve `appointment_messages_select` politikasının eski tanımları `private.rollback_backup_20261207` tablosuna kopyalandı (geri alma için).
  - `service_categories`
  - `campaigns_part1_tables_pricing_admin` ve `campaigns_part2_booking_payment`: `20261207110000_campaigns.sql` dosyasının iki parçası. Parçaların toplamı dosyanın kendisidir.
  - `appointment_conversations`
  - `social_login`
  - `20261207090000_sync_production_drift.sql` uygulanmadı: canlıdaki 10 fonksiyon dosyadakilerle birebir aynıydı.
  - Kontrol sorgusu bütün değerler için `true` döndü. Değişen 21 fonksiyonun canlıdaki tanımı test veritabanındakiyle birebir aynı (yorumlar çıkarılmış tanımların özetleri karşılaştırıldı).
- **Edge Function'lar (Adım 3):** yapıldı. `paytr-token` sürüm 3, `apple-token` sürüm 1, `apple-revoke` sürüm 1; üçü de JWT doğrulamalı. Apple gizli değerleri girilene kadar `apple-token` 503 `VEYRA_PROVIDER_REQUIRED` döner. Bu beklenen bir durumdur; Apple ile giriş düğmesi zaten görünmez.
- **Site (Adım 5):** `main`'e birleştirildi; Hostinger yayınladı.
- **Bekleyen:** Adım 4 (Google/Apple ve Supabase panel ayarları), D) Edge Function gizli değerleri, GitHub `VITE_GOOGLE_WEB_CLIENT_ID` değişkeni ve Adım 6 (yeni iOS/Android sürümü, ardından işletme telefonu kapatma dosyası).

Dört yeni özellik. Canlıdaki iOS sürümünün (eski uygulama paketi) kullandığı API'ler korunur: eski çağrılar aynı parametrelerle çalışır; yeni parametrelerin hepsi isteğe bağlıdır; yeni hata kodları eski uygulamada mevcut hata ailesine düşer.

### Ne değişti

**1. Kampanyalar**
- **İşletme paneli → Kampanyalar:** işletme kendi hizmetleri için kampanya oluşturur, düzenler, ileri bir tarihe planlar, durdurur ve yeniden başlatır.
  - Form alanları: ad, başlangıç/bitiş, indirim türü (yüzde veya sabit ₺), tutar, kapsam (tüm hizmetler / bir kategori / seçili hizmetler).
  - Kaydetmeden önce örnek bir hizmetin normal ve indirimli fiyatı gösterilir.
- **Yönetim → Kampanyalar:** Rango kampanyası tek işletmeye, seçili işletmelere ya da tüm platforma tanımlanır. Birden çok işletmeyi kapsayan kampanyalar yalnızca "tüm hizmetler" kapsamıyla çalışır, çünkü kategori ve hizmet seçimi işletmeye özeldir.
- Yetki kontrolünün tamamı sunucudadır (RPC'ler ve RLS). İşletme sahibi başka işletmenin hizmetine kampanya tanımlayamaz.
- **Fiyat kuralı:** aynı hizmete birden çok kampanya uyuyorsa yalnızca en yüksek indirimi veren tek kampanya uygulanır. Fiyat 0 ₺'nin altına inmez.
  - Fiyat sunucuda hesaplanır (`business_service_prices`, `create_appointment`).
  - Ödeme başlarken fiyat yeniden doğrulanır. Tutar değiştiyse ödeme başlamaz; müşteri yeni toplamı görür ve onaylar.
- **Ödeme özeti** ayrı satırlarla gösterilir: Hizmet bedeli, İndirim (kampanya adı), Rango hizmet bedeli (bugün **Ücretsiz – 0,00 ₺**), Toplam, kapora ve işletmede ödenecek tutar.
- **Kalıcı kayıt:** ödeme anındaki tutarlar ve uygulanan kampanya randevuya, satış onayına ve PayTR siparişine yazılır. Kampanya sonradan değişse ya da bitse de eski ödenmiş randevular aynı görünür.
- **Komisyon ve hakediş:** mevcut kurallar korunur.
  - İşletme kampanyasının indirimini işletme karşılar; komisyon indirimli fiyattan alınır (bugünkü kural).
  - **Karar:** Rango kampanyasının maliyetini Rango üstlenir. Komisyon liste fiyatından hesaplanır. İndirim tutarı "bekleyen Rango katkısı" olarak kaydedilir ve işletmenin hakedişinden **otomatik düşülmez**. Yönetici ödemeyi yapınca **Yönetim → Komisyonlar**'da "Ödendi" olarak işaretler. İşletme bunu **Kazançlar** ekranında görür.
  - Rango kampanyasında indirim, hizmetin kampanya kaydedildiği andaki fiyatından hesaplanır. İşletme kampanya sürerken fiyatı artırırsa aradaki farkı müşteri öder; Rango'nun katkısı büyümez. Kampanya sürerken eklenen hizmetlerde eklendiği andaki fiyat esas alınır.
  - Ödeme sayfası açıkken kampanya biterse ya da başlarsa: henüz ödeme başlamadıysa yeni tutar gösterilir ve onay istenir. PayTR sayfası açılmışsa o sipariş eski tutar ve eski satış onayıyla tamamlanır.

**2. Hizmet kategorileri**
- **İşletme paneli → Hizmetler:**
  - Kategori oluşturma, yeniden adlandırma, sıralama ve silme.
  - Hizmetleri kategoriler arasında taşıma.
  - Çok sayıda hizmeti seçip tek seferde taşıma (en fazla 1000 hizmet tek işlemde).
  - Filtre ve arama.
- Kategori silinince hizmetler silinmez; "Diğer hizmetler" altına düşer. Fiyat, süre ve randevu bağlantıları değişmez.
- İşletme profili (web ve uygulama):
  - Kategori başlıkları ve üstte hızlı geçiş.
  - Tüm kategorilerde arama. Arama Türkçe karakter ve büyük/küçük harf farkını yok sayar; örneğin "ombre" yazınca "Ombré" bulunur.
- Kategorisi olmayan işletmeler bugünkü düz listeyi görür.

**3. Ödeme sonrası mesajlaşma**
- Her randevu için en fazla bir sohbet vardır.
- Sohbeti yalnızca sunucu açar: kapora ödemesi doğrulanınca (PayTR bildirimi imzasıyla doğrulandıktan sonra).
  - Ödeme beklerken ya da başarısız olduğunda sohbet açılmaz.
  - Aynı ödeme bildirimi tekrar gelirse ikinci sohbet oluşmaz.
- Müşteri: **Randevularım → Randevu detayı → İşletmeye mesaj gönder** (web ve uygulama).
- İşletme: **Randevular** ekranında ilgili randevudan cevap verir.
- Okunmamış mesaj sayıları iki tarafta da görünür. Geçmiş web ve mobilde ortaktır.
- Sohbet başlığı işletmenin profil adıdır. Sohbet hangi hizmet ve randevu için olduğunu gösterir. Saat değişikliği mevcut randevu güncelleme akışıyla, müsaitlik kontrolüyle yapılır.
- Mesajları yalnızca randevunun müşterisi ve işletme sahibi okuyabilir. Bağlantıyı açan başka bir müşteri hiçbir şey göremez.
  - **Karar:** yöneticinin mesajları doğrudan okuma yetkisi kaldırıldı. Şikâyetler, şikâyet anında alınan içerik kopyasıyla incelenir.
- **Kararlar:**
  - Kaporasız (0 ₺) randevularda doğrulanmış ödeme olmadığından yeni sohbet açılmaz.
  - Bu güncellemeden önce mesajlaşılmış randevuların sohbetleri açık kalır.
- **İşletmenin kayıtlı cep telefonu** müşteriye giden hiçbir sohbet, randevu, bildirim yanıtında ve iletişim bağlantısında yer almaz. İşletme ve yönetim ekranları bu bilgiyi ayrı bir RPC (`business_private_contact`) ile okur.
  - Tablo düzeyindeki okuma yetkisinin de kapatılması eski iOS sürümünün panellerini bozacağından `supabase/bekleyen/hide_business_phone_from_customers.sql` dosyasında bekliyor. Aşağıdaki **Adım 6**'ya bakın.

**4. Google ve Apple ile giriş (yalnızca müşteriler)**
- Müşteri giriş ve kayıt ekranlarında "Google ile devam et" ve "Apple ile devam et" düğmeleri.
  - Web: Supabase'in yönlendirmeli akışı.
  - iOS: Apple'ın yerel "Sign in with Apple" penceresi ve Google Sign-In.
- İlk girişte ek form olmadan müşteri hesabı açılır. Sonraki girişlerde aynı hesaba girilir. Bu hesaplar yalnızca müşteri yetkisi alır.
- Apple "E-postamı gizle" (`…@privaterelay.appleid.com`) desteklenir.
- Kimlik sunucuda doğrulanır: Supabase, Google ve Apple kimlik jetonunun imzasını ve nonce değerini kontrol eder.
- **Aynı e-postayla bir Rango hesabı varsa** hesap sessizce birleştirilmez; veritabanı reddeder (`VEYRA_IDENTITY_LINK_REQUIRED`). Müşterinin e-postasına tek kullanımlık bir **doğrulama kodu** gönderilir. Kod girilince Google/Apple hesabı mevcut hesaba bağlanır (Profil → **Bağlı hesaplar**'dan da yapılabilir). Bağlama izni 10 dakika geçerli, tek kullanımlıktır ve doğrulanan e-posta adresine bağlıdır; hesabın e-postası değişirse iptal olur. Şifreyi bilmek yetmez: e-posta onayı kapalı olduğundan şifreyi başkasının e-postasıyla hesap açan biri de bilebilir; veritabanı, son 10 dakikada e-posta koduyla açılmış oturum ister (`VEYRA_EMAIL_PROOF_REQUIRED`). Böylece mevcut randevular kaybolmaz ve kimse başkasının e-postasını kullanarak Google/Apple girişini ele geçiremez.
- Randevu sırasında girişe yönlendirilen müşteri aynı işletmeye, hizmete ve adıma döner.
- Apple ile açılmış hesap silindiğinde Apple yetkisi de iptal edilir (App Store kuralı 5.1.1(v)).

### Yayına alma sırası (sıra önemli)

**Adım 1 – Yedek.** Supabase → Database → Backups bölümünde güncel bir yedek olduğunu doğrulayın.

**Adım 2 – Veritabanı.** SQL Editor'de (ya da Supabase bağlantısıyla) aşağıdaki dosyaları **tek tek ve bu sırayla** çalıştırın. Her dosya tekrar çalıştırılabilir; ikinci çalıştırma bir şey bozmaz.
1. `supabase/migrations/20261207090000_sync_production_drift.sql`: depo ile canlı veritabanı arasındaki küçük farkları eşitler; canlıda değişiklik yapmaz.
2. `supabase/migrations/20261207100000_service_categories.sql`
3. `supabase/migrations/20261207110000_campaigns.sql`
4. `supabase/migrations/20261207120000_appointment_conversations.sql`
5. `supabase/migrations/20261207130000_social_login.sql`

Bu dosyalar eski siteyi ve eski iOS sürümünü bozmaz:
- Yeni parametrelerin hepsi isteğe bağlıdır.
- Yeni sütunların varsayılan değeri vardır.
- `total_price` ve `deposit_amount` ödenecek, yani indirimli tutarı taşımaya devam eder.

Kontrol sorgusu; hepsi `true` dönmeli:

```sql
select to_regclass('public.service_categories') is not null as kategoriler,
       to_regclass('public.campaigns') is not null as kampanyalar,
       to_regclass('public.appointment_conversations') is not null as sohbetler,
       exists (select 1 from pg_trigger where tgname = 'identities_guard_social_link') as sosyal_giris_korumasi,
       exists (select 1 from pg_trigger where tgname = 'users_track_email_change') as eposta_degisikligi_takibi,
       exists (select 1 from pg_trigger where tgname = 'payments_open_conversation') as odeme_sohbet_tetikleyici;
```

**Adım 3 – Edge Function'lar.** Supabase CLI ile:

```bash
supabase functions deploy paytr-token
supabase functions deploy apple-token
supabase functions deploy apple-revoke
```

- `paytr-token`: ödeme başlarken tutarı yeniden doğrular. Fiyat değiştiyse 409 ve yeni tutarı döner.
- `apple-token` ve `apple-revoke` için gereken gizli değerler aşağıda, **D) Supabase Edge Function gizli değerleri** bölümünde.
- `paytr-token` eski uygulamadan gelen ve beklenen tutar içermeyen istekleri eskisi gibi işler.

**Adım 4 – Supabase kimlik doğrulama ayarları.** Ayrıntılar aşağıda, **Google** ve **Apple** bölümlerinde.

**Adım 5 – Site.** `main` dalına birleştirin. Hostinger otomatik yayınlar. Önce **Adım 2**'nin bittiğinden emin olun: yeni site yeni RPC'leri çağırır.

**Adım 6 – iOS (ve Android) yeni sürüm.** `MOBIL-REHBERI.md` ve `APP-STORE-REHBERI.md` içindeki 7 Aralık 2026 bölümlerine bakın.
- Yeni sürüm yayınlandıktan ve kullanıcıların çoğu güncelledikten sonra `supabase/bekleyen/hide_business_phone_from_customers.sql` dosyasını tarihli bir adla `supabase/migrations/` altına taşıyıp uygulayın.
- O zamana kadar müşteri ekranları işletme telefonunu hiç istemez. Ancak giriş yapmış bir kullanıcı REST API'yi elle çağırarak bu sütunu okuyabilir.

### Google ve Apple ile giriş: sizin yapmanız gereken panel ayarları

Bu ayarlar tamamlanmadan site ve uygulama düğmeleri **göstermez**. Uygulama hangi sağlayıcıların açık olduğunu Supabase'e sorar, yani yarım bir kurulum kullanıcıya görünmez. Aşağıda `<PROJE>` yerine `lvpmtvixzfhyndfnyyvn` yazın.

**A) Apple Developer** (developer.apple.com → Account → Certificates, Identifiers & Profiles)
1. **Identifiers → App IDs → `tr.com.rango.app`** → Capabilities listesinde **Sign in with Apple** işaretleyin → Save. Xcode otomatik imzalama da bunu açar; yine de kontrol edin.
2. **Identifiers → "+" → Services IDs** → açıklama "Rango Web", tanımlayıcı `tr.com.rango.web` → Continue → Register. Sonra oluşturulan Services ID'yi açın:
   - **Sign in with Apple** işaretleyin → **Configure**.
   - Primary App ID: `tr.com.rango.app`.
   - Domains and Subdomains: `rango.com.tr`, `www.rango.com.tr`, `<PROJE>.supabase.co`.
   - Return URLs: `https://<PROJE>.supabase.co/auth/v1/callback`.
   - Next → Done → Continue → Save.
3. **Keys → "+"** → ad "Rango Sign in with Apple" → **Sign in with Apple** işaretleyin → Configure → Primary App ID `tr.com.rango.app` → Save → Continue → Register.
   - **Download** ile `.p8` dosyasını indirin. Yalnızca bir kez indirilebilir; güvenli bir yerde saklayın, depoya koymayın.
   - **Key ID**'yi not edin.
4. **Services → Sign in with Apple for Email Communication → Configure** ("E-postamı gizle" kullanan müşterilere e-posta gidebilmesi için).
   - **Email Sources** bölümüne Supabase'in e-posta gönderdiği alan adını ve adresi ekleyin. Örneğin `rango.com.tr` alan adı ve `noreply@rango.com.tr` adresi.
   - Alan adının SPF kaydı olmalıdır. Supabase'te özel SMTP (Authentication → Emails → SMTP Settings) tanımlı değilse önce `rango.com.tr` adresli bir SMTP tanımlayın; Supabase'in varsayılan göndericisi Apple'a kaydedilemez.
   - Bu yapılmazsa `…@privaterelay.appleid.com` adreslerine giden şifre sıfırlama e-postaları ulaşmaz. Giriş yine de çalışır.

**B) Supabase** (supabase.com → proje → Authentication)
1. **Sign In / Providers → Apple** → Enable:
   - **Client IDs:** `tr.com.rango.web,tr.com.rango.app`. Virgülle ayrılır; ikincisi iOS uygulamasının yerel girişi içindir.
   - **Secret Key (for OAuth):** kendi bilgisayarınızda üretin:
     `node scripts/apple-client-secret.mjs --team RB4H4UYU2R --key <KEY_ID> --client tr.com.rango.web --p8 <AuthKey_….p8 yolu>`
     Çıkan uzun metni yapıştırın.
   - ⚠️ **Bu anahtar en fazla 6 ay geçerlidir.** Takviminize 5 ay sonrası için hatırlatma koyun ve aynı komutla yenileyin. Süresi dolarsa **web** üzerinden Apple ile giriş durur; iOS uygulamasındaki yerel giriş etkilenmez.
2. **Sign In / Providers → Google** → Enable:
   - **Client ID (for OAuth):** Google'daki **Web** istemci kimliği. **Authorized Client IDs** / ek istemci kimlikleri alanına **iOS** ve **Android** istemci kimliklerini de virgülle ekleyin.
   - **Client Secret:** Web istemcisinin gizli anahtarı.
   - **Skip nonce check:** **kapalı** kalsın.
3. **Emails → Templates → Magic Link** şablonuna doğrulama kodunu ekleyin. Hesap bağlamada müşteri bu kodu girer; uygulamada e-postadaki bağlantı uygulamayı açamadığı için kod şarttır. Örnek Türkçe şablon:
   ```html
   <h2>Rango doğrulama kodunuz</h2>
   <p>Hesabınızı doğrulamak için bu kodu girin: <strong>{{ .Token }}</strong></p>
   <p>Kod kısa süre geçerlidir. Bu isteği siz yapmadıysanız bu e-postayı yok sayın.</p>
   ```
   Konu: `Rango doğrulama kodu`. **Sign In / Providers → Email** altında kod uzunluğu (Email OTP Length) 6–8, geçerlilik süresi (Email OTP Expiration) yaklaşık 600 saniye olmalı. **Authentication → Rate Limits** bölümündeki e-posta gönderim sınırının düşük olmadığını kontrol edin. Supabase'in yerleşik e-postası saatte yalnızca birkaç ileti gönderir; özel SMTP (aşağıda A-4) bu sınırı kaldırır.
4. **Sign In / Providers** sayfasının üstündeki genel ayarlarda **Allow manual linking: açık** (Profil → Bağlı hesaplar ve güvenli hesap bağlama bunu kullanır).
5. **Confirm email** bugünkü gibi **kapalı** kalabilir. Veritabanındaki `identities_guard_social_link` tetikleyicisi, aynı e-postalı mevcut hesaba izinsiz bağlamayı engeller.
6. **URL Configuration → Redirect URLs:** `https://rango.com.tr/giris` zaten var. Site `www` ile de açılıyorsa `https://www.rango.com.tr/giris` ekleyin. Test sunucusu varsa onun `/giris` adresini de ekleyin.

**C) Google Cloud Console** (console.cloud.google.com → proje seçin ya da "Rango" adıyla oluşturun)
1. **APIs & Services → OAuth consent screen** (yeni arayüzde **Google Auth Platform → Branding / Audience**):
   - User type **External**; uygulama adı **Rango**; logo; destek e-postası.
   - Authorized domains: `rango.com.tr` ve `<PROJE>.supabase.co`.
   - Gizlilik politikası ve kullanım koşulları adresleri.
   - Kapsamlar yalnızca `openid`, `email`, `profile`. Yayın durumu: **In production** ("Publish app").
2. **Credentials → Create credentials → OAuth client ID**, üç istemci:
   - **Web application:**
     - Authorized JavaScript origins: `https://rango.com.tr`, `https://www.rango.com.tr`.
     - Authorized redirect URIs: `https://<PROJE>.supabase.co/auth/v1/callback`.
     - Client ID ve Client secret'ı Supabase'e (B-2) girin. Client ID'yi ayrıca GitHub → depo → Settings → Secrets and variables → Actions → **Variables** → `VITE_GOOGLE_WEB_CLIENT_ID` olarak ekleyin (Android derlemesi için; gizli değildir).
   - **iOS:**
     - Bundle ID `tr.com.rango.app`, Team ID `RB4H4UYU2R`.
     - Çıkan Client ID'yi iOS derlerken `VITE_GOOGLE_IOS_CLIENT_ID` olarak verin (Mac'te `.env.production.local` dosyasına ya da komut satırına).
   - **Android:**
     - Paket adı `tr.com.rango.app`.
     - SHA-1 parmak izi olarak Play Console → Uygulama → **Test et ve yayınla → Kurulum → Uygulama imzalama** sayfasındaki "Uygulama imzalama anahtarı sertifikası" SHA-1 değerini girin.
     - Yükleme anahtarının SHA-1 değeri için ikinci bir Android istemcisi oluşturun.

**D) Supabase Edge Function gizli değerleri** (Edge Functions → Secrets):
- `APPLE_TEAM_ID` = `RB4H4UYU2R`
- `APPLE_KEY_ID` = A-3'teki Key ID
- `APPLE_PRIVATE_KEY` = `.p8` dosyasının tüm içeriği (`-----BEGIN PRIVATE KEY-----` satırları dahil)
- `APPLE_CLIENT_IDS` = `tr.com.rango.app,tr.com.rango.web`

Bunlar hesap silindiğinde Apple yetkisini iptal etmek için gereklidir (App Store kuralı 5.1.1(v)). Eksikse giriş çalışır ama iptal yapılamaz.

**Bilinen sınırlar:**
- **Android'de yalnızca Google** sunulur. Apple'ın Android için yerel girişi yok; Apple hesabıyla kayıt olan müşteri Android'de "Şifremi unuttum" ile şifre belirleyip girebilir.
- **Web'de** Apple yetkisinin iptali, yalnızca Supabase Apple'ın yenileme anahtarını döndürdüğünde yapılabilir. iOS'ta her zaman yapılır.
- Google ve Apple ile kaydolan müşterinin telefonu kayıtlı değildir. Kapora ödemesinden önce ödeme ekranı ad ve telefonu aynı sayfada ister (ayrı bir form açılmaz).

**Bilinen risk (e-posta onayı kapalı olduğu için, sosyal girişten bağımsız):** Biri başkasının e-postasıyla önceden şifreli hesap açtıysa, gerçek sahip e-posta koduyla doğrulayıp Google/Apple hesabını bağladıktan sonra da o şifre çalışmaya devam eder. Gerçek sahip **Şifremi unuttum** ile şifreyi değiştirerek bunu kapatabilir. Kalıcı çözüm, müşteri hesaplarında e-posta onayını açmaktır; telefonla kayıt olan işletme hesapları nedeniyle bu ayrı bir çalışma gerektirir.

### Yayından sonra test edin

Gizli pencerede, deneme hesaplarıyla ve PayTR test kartıyla, ya da gerçek küçük bir tutarla ödeyip iade ederek test edin.
- **Kampanya:** işletme paneli → Kampanyalar → "Saç Boyama" kategorisine %20 indirim.
  - 1000 ₺'lik hizmet profilde 800 ₺, ödeme özetinde "Hizmet bedeli 1.000 ₺, İndirim −200 ₺, Toplam 800 ₺" olarak görünmeli.
  - Diğer kategoriler değişmemeli.
  - Ödeme sayfası açıkken kampanyayı durdurun ve "Öde"ye basın. Yeni tutar gösterilmeli ve onay istenmeli.
- **Kategori:** 100'den fazla hizmeti seçip bir kategoriye taşıyın. Telefonda profilde hizmet adının bir parçasını arayın ve randevuya devam edin.
- **Mesaj:**
  - Kaporayı ödedikten sonra telefondan "İşletmeye mesaj gönder" ile mesaj atın.
  - İşletme web panelinden cevap versin. Müşteri cevabı webde görmeli.
  - Başka bir müşteri hesabıyla aynı `/randevularim/<id>` bağlantısı açılmamalı.
- **Google/Apple:** her biriyle kayıt olun, çıkış yapın ve tekrar girin. Aynı hesap ve randevular görünmeli. Apple'da "E-postamı gizle" ile de deneyin.

### Geri alma

- Her migration dosyasının başında ya da sonunda "Geri alma" bölümü vardır.
- Değiştirilen fonksiyonların (`create_appointment`, `pay_deposit`, `paytr_begin_order`, `paytr_apply_callback`, `send_appointment_message`, `handle_new_user`) önceki tanımları, uygulamadan önce yedek olarak saklanmalıdır. **Adım 2'den önce** şu sorguyu çalıştırın ve çıktıyı bir dosyaya kaydedin:

```sql
select n.nspname, p.proname, pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public','private')
  and p.proname in ('create_appointment','pay_deposit','paytr_begin_order','paytr_apply_callback',
                    'send_appointment_message','handle_new_user');
```

- Sosyal giriş korumasını tek başına kapatmak için `drop trigger identities_guard_social_link on auth.identities;` yeterlidir. Bunu yapmayın; ancak Google/Apple girişi tamamen kapatılıyorsa yapılabilir. Bu tetikleyici olmadan, e-posta onayı kapalıyken hesap ele geçirme riski doğar.

---

## Yöneticiler işletmelerin hizmet, fiyat, çalışan ve saatlerini düzenleyebilir (3 Aralık 2026) – ✅ YAYINDA

Yönetim → İşletmeler → bir işletmeye dokunun → **Hizmet, fiyat, çalışan ve saatleri düzenle**. İşletme sahibinin kendi ekranları o işletme için açılır:
- **Hizmetler ve fiyatlar** (ekle, düzenle, pasif yap, sil), **çalışanlar** ve hangi hizmetleri verdikleri, **haftalık çalışma saatleri**. Her işletmede çalışır: bekleyen, onaylı, askıda, reddedilmiş ve örnek işletmeler.
- Sayfanın üstündeki kutu işletmenin müşterilere görünüp görünmediğini gösterir: aktif hizmet yoksa ana sayfada ve kategori sayfalarında görünmez; hizmete atanmış aktif çalışan ya da açık gün yoksa randevu alınamaz.
- İşletme listesinde aktif hizmeti olmayan işletmeler **Hizmet yok** etiketiyle görünür.
- **Yalnızca işletme sahibinde kalanlar:** kapora, ücretsiz iptal süresi, otomatik onay, ödeme (IBAN) hesabı, randevular, takvim blokları, işletme profili. Çalışanlar kalıcı silinmez, pasif yapılır (kalıcı silme sahibin takvim bloklarını da siler).
- Yönetici bir işletmede değişiklik yaptığında işletme sahibine bildirim gider ("Rango ekibi işletmenizi güncelledi"), işletme başına en fazla 6 saatte bir. Örnek işletmelerde ve yöneticinin kendi işletmesinde bildirim gitmez. Son değişikliği kimin yaptığı `private.admin_catalog_edits` tablosunda tutulur.
- Ekranlar yalnızca yöneticinin değiştirdiği alanları kaydeder; ekran açıkken işletme sahibinin yaptığı başka değişiklikleri eski değerlerle ezmez (saha ekibiyle aynı).

**Veritabanı (uygulandı, 3 Aralık 2026, Supabase bağlantısıyla; migration listesinde `admin_business_editing` ve `admin_business_editing_rls`):** `supabase/migrations/20261203130000_admin_business_editing.sql`. Uygulamadan sonra canlıda doğrulandı: 12 kural genişletildi ve yedeklendi, 17 saha ekibi koşulu yerinde; ziyaretçiler aynı veriyi görüyor (123 hizmet, 67 çalışan, 189 çalışma saati, 327 eşleşme); güvenlik taramasına yalnızca iki yeni private tablo için "kuralsız tablo" bilgi notu eklendi (istemci erişimi yok; saha ekibi yedek tablosu ve ödeme tablolarıyla aynı, kasıtlı). Hizmet, çalışan, çalışan-hizmet eşleşmesi ve çalışma saati tablolarının yazma kurallarına, kuralın kendisini aynen koruyarak "veya giriş yapmış, askıya alınmamış yönetici" koşulunu ekler (12 kural; `business-media` deposuna çalışan fotoğrafı yükleme ve okuma dahil). İşletme sahiplerinin, saha ekibinin, müşterilerin ve ziyaretçilerin yapabildikleri değişmez. Mobil uygulamanın yeni sürümüne gerek yoktur. Uygulamadan sonra kontrol sorgusu `12` döndürmeli:

```sql
select count(*) from pg_policies
where policyname in ('services_insert','services_update','services_delete','employees_insert','employees_update',
  'working_hours_insert','working_hours_update','working_hours_delete','employee_services_insert','employee_services_delete',
  'business_media_insert_owner','business_media_read_owner')
  and coalesce(qual, '') || coalesce(with_check, '') like '%is_admin%';
```

**Geri alma (gerekirse):** değiştirilen kuralların özgün hâli `private.admin_edit_policy_backup` tablosunda saklanır. Saha ekibi kuralları da geri alınacaksa **önce bu blok** çalıştırılmalıdır:

```sql
do $$
declare r record;
begin
  for r in select * from private.admin_edit_policy_backup loop
    if r.qual is not null then
      execute format('alter policy %I on %I.%I using (%s)', r.policyname, r.schemaname, r.tablename, r.qual);
    end if;
    if r.with_check is not null then
      execute format('alter policy %I on %I.%I with check (%s)', r.policyname, r.schemaname, r.tablename, r.with_check);
    end if;
  end loop;
end $$;
drop trigger if exists services_admin_edit on public.services;
drop trigger if exists employees_admin_edit on public.employees;
drop trigger if exists employee_services_admin_edit on public.employee_services;
drop trigger if exists working_hours_admin_edit on public.working_hours;
```

---

## Saha ekibi işletme bilgilerini girebilir (30 Kasım 2026) – ✅ YAYINDA

Saha ekibi, kendi referans koduyla gelen (veya yöneticinin kendisine atadığı) işletmelerin bilgilerini işletme sahibi adına girebilir. Saha paneli → İşletmelerim → **Eksikleri tamamla / Bilgileri düzenle**:
- **Hizmetler ve fiyatlar** (ekle, düzenle, pasif yap, sil), **çalışanlar** ve hangi hizmetleri verdikleri, **haftalık çalışma saatleri**.
- **Profil ve görseller:** ad, kategoriler, şehir/ilçe/adres, telefon, e-posta, açıklama, hizmet verilen kitle, harita konumu, logo, kapak ve galeri.
- **Yalnızca işletme sahibinde kalanlar:** kapora türü ve oranı, ücretsiz iptal süresi, otomatik onay, ödeme (IBAN) hesabı, randevular, takvim blokları, müşteriler, yorumlar, kazanç. Askıya alınmış işletmeleri saha ekibi yalnızca görür.
- Saha elemanı bir işletmede değişiklik yaptığında işletme sahibine bildirim gider ("Saha temsilciniz işletmenizi güncelledi"). Sahip aynı eleman için en fazla 6 saatte bir bildirim alır; sık değişiklik yapmak bildirimi susturamaz. Hiçbir şeyi değiştirmeyen kayıtlar bildirim göndermez. İşletme başka elemana aktarılırsa yeni elemanın ilk değişikliği yeniden bildirilir.
- Saha elemanı çalışanları yalnızca pasif yapabilir (kalıcı silme, sahibin takvim bloklarını da sileceği için yalnızca sahipte). Bir kaydı (hizmet, çalışan, saat) başka bir işletmeye taşıyamaz. Yeni görsel yükleyebilir ama yüklenmiş görselleri depodan silemez ya da üzerine yazamaz.
- Saha ekranları yalnızca elemanın değiştirdiği alanları kaydeder; ekran açıkken işletme sahibinin yaptığı başka değişiklikleri eski değerlerle ezmez.
- Yetki referansa bağlıdır: yönetici işletmeyi başka elemana aktarırsa, elemanı pasif yaparsa, elemanın ya da işletme sahibinin hesabı askıya alınırsa erişim hemen biter.

**Veritabanı (uygulandı, 30 Kasım 2026, SQL Editor):** `supabase/migrations/20261130120000_field_agent_business_editing.sql`. Uygulamadan sonra canlıda doğrulandı: 17 kural genişletildi ve özgün hâlleri yedeklendi; ziyaretçiler ve giriş yapmış müşteriler birebir aynı veriyi görüyor (123 hizmet, 67 çalışan, 182 çalışma saati, 327 eşleşme); Supabase performans taraması değişmedi, güvenlik taramasına yalnızca yedek tablo için "kuralsız tablo" bilgi notu eklendi (ödeme tablolarıyla aynı, kasıtlı). Migration SQL Editor'den çalıştırıldığı için Supabase'in migration listesinde görünmez. Mevcut erişim kurallarının her birine, kuralın kendisini aynen koruyarak "veya bu işletmeyi getiren aktif saha elemanı" koşulunu ekler (her tabloda işlem başına tek kural düzeni korunur). İşletme sahiplerinin, müşterilerin ve ziyaretçilerin yapabildikleri değişmez; eski site etkilenmez. Uygulamadan sonra kontrol sorgusu `17` döndürmeli:

```sql
select count(*) from pg_policies
where coalesce(qual, '') || coalesce(with_check, '') like '%field_agent_business_ids%';
```

**Geri alma (gerekirse):** değiştirilen kuralların özgün hâli `private.field_agent_policy_backup` tablosunda saklanır. Aşağıdaki blok kuralları eski hâline döndürür (sitenin saha düzenleme ekranı bundan sonra kaydedemez; işletme sahipleri ve müşteriler etkilenmez):

```sql
do $$
declare r record;
begin
  for r in select * from private.field_agent_policy_backup loop
    if r.qual is not null then
      execute format('alter policy %I on %I.%I using (%s)', r.policyname, r.schemaname, r.tablename, r.qual);
    end if;
    if r.with_check is not null then
      execute format('alter policy %I on %I.%I with check (%s)', r.policyname, r.schemaname, r.tablename, r.with_check);
    end if;
  end loop;
end $$;
revoke execute on function public.field_agent_update_business(uuid, jsonb), private.field_agent_update_business(uuid, jsonb) from authenticated;
```

---

## Güvenlik denetimi ve arayüz yenilemesi (27 Kasım 2026)

**Veritabanı (uygulandı):** `supabase/migrations/20261127013938_harden_public_grants.sql`. Sitenin gösterdiği hiçbir şeyi değiştirmez; yalnızca veritabanının kendisinin esirgemesi gereken yetkileri kaldırır:
- İşletmelerin `phone` ve `email` sütunları giriş yapmadan okunamaz (önceden yalnızca istemcinin sütun listesi gizliyordu). **`businesses` tablosuna eklenen yeni bir sütun, bu dosyadaki gibi `anon` rolüne ayrıca verilmedikçe ziyaretçilere görünmez.**
- `search_businesses` `private` şemasına taşındı (genel sarmalayıcı aynı); sonuç eskisiyle birebir aynıdır.
- Yorumlarda `customer_id` giriş yapmadan okunamaz. Yalnızca giriş yapanların okuduğu tablolarda (`profiles`, `appointments`, `payments` vb.) `anon` rolünün hiçbir yetkisi kalmadı. `TRUNCATE` / `REFERENCES` / `TRIGGER` yetkileri kaldırıldı.
- İşletme adresi (slug) biçimi veritabanında zorunlu; işletme sahibi sonradan değiştiremez.

**Sizin yapmanız gerekenler:**
1. **GitHub deposu herkese açık.** Kaynak kod, migration'lar, bu rehberler ve imzalı uygulama dosyaları (Actions → Artifacts) herkes tarafından görülebiliyor. Depoyu gizli yapın (Settings → General → Danger Zone → Change visibility), ardından Hostinger'ın Git bağlantısını yeniden yetkilendirin ve bir deneme yayını yapın.
2. Denetimde karar bekleyen diğer konular (canlı ödemeye geçiş öncesi adımlar, telefonla kayıt doğrulaması, Android imza sırları) depo herkese açık olduğu için buraya yazılmadı; oturum raporunda sıralıdır.
3. Supabase'de `tasima-ici` adlı Edge Function (410 döndüren boş sürüm) panelden silinebilir.

**Arayüz:** yazı tipleri (Figtree + Newsreader, `src/fonts.css`), renk ve köşe ölçeği (`tailwind.config.js`, `src/index.css`), ortak bileşenler, ana sayfa, işletme sayfası, kategoriler, giriş kabuğu, paneller. Statik sayfalar (`seo/prerender.ts`, `src/lib/seo/blockStyles.ts`) aynı görünümle üretilir. Hazır kapak görsellerinde artık yalnızca fotoğraflar (`sector-*-3` … `-8`) sunulur; daha önce seçilmiş eski kapaklar çalışmaya devam eder. Ana sayfadaki slogan sabittir ("Randevunun yeni yolu.").

---

## Frankfurt'a taşınma (26 Kasım 2026) – ✅ YAPILDI

**Geçiş yapıldı (26 Kasım 2026, 21:17–21:24 UTC, yaklaşık 7 dakika bakım):** Bakım modu açıldı. Eski projede istemci yazmaları durduruldu (aşağıya bakın). Veriler son kez kopyalanıp tablo tablo doğrulandı: 34 tablonun ve 2 dosyanın hepsi eşleşti. Site yeni adresle açıldı. Canlı CSP başlığı ve sitenin bütün Supabase istekleri `lvpmtvixzfhyndfnyyvn` adresine gidiyor.

**Eski projede (Tokyo) yapılanlar, hepsi geri alınabilir:**
- `ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.rango_tasindi_engel'`: anon/authenticated rollerinden gelen yazma istekleri `VEYRA_BOOKING_CLOSED` hatası alır. Okumalar ve STABLE RPC'ler (arama, uygun saatler) çalışır. Geri almak için: `ALTER ROLE authenticator RESET pgrst.db_pre_request; NOTIFY pgrst, 'reload config';`
- `auth.users` tablosunda `rango_tasindi_kayit_engel` tetikleyicisi: yeni kayıt açılmaz.
- 3 pg_cron işi durduruldu (`cron.alter_job(..., active := false)`).
- `paytr-token` 503 döndüren bir sürümle değiştirildi, böylece eski uygulamadan yeni ödeme başlamaz. Asıl kod depoda ve yeni projede yayında.
- Geçici taşıma fonksiyonları (`tasima-disa` eski projede, `tasima-ici` yeni projede) 410 döndüren sürümle değiştirildi. Panelden silebilirsiniz.

Aşağıdaki bölüm geçişten önceki planı ve kontrol listesini olduğu gibi tutar.

**Neden:** İlk Supabase projesi (`ocgqkdhrmjesrbksnrlh`, adı "dating") Tokyo'da (ap-northeast-1). Kullanıcılar Türkiye'de olduğu için veritabanı Frankfurt'taki yeni projeye (`lvpmtvixzfhyndfnyyvn`, adı "rangociddi", eu-central-1) taşınıyor. Supabase'de bir projenin bölgesi sonradan değiştirilemez, bu yüzden her şey yeni projeye kopyalanır.

| | Eski (Tokyo) | Yeni (Frankfurt) |
|---|---|---|
| Adres | `https://ocgqkdhrmjesrbksnrlh.supabase.co` | `https://lvpmtvixzfhyndfnyyvn.supabase.co` |
| Yayınlanabilir anahtar | `sb_publishable_4XWej0uOwOHjYXDwXYB7AQ_e2b8xLXr` | `sb_publishable_QYneF84_HqC8NdctqQ1mPA_496aY6Z5` |
| PayTR Bildirim URL | `…ocgqkdhrmjesrbksnrlh…/functions/v1/paytr-callback` | `https://lvpmtvixzfhyndfnyyvn.supabase.co/functions/v1/paytr-callback` |

**Hazır olanlar (Claude, Supabase bağlantısıyla):**
- **Şema:** 46 migration'ın hepsi aynı sürüm numaralarıyla uygulandı. Migration geçmişi eski projedekiyle birebir aynı. 14 Kasım'dan önceki 30 migration eski projede bozuk biçimde (kaçışlı satır sonları, yanlış bölünmüş ifadeler) kayıtlı olduğu için bunlar `supabase/migrations/` dosyalarından çalıştırıldı. İçerikleri kayıtlı olanlarla aynı.
- **Karşılaştırma:** tablolar, sütunlar, 174 kısıtlama, 93 indeks, 125 fonksiyon (gövde ve yetkileriyle birlikte), 72 RLS kuralı, tablo ve sütun yetkileri, tetikleyiciler, event trigger'lar, 3 pg_cron işi, realtime yayını ve depolama klasörü iki projede de birebir aynı. Farklı olan tek şey `claim_first_admin` yetkisiydi: migration'daki yetki kaldırma "yönetici varsa" koşuluna bağlı olduğu için yeni projede açık kalmıştı. Yetki elle kaldırıldı.
- **Edge Function'lar:** `support-ai`, `paytr-token`, `paytr-status`, `paytr-refund` (`verify_jwt` açık) ve `paytr-callback` (`verify_jwt` kapalı) depodaki koddan yayınlandı. Paket özetleri (`ezbr_sha256`) eski projede çalışan sürümlerle birebir aynı.
- **Deneme veri kopyası:** 34 tablo (auth.users ve auth.identities dahil, yani şifreler de taşınıyor) ve 2 depolama dosyası kopyalandı. Satır sayıları ve içerik özetleri eşleşti. Verilerde eski adresi gösteren 2 görsel bağlantısı yeni adrese çevrildi. Geçiş anında bu kopya silinip yeniden alınacak.
- **Kod:** `vite.config.ts` içindeki varsayılan adres ve anahtar yeni projeye çevrildi. Ayrıca bir panelde ya da `.env`'de eski Tokyo adresi kalmışsa derleme onu kullanmaz: yeni projeye geçer ve `[rango] UYARI: … kullanımdan kalkan eski Supabase projesini … gösteriyor` yazar (`RETIRED_PROJECT_REFS`). Bu değişiklik geçiş anına kadar `main`'e alınmaz.
- **Bakım ekranı:** `src/pages/Maintenance.tsx` (Art Deco tasarım). `src/lib/maintenance.ts` içindeki `MAINTENANCE_ENABLED = true` ile açılır.

**Sizin yeni projede yapmanız gerekenler (geçişten önce, Supabase paneli → `rangociddi` projesi):**
1. **Authentication → Sign In / Providers → Email → "Confirm email": KAPALI.** Yeni projede açık geliyor. Açık kalırsa geçişten sonra kimse kayıt olamaz (telefonla kayıt "oturum açılamadı" hatası verir).
2. **Authentication → URL Configuration → Site URL:** `https://rango.com.tr` (varsayılanı `http://localhost:3000`).
3. **Redirect URLs:** `https://rango.com.tr/giris`, `https://rango.com.tr/sifre-yenile`, `https://www.rango.com.tr/giris`, `https://www.rango.com.tr/sifre-yenile`. Eski projede başka adres varsa onları da ekleyin.
4. **Sign In / Providers:** yalnızca Email açık. "Allow new users to sign up" açık, Anonymous sign-ins kapalı (kod anonim giriş kullanmıyor), Phone ve OAuth kapalı. "Secure password change" açık.
5. **Şifre:** Minimum password length 8, "Leaked password protection" açık. Diğer şifre kuralları eski projedekiyle aynı olsun.
6. **Authentication → Emails → Security** altındaki "Password changed" / "Email changed" bildirimleri kapalı (telefon hesaplarının teknik adreslerine posta gitmesin). CAPTCHA kapalı.
7. **E-posta:** eski projede özel SMTP ya da Türkçe şablon tanımladıysanız aynısını girin. Rate limit, JWT süresi ve oturum ayarlarını da eski projedekiyle eşleyin. Bunlar MCP ile okunamıyor; eski projenin ilgili sayfalarına bakarak kopyalayın.
8. **Edge Functions → Secrets:** `PAYTR_MERCHANT_ID`, `PAYTR_MERCHANT_KEY`, `PAYTR_MERCHANT_SALT` girilmiş görünüyor (fonksiyonlar anahtar eksik hatası vermiyor). `OPENAI_API_KEY` ile, eski projede varsa `OPENAI_SUPPORT_MODEL`, `SITE_URL`, `SUPPORT_AI_USER_HOURLY` ve `SUPPORT_AI_GLOBAL_DAILY` değerlerini de eski projenin Secrets sayfasından kopyalayın.
9. **Hostinger:** hPanel → rango.com.tr → Node.js → ortam değişkenlerinde `VITE_SUPABASE_URL` / `SUPABASE_URL` ve anahtar değişkenleri varsa yeni adres ve anahtarla değiştirin ya da silin (silinirse `vite.config.ts` içindeki varsayılan kullanılır). Bolt'taki `.env` ve Bolt'un Supabase bağlantısı için de aynısı geçerli.

**Geçiş sırası (yaklaşık 10–15 dakika kesinti):**
1. Bakım modu `main`'e alınır (`MAINTENANCE_ENABLED = true`). Site yaklaşık 20 saniye içinde bakım ekranına geçer.
2. Eski projede yazma durdurulur. Mobil uygulama bakım modundan etkilenmez; o yüzden eski veritabanında anon/authenticated rollerinin yazması kapatılır. Bunun için ya Supabase → Settings → API Keys → "Disable JWT-based API keys" kullanılır (kurulu Android sürümü eski anahtarı kullanıyor), ya da Claude bir PostgREST `db_pre_request` engeli ekler. İki yol da geri alınabilir.
3. Eski projede başlamış ama bitmemiş PayTR ödemesi olmadığı kontrol edilir (`private.paytr_orders`, durum `started`).
4. Claude veriyi son kez kopyalar ve doğrular: tablo tablo satır sayısı ve içerik özeti, dosyalar ve adres düzeltmesi.
5. **Siz:** PayTR Mağaza Paneli → Destek & Kurulum → Ayarlar → **Bildirim URL** = `https://lvpmtvixzfhyndfnyyvn.supabase.co/functions/v1/paytr-callback`.
6. Yeni adres ve `MAINTENANCE_ENABLED = false` birlikte `main`'e alınır. Hostinger siteyi yeni veritabanından derler; statik SEO sayfaları da yeni veriden üretilir.
7. Kontrol: canlı CSP başlığında `lvpmtvixzfhyndfnyyvn` görünmeli. Gizli pencerede giriş, yeni kayıt, telefonla işletme girişi, şifremi unuttum ve randevu akışı denenmeli.
8. Eski projede pg_cron işleri durdurulur, "Allow new users to sign up" kapatılır. Geçici taşıma fonksiyonları (`tasima-disa` eski projede, `tasima-ici` yeni projede) etkisiz bir sürümle değiştirilir. Panelden silmeniz önerilir.
9. **Herkes bir kez yeniden giriş yapar.** Şifreler taşınır ama oturumlar taşınmaz: yeni projenin imza anahtarı farklıdır.

**Android:** Kurulu uygulamalar eski adresi içinde taşır ve bakım modundan etkilenmez. Yeni adresli sürüm, geçiş commit'inden sonra `main`'den derlenip Play'e yüklenmeli (bkz. `MOBIL-REHBERI.md`). Yeni sürüm yayılana kadar eski projeyi **duraklatmayın ve silmeyin**. Son 24 saatte uygulama trafiği 2 cihazdan geliyordu ve hepsi okuma isteğiydi.

---

## 0. Supabase API anahtarı geçişi (23 Kasım 2026) – site ve fonksiyonlar geçti; Android sürümü ve eski anahtarların kapatılması bekliyor

**Neden:** Supabase eski (legacy) JWT tabanlı `anon` ve `service_role` anahtarlarını kaldırıyor. [Resmî geçiş rehberine](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys) göre eski anahtarlar 2026 sonuna kadar çalışıyor. [GitHub duyurusunda](https://github.com/orgs/supabase/discussions/29260) tarih "Late 2026, TBC" olarak geçiyor, yani kesin gün açıklanmadı. Eski anahtarlar kapandığında bu anahtarı kullanan site, uygulama sürümü ve fonksiyonlar hiçbir isteği tamamlayamaz. Yerlerine yayınlanabilir (`sb_publishable_…`, tarayıcı ve uygulama için) ve gizli (`sb_secret_…`, yalnızca sunucu için) anahtarlar geçiyor.

**Yapılanlar:**
- **Site ve uygulama kodu:** `vite.config.ts` içindeki varsayılan anahtar, projenin `default` adlı yayınlanabilir anahtarı oldu. Pakete artık hiçbir yoldan eski JWT anahtarı giremez. Bir panelde ya da `.env`'de Rango projesinin eski anahtarı kalmışsa derleme yerine projenin `sb_publishable_` anahtarını kullanır ve uyarı yazar. Başka bir projenin eski anahtarı, gizli anahtarlar ve tanınmayan değerler derlemeyi durdurur. Böylece eski anahtarla yanlışlıkla bir site ya da mağaza sürümü çıkamaz. `.env` dosyasında `VITE_SUPABASE_PUBLISHABLE_KEY` (yeni ad) ya da `VITE_SUPABASE_ANON_KEY` (eski ad) kullanılabilir. İkisi birden varsa yenisi geçerlidir.
- **Edge Function'lar** (`support-ai`, `paytr-token`, `paytr-status`, `paytr-refund`, `paytr-callback`): anahtarlarını Supabase'in kendiliğinden verdiği `SUPABASE_PUBLISHABLE_KEYS` / `SUPABASE_SECRET_KEYS` değişkenlerinden (`default` anahtarı) okuyor. Eski `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` hiç kullanılmıyor, yedek olarak bile. Fonksiyonlar 22–23 Kasım 2026'da Supabase bağlantısı üzerinden yayınlandı: support-ai v8, paytr-token v6, paytr-status v4, paytr-refund v2, paytr-callback v4. Yayındaki kod depodakiyle birebir aynı. Eski anahtarlar açık olduğu sürece eski ve yeni sürümler birlikte sorunsuz çalışır.
- **`verify_jwt` değişmedi:** `paytr-callback`'te kapalı, diğer dördünde açık. Supabase'in bu kontrolü kullanıcı oturum JWT'lerini doğrular: eski HS256'yı ve projenin zaten kullandığı ES256 imzalama anahtarlarını. API anahtarı ise bu kontrolde JWT yerine geçmez. Dört fonksiyonu yalnızca giriş yapmış kullanıcılar çağırır ve fonksiyonlar kullanıcıyı ayrıca `auth.getUser()` ile doğrular. Ayrıntı `supabase/config.toml` içinde.
- Gizli (`sb_secret_…`) anahtar kodda, depoda ya da bu rehberde yazılı değildir; Supabase onu fonksiyonlara kendisi verir. Veritabanında eski anahtarı kullanan bir cron işi, `pg_net` çağrısı ya da webhook yok (kontrol edildi).

**Test edildi (23 Kasım 2026, yeni anahtarlarla, canlı Supabase projesine karşı):** Yeni derlemeyle şunlar denendi:
- kayıt, çıkış ve yeniden giriş, profil kaydı, keşfet/arama,
- destek konuşması (`support-ai` çağrıldı, konuşma temsilciye aktarıldı),
- KVKK hesap silme. Deneme hesabı bu yolla silindi, deneme destek konuşması da temizlendi.

Fonksiyonlar gizli anahtarla veritabanına ulaştı: `paytr-status`, `paytr-token`, `paytr-refund` ve `support-ai`. `paytr-callback` de anahtarını buldu. Supabase ağ geçidi günlüklerinde fonksiyonların yalnızca yeni anahtarları kullandığı görüldü.

**Canlı yayın (23 Kasım 2026, 17:03 UTC):** Geçiş `main`'e alındıktan yaklaşık 75 saniye sonra Hostinger yeni paketi yayınladı. Canlı pakette yalnızca `sb_publishable_` anahtarı var, eski JWT yok. Canlı sitede yeni bir deneme hesabıyla şu zincir denendi:
- kayıt,
- Black Blade Barbershop'ta randevu. Bu, tohum verisinden gelen ve 20 Kasım PayTR testinde kullanılan deneme işletmesi.
- satış onayı kaydı,
- `paytr-token`: PayTR ödeme jetonu alındı,
- `paytr-status`: PayTR durum sorgusu "ödeme yok" (004) döndü, doğru sonuç,
- saatin serbest bırakılması ve hesap silme. Test kayıtları temizlendi.

**Henüz yapılmadı:** test kartıyla ödeme → PayTR bildirimi (`paytr-callback`) → iptal → admin iadesi (`paytr-refund`). PayTR ödeme sayfası, testin yapıldığı yurt dışı bağlantıda "Sistem Bakımda" gösterdi. Bu adımları Türkiye'den bir tarayıcıyla deneyin (aşağıdaki 3. adım). İade onayı için admin hesabı gerekir.

**Günlüklere göre eski anahtarı hâlâ kullananlar (23 Kasım 2026):**
1. ~~canlı site `rango.com.tr`~~: 23 Kasım 17:03 UTC'de yeni anahtarla yeniden yayınlandı. Açık sekmelerde eski sayfa kalan ziyaretçilerin istekleri sayfa yenilenene kadar eski anahtarla gelebilir.
2. **cihazlara yüklenmiş Android uygulaması.** Türkiye'deki birkaç telefonda (ikisinde giriş yapılmış hesaplar var) ve Google Play'in yayın öncesi test cihazlarına benzeyen ABD cihazlarında kullanılıyor. Bu sürüm eski anahtarla derlenmiş; eski anahtarlar kapatılınca **tamamen çalışmaz hale gelir**.

### Sizin yapmanız gerekenler (sırayla)

**1. Site yayını: kendiliğinden.** `rango.com.tr` 22 Kasım 2026'dan beri Hostinger'dan sunuluyor (`platform: hostinger`). Hostinger, GitHub'da `main`'e gelen her değişiklikten sonra siteyi kendiliğinden derleyip yayınlıyor. Bu geçiş `main`'e alındığında site de yeni anahtarla yayınlandı. Bolt'tan ya da Netlify'dan ayrıca yayınlamanız gerekmez.

**2. Panellerde kalan eski anahtarı temizleyin (önerilir, zorunlu değil).** Derleme, bir panelde ya da `.env`'de Rango projesinin eski anahtarını görürse durmaz: yerine projenin `sb_publishable_` anahtarını kullanır ve derleme günlüğüne `[rango] UYARI: … eski (legacy) anon anahtarı var` yazar. Yine de karışıklık olmasın diye eski değeri değiştirin:
- **Hostinger:** hPanel → Web Siteleri → rango.com.tr → Node.js uygulaması → ortam değişkenleri. `VITE_SUPABASE_ANON_KEY` ya da `SUPABASE_ANON_KEY` değeri `eyJ…` ile başlıyorsa yeni anahtarla değiştirin. Hiç tanımlı değilse bir şey yapmanıza gerek yok.
- **Bolt** (`.env`) ve mobil uygulamayı derlediğiniz bilgisayardaki `.env`: aynı değişikliği yapın. Adres satırı aynı kalır; tırnak ve boşluk koymayın:
  ```
  VITE_SUPABASE_URL=https://lvpmtvixzfhyndfnyyvn.supabase.co
  VITE_SUPABASE_ANON_KEY=sb_publishable_QYneF84_HqC8NdctqQ1mPA_496aY6Z5
  ```
- Anahtar Supabase panelinde **Settings → API Keys → "Publishable and secret API keys"** sekmesindeki **Publishable key** değeridir ve gizli değildir; zaten sitenin koduna gömülür. **Secret key'i (`sb_secret_…`) hiçbir yere kopyalamayın.**
- Bolt'tan Edge Function yayınlamadan önce Bolt'taki kodun son `main` olduğundan emin olun. Eski bir kopya yayınlanırsa fonksiyonlar eski anahtar değişkenlerine döner ve eski anahtarlar kapanınca çalışmaz.

**3. Canlı siteyi doğrulayın.**
- Paketteki anahtarı kontrol edin. Şu komut site dosyasının adını verir:
  ```bash
  curl -s https://rango.com.tr/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.js'
  ```
  Çıkan dosya adını aşağıdaki `<dosya>` yerine yazın. İlk komut en az 1, ikincisi 0 vermeli:
  ```bash
  curl -s https://rango.com.tr/assets/<dosya> | grep -c sb_publishable_
  ```
  ```bash
  curl -s https://rango.com.tr/assets/<dosya> | grep -c eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9
  ```
- Gizli pencerede şu akışları deneyin (site şu an "PayTR test" modunda olduğu için gerçek tahsilat olmaz):
  1. Deneme müşteri hesabıyla giriş yapın.
  2. **Kendi deneme işletmenizde** randevu alın (gerçek bir işletmeye bildirim gitmesin).
  3. Satış onayı kutusunu işaretleyip PayTR test kartıyla ödeyin ("Ödeme Yap" → 3D sayfasında "Gönder"). Randevu birkaç saniyede onaylanmalı; bu adım PayTR bildirimini (`paytr-callback`) ve durum sorgusunu (`paytr-status`) dener.
  4. Randevuyu iptal edin. Otomatik iade talebi açılmalı.
  5. Admin hesabıyla **Yönetim → İadeler**'de iadeyi onaylayın. PayTR iadesi gönderilmeli (`paytr-refund`).
  6. **Destek**'te bir mesaj gönderin (`support-ai`).
  7. Bir kez çıkış yapıp tekrar giriş yapın.
- İsterseniz bu adımlardan sonra Claude'a (Supabase bağlantısıyla) günlükleri kontrol ettirin. Hangi isteğin hangi anahtarla geldiği Supabase ağ geçidi günlüklerinde görünür.

**4. Android uygulamasının yeni sürümünü yayınlayın** (ayrıntı: `MOBIL-REHBERI.md`, "Supabase anahtarı ve mağaza sürümleri"). Son `main` ile `npm run android` → imzalı yeni `.aab` (sürüm kodunu artırın) → Google Play'de mevcut sürümün bulunduğu kanal(lar)a yükleyin. Eski sürümlerin trafiği bitene kadar 6. adımı yapmayın. Play güncellemeleri birkaç gün sürebilir; Supabase'in son tarihi 2026 sonu olduğu için bunu bekletmeyin.

**5. Eski anahtarı kullanan kalmadığını doğrulayın.** Claude'dan Supabase bağlantısıyla son 24 saatin ağ geçidi günlüklerini anahtar türüne göre saydırmasını isteyin. Eski anahtar istekleri günlükte `request.sb.jwt.apikey.payload.role = anon / service_role` olarak, yeni anahtarlar `request.sb.apikey.apikey.prefix = sb_publishable_… / sb_secret_…` olarak görünür. Kullanılan sorgu:
```sql
select multiIf(log_attributes['request.sb.jwt.apikey.payload.role'] in ('anon', 'service_role'), 'ESKİ', startsWith(log_attributes['request.sb.apikey.apikey.prefix'], 'sb_'), 'yeni', 'anahtarsız') as anahtar,
       log_attributes['request.headers.referer'] as kaynak, count(*) as istek, max(timestamp) as son
from logs where source = 'edge_logs' group by anahtar, kaynak order by istek desc
```
"ESKİ" satırlarında `https://rango.com.tr/`, `https://www.rango.com.tr/` (site) ve `https://localhost/` (Android uygulaması) kalmamalı. `127.0.0.1` / `localhost:4173` gibi kaynaklar geliştirme ve test çalıştırmalarıdır. Kaynağı boş "ESKİ" satırlar `curl` / `node` gibi betiklerden gelir; 23 Kasım'da birkaç tane görüldü. Bunları tanımıyorsanız, eski anahtarı içeren bir betik ya da otomasyon olup olmadığını kontrol edin.

**6. Eski anahtarları kapatın.** Supabase → **Settings → API Keys → "Legacy API Keys"** sekmesindeki **Disable JWT-based API keys** düğmesine basın. Sonra 3. adımdaki akışları kısaca tekrar deneyin. Bir şey bozulursa aynı sayfadan eski anahtarları yeniden açabilirsiniz; işlem geri alınabilir.

> İsteğe bağlı, zorunlu değil: Kullanıcı oturumları zaten ES256 imzalama anahtarıyla imzalanıyor. Eski anahtarlar kapatıldıktan sonra **Settings → JWT Keys** sayfasında eski (legacy) JWT secret'ı da iptal edebilirsiniz. Supabase bunu yalnızca eski anahtarlar kapalıyken izin verir.

---

## 1. Hostinger'a yükleme (site kodu)

> **Not (23 Kasım 2026):** `rango.com.tr` artık **Hostinger**'dan sunuluyor (sunucu yanıtında `platform: hostinger`). GitHub'da `main`'e gelen her değişiklik birkaç saniye içinde kendiliğinden derlenip yayınlanıyor. 22 Kasım'da birleştirilen bir değişiklik yaklaşık 20 saniye sonra canlıdaydı. 20 Kasım'a kadar site Netlify'dan, Bolt'un yayınlama düğmesiyle sunuluyordu.

1. hPanel → **Web Siteleri → rango.com.tr → Node.js** bölümüne girin.
2. Bu zip dosyasını yükleyin ve **Ayarlar ve yeniden dağıtma** ile yeniden dağıtın.
3. Derleme ayarları:
   - Çerçeve: **Vite**
   - Derleme komutu: `npm run build`
   - Çıktı klasörü: `dist`
   - Node sürümü: **22.x** (en az 20.19)
   - Kök dizin (Root directory): **boş** ya da `/` (depo kökü). Bu alan yalnızca uygulama oluşturulurken (içe aktarılırken) seçilebilir.

   > **Git ile dağıtım notu:** Kök dizin `.bolt` olarak kalırsa `.bolt/package.json` köprüsü devreye girer: Hostinger derlemeyi `.bolt` içinde başlattığında asıl projeyi depo kökünde kurup derler ve çıktıyı `.bolt/dist` klasörüne koyar. Kalıcı çözüm, uygulamayı kök dizin boş (ya da `/`) olacak şekilde GitHub'dan yeniden içe aktarmaktır.
   >
   > - Supabase ayarları şu sırayla okunur: `.env` dosyası ya da `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` (eski adıyla `VITE_SUPABASE_ANON_KEY`) ortam değişkenleri → Hostinger'ın "Veritabanı bağla → Supabase" sihirbazının yazdığı `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` (ya da `SUPABASE_ANON_KEY`) → `vite.config.ts` içindeki varsayılan (herkese açık) değerler. Adres ve anahtar her zaman birlikte verilmelidir.
   > - Anahtar projenin `sb_publishable_` ile başlayan yayınlanabilir anahtarı olmalıdır. Rango projesinin eski (legacy) anon anahtarı verilmişse derleme yerine `vite.config.ts` içindeki yayınlanabilir anahtarı kullanır ve uyarı yazar. Başka bir projenin eski anahtarı, gizli (`sb_secret_` / `service_role`) anahtar ya da tanınmayan bir değer verilirse derleme durur ve hangi değişkenin düzeltileceğini yazar. Hostinger sihirbazı eski anon anahtarını yazmışsa ortam değişkenini `sb_publishable_` anahtarıyla değiştirin (bkz. 0. bölüm).
   > - Köprü kullanılırken Hostinger'ın güvenlik taraması yalnızca bağımlılığı olmayan `.bolt` klasörünü görür. Gerçek bağımlılıkların `npm audit` özeti derleme günlüğünün sonunda yer alır.

4. Dağıtımdan sonra kontrol edin:
   - Güvenlik taraması (Vulnerabilities) **0 açık** göstermeli (köprü kullanılıyorsa derleme günlüğündeki `npm audit` özetine bakın).
   - `https://rango.com.tr/kesfet` sayfasını açıp **yenileyin**; 404 vermemeli.
   - `https://rango.com.tr/yasal/aydinlatma-metni` açılmalı.

> `public/.htaccess` dosyası HTTPS yönlendirmesi, sayfa yenilemede 404 vermemesi ve güvenlik başlıklarını (CSP, HSTS, X-Frame-Options vb.) sağlar.
> Eğer derin bir sayfayı yenilediğinizde 404 alırsanız, Hostinger panelinde "SPA / tüm istekleri index.html'e yönlendir" seçeneğini açın.

---

## 2. Veritabanı güvenlik güncellemesi (Supabase) – ✅ YAPILDI (15 Kasım 2026)

Bu adım Supabase bağlantısı üzerinden sizin yerinize uygulandı; **tekrar çalıştırmanıza gerek yok.**
Uygulanan dosyalar (Supabase'in migration listesinde de kayıtlı):
- `supabase/migrations/20261114200000_rango_security_hardening.sql`
- `supabase/migrations/20261115090000_restore_explicit_anonymous_checks.sql` (Supabase güvenlik taramasının uyarısını gideren küçük ek)

Yapılan kontroller:
- Uygulamadan önce: yönetici hesabı var; canlı veritabanı önceki 30 migration ile birebir aynıydı (elle yapılmış değişiklik yoktu).
- Uygulamadan sonra: tablolar, kurallar (RLS), izinler ve fonksiyonlar test veritabanındaki beklenen sonuçla birebir aynı.
- pg_cron açıldı; `rango-expire-stale-bookings` (5 dakikada bir) ve `rango-retention` (her gece) görevleri kuruldu.
- Supabase güvenlik taramasında yalnızca pg_cron'un kendi tabloları (`cron.job`, `cron.job_run_details`) için uyarı kalır. Bu tablolara siteden erişim yoktur, görmezden gelebilirsiniz.

Sizin yapmanız gereken tek şey: bir deneme müşteri hesabı açıp **Profil → Hesabımı sil** ile hesap silmeyi bir kez denemek (gerçek veya yönetici hesabıyla denemeyin).

Bu güncelleme şunları yaptı:
- **Örnek (demo) işletmeler:** Görünmeye devam eder ama randevu almaz. Uydurma telefon ve e-postaları silinir, aktif randevuları iptal edilir.
- **Aynı gün randevular:** Her zaman işletme onayına düşer. Başlangıç saati geçen ve hâlâ cevaplanmamış talepler otomatik reddedilir, kapora iadesi açılır.
- **Takvim kilitleme:** Bir hesabın sınırsız sahte randevuyla takvim doldurması engellenir (`VEYRA_LIMIT`).
- **İptal süresi:** Randevu alındığı anda sabitlenir. İşletme sonradan değiştirse de müşteri, randevuyu aldığı andaki kurala tabi olur.
- **Askıya alınan hesaplar:** Randevu ve işletme işlemi yapamaz.
- **Destek yapay zekâsı:** Kullanım kotası eklenir (kişi başı ve toplam). KVKK başlıklı talepler sadece yöneticilere görünür.
- **KVKK hesap silme:** `delete_my_account` fonksiyonu eklenir.
- **İlk yönetici kurulumu:** Doğrulanmış e-posta şartı getirilir; yönetici belirlendikten sonra kurulum kapatılır.
- **Fotoğraf deposu:** İşletme görsellerinin herkes tarafından listelenmesi kapatılır.
- **Müşteri bilgileri:** İşletmeler sadece gerçekten randevu almış müşterilerini görür.
- **Test ödemeleri:** Bildirimlerde "kartınızdan tahsilat yapılmadı" yazar.
- **Saklama süresi:** Notlar 12 ay sonra, kapanmış destek yazışmaları 2 yıl sonra temizlenir (pg_cron açıksa).

---

## 3. Destek yapay zekâ fonksiyonu (Supabase Edge Function) – ✅ YAPILDI (15 Kasım 2026)

Dosya: `supabase/functions/support-ai/index.ts`. Supabase bağlantısı üzerinden yayınlandı (giriş kontrolü `verify_jwt` açık). Son sürüm **v8**: 22 Kasım 2026'da yeni API anahtarlarına geçirildi (bkz. 0. bölüm).
Yayındaki kodun bu dosyayla birebir aynı olduğu doğrulandı ve fonksiyonun çalıştığı test edildi. Tekrar yayınlamanıza gerek yok.
İleride kodu değiştirirseniz `supabase functions deploy support-ai` ile (veya Bolt üzerinden, Bolt'taki kod son `main` ise) yeniden yayınlayın.

> **Açık sorun (26 Kasım 2026): destek asistanı yanıt veremiyor.** İki neden vardı:
> 1. `OPENAI_SUPPORT_MODEL` gizli değişkeninde model adı yerine `key_` ile başlayan bir değer duruyordu, OpenAI de `404 model_not_found` döndürüyordu. Kod artık model adına benzemeyen değeri yok sayıp varsayılan `gpt-6-luna`'yı kullanıyor (support-ai v10). `gpt-4o-mini` 14 Ocak 2027'de kapanacağı için varsayılan değiştirildi. Supabase → Edge Functions → Secrets'ta `OPENAI_SUPPORT_MODEL`'i silin ya da bir model adı yazın. Oradaki `key_…` değerinin ne olduğunu da kontrol edin: yanlış yere yapıştırılmış bir anahtar ya da kimlikse ilgili yerde yenileyin.
> 2. **OpenAI hesabında kredi bitmiş:** OpenAI şimdi `429 insufficient_quota` (`credit_balance_exhausted`) döndürüyor. OpenAI hesabınıza (platform.openai.com → Billing) kredi ekleyene kadar her konuşma temsilciye aktarılır. Kredi eklendikten sonra `gpt-6-luna` ile yapılandırılmış yanıtın (strict `json_schema`) çalıştığı bir destek mesajıyla denenmeli. Hata alırsanız `OPENAI_SUPPORT_MODEL` değerini `gpt-5.4-mini` yapın.

- `OPENAI_API_KEY` tanımlı değilse tüm destek mesajları doğrudan temsilciye gider; yurt dışına veri aktarımı olmaz.
- **Öneri:** OpenAI ile KVKK standart sözleşmesi imzalanıp Kurum'a bildirilene kadar `OPENAI_API_KEY`'i tanımlamayın.
- Anahtarı tanımlarsanız OpenAI panelinden **aylık harcama limiti** koyun.

---

## 4. Supabase kimlik doğrulama ayarları

**Authentication → Sign In / Providers / URL Configuration** altında:
- **Confirm email:** **kapalı** kalmalı. Telefonla kayıt olan işletme sahipleri, numaradan üretilen teknik bir giriş adresiyle (`tel-90…@rango.com.tr`) kaydedilir; bu adres e-posta alamaz. Ayar açılırsa telefonla kayıtlar tamamlanamaz (kayıttan sonra oturum açılmaz) ve onay e-postaları geri döner. Şu an kayıtta hiçbir onay e-postası gönderilmiyor; yasal metinler de buna göre yazıldı.
- **Phone provider:** **kapalı** kalmalı. SMS sağlayıcısı yok; telefonla giriş, e-posta/şifre altyapısı üzerinden teknik adresle yapılır.
- **Secure password change:** açık. Uygulama, şifre değiştirmeden önce mevcut şifreyle yeniden giriş yaptırdığı için telefon hesaplarına doğrulama e-postası gerekmez.
- **Leaked password protection:** açık
- **Güvenlik bildirim e-postaları** (**Authentication → Emails → Security**: "Password changed", "Email address changed" vb.): **kapalı** kalmalı. Açılırsa telefon hesaplarındaki her şifre değişikliği (yöneticinin verdiği geçici şifre dahil) teknik adrese e-posta gönderir; bu e-postalar geri döner ve gönderici itibarını düşürür.
- **Site URL:** `https://rango.com.tr`
- **Redirect URLs:** `https://rango.com.tr/giris` ve `https://rango.com.tr/sifre-yenile`
- Yönetici hesapları için iki adımlı doğrulamayı (**MFA / TOTP**) açmanız önerilir.
- `rango.com.tr` e-posta sunucusuna, alıcısı `tel-` ile başlayan iletileri **sessizce silen** (geri döndürmeyen, hiçbir kutuya teslim etmeyen) bir kural ekleyin; **tümünü yakala (catch-all)** ya da `tel-` ile başlayan kutu/takma ad tanımlamayın. Supabase'in şifre yenileme ve sihirli bağlantı uçlarını herkes çağırabildiği için teknik adreslere e-posta gönderilmesi sunucu tarafında engellenemez; bu kural olmadan bu iletiler geri döner (gönderici itibarı düşer) ya da bir kutuya düşer.

### İşletmeler için telefonla kayıt (26 Kasım 2026)

İşletme sahipleri e-posta yerine cep telefonu numarasıyla da kaydolabilir (müşteriler yalnızca e-postayla). Numara giriş bilgisidir; teknik adres hiçbir ekranda, dışa aktarımda veya üçüncü tarafa giden veride gösterilmez ve ona e-posta gönderilmez. Şifresini unutan telefon hesabı sahibi WhatsApp destek hattına kayıtlı numarasından yazar; yönetici kimliği doğruladıktan sonra geçici şifre verir.

- Veritabanı: `supabase/migrations/20261126100000_phone_signup_for_businesses.sql`. Yeni site yayınlanmadan **önce** SQL Editor'de (ya da Supabase bağlantısıyla) uygulayın; eski siteyi etkilemez. Telefon hesaplarında `profiles.email` boş, `profiles.phone` kayıtlı numaradır; bu numara başka bir numarayla değiştirilemez. Yönetici fonksiyonları: `admin_reset_phone_password` (geçici şifre, açık oturumları kapatır) ve `admin_phone_login_users`.
- Yasal metinler: Kullanım Koşulları ve KVKK Aydınlatma Metni bu değişiklikle güncellendi (`LEGAL_VERSIONS.terms` ve `.privacy` = `2026-11-26`).

**Yayından sonra test edin** (gizli pencerede, deneme hesaplarıyla; test kayıtlarını sonra silin):
- Kayıt → hesap türü "İşletme" → "Telefon numarası" ile kayıt. Kayıttan hemen sonra oturum açılmalı; Profil ve işletme panelinde teknik adres hiçbir yerde görünmemeli.
- Çıkış → Giriş ekranında "E-posta veya telefon" alanına numarayı yazıp giriş.
- Yönetim → Kullanıcılar → bu hesap → "Geçici şifre oluştur". Eski şifreyle giriş yapılamamalı, geçici şifreyle yapılabilmeli; açık oturumlar kapanmalı.
- Geçici şifreyle girdikten sonra şifre değiştirme: mevcut şifre + yeni şifre. Yeni şifreyle yeniden giriş yapılabilmeli ve hiçbir e-posta gönderilmemeli (Supabase → Authentication → Logs).
- Aynı numarayla ikinci bir işletme kaydı açılamamalı; müşteri kaydında e-posta alanına `tel-…@rango.com.tr` biçiminde bir adres yazılınca kayıt reddedilmeli.

---

## 5. KVKK – kod dışında yapmanız gerekenler

Kod tarafındaki uyum ekranları hazır: aydınlatma metni, kullanım koşulları, çerez politikası, iptal/iade, KVKK başvuru, künye, veri indirme ve hesap silme. Ancak aşağıdakiler **sizin** tarafınızdan yapılmalıdır:

1. **Yurt dışı aktarım (KVKK md. 9):** Supabase, Hostinger ve OpenAI (açarsanız) ile Kurul'un ilan ettiği **standart sözleşmeyi** imzalayın ve imzadan sonra **5 iş günü içinde Kurum'a bildirin**. Aydınlatma metni bu sözleşmelerin yapılmış olmasını varsayar.
2. **VERBİS:** Kayıt yükümlülüğünüzü değerlendirin. Kayıt olursanız numarayı `src/lib/legal.ts` → `verbis` alanına yazın.
3. **Kişisel veri saklama ve imha politikası** ile **veri ihlali müdahale planı** hazırlayın. İhlali 72 saat içinde Kurul'a bildirme yükümlülüğü vardır.
4. **İşletmelerle** ayrı bir hizmet sözleşmesi yapın. Kullanım koşullarına temel hükümler eklendi; kapsamlı bir sözleşme önerilir.
5. **Erişim kayıtları (5651):** Supabase ve Hostinger log saklama sürelerini kontrol edin.
6. Yasal metinleri yayına almadan önce bir **avukata kontrol ettirin**.
7. Şirket bilgileri `src/lib/legal.ts` dosyasındadır:
   - Unvan vergi levhasındakiyle **birebir** aynı olmalı (ör. "… Ltd. Şti.").
   - Açık adres eksiksiz yazılmalı.
   - KEP adresi varsa eklenmeli.
   - Telefon eklenmeli.

---

## 6. Ödeme – PayTR iFrame API (20 Kasım 2026)

Kaporalar **PayTR iFrame API** ile alınır. Müşteri kart bilgisini PayTR'nin güvenli ödeme sayfasına girer; kart bilgisi Rango'ya hiç gelmez. Ödeme yalnızca PayTR'nin sunucudan sunucuya gönderdiği bildirimle (ya da PayTR durum sorgusuyla) onaylanır.

**Kurulu olanlar (Supabase'e yüklendi):**
- Edge Function'lar: `paytr-token` (ödeme sayfası), `paytr-callback` (PayTR Bildirim URL), `paytr-status` (PayTR durum sorgusu ile yedek kontrol), `paytr-refund` (admin iadesi PayTR'ye gider). 22–23 Kasım 2026'da yeni Supabase API anahtarlarına geçirildiler (bkz. 0. bölüm).
- Gizli anahtarlar Supabase → Edge Functions → Secrets altında: `PAYTR_MERCHANT_ID`, `PAYTR_MERCHANT_KEY`, `PAYTR_MERCHANT_SALT`. Kodda veya GitHub'da **yoktur**.
- Veritabanı: `supabase/migrations/20261120095952_paytr_iframe_payments.sql`, `20261120104422_paytr_refunds_reconcile_admin_mode.sql`, `20261120110336_paytr_testers.sql`, `20261120111919_paytr_review_fixes.sql`, `20261120112728_paytr_security_fixes.sql`, `20261120113849_paytr_protocol_fixes.sql`.
- İzleme: `rango-paytr-notification-health` (pg_cron, 10 dakikada bir). Bir ödeme yalnızca durum sorgusuyla onaylanıp PayTR'nin bildirimi 15 dakika içinde gelmezse adminlere "PayTR bildirimi ulaşmıyor" bildirimi gider (Bildirim URL'yi kontrol edin).
- Site: ödeme sayfası (sitede iframe, uygulamada uygulama içi tarayıcı), admin **Ayarlar → Ödeme altyapısı** ile mod değiştirme, admin **İadeler** ekranında PayTR iadesi.

**Ödeme modları (Yönetim → Ayarlar → Ödeme altyapısı):**
- **Test (kartsız):** Eski test akışı, hiçbir ödeme kuruluşuna bağlanılmaz.
- **PayTR test:** Müşteri PayTR sayfasına gider, PayTR test modundadır; test kartı sayfada hazır gelir ("Ödeme Yap" → 3D sayfasında "Gönder"). Gerçek tahsilat yoktur.
- **PayTR canlı:** Gerçek tahsilat. Yalnızca PayTR mağazanız canlıya alındıktan sonra açın.

**Sizin yapmanız gerekenler (PayTR paneli):**
1. **Bildirim URL (zorunlu):** PayTR Mağaza Paneli → Destek & Kurulum → Ayarlar → Bildirim URL:
   `https://lvpmtvixzfhyndfnyyvn.supabase.co/functions/v1/paytr-callback` (26 Kasım 2026'daki Frankfurt taşınmasından önce `ocgqkdhrmjesrbksnrlh` idi)
   Bu girilmezse PayTR ödemeyi "Devam Ediyor" olarak bekletir: para mağaza hesabınıza aktarılmaz ve iade yapılamaz (PayTR hata 007).
2. Site "PayTR test" modundayken bir test ödemesi yapın. PayTR panelinde İşlem & Rapor → İşlemler sayfasında işlemin "Başarılı" göründüğünü kontrol edin ("Devam Ediyor" görünüyorsa Bildirim URL'yi kontrol edin).
3. Canlıya geçiş: PayTR panelinde Destek & Kurulum → Canlı Mod → "Evet, Entegrasyonu Tamamladım" → "Canlı Moda Geçiş Talebi Gönder".
4. PayTR'den canlı mod SMS/e-postası gelince Yönetim → Ayarlar → Ödeme altyapısı → **PayTR canlı**.

**Test edildi (20 Kasım 2026, PayTR test modu):** ödeme sayfası, test kartıyla ödeme, PayTR bildirimiyle randevu onayı (birkaç saniye), müşteri iptali → otomatik iade talebi, admin iadesinin PayTR İade API ile gönderilmesi, PayTR durum sorgusu ve sitede iframe içinden ödeme (PayTR ödeme sonrası ana pencereyi `odeme-sonuc.html` sayfasına yönlendirir, o da müşteriyi ödeme sayfasına geri getirir).

**Test hesapları:** Platform "Test (kartsız)" modundayken bile belirli hesaplar PayTR'yi (her zaman PayTR test modunda) kullanabilir: `INSERT INTO private.paytr_testers (user_id) VALUES ('<kullanıcı id>');` Silmek için `DELETE FROM private.paytr_testers WHERE user_id = '<kullanıcı id>';`

**İadeler:** Yönetim → İadeler ekranında PayTR ile alınmış bir ödemenin iadesini onayladığınızda tutar PayTR üzerinden karta gönderilir. PayTR iadeyi mağaza bakiyenizden yapar; bakiye yetersizse (hata 010) iade reddedilir ve ekranda PayTR'nin mesajı görünür. Aynı iade iki kez gönderilmez.

**Önemli – pazaryeri modeli:** Rango kaporayı işletmeler adına tahsil ediyor. Standart PayTR mağazasında para yalnızca vergi levhasındaki hesaba (Rango'ya) ödenir. İşletmelere ödeme dağıtmak için PayTR'nin **Pazaryeri çözümü** (Platform Transfer) veya TCMB lisansı gerekebilir. Canlıya geçmeden PayTR temsilcinize ve bir hukukçuya danışın.

### Satış onayı (PayTR sözleşmesi md. 7.2, 6.4, 7.3, 10.3)

**Ne yapar:**
- Ödeme ekranında müşteri **satış onayı** kutusunu işaretlemeden ödeme başlatılamaz (ne test ödemesi ne de PayTR ödeme sayfası).
- Onay; sözleşme sürümü, dili ve onay anındaki ön bilgilendirme bilgileriyle (işletme adı ve adresi, hizmet, uzman, tarih, tutarlar, iptal süresi) `sale_consents` tablosuna kaydedilir. Kayıtlar 10 yıl saklanır; sitede ve servis anahtarıyla elle değiştirilemez.
- Aşağıdaki 2. adım uygulandıktan sonra `pay_deposit` ve PayTR siparişleri, onay kaydı olmayan ödemeyi başlatmaz.
- Sözleşme metni: `/yasal/satis-sozlesmesi`. İptal ve İade Koşulları ile birlikte kabul edilir.
- Site altbilgisinde ve ödeme ekranında PayTR cümlesi ve www.paytr.com bağlantısı gösterilir (md. 10.3).
- Müşterinin "Verilerimi indir" dosyasında kendi satış onayları da yer alır.

**Metin değişirse:** `src/lib/legal.ts` → `LEGAL_VERSIONS.sale` değerini yayın tarihiyle `YYYY-AA-GG` biçiminde güncelleyin (ör. `2026-12-01`; aynı gün ikinci bir değişiklik için `2026-12-01.2`). İleri bir tarih yazmayın. Başka biçimde yazılan sürüm veritabanınca reddedilir: satış onayı kaydedilemez ve hiçbir ödeme tamamlanamaz.

**Veritabanı güncellemesi iki adımdır ve sıra önemlidir.** Dosyaları tek tek SQL Editor'de (ya da Supabase bağlantısıyla) uygulayın. `supabase db push` kullanmayın: bekleyen bütün dosyaları birlikte uygular.
1. `supabase/migrations/…_record_sale_consent.sql` (onay tablosu ve kayıt fonksiyonu). Yeni site yayınlanmadan **önce** uygulanır ve eski siteyi etkilemez. Kontrol sorgusu `true` döndürmeli:
   `select to_regclass('public.sale_consents') is not null and to_regprocedure('public.record_sale_consent(uuid,text,text)') is not null;`
2. `supabase/bekleyen/require_sale_consent_for_payment.sql` (onaysız ödemeyi reddetme). Aşağıdakilerin **hepsi** doğrulandıktan sonra uygulanır. Erken uygulanırsa eski kodla açılmış ödeme ekranlarında ödemeler "Bir sorun oluştu" hatasıyla durur.
   - Site yeni kodla yayınlandı: Bolt'taki proje GitHub'daki son `main`'i içeriyor ve Bolt'tan yayınlandı (Netlify). Site Hostinger'dan sunuluyorsa hPanel → Node.js'teki son derleme başarılı olmalı. Yayın veya derleme hata verirse eski site yayında kalır; o durumda 2. adımı uygulamayın.
   - Komut satırından kontrol: `curl -s https://rango.com.tr/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.js'` komutunun verdiği dosyada (`curl -s https://rango.com.tr/assets/<dosya> | grep -c satis-sozlesmesi`) sonuç en az 1 olmalı (eski sitede 0).
   - Gizli pencerede `https://rango.com.tr/yasal/satis-sozlesmesi` açılmalı. Başlık "Mesafeli Hizmet Satış Sözleşmesi ve Satış Onayı" olmalı, özette "Sürüm: 2026-11-20" yazmalı. Eski site bu adresi KVKK Aydınlatma Metni'ne yönlendirir. Sayfanın altında PAYTR cümlesi ve www.paytr.com bağlantısı olmalı.
   - Deneme müşteri hesabıyla, kendi deneme işletmenizde bir test ödemesi yapın (gerçek bir işletmeye bildirim gitmesin). "Satış onayı" kutusu görünmeli ve ödeme tamamlanmalı. `select appointment_id, sale_terms_version, consent_locale, payment_mode, accepted_at from sale_consents order by accepted_at desc limit 1;` sorgusu bu randevuyu göstermeli. Ardından randevuyu iptal edin.
   - Yeni site yayına çıktıktan sonra en az 15 dakika (ödeme bekleme süresi) geçmiş olmalı. `select count(*) from appointments where status = 'pending_payment' and created_at > now() - interval '15 minutes';` sonucu 0 olmalı.
   - Dağıtılmış bir mobil uygulama varsa o da satış onayını içeren koddan derlenmiş olmalı. Uygulama site kodunu kendi içinde taşır (`capacitor.config.ts` → `webDir: 'dist'`); eski koddan derlenmiş bir uygulama 2. adımdan sonra ödeme yapamaz.

   Uyguladıktan sonra test ödemesini bir kez daha yapın; ödeme tamamlanmalı. Ardından dosyayı, Supabase'in kaydettiği sürüm numarasıyla `supabase/migrations/` klasörüne taşıyın.
- **Geri alma:** 2. adım uygulandıktan sonra site satış onayı olmayan eski bir sürüme döndürülecekse önce 2. adımı geri alın. Bu durumlar: Netlify'da (veya Hostinger'da) eski bir dağıtımı yeniden yayınlamak, GitHub'da geri almak ya da Bolt'tan eski kodu yayınlamak. Geri alma adımları dosyanın başındaki "Rollback" notundadır. Geri alınmazsa bütün ödemeler durur.
- **Not:** `20261114200000_rango_security_hardening.sql` yeniden çalıştırılırsa `pay_deposit` satış onayı kontrolü olmadan eski haline döner. O durumda 2. adım dosyasını hemen ardından yeniden çalıştırın.

**PayTR veya banka belge isterse (md. 6.4 ve 7.3: 2 iş günü içinde):** Supabase SQL Editor'de aşağıdaki sorguyu randevu koduyla çalıştırın. Sonucu, o sürümdeki sözleşme metniyle birlikte gönderin. O sürümün metni, GitHub'da `src/pages/legal/legalContent.ts` ve `src/lib/legal.ts` dosyalarının o tarihteki halidir.

```sql
SELECT a.booking_code, c.accepted_at, c.sale_terms_version, c.consent_locale, c.payment_mode, c.payment_provider,
       c.business_name, c.business_address, c.service_name, c.employee_name, c.starts_at, c.duration_minutes,
       c.total_price, c.deposit_amount, c.pay_at_business, c.cancellation_hours,
       p.provider_payment_id, p.status AS payment_status, p.paid_at, p.card_brand, p.card_last4,
       a.status AS appointment_status, a.cancelled_by, a.cancelled_at
FROM public.sale_consents c
JOIN public.appointments a ON a.id = c.appointment_id
LEFT JOIN public.payments p ON p.appointment_id = c.appointment_id
WHERE a.booking_code = 'VY…';
```

**"PayTR canlı"ya geçmeden önce yapılması gerekenler (hukuki):**
0. **Site metinleri:** Canlıya geçtiğiniz gün `src/lib/seo/config.ts` içindeki `PAYMENTS_IN_TEST_MODE` değerini `false` yapın (bkz. bölüm 7.6); aksi halde Sık Sorulan Sorular'da "test modu" notu kalır.
1. **Cayma hakkı:** Sözleşme ve ön bilgilendirme, Mesafeli Sözleşmeler Yönetmeliği'ne göre 14 günlük cayma hakkını yazar; bu hak hizmete başlanana kadar geçerlidir. Gerçek tahsilatta iptal kuralı da buna uymalıdır. Müşteri cayma süresi içinde ve randevu başlamadan iptal ederse kapora iade edilmelidir. Bunun için `cancel_appointment` ve iptal penceresindeki uyarı güncellenmelidir. Kuaför ve güzellik hizmetlerinde istisna (md. 15/1-g) uygulanabileceğini düşünüyorsanız bunu bir avukatla netleştirin; o durumda metinler de değişmelidir (yeni sürüm).
2. **Sözleşme örneğinin iletilmesi:** Ödemeden sonra müşteriye ön bilgilendirme ve sözleşmenin onayladığı sürümü e-postayla gönderilmelidir. E-posta bir "kalıcı veri saklayıcı"dır (TKHK md. 4, MSY md. 7). Şu an otomatik gönderim yok; isteyen müşteriye destekten gönderilir.
3. **Hizmet sağlayıcı kimliği:** Ön bilgilendirmede işletmenin unvanı, vergi numarası, açık adresi ve telefonu gösterilmelidir (MSY md. 5/1-b, c). Bu bilgiler işletmelerden toplanmalıdır; PayTR alt işyeri tanımı için de gerekir.
4. **Rango künyesi:** `src/lib/legal.ts` dosyasında `COMPANY.legalName`, vergi levhası ve PayTR sözleşmesindeki unvanla birebir aynı olmalıdır. `COMPANY.address` açık adres olmalıdır (mahalle, cadde/sokak, no, ilçe/il).
5. **Barındırma sağlayıcısı (KVKK):** Site Netlify'dan sunulduğu sürece aydınlatma metninde barındırma sağlayıcısı olarak Netlify, Inc. (ABD) yazmalıdır. Şu an metinde Hostinger yazıyor. Yurt dışı aktarım bölümü ile standart sözleşme ve Kurum'a bildirim de buna göre güncellenmelidir.
6. **İşletmelerle sözleşme (PayTR Platform ek hükümleri):** Kapora işletme adına tahsil edildiği için işletmelerle bir sözleşme gerekir. Bu sözleşme şu hükümleri içermelidir: ticari temsil (yetki), PayTR kurallarına uyum, belge ve onay kayıtları. Yukarıdaki "pazaryeri modeli" notuyla birlikte değerlendirin.

---

## 7. SEO (arama motoru görünürlüğü) – 23 Kasım 2026

Bu bölümdeki her şey kodda hazırdır ve site yayınlandığında (GitHub'da `main`'e birleştirilip yeniden derlendiğinde) kendiliğinden devreye girer.

### 7.1 Hangi sayfa dizine girer?

| Adres | Arama motorunda | Not |
| --- | --- | --- |
| `/` | Evet | Ana sayfa. Web'de yönlendirme yoktur; `/kesfet` aynı sayfadır ve canonical adresi `/` olur. Mobil uygulama açılış ekranıyla başlamaya devam eder. |
| `/izmir` | En az 1 işletme varsa | Şehir sayfası. |
| `/izmir/<kategori>` (ör. `/izmir/berber`) | En az 1 işletme varsa | Kategori sayfası. Ana sayfadaki ve `/kategoriler`deki kategori kutuları buraya gider. |
| `/izmir/<semt>` ve `/izmir/<semt>/<kategori>` | En az 2 işletme varsa | Tek işletmeli bir liste, o işletmenin kendi sayfasının kopyası olur; ikinci işletme gelince kendiliğinden açılır. |
| `/i/<işletme>` | Sahibi ve en az bir hizmeti varsa | Örnek (sahipsiz) ve deneme işletmeleri hariç. |
| `/kategoriler`, `/sss`, `/isletmeler-icin`, `/yasal/...` | Evet | |
| `/ara` (her türlü arama, filtre, sıralama), `/giris`, `/kayit`, giriş gerektiren sayfalar | Hayır | `noindex`. |

- "İşletme" burada **gerçek ve randevu alınabilir** işletme demektir: sahibi olan, en az bir aktif hizmeti olan ve deneme listesinde olmayan. Eşikler `src/lib/seo/listing.ts` → `INDEX_THRESHOLDS` içindedir.
- Eşiğin altındaki sayfalar çalışır ama `noindex` taşır ve sitemap'e girmez. Bir şehir/semt/kategori sayfasında hiç gerçek işletme yoksa, sayfa boş kalmasın diye örnek işletmeler "Örnek işletme" etiketiyle gösterilir.
- **Deneme işletmeleri:** `src/lib/seo/config.ts` → `TEST_BUSINESS_SLUGS`: `black-blade` (PayTR testinde kullanılan, tohum verisinden gelen işletme) ve `rango-demo-kuafor` (App Store / Play incelemesi). Bu listedeki işletmeler Google'a gerçek işletme olarak sunulmaz ve 13 Aralık 2026'dan beri müşteri aramasında ve ana sayfada da listelenmez (adresleri açılmaya devam eder; "Rango Demo Kuaför" içinde "demo" geçen bir aramayla bulunur). Aynı liste veritabanındaki `search_businesses` fonksiyonunda da yazılıdır (`20261213090000_search_businesses_v2.sql`). Yeni bir deneme işletmesi açarsanız ya da birini kaldırırsanız iki listeyi birlikte güncelleyin.
- **Örnek (sahipsiz) işletmeler:** 13 Aralık 2026'dan beri müşteri aramasında ve ana sayfada görünmez; yalnızca hiç gerçek işletmesi olmayan şehir/semt/kategori sayfalarında "Örnek işletme" etiketiyle gösterilir. Stok (Pexels) fotoğrafları da artık gösterilmez; yerlerine "Temsili görsel" etiketli sektör görseli çıkar.

### 7.2 Metinler nerede, nasıl değişir?

- Şehir/semt/kategori sayfalarının tamamı (başlık, açıklama, liste, fiyat tablosu, sık sorulan sorular, bağlantılar) işletme verisinden üretilir: `src/lib/seo/pages/landing.ts`. Elle yazılmış, yere özgü bir iddia yoktur.
- Sık Sorulan Sorular: `src/lib/seo/pages/faq.ts`. "İşletmeler için": `src/lib/seo/pages/forBusiness.ts`. Ana sayfanın alt bölümleri: `src/lib/seo/pages/home.ts`. Ortak bloklar: `src/lib/seo/pages/common.ts`.
- **Metin kuralı:** Bu dosyalardaki her cümle uygulamanın gerçek davranışını ya da yasal metinleri anlatır. Sayı ("500+ salon"), üstünlük ("en iyi"), garanti, sabit komisyon oranı, ödeme takvimi, mağaza uygulaması gibi doğrulanamayan iddialar bilerek yazılmamıştır. İptal, cayma ve iade yanıtları İptal, Erteleme ve İade Koşulları'ndaki ifadeyle aynıdır; o metin, kapora/iptal kuralı ya da komisyon modeli değişirse bu dosyaları da güncelleyin.

### 7.3 Teknik yapı (özet)

- Her sayfanın başlığı, açıklaması, canonical adresi, paylaşım etiketleri ve yapısal verisi (schema.org: Organization, WebSite, LocalBusiness, BreadcrumbList, ItemList, FAQPage): `src/lib/seo/`.
- Derleme (`npm run build`) sonunda `seo/prerender.ts`, dizine girecek her sayfa için `dist/_seo/` altına statik bir HTML yazar, sayfanın verisini içine gömer (uygulama açılınca "yükleniyor" ekranı göstermeden devralır) ve `sitemap.xml` üretir. Kategoriler ve işletmeler derleme anında Supabase'den okunur.
- Aynı derleme, `dist/.htaccess` içine bu sayfaları asıl adreslerinde sunan kuralları yazar. `public/.htaccess` içindeki `# __SEO_STATIC_PAGES__` satırını **silmeyin**; kurallar onun yerine yazılır.
- Arama motoru botları siteyi her zaman Türkçe görür (`src/i18n/locale.ts`).
- Var olmayan dosya adresleri (ör. eski bir `/assets/...js`) artık uygulama sayfası yerine gerçek 404 döner. Statik sayfalardan biri sunucuda eksikse site bozulmaz; o adreste uygulamanın kendisi açılır.
- İşletme ve liste sayfaları "önce kapalı" çalışır: sayfa verisini yükleyip dizine girebileceğini doğrulayana kadar (ve veri yüklenemezse) `noindex` kalır.

### 7.4 Yayından sonra kontrol

```bash
curl -s https://rango.com.tr/robots.txt | head -3
```
```bash
curl -s https://rango.com.tr/sitemap.xml | grep -c "<loc>"
```
```bash
curl -s https://rango.com.tr/izmir | grep -o "<title>.*</title>"
```
```bash
curl -s https://rango.com.tr/sss | grep -o "<title>.*</title>"
```

- İlk komut `# Rango - https://rango.com.tr` ile başlamalı, ikincisi 10'dan büyük bir sayı vermeli.
- Üçüncü komut "İzmir … Randevusu | Rango" (başlık, o an listelenen kategorilerden oluşur), dördüncüsü "Sık Sorulan Sorular…" yazmalı. İkisi de "Rango | Online Kuaför, Berber ve Güzellik Randevusu" yazıyorsa statik sayfa kuralları çalışmıyordur (site yine çalışır); derleme günlüğünde `[rango] SEO: … statik sayfa` satırını ve sunucudaki `.htaccess` içinde `/_seo/` geçen `RewriteRule` satırlarını kontrol edin.
- Bir işletme sayfasını [Rich Results Test](https://search.google.com/test/rich-results) ile deneyin.

### 7.5 Sizin yapmanız gerekenler

1. **Google Search Console:** `rango.com.tr` için "Alan adı" mülkü ekleyin (Hostinger DNS'e TXT kaydı). Site Haritaları → `https://rango.com.tr/sitemap.xml` gönderin; ana sayfa, `/izmir` ve `/isletmeler-icin` için "Dizine eklenmesini iste" deyin.
2. **Bing Webmaster Tools** ve **Yandex Webmaster:** aynı sitemap'i ekleyin (Bing, Search Console'dan içe aktarabilir).
3. **İşletme kazanın.** Sıralamayı en çok belirleyen şey gerçek işletme sayısıdır: şu an randevu alınabilen 2 gerçek işletme var, bu yüzden dizine giren liste sayfası da azdır. Her yeni işletme kendi sayfasını, kategori ve (ikinci işletmeyle) semt sayfalarını kendiliğinden açar. `/isletmeler-icin` sayfası bu amaçla hazırlandı; işletme sahiplerine bu adresi gönderin.
4. **Google İşletme Profili:** İşletmelere, kendi Google profillerindeki "Randevu" bağlantısına Rango sayfalarını (`https://rango.com.tr/i/…`) eklemelerini önerin; Instagram profillerine de aynı bağlantıyı koysunlar. Yerel aramalarda en etkili adım budur.
5. **Yeni işletmeler için bir şey yapmanız gerekmez** (bkz. 7.8): sayfası, sitemap kaydı ve arama motoru bildirimi en geç ~3 saat içinde kendiliğinden oluşur.
6. **İçerik:** İşletmelerin açıklama, fotoğraf, hizmet ve çalışma saatlerini eksiksiz doldurmasını sağlayın; sayfanın Google'daki metni, fiyat tablosu ve "pazar günü açık mı" yanıtı bunlardan oluşur.
7. **Örnek (demo) işletmeler:** Gerçek işletme sayısı arttıkça yayından kaldırın.

### 7.8 Otomatik SEO yenileme (yeni işletmeler)

`.github/workflows/seo-refresh.yml` her 3 saatte bir GitHub'da çalışır:
1. Siteyi canlı veriden derler (`SEO_REQUIRE_DATA=1`: Supabase okunamazsa durur, boş sitemap asla yayınlanmaz).
2. Arama motorlarına gösterilen sayfaları `seo/published.json` ile karşılaştırır. Yeni bir işletme yayına girdiyse (onaylanmış, sahibi olan ve en az bir hizmeti olan), bir işletme kapandıysa ya da başlık, adres, saat, hizmet, fiyat veya puan değiştiyse dosyayı günceller ve `main`'e gönderir ("rango-seo-bot" commit'leri). Hostinger her gönderimde siteyi kendiliğinden yeniden yayınlar.
3. Yayın canlıya çıkınca değişen adresleri **IndexNow** ile Bing ve Yandex'e bildirir (anahtar dosyası: `public/da1d16257c6fb884424a06e439e51720.txt`; silmeyin).

Google'a ayrıca bildirim gerekmez (Google bu tür bildirimleri kabul etmiyor); Search Console'a bir kez gönderilen sitemap'i düzenli okur.

- Elle çalıştırmak: GitHub → Actions → **SEO yenileme** → *Run workflow*.
- Sıklığı değiştirmek: dosyadaki `cron` satırı (ör. `*/30 * * * *` yarım saatte bir; GitHub dakikalarını daha çok kullanır).
- Görev hata verirse GitHub e-postayla haber verir; site etkilenmez, yalnızca yeni işletmenin statik sayfası bir sonraki başarılı çalışmaya kalır.
- Anında yenileme (isteğe bağlı): Supabase'te bir veritabanı webhook'u, işletme onaylandığında GitHub API'ye `repository_dispatch` (`event_type: seo-refresh`) gönderebilir. Bunun için Supabase'e yazma yetkili bir GitHub anahtarı eklemek gerekir; 3 saatlik aralık yeterliyse gerek yok.

**Sınır:** Bu düzen her işletmenin bulunabilmesini, doğru başlıkla ("İşletme Adı – Semt Kategori | Rango Randevu") ve yapısal veriyle dizine girmesini sağlar. Aramada **ilk sırada** çıkmayı hiçbir sistem garanti edemez: işletmenin kendi sitesi, Instagram hesabı veya Google İşletme Profili de aynı isim için yarışır. En etkili ek adım, işletmenin Google İşletme Profili ve Instagram'ına Rango sayfasının bağlantısını koymasıdır.

### 7.6 Onayınızı bekleyen metin konuları

Aşağıdakiler bilinmediği için sayfalarda **yazılmadı**; karar verirseniz ilgili dosyaya eklenebilir:
- Komisyon oranı ve başka ücret olup olmadığı (`/isletmeler-icin` yalnızca "komisyon modeli" der, oran vermez).
- Kaporaların işletmeye ne zaman ve nasıl ödendiği.
- WhatsApp hattının gerçekten 7/24 yanıtlanıp yanıtlanmadığı (sayfalar "7/24" demez).
- Mobil uygulamanın mağaza bağlantıları (sayfalarda uygulama indirme çağrısı yoktur).
- **Site "PayTR canlı"ya geçtiğinde:** `src/lib/seo/config.ts` içindeki `PAYMENTS_IN_TEST_MODE` değerini `false` yapıp yeniden yayınlayın. Bu değer `true` iken kapora anlatılan yerlerde "test modunda gerçek tahsilat yapılmaz" notu ve `/sss` içinde test modu sorusu gösterilir.
- Şirket künyesi (`src/lib/legal.ts`): açık adres ve telefon eklenirse Google'daki kurum bilgisi (Organization) de zenginleşir.

### 7.7 Sonraki adım olarak önerilenler (bu çalışmada yapılmadı)

- İngilizce için ayrı adresler (`/en/...`) ve `hreflang`: şu an dil aynı adreste değiştiği için Google yalnızca Türkçe sürümü dizine ekler.
- Bir rehber/blog bölümü (ör. hizmet fiyat rehberleri); gerçek işletme verisi çoğaldıkça anlam kazanır.
- Başlık yazı tipi (Cormorant Garamond) için ölçüleri eşleştirilmiş bir yedek yazı tipi: uzun başlıklı sayfalarda (ör. `/isletmeler-icin`) yazı tipi yüklenirken oluşan küçük sayfa kaymasını giderir.
- İşletme sayfalarında "benzer işletmeler" bölümü (aynı kategorideki diğer işletmelere bağlantı); işletme sayısı arttığında iç bağlantıları güçlendirir.
- Ziyaret ölçümü (ör. çerezsiz bir analiz aracı). Çerez politikası şu an "analitik kullanmıyoruz" dediği için eklenirse metin de güncellenmelidir.
- Yeni işletmeler için yeniden yayın beklemeyen, Supabase'den beslenen dinamik bir sitemap.

---

## 8. Bilerek ertelenen konular

- **E-posta bağlantıları için PKCE akışı:** Supabase e-posta şablonlarının değiştirilmesini gerektirir.
- **Yorumlarda müşteri kimliğinin sütun düzeyinde gizlenmesi:** Yeni site yayına girdikten sonra ayrıca uygulanabilir.
- **"Gelmedi" (no-show) durumunda komisyon politikası:** Bu bir iş kararıdır.
- **`/yonetim/kurulum` sayfası:** Yönetici hesabı zaten var ve veritabanı güncellemesi uygulandı; bu sayfa artık kapalı.

---

## 9. Bolt'ta çalışmaya devam edecekseniz

Bu zip'i Bolt projenize **içe aktarın**. Aksi halde Bolt'taki eski kod, bu düzeltmelerin üzerine yazılır.

Bolt'taki her kayıt ("update from bolt") doğrudan `main` dalına gider. Site ise Bolt'un yayınlama düğmesiyle (Netlify) güncellenir. Satış onayı `main`'e alındıktan sonra Bolt'ta değişiklik yapmadan ya da yayınlamadan önce projede şunların olduğunu kontrol edin:
- `src/pages/customer/booking/Payment.tsx` içinde `record_sale_consent`
- `src/lib/legal.ts` içinde `PAYMENT_PROVIDER`

Bunlar yoksa önce GitHub'daki son `main`'i Bolt'a alın. Veritabanının 2. adımı uygulandıktan sonra ödeme ekranındaki satış onayı kaldırılırsa bütün ödemeler durur.
