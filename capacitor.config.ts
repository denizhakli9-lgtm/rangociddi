import type { CapacitorConfig } from '@capacitor/cli';

// Rango'nun Android ve iOS uygulaması: `npm run build` ile oluşan `dist` klasörü
// uygulamanın içine gömülür, yani uygulama internetten site indirmez; yalnızca
// Supabase'e bağlanır. Ayrıntılar: MOBIL-REHBERI.md
const config: CapacitorConfig = {
  // Mağazalardaki kalıcı kimlik. Yayınladıktan sonra DEĞİŞTİRİLEMEZ.
  appId: 'tr.com.rango.app',
  appName: 'Rango',
  webDir: 'dist',
  server: {
    // Android'de uygulama https://localhost adresinde çalışır (güvenli bağlam:
    // pano, konum ve çerezler sorunsuz çalışır).
    androidScheme: 'https',
  },
  android: {
    // Yayın sürümünde WebView hata ayıklamayı kapatır.
    webContentsDebuggingEnabled: false,
  },
  ios: {
    // WebView ekranın tamamına çizilir (Capacitor'ın varsayılanı). Çentik, Dynamic Island ve
    // ana ekran çizgisi için boşluğu sayfanın kendisi bırakır: index.html'deki viewport-fit=cover
    // ve CSS'teki env(safe-area-inset-*). İki yöntemi ('always' + env) birlikte kullanmak
    // env() değerlerini 0 yapar ve içerik durum çubuğunun altına kayar.
    contentInset: 'never',
    // Sayfa yüklenmeden ya da kaydırma esnemesinde görünen zemin: açık temanın --ink rengi.
    backgroundColor: '#ffffff',
    // Bağlantılara uzun basınca tarayıcıya özgü önizleme/menü açılmasın.
    allowsLinkPreview: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 3000,
      launchAutoHide: false,
      backgroundColor: '#ffffff',
      showSpinner: false,
    },
    // Capacitor'ın kendi sistem çubukları eklentisi: Android'de durum ve gezinme çubuğu, iOS'ta
    // durum çubuğu (aşağıdaki StatusBar ayarıyla aynı stil).
    SystemBars: {
      // index.html'de viewport-fit=cover var: WebView ilk karede tam ekran açılır, Capacitor etiketi
      // okuyunca sayfa bir kez daha yerleşmez (env(safe-area-inset-*) baştan doğru gelir).
      initialViewportFitValueHint: 'cover',
      // Açılıştaki stil: 'LIGHT' = açık zemine koyu simgeler, uygulamanın varsayılan açık temasına uyar
      // (telefon koyu modda olsa da). Kullanıcının temasını src/lib/native.ts hemen uygular.
      style: 'LIGHT',
    },
    // iOS, tam ekran bir pencere (uygulama içi tarayıcı, PayTR, kamera) kapanınca durum çubuğunu bu
    // stile döndürür: açık temaya uyan koyu yazı. Koyu temayı src/lib/native.ts yeniden uygular.
    StatusBar: {
      overlaysWebView: true,
      style: 'LIGHT',
    },
    // Uygulama açıkken gelen telefon bildirimi de ekranda görünür (src/lib/push.ts).
    PushNotifications: {
      presentationOptions: ['banner', 'list', 'sound'],
    },
    // "Google ile devam et" / "Apple ile devam et" (@capgo/capacitor-social-login, src/lib/socialAuth.ts).
    // Yalnızca kullanılan sağlayıcılar pakete girer; Facebook ve X (Twitter) SDK'ları eklenmez
    // (`npx cap sync` bu ayara göre eklentinin Package.swift ve Gradle bağımlılıklarını düzenler).
    SocialLogin: {
      providers: {
        google: true,
        apple: true,
        facebook: false,
        twitter: false,
      },
      logLevel: 1,
    },
  },
};

export default config;
