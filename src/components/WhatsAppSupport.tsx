import { WHATSAPP_SUPPORT, whatsAppLinkProps } from '@/lib/whatsapp';
import { tx } from '@/i18n/locale';

/** WhatsApp glyph; takes its colour from `currentColor`. */
export function WhatsAppIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
    </svg>
  );
}

/**
 * Floating WhatsApp support button, on computers only: it appears from the breakpoint where the
 * layout's bottom tab bar disappears (`md` on the customer pages, `lg` in the panels). On phones
 * the line is reached from a menu instead. It is a compact round button; the label slides out on
 * hover or keyboard focus. While the cookie notice or a fixed save bar (data-save-bar, e.g. the
 * business profile's "Kaydet") is on screen the button moves up so they never overlap. `message` is pre-filled in WhatsApp's message box.
 */
export function WhatsAppFab({ message, from = 'md' }: { message?: string; from?: 'md' | 'lg' }) {
  return (
    <a
      {...whatsAppLinkProps(message)}
      aria-label={tx(`WhatsApp destek hattı: ${WHATSAPP_SUPPORT.display}`, `WhatsApp support line: ${WHATSAPP_SUPPORT.display}`)}
      className={`group fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-5 z-40 hidden h-12 items-center rounded-full bg-[#25D366] text-sm font-semibold text-[#fff] shadow-[0_6px_20px_-8px_rgba(0,0,0,0.45)] transition-colors hover:bg-[#1EBE5B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-500 ${from === 'lg' ? 'lg:flex' : 'md:flex'} [body:has([data-cookie-notice])_&]:bottom-[calc(7rem+env(safe-area-inset-bottom))] [body:has([data-save-bar])_&]:bottom-[calc(6rem+env(safe-area-inset-bottom))]`}
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center">
        <WhatsAppIcon className="h-6 w-6" />
      </span>
      <span className="max-w-0 overflow-hidden whitespace-nowrap transition-[max-width,padding] duration-300 group-hover:max-w-[220px] group-hover:pr-5 group-focus-visible:max-w-[220px] group-focus-visible:pr-5">
        {tx('WhatsApp destek', 'WhatsApp support')}
      </span>
    </a>
  );
}
