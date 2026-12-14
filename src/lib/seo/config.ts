/**
 * Arama motoru ayarları: elle bakılması gereken birkaç karar tek yerde.
 */

/**
 * Deneme işletmeleri: bir sahibi olduğu için uygulamada gerçek işletme gibi davranan, ama
 * gerçekte var olmayan kayıtlar (ör. ödeme testleri için sahiplenilen tohum verisi).
 * Bunlar arama motorlarına gerçek işletme olarak sunulmaz: sayfaları "noindex" olur, yapısal
 * veri (LocalBusiness) üretilmez, sitemap'e ve şehir/semt/kategori listelerine girmezler.
 *
 * Müşteri aramasında da listelenmezler: veritabanındaki search_businesses aynı listeyi kullanır
 * (supabase/migrations/20261213090000_search_businesses_v2.sql); "Rango Demo Kuaför" yalnızca içinde
 * "demo" geçen bir aramayla bulunur (App Store incelemesi).
 *
 * Bir deneme işletmesini kaldırdığınızda ya da yenisini açtığınızda bu listeyi VE o fonksiyondaki
 * listeyi güncelleyin (değer, işletme adresindeki `/i/<slug>` kısmıdır).
 */
export const TEST_BUSINESS_SLUGS: ReadonlySet<string> = new Set([
  // "Black Blade Barbershop": tohum verisinden gelen, PayTR testinde kullanılan deneme işletmesi (YAYINLAMA-REHBERI.md).
  'black-blade',
  // "Rango Demo Kuaför": App Store / Play incelemesi için demo işletme (kaporasız; APP-STORE-REHBERI.md, Adım 4).
  // Ana sayfa listelerinde, aramada ve statik SEO sayfalarında görünmez; inceleme ekibi "Rango Demo" diye arayarak bulur.
  'rango-demo-kuafor',
]);

export function isTestBusiness(slug: string | null | undefined): boolean {
  return !!slug && TEST_BUSINESS_SLUGS.has(slug);
}

/**
 * Ödeme altyapısı test modundayken (Yönetim → Ayarlar → Ödeme altyapısı: "Test" ya da
 * "PayTR test") karttan gerçek tahsilat yapılmaz. Bu değer `true` iken kapora anlatılan
 * yerlere bu not eklenir ve Sık Sorulan Sorular'da "test modu" sorusu gösterilir.
 *
 * Site "PayTR canlı"ya geçtiğinde `false` yapıp yeniden yayınlayın.
 */
export const PAYMENTS_IN_TEST_MODE = false;
