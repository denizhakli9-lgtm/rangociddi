# Apple ile giriş: Apple Developer ve Supabase ayarları (adım adım)

_Apple ile girişin tek kaynağı bu belgedir; `YAYINLAMA-REHBERI.md` Apple adımları için buraya yönlendirir. Son kontrol: 7 Aralık 2026 (Apple Developer yardım sayfaları, Supabase belgeleri ve bu depodaki kod)._

Bu rehber, sitede ve iPhone uygulamasında **Apple ile devam et** düğmesinin çalışması için yapmanız gereken ayarları anlatır. Sırayla yapın: 1 → 2 → 3 → 5 → 6. Bölüm 4 isteğe bağlıdır, şimdilik atlayın. 7. bölüm hata çözümü içindir.

## 0. Başlamadan önce

- **Hazır olsun:** Mac'iniz (Terminal ve Node.js; Node yoksa 5.1'de kurulur), Apple Developer ve Supabase giriş bilgileriniz, doğrulama kodları için iPhone'unuz, yedek yol için Chrome ya da Firefox. 1–3 ve 5. bölümleri tek oturumda yapın. iPhone testi yeni uygulama sürümünü ister; sürüm hazır değilse web testini yapıp iPhone testini sonraya bırakın.
- **Kim yapabilir?** Apple Developer hesabında rolü **Account Holder** (hesap sahibi) ya da **Admin** olan kişi. Bireysel üyelikte hesap sahibi sizsiniz.
- **Nereden?** https://developer.apple.com → sağ üstte **Account** → Apple hesabınızla giriş → **Program resources** bölümünde **Certificates, Identifiers & Profiles**. Giriş yaptıktan sonra doğrudan bağlantılar: [Identifiers](https://developer.apple.com/account/resources/identifiers/list), [Services IDs](https://developer.apple.com/account/resources/identifiers/list/serviceId), [Keys](https://developer.apple.com/account/resources/authkeys/list), [Services](https://developer.apple.com/account/resources/services/list).
- **Doğru ekip mi?** Account sayfasındaki **Membership details** bölümünde **Team ID** `RB4H4UYU2R` olmalı (Certificates, Identifiers & Profiles sayfalarında da sağ üstte ekip adının yanında yazar). Kayıt e-postasındaki **Enrollment ID** başka bir numaradır, Team ID değildir. Başka bir Team ID görürseniz sağ üstte adınızın yanındaki menüden (varsa) doğru ekibi seçin; `RB4H4UYU2R` yoksa devam etmeyin. **Identifiers** listesinde `tr.com.rango.app` görünüyorsa doğru ekiptesiniz (bir uygulama kimliği yalnızca tek bir ekipte bulunabilir). Sayfanın üstünde yeni bir sözleşmeyi kabul etmenizi isteyen bir uyarı görürseniz önce onu kabul edin (bunu yalnızca Account Holder yapabilir).
- **Supabase'te doğru proje:** **rangociddi** (`lvpmtvixzfhyndfnyyvn`). Bu rehberdeki Supabase bağlantıları doğrudan bu projeyi açar. Eski Tokyo projesi **dating**'de hiçbir şeyi değiştirmeyin.
- **Kısa sözlük:**
  - **App ID** (`tr.com.rango.app`): iPhone uygulamasının Apple'daki kimliği. **Services ID** (`tr.com.rango.web`): web sitesinin Apple'daki kimliği.
  - **Anahtar (.p8):** Apple'a kim olduğunuzu kanıtlayan gizli dosya. **Key ID:** bu anahtarın 10 karakterlik adı. **Team ID** (`RB4H4UYU2R`): geliştirici hesabınızın numarası. Key ID ve Team ID gizli değildir.
  - **Secret Key:** `.p8`'den üretilen, 6 ay geçerli gizli metin; yalnızca Supabase'teki Apple ayarına girer.
- **3. bölümün sonunda elinizde olacaklar:** bir **Key ID** (ör. `ABC123DEFG`) ve İndirilenler klasöründe `AuthKey_ABC123DEFG.p8` adlı anahtar dosyası. 5. bölümde ikisini birden kullanacaksınız.
- Ekranlarda **Sign In with Apple** ya da **Sign in with Apple** yazabilir; ikisi aynı şeydir.
- **Dokunmayın:** **Keys** listesindeki başka anahtarlar (başka hizmetler kullanır), App ID'nin **Bundle ID**'si, `tr.com.rango.web` kaydı ve iki kayıttaki **Sign In with Apple** işareti. Bunları silmek, değiştirmek ya da iptal etmek çalışan hizmetleri durdurur.

> **Güvenlik:** `.p8` dosyası ve 5.3'te üreteceğiniz **Secret Key** şifre gibidir. Bunları sohbete (yapay zekâ sohbetleri dahil), e-postaya, mesajlaşma uygulamalarına, ekran görüntüsüne ve **proje klasörüne** koymayın; depo herkese açıktır. Yalnızca 5. bölümde gösterilen Supabase kutularına girerler. Apple dosyayı **yalnızca bir kez** indirmenize izin verir ve dosyaya her 6 ayda bir yeniden ihtiyacınız olur; 6. bölümdeki web testinden sonra onu yalnızca sizin erişebildiğiniz bir yere taşıyacaksınız. Bunlardan biri yanlış yere gittiyse 7. bölümdeki **sızdı** satırını hemen uygulayın.

## 1. App ID `tr.com.rango.app`: Sign in with Apple'ı açın

1. Sol menüde **Identifiers**'a tıklayın. Sağ üstteki menüde **App IDs** seçili olmalı.
2. Tanımlayıcısı (**IDENTIFIER**) `tr.com.rango.app` olan satıra tıklayın. Adı (**NAME**) farklı olabilir (ör. `XC tr com rango app`); önemli olan tanımlayıcıdır. App ID'nin ayar sayfası açılır (bir **Edit** düğmesi görürseniz önce ona basın). **Description** ve **Bundle ID** alanlarına dokunmayın.
3. **Capabilities** sekmesinde **Sign In with Apple** kutusunu işaretleyin. Kutu zaten işaretliyse (Xcode açmış olabilir) ayarını yine de 4–7. adımlarla kontrol edin.
4. Yanındaki **Configure** düğmesine basın (önceden ayarlandıysa **Edit** yazabilir).
5. Açılan pencerede **Enable as a primary App ID** (birincil App ID olarak aç) seçeneğini seçin. **Group with an existing primary App ID** seçeneğini seçmeyin.
6. **Server-to-Server Notification Endpoint** kutusunu **boş bırakın**. Supabase bunu desteklemez; bu alan yalnızca Güney Kore'de yerleşik geliştiriciler için zorunludur.
7. Penceredeki **Save** düğmesine basın (**OK** görürseniz ona).
8. Sayfanın sağ üstündeki **Save** düğmesine basın. Hiçbir şeyi değiştirmediyseniz **Save** gri kalabilir; bu normaldir.
9. **Modify App Capabilities** uyarısı çıkarsa **Confirm** düğmesine basın. Uyarı, uygulamayı imzalamak için kullanılan profillerin (provisioning profile; ör. **Profiles** listesindeki **Rango App Store**) geçersiz olacağını söyler; bu normaldir. Bu profil bundan sonra **Invalid** görünebilir; silmeyin. App Store'daki mevcut uygulama ve kullanıcılarınız etkilenmez. Yeni sürüm Xcode'da otomatik imzalamayla derlenir ve Xcode gereken profili kendisi alır.
10. **Kontrol:** Sayfayı yenileyin. **Sign In with Apple** işaretli olmalı; yanındaki **Edit** (ya da **Configure**) düğmesine basınca **Enable as a primary App ID** seçili görünmeli. Pencereyi hiçbir şeyi değiştirmeden kapatın.

**Yapmayın:** Bu kutunun işaretini ileride kaldırmayın; kaldırırsanız Apple bütün Sign in with Apple ayarlarını sıfırlar. Sağ üstteki **Remove** düğmesine basmayın; App ID'yi siler.

## 2. Services ID `tr.com.rango.web`: web sitesi girişi

**2a. Oluşturun**
1. **Identifiers** başlığının yanındaki **(+)** düğmesine basın.
2. Listede **Services IDs** seçeneğini seçin (en üstteki **App IDs** değil) → **Continue**.
3. **Description**: `Rango` (kullanıcıya görünebileceği için sade tutun).
4. **Identifier**: `tr.com.rango.web` (tamamı küçük harf, boşluksuz, noktalar dahil harfi harfine). Kaydettikten sonra değiştirilemez.
5. **Continue** → özet sayfasında tanımlayıcının `tr.com.rango.web` olduğunu bir kez daha kontrol edin → **Register**. Yanlış kaydettiyseniz o kaydı olduğu gibi bırakın ve başka bir şeye dokunmadan geliştiricinize yazın.

**2b. Web girişini ayarlayın**
1. **Identifiers** sayfasında sağ üstteki menüyü **App IDs**'ten **Services IDs**'e çevirin. Yeni kayıt ancak böyle görünür.
2. `tr.com.rango.web` satırına tıklayın (**Edit your Services ID Configuration** sayfası açılır).
3. **Sign In with Apple** kutusunu işaretleyin → **Configure**.
4. **Primary App ID**: `tr.com.rango.app` seçin. Listede yoksa 1. bölüm kaydedilmemiştir.
5. **Website URLs** altına şunları girin:
   - **Domains and Subdomains** (alan adları; `https://` olmadan, virgülle, boşluksuz):
     `rango.com.tr,www.rango.com.tr,lvpmtvixzfhyndfnyyvn.supabase.co`
   - **Return URLs** (dönüş adresi; harfi harfine aynı, sonunda `/` olmadan):
     `https://lvpmtvixzfhyndfnyyvn.supabase.co/auth/v1/callback`
   - Üç alan adını da yukarıdaki gibi yazın. Dönüş adresini Supabase'teki Apple panelinin **Callback URL (for OAuth)** kutusundan da kopyalayabilirsiniz.
   - Dosya yüklemeniz ya da alan adını doğrulamanız gerekmez.
6. **Next** (varsa) → **Done** → **Continue** → **Save** (bir onay penceresi çıkarsa **Confirm**).
7. **Kontrol:** **Services IDs** listesinde `tr.com.rango.web` satırına yeniden tıklayın. **Sign In with Apple** işaretli olmalı; yanındaki **Configure** (ya da **Edit**) düğmesine basınca **Primary App ID** olarak `tr.com.rango.app`, üç alan adı ve dönüş adresi girdiğiniz gibi görünmeli. Eksik ya da yanlışsa düzeltip 6. adımı tekrarlayın.

## 3. Anahtar (.p8) oluşturun

1. Sol menüde **Keys** → **(+)**.
2. **Key Name**: `Rango Sign in with Apple`
3. Yalnızca **Sign in with Apple** kutusunu işaretleyin → yanındaki **Configure**.
4. **Primary App ID**: `tr.com.rango.app` → **Save**.
5. **Continue** → özet sayfasında **Sign in with Apple** yazdığını kontrol edin → **Register** (bazı ekranlarda **Confirm** yazar). Apple yeni anahtar oluşturmanıza izin vermezse (bir App ID'ye en fazla 2 anahtar bağlanabilir) hiçbir anahtarı iptal etmeden geliştiricinize yazın.
6. **Download Your Key** sayfasında **Download**'a basın. **Done**'a basmadan önce Finder'da **İndirilenler** klasörünü açın ve `AuthKey_` ile başlayıp `.p8` ile biten dosyayı görün. Dosya yoksa tarayıcının indirilenler listesine bakın; hiç inmediyse 7. bölümdeki "`.p8` dosyasını bulamıyorsunuz" satırını uygulayın. Sonra **Done**'a basın.
   - **Tek şans:** Apple bu dosyayı bir daha indirmenize izin vermez. **Download** gri görünüyorsa dosya daha önce indirilmiştir.
7. **Key ID**'yi not edin. **Keys** listesinde anahtara tıklayınca adının altında 10 karakterlik bir kod olarak yazar. Dosya adında `AuthKey_` sonrasındaki kısımla aynıdır.
8. **Kayıt notu:** Şifre yöneticinizde ya da güvenli bir notta Key ID'yi, anahtarın oluşturulma tarihini ve Services ID `tr.com.rango.web`'i tutun; 5.3'te Secret Key'in son geçerlilik tarihini de ekleyeceksiniz. `.p8` içeriğini ve Secret Key'i bu nota yazmayın.

Bu tek anahtar hem web hem uygulama için yeterlidir; gereksiz yere yeni anahtar açmayın.

## 4. (İsteğe bağlı, sonra) Sign in with Apple for Email Communication: gizli adreslere e-posta

**Şimdilik atlayın.** Giriş için gerekmez; ileride geliştiricinizle birlikte yapılır.
- **Ne işe yarar:** **E-postamı Gizle** seçen müşterilerin gizli adreslerine sizin e-postalarınızın (şifre sıfırlama, hesap bağlama kodu) ulaşmasını sağlar. Gizli adresler şimdiye kadar `…@privaterelay.appleid.com` biçimindeydi. Apple, 2026'nın son aylarından itibaren yeni adresleri `…@private.icloud.com` ile vereceğini duyurdu; eski adresler çalışmaya devam eder.
- **Ne zaman yapılır:** Önce Supabase'te kendi alan adınızla (ör. `noreply@rango.com.tr`) gönderen **özel SMTP** kurulmalıdır (Supabase'in yerleşik e-postası zaten yalnızca proje ekibinizdeki adreslere gider). O zamana kadar bu bölümü atlayın.
- **Yapılmazsa:** Gizli adreslere giden e-postalar geri döner. Giriş yine çalışır.

Hazır olduğunuzda:
1. Sol menüde **Services** → **Sign in with Apple for Email Communication** altındaki **Configure** (**Account & Organizational Data Sharing**'inkine değil).
2. **Email Sources** yanındaki **(+)**.
3. Gönderen alan adını (ör. `rango.com.tr`) ve/veya adresi (ör. `noreply@rango.com.tr`) virgülle ayırarak yazın. E-posta sağlayıcınız ayrı bir geri dönüş alt alan adı kullanıyorsa (ör. `send.rango.com.tr`) onu da ekleyin; her alt alan adı ayrıca kaydedilir.
4. **Next** → **Register** → **Done**.
5. Tabloda SPF kontrolünün geçtiğini görün. DNS sonradan düzeltildiyse **Reverify SPF** düğmesine basın (görürseniz).

Bu bölüm e-posta sağlayıcınızın DNS ayarlarını (SPF/DKIM) gerektirir; geliştiricinizle ya da sağlayıcınızın desteğiyle birlikte yapın.

## 5. Bu değerlerle ne yapacaksınız? (Mac'te Terminal ve Supabase)

**Sıra önemli:** Supabase'te Apple'ı açtığınız an (5.4) sitede **Apple ile devam et** düğmesi herkese görünür. Önce 5.1–5.3'ü yapın. 5.4'ü, hemen ardından 6. bölümdeki web testini yapabileceğiniz bir zamanda yapın.

**5.1 Mac'te Terminal'i hazırlayın** (5.1–5.4'ü aynı Terminal penceresinde, ara vermeden yapın; yeni pencerede 5. adımdaki `KEYID=`'yi yeniden yazmanız gerekir). Mac, Terminal'in **İndirilenler** klasörüne erişmesi için izin isterse **İzin Ver**'e (ya da **Tamam**'a) basın. Aşağıdaki komutlar hangi klasörde olursanız olun çalışır.
1. Terminal'i açın (Spotlight → "Terminal").
2. `node -v` yazıp Enter'a basın. Bir sürüm numarası (ör. `v22.12.0`) görmelisiniz. `command not found` görürseniz https://nodejs.org adresinde **LTS** yazan sürümü **macOS Installer (.pkg)** olarak indirip kurun, Terminal'i kapatıp açın ve 5.1'e baştan başlayın.
3. Anahtar üreten küçük betiği İndirilenler'e indirin. Şu satırı olduğu gibi yapıştırıp Enter'a basın; başarılı olursa ekranda **hiçbir şey yazmaz**:
   ```bash
   curl -fsSL -o ~/Downloads/apple-client-secret.mjs https://raw.githubusercontent.com/denizhakli9-lgtm/rangociddi/main/scripts/apple-client-secret.mjs
   ```
   Bu, projedeki tek bir dosyayı (`apple-client-secret.mjs`) indirir; proje klasörüne ve `git`'e gerek kalmaz. **curl:** ile başlayan bir hata çıkarsa internet bağlantınızı kontrol edip satırı tekrar yapıştırın.
4. `.p8` dosyası, adı değiştirilmeden (`AuthKey_….p8`), **İndirilenler** klasöründe olmalı. Başka yerdeyse oraya geçici olarak bir kopyasını koyun.
5. Key ID'nizi bulun: `ls ~/Downloads/AuthKey_*.p8` yazıp Enter'a basın. Çıkan dosya adında `AuthKey_` ile `.p8` arasındaki 10 karakter Key ID'nizdir.
   - **Key ID, Team ID (`RB4H4UYU2R`) değildir.** 3. bölümde oluşturduğunuz anahtarın kendi kodudur. Birden fazla dosya çıkarsa **Keys** listesinde **Rango Sign in with Apple** anahtarına tıklayıp oradaki Key ID'yi kullanın.
   - **no matches found** görürseniz anahtar bu Mac'in İndirilenler klasöründe yok: 3. bölümü (önce 1. ve 2. bölümleri) yapmadıysanız yapın. **Keys** listesinde zaten bir **Sign in with Apple** anahtarı varsa `mdfind -name AuthKey_` yazın; dosya başka bir klasördeyse yolu görünür, onu İndirilenler'e taşıyın. Hiçbir şey çıkmazsa 7. bölümdeki "`.p8` dosyasını bulamıyorsunuz" satırını uygulayın.
   Sonra `KEYID=` yazın, hemen ardından boşluk bırakmadan Key ID'nizi (büyük harflerle) yazıp Enter'a basın. Örnek: `KEYID=ABC123DEFG` (`ABC123DEFG` yerine kendi Key ID'niz). Ekranda bir şey yazmaz; bu normaldir.
6. **Kontrol:** `ls ~/Downloads/apple-client-secret.mjs ~/Downloads/AuthKey_$KEYID.p8` yazıp Enter'a basın. İki dosyanın yolu da görünmeli. Biri için **No such file or directory** yazarsa onu düzeltin: betik için 3. adımı tekrarlayın; `.p8` için 5. adımdaki yolla Key ID'yi bulup `KEYID=`'yi yeniden yazın. **İki dosya da görünmeden 5.2 ve 5.3'e geçmeyin.** Bu pencereyi 6. bölümdeki web testi bitene kadar kapatmayın; kapanırsa 5. adımı yeniden yapın.

**5.2 Supabase Edge Function gizli değerleri** ([Edge Functions → Secrets](https://supabase.com/dashboard/project/lvpmtvixzfhyndfnyyvn/functions/secrets))
- **Add or replace secrets** bölümünde **Name** kutusuna (bazı ekranlarda **Key**) tablodaki adı, **Value** kutusuna değeri yazın. Sonraki satır için **Add another**'a basın. `APPLE_PRIVATE_KEY`'i en sona bırakın.

| Name | Value |
|---|---|
| `APPLE_TEAM_ID` | `RB4H4UYU2R` |
| `APPLE_KEY_ID` | 3. bölümdeki Key ID (Apple'da göründüğü gibi, büyük harflerle) |
| `APPLE_CLIENT_IDS` | `tr.com.rango.web,tr.com.rango.app` (boşluksuz) |
| `APPLE_PRIVATE_KEY` | `.p8` dosyasının tüm içeriği (`-----BEGIN PRIVATE KEY-----` ve `-----END PRIVATE KEY-----` satırları dahil) |

- **`APPLE_PRIVATE_KEY` için:** Önce **Name** kutusuna adı yazın. Sonra Terminal'e `pbcopy < ~/Downloads/AuthKey_$KEYID.p8` yazıp Enter'a basın; başarılı olursa ekranda **hiçbir şey yazmaz**. Başka bir şey kopyalamadan **Value** kutusuna tıklayıp **Cmd+V** ile yapıştırın. Kutu metni noktalarla gizleyebilir; bu normaldir.
- Dördü bitince **Bulk save**'e basın (tek satır varsa **Save**). Aynı adla eski bir değer varsa **Confirm replacing existing secret** penceresi çıkar; **Replace secret**'a basın.
- **Kontrol:** Listede `APPLE_CLIENT_IDS`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` ve `APPLE_TEAM_ID` görünmeli. Değerler bir daha gösterilmez; bu normaldir. Bir değeri yanlış girdiğinizden şüphelenirseniz aynı adla yeniden girin. Fonksiyonları yeniden yüklemeniz gerekmez.
- **Neden gerekli:** Silinen hesapların Apple yetkisini iptal etmek için (App Store kuralı 5.1.1(v)). Eksik ya da yanlışsa giriş yine çalışır ama iptal sessizce başarısız olur; 6. bölümdeki kontrolleri atlamayın.

**5.3 Supabase için Secret Key üretin.** Terminal'e şu satırı olduğu gibi yapıştırıp Enter'a basın:

```bash
node ~/Downloads/apple-client-secret.mjs --team RB4H4UYU2R --key $KEYID --client tr.com.rango.web --p8 ~/Downloads/AuthKey_$KEYID.p8 | tr -d '\n' | pbcopy
```

- **Ne görmelisiniz:** Yalnızca `Geçerlilik: 2027-06-05 tarihine kadar. Bu tarihten önce yeniden üretin.` gibi bir satır. Tarih, komutu çalıştırdığınız günden 180 gün sonrasıdır; kayıt notunuza yazın. Anahtar ekrana yazılmaz, panoya kopyalanır; 5.4'te yapıştırana kadar başka bir şey kopyalamayın.
- **Hata görürseniz:** Bu satır yerine hata çıkarsa Supabase'e hiçbir şey yapıştırmayın (7. bölüm).
- **`--client` değerini değiştirmeyin:** uygulama kimliğiyle üretilen anahtar web girişini bozar.
- **Yedek yol** (yalnızca 5.1–5.3 iki denemede de çalışmazsa):
  - **Secret Key:** Chrome ya da Firefox'ta (Safari'de çalışmaz) https://supabase.com/docs/guides/auth/social-sign-in/auth-apple sayfasındaki anahtar üretme aracını bulun (**Account ID**, **Service ID** ve **Key ID** kutuları olan bölüm). **Account ID** = `RB4H4UYU2R`, **Service ID** = `tr.com.rango.web`, **Key ID** = kendi Key ID'niz; dosya olarak `AuthKey_….p8`'i seçin → **Generate Secret Key** → çıkan metni kopyalayıp 5.4'e yapıştırın. Araç dosyayı bilgisayarınızdan dışarı göndermez. Son geçerlilik tarihi bugünden 180 gün sonradır.
  - **5.2'deki `APPLE_PRIVATE_KEY` için:** Finder'da `.p8` dosyasına sağ tıklayın → **Birlikte Aç → TextEdit** → **Cmd+A**, **Cmd+C** → pencereyi **kaydetmeden** kapatın. Bu sırada ekran paylaşımı ya da ekran kaydı açık olmasın.

**5.4 Supabase'te Apple'ı açın** ([Authentication → Sign In / Providers](https://supabase.com/dashboard/project/lvpmtvixzfhyndfnyyvn/auth/providers) → **Auth Providers** listesinde **Apple**)
1. **Enable Sign in with Apple**: açık.
2. **Secret Key (for OAuth)** (bunu yalnızca web sitesi kullanır): kutuya tıklayın, **Cmd+A** ile içindekini seçip **Delete** ile silin, sonra **Cmd+V** ile yapıştırın.
3. **Client IDs**: `tr.com.rango.web,tr.com.rango.app` (boşluksuz). **Sıra önemli:** Supabase web girişinde yalnızca ilk kimliği kullanır; uygulama ise ikisini de kabul eder.
4. **Allow users without an email**: kapalı kalsın.
5. **Callback URL (for OAuth)** kutusunda `https://lvpmtvixzfhyndfnyyvn.supabase.co/auth/v1/callback` yazdığını kontrol edin (2b'deki Return URL ile aynı).
6. **Save**. **Kontrol:** Kısa bir **Successfully updated settings** mesajı çıkmalı ve **Auth Providers** listesinde Apple satırında **Enabled** yazmalı. Değişikliğin siteye yansıması 1–2 dakika sürebilir.
7. Panoyu temizleyin: Terminal'e `pbcopy < /dev/null` yazıp Enter'a basın.

**Test başarısız olursa:** 15 dakika içinde çözemezseniz bu panelde **Enable Sign in with Apple**'ı kapatıp **Save**'e basın. Düğme sitede birkaç dakika içinde kaybolur; müşteriler hatalı ekran görmez. Sorun çözülünce yeniden açın, **Client IDs** ve **Secret Key (for OAuth)** kutularının dolu olduğunu kontrol edip **Save**'e basın.

**5.5 Altı ayda bir yenileme**
- **Hatırlatma:** 5.3'te gördüğünüz son geçerlilik tarihinden **3–4 hafta öncesine** takviminize hatırlatma koyun. Notuna "Rango Apple Secret Key yenile – Key ID: …" yazın (anahtarın kendisini yazmayın).
- **Nasıl yenilenir:** `.p8`'i güvenli yerinden geçici olarak İndirilenler'e kopyalayın. 5.1 ve 5.3'ü yapın; 5.4'ün 2., 6. ve 7. adımlarını uygulayın (eski metni silip yenisini yapıştırın, **Save**, panoyu temizleyin). 6. bölümdeki web testini tekrarlayın ve İndirilenler'deki kopyayı silin. Apple Developer ayarları ve Edge Function değerleri değişmez.
- **Geç kalırsanız:** Süre dolduğu an yalnızca **web sitesinde** Apple ile giriş ve Apple hesabı bağlama durur; iPhone uygulaması etkilenmez. Süre dolmuş olsa bile yeni anahtar üretip yapıştırabilirsiniz; yeni anahtar 180 gün geçerlidir. Kutuda süresi 7 günden az kalmış eski anahtar dururken Supabase başka Apple ayarlarını da kaydetmez (**Secret key expires in less than 7 days!**); önce yeni anahtarı yapıştırın.

## 6. Nasıl test edilir?

Düğme yalnızca Supabase'te **Enable Sign in with Apple** açıkken görünür. Düğmenin görünmesi diğer ayarların doğru olduğunu göstermez; mutlaka bir giriş deneyin.

**Deneme hesabı:** Apple ilk girişte e-postanızı paylaşmak mı gizlemek mi istediğinizi sorar. **E-postamı Gizle** (Hide My Email) seçin; böylece mevcut Rango hesaplarınıza karışmayan yeni bir deneme müşteri hesabı açılır. Bu hesap iPhone testinin 4. adımında silinecek; gerçek bir müşteri ya da işletme hesabıyla test etmeyin. Android uygulamasında Apple düğmesi hiç görünmez; bu normaldir.

**Web sitesi** (5.4'ten hemen sonra):
1. Tarayıcıda gizli/özel bir pencere açın (Safari: **Dosya → Yeni Özel Pencere**; Chrome: **Yeni Gizli Pencere**; kısayol **Shift+Cmd+N**) ve https://rango.com.tr/giris adresine gidin. **Apple ile devam et** görünmeli. Görünmüyorsa 5.4'te **Enabled** yazdığını kontrol edin, 1–2 dakika bekleyip sayfayı yenileyin.
2. Düğmeye basın. Apple'ın sayfasında kendi Apple hesabınızla giriş yapın (iPhone'unuza gelen 6 haneli kodu girmeniz istenebilir). **E-postamı Gizle**'yi seçip devam edin.
   - **Bu e-posta adresiyle kayıtlı bir Rango hesabı var…** yazısı kurulumun doğru olduğunu ama e-postanızı paylaştığınızı gösterir; kod istemeyin. iPhone'da Rango'yu Apple'ın listesinden kaldırın (yolu aşağıda, iPhone bölümünün 5–6. adımlarında) ve **E-postamı Gizle** ile yeniden deneyin.
   - **Google ve Apple ile giriş yalnızca müşteri hesaplarında kullanılabilir** yazısı, Apple e-postanızın işletme ya da yönetici hesabınızınkiyle aynı olduğunu gösterir. Aynı şekilde **E-postamı Gizle** ile yeniden deneyin.
3. Siteye giriş yapmış olarak dönmelisiniz. **Profil**'de adınızın altında **Müşteri** yazmalı; **Bağlı hesaplar** bölümünde Apple'ın yanında **Bağlı** görünmeli.
4. **Erken kontrol (1 dakika sonra):** [SQL Editor](https://supabase.com/dashboard/project/lvpmtvixzfhyndfnyyvn/sql/new)'ı açın (boş bir sorgu sayfası açılır; içinde yazı varsa silin), şunu yapıştırıp **Run**'a basın:
   ```sql
   select client_id, created_at from private.apple_refresh_tokens order by created_at desc limit 3;
   ```
   En üstteki satırda `client_id` **tr.com.rango.web** olmalı ve `created_at` birkaç dakika öncesini göstermeli (saat UTC'dir; Türkiye saatinden 3 saat geridir). Yoksa **Edge Functions → apple-token → Logs** sayfasına bakın: `is missing` geçen bir satır varsa 5.2'de bir ad eksik ya da yanlış yazılmıştır. 5.2'yi aynı adlarla tekrarlayın (Supabase üzerine yazmak için onay ister), sitede **Çıkış yap**'a basıp Apple ile yeniden girin ve sorguyu tekrarlayın. Yine yoksa geliştiricinize bildirin (web'de silinen hesapların Apple yetkisi bu durumda iptal edilemez).
5. **Temizlik:** `.p8` dosyasının bir kopyasını yalnızca sizin erişebildiğiniz bir yere koyun (ör. şifre yöneticinizde dosya eki ya da kilitli bir USB bellek). Sonra İndirilenler'deki kopyayı silip Çöp Sepeti'ni boşaltın ve Terminal'i kapatın. İndirilenler'deki `apple-client-secret.mjs` gizli bilgi içermez; silebilirsiniz. Test o gün başarılı olmasa da gün sonunda bunu yapın.

**iPhone uygulaması** (APP-STORE-REHBERI.md'deki "Yeni sürüm" adımlarıyla yeni derleme yapıldıktan sonra; Xcode **Signing & Capabilities** listesinde **Sign in with Apple** görünmeli):
1. Uygulamada işletme hesabınızla girişliyseniz önce **Çıkış yap**'a basın. iPhone her zaman telefonda açık olan Apple hesabını kullanır; web'de aynı Apple hesabını kullandıysanız oradaki deneme hesabına girersiniz, bu normaldir.
2. Gerçek iPhone'da **Apple ile devam et** → Face ID / şifre. Giriş yapılmalı ve **Profil → Bağlı hesaplar**'da Apple **Bağlı** görünmeli.
3. **Hesap silme kaydı:** 1 dakika sonra yukarıdaki sorguyu tekrar çalıştırın. En üstteki satırda `client_id` **tr.com.rango.app** olmalı ve `created_at` birkaç dakika öncesini göstermeli. Her hesap için tek satır tutulur ve son giriş öncekinin yerine geçer; web satırının yerini almış olması normaldir. Yeni satır yoksa uygulamada **Çıkış yap**'a basıp Apple ile yeniden girin ve sorguyu tekrarlayın. Yine yoksa büyük olasılıkla 5.2'deki bir değer yanlıştır: `.p8`'i geçici olarak İndirilenler'e kopyalayıp 5.1 ve 5.2'yi tekrarlayın (sonra kopyayı yine silin) ya da geliştiricinize yazın. Bu satırı görmeden 4. adıma geçmeyin.
4. **Hesap silme denemesi** (yalnızca bu testte açtığınız deneme hesabıyla):
   - **Profil**'de adınızın altında **Müşteri** yazmalı ve **E-posta** kutusunda gizli bir adres (ör. `…@privaterelay.appleid.com` ya da `…@private.icloud.com`) görünmeli. Başka bir şey görüyorsanız durun: **Çıkış yap**'a basın ve **Apple ile devam et** ile yeniden girin.
   - **Verilerim ve gizlilik** bölümünde **Hesabımı sil**'e basın. Açılan pencerede **Hesabımın silineceğini ve bu işlemin geri alınamayacağını anladım.** kutusunu işaretleyin, sonra **Hesabımı kalıcı olarak sil**'e basın.
   - **DİKKAT:** Düğmede **Hesabımı silmeyi başlat** yazıyorsa **Vazgeç**'e basın. Bu yazı yalnızca işletme ve yönetici hesaplarında çıkar; basarsanız silme talebi kaydedilir, oturumunuz kapanır ve işletmeniz aramalardan kalkabilir.
   - Bu adım yalnızca Rango'daki deneme hesabını siler; Apple hesabınıza bir şey olmaz.
5. Birkaç dakika sonra iPhone'da **Ayarlar → en üstteki adınız → Apple ile Giriş Yap** (Sign in with Apple) listesini açın (bazı iOS sürümlerinde **Giriş Yapma ve Güvenlik → Apple ile Giriş Yap**). Rango listede olmamalı. Hâlâ görünüyorsa Ayarlar'ı kapatıp açın; yine görünüyorsa hiçbir şeyi değiştirmeden geliştiricinize yazın (Supabase → **Edge Functions → apple-revoke → Logs** sayfasındaki hata satırları ona yardımcı olur).
6. Apple ad ve e-posta seçimini yalnızca ilk girişte sorar. Yeniden denemek için önce Rango'yu bu listeden kaldırın (**Rango → Sil**; bazı sürümlerde **Kullanmayı Durdur**).

## 7. Sık karşılaşılan hatalar

| Ne görüyorsunuz | Neden | Çözüm |
|---|---|---|
| Apple'ın sayfası giriş yerine hata gösteriyor (ör. **invalid_client**, **invalid_request**, **Invalid web redirect url**, **unauthorized_client**) | `tr.com.rango.web` yok ya da **Sign In with Apple** işaretli olarak kaydedilmemiş (2b'nin sonundaki **Continue → Save** atlanmış); Return URL ya da alan adı birebir aynı değil; **Client IDs** `tr.com.rango.app` ile başlıyor ya da ilk kimlik farklı yazılmış (büyük/küçük harf dahil) | Önce 5.4'teki Client IDs'in `tr.com.rango.web,tr.com.rango.app` olduğunu kontrol edin. Sonra **Identifiers → Services IDs** listesinde `tr.com.rango.web`'i açın: **Sign In with Apple** işaretli olmalı; 2b'deki değerleri harfi harfine düzeltin (**Done → Continue → Save**). Ayarlar doğruysa 1 saat sonra, sonra ertesi gün tekrar deneyin; Apple'da yeni ayarların geçerli olması birkaç saat sürebilir, Apple'ın kendi sunucularında geçici sorun da olabilir. Beklerken 5.4'teki **Enable Sign in with Apple** kapalı kalsın. 24 saat sonra hâlâ aynıysa geliştiricinize yazın. |
| Apple'da giriş yapılıyor ama siteye hata mesajıyla dönülüyor; ya da web girişi birden durdu ama uygulama çalışıyor | Secret Key'in süresi doldu ya da yanlış üretildi: Key ID hatalı (küçük harf dahil), `--client` yanlış, anahtar iptal edilmiş ya da başka bir Primary App ID'ye bağlı. Apple'ın sayfası hata göstermez; hata Apple'da giriş yaptıktan sonra, siteye dönerken çıkar. | 5.1 ve 5.3'ü doğru Key ID ile tekrarlayın, sonucu 5.4'teki gibi eski metni silerek yapıştırıp **Save**'e basın. **Keys** listesinde anahtarın durduğunu ve Key ID'nin aynı olduğunu kontrol edin. |
| Apple düğmesine basınca açılan sayfada **Unsupported provider: missing OAuth secret** yazıyor | Apple açık ama **Secret Key (for OAuth)** boş | 5.3 ve 5.4'ü yapın. |
| Supabase kaydetmiyor: **Client IDs should not contain spaces.** / **At least one Client ID is required when Apple sign-in is enabled.** / **Invalid characters…** | Boşluk var / kutu boş / fazladan virgül ya da yanlış karakter | Kutuya tam olarak `tr.com.rango.web,tr.com.rango.app` yazın. |
| Supabase kaydetmiyor: **Secret key should be a JWT.** / **Secret key is not a correctly generated JWT.** / **Secret key expires in less than 7 days!** | Yanlış ya da yarım metin yapıştırıldı, yeni metin eskisine karıştı ya da kutuda eski anahtar duruyor | Kutudaki metni tamamen silin (**Cmd+A**, **Delete**), 5.3'ü tekrarlayın ve boş kutuya yapıştırın. |
| **Apple ile devam et** görünmüyor | Supabase'te Apple kapalı ya da kaydedilmemiş; uygulamada eski sürüm var; Android'de hiç görünmez (normal) | 5.4'ü kontrol edin, 1–2 dakika bekleyip gizli pencerede yenileyin. Uygulamada yeni derleme gerekir. |
| **Primary App ID** listesinde `tr.com.rango.app` yok | 1. bölüm kaydedilmedi ya da **Enable as a primary App ID** seçilmedi | 1. bölümü tamamlayın (sağ üstte **Save** → **Confirm**). |
| `.p8` dosyasını bulamıyorsunuz (**Download** gri ve dosya İndirilenler'de ya da yedekte yok) | Dosya yalnızca bir kez indirilir. **Download**'un gri olması tek başına sorun değildir; dosya Mac'te duruyorsa yeni anahtar açmayın. | Yeni anahtar oluşturun (3. bölüm) ve yeni Key ID'yi not edin. 5.1–5.4'ü yeni Key ID ile tekrarlayın (5.2'de `APPLE_KEY_ID` ve `APPLE_PRIVATE_KEY` adlarını aynen yazın, **Replace secret** ile onaylayın). 6. bölümdeki web testini yapın. **Yalnızca test başarılıysa** eski anahtarı iptal edin: **Keys** listesinde **Key ID**'si **eski** Key ID'nizle harfi harfine aynı olan ve hizmet olarak **Sign in with Apple** yazan anahtarı açıp **Revoke**'a basın. Yeni anahtarı ya da başka hizmetlerin anahtarlarını iptal etmeyin; iptal geri alınamaz. Apple yeni anahtara izin vermezse (en fazla 2) hiçbir şeyi iptal etmeden geliştiricinize yazın. |
| `.p8` dosyası ya da Secret Key sızdı (sohbete, e-postaya, ekran görüntüsüne ya da proje klasörüne girdi) | Bunlarla başkası sizin adınıza Apple'a istek imzalayabilir | Aynı gün bir üstteki satırı uygulayın (yeni anahtar → 5.1–5.4 → web testi → eskisini **Revoke**). Üretilmiş bir Secret Key tek başına iptal edilemez; ancak imzalandığı anahtar iptal edilince geçersiz olur. |
| Terminal'de **Cannot find module**, **no such file or directory**, **Eksik parametre**, **command not found: node** ya da **Operation not permitted** | Betik inmedi (5.1'in 3. adımı); `.p8` İndirilenler'de değil; `KEYID` yanlış ya da Terminal kapandığı için silindi; komut eksik yapıştırıldı; Node kurulu değil; Mac'in izin penceresinde **İzin Verme**'ye basıldı | 5.1'i baştan sırayla yapın ve komutu eksiksiz yapıştırın. **Operation not permitted** için: **Sistem Ayarları → Gizlilik ve Güvenlik → Dosyalar ve Klasörler** → **Terminal** altında **İndirilenler Klasörü** ve **Belgeler Klasörü**'nü açın, Terminal'i kapatıp açın. |
| iPhone'da Apple penceresi açılmıyor ya da hemen hata veriyor | Uygulamada ya da App ID'de Sign in with Apple yetkisi eksik olabilir | Xcode **Signing & Capabilities**'te **Sign in with Apple** var mı ve 1. bölüm kaydedildi mi bakın; sonra yeniden derleyin. |
| Test sırasında **Bu e-posta adresiyle kayıtlı bir Rango hesabı var…** ya da **Google ve Apple ile giriş yalnızca müşteri hesaplarında kullanılabilir** | Kurulum hatası değil: Rango'da kayıtlı bir e-postayı paylaştınız (ikincisinde işletme ya da yönetici e-postanızı) | Rango'yu Apple listesinden kaldırıp **E-postamı Gizle** ile yeniden deneyin (6. bölüm, web 2. adım). |
| **Sign Up Not Completed** (bazen ardından bir bağlantı sorunu uyarısı) | Çoğunlukla Apple'ın kendi sunucularından kaynaklanır; Kasım 2026'da özellikle ilk kez kaydolan iPhone kullanıcılarında sık bildirildi | Ayarları değiştirmeyin. Birkaç saat sonra tekrar deneyin; bir de **E-postamı Paylaş** seçeneğiyle deneyin. Düzelmezse tarih ve saati, iOS sürümünü (**Ayarlar → Genel → Hakkında**), Team ID `RB4H4UYU2R` ve App ID `tr.com.rango.app`'i (hata web'deyse Services ID `tr.com.rango.web`'i) geliştiricinize iletin. |

**Takılırsanız:** Geliştiricinize hangi bölüm ve adımda olduğunuzu, ekrandaki hata metnini (yazıyla ya da gizli değer içermeyen bir ekran görüntüsüyle), saati ve kullandığınız cihazı/tarayıcıyı gönderin. `.p8` dosyasını, içeriğini ya da Secret Key'i asla göndermeyin.
