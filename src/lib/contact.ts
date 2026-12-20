/**
 * WhatsApp destek hattı. Numara değişirse yalnızca burayı güncelleyin.
 *
 * Saf veridir (import yok): hem uygulama (`whatsapp.ts`) hem de statik içerik sayfaları
 * (`src/lib/seo/pages`) aynı numarayı buradan alır.
 */
export const WHATSAPP_SUPPORT = {
  /** Ekranda gösterilen biçim. */
  display: '+90 535 559 35 62',
  /** wa.me bağlantısı: ülke koduyla, "+" ve boşluk olmadan. */
  url: 'https://wa.me/905355593562',
} as const;

/** Chat link; `message` is pre-filled in WhatsApp's message box (the user still presses send). */
export function whatsAppUrl(message?: string): string {
  return message ? `${WHATSAPP_SUPPORT.url}?text=${encodeURIComponent(message)}` : WHATSAPP_SUPPORT.url;
}

/**
 * Rango'nun Instagram hesabı: uygulamada Profil menüsünde ve Keşfet sayfasının sonunda gösterilir
 * (src/components/InstagramFollow.tsx). Kullanıcı adı "@" olmadan yazılır, örn. 'rangoapp'.
 * Boş kaldıkça bu bağlantılar hiç gösterilmez.
 */
export const INSTAGRAM_HANDLE: string = 'rangorandevu';

/** Profile link; null while no handle is set. */
export function instagramUrl(handle: string = INSTAGRAM_HANDLE): string | null {
  const h = handle.trim().replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(h) ? `https://www.instagram.com/${h}/` : null;
}
