import { isNative } from '@/lib/platform';

/**
 * Bakım modu.
 *
 * `true` iken web sitesinin (rango.com.tr) tanıtım sayfaları bakım ekranını gösterir: ana sayfa,
 * arama, kategoriler, şehir sayfaları, sık sorulan sorular ve işletmeler için sayfası.
 *
 * Var olan bir randevu ya da paylaşılmış bir bağlantı için gereken her şey açık kalır: giriş ve
 * kayıt, işletme sayfaları ve randevu alma, müşterinin randevuları, işletme, yönetim ve saha
 * panelleri, şifre sayfaları ve yasal metinler. Kapalı adreslerin listesi App.tsx'tedir.
 *
 * Siteyi yeniden açmak için bu değeri `false` yapıp yayınlayın.
 */
export const MAINTENANCE_ENABLED = false;

/** Mobil uygulama bakım modundan etkilenmez; yalnızca web sitesi kapanır. */
export const maintenanceActive = MAINTENANCE_ENABLED && !isNative;
