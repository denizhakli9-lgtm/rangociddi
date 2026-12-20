import { ChevronRight, Instagram } from 'lucide-react';
import { INSTAGRAM_HANDLE, instagramUrl } from '@/lib/contact';
import { systemLinkClick } from '@/lib/platform';
import { tx } from '@/i18n/locale';

/**
 * Rango's Instagram account (handle: src/lib/contact.ts). In the app the link opens the Instagram
 * app when it is installed (the system handles instagram.com links), otherwise the browser.
 * Nothing is drawn while no handle is set.
 */
function useInstagram() {
  const url = instagramUrl();
  if (!url) return null;
  return { handle: INSTAGRAM_HANDLE.trim().replace(/^@/, ''), link: { href: url, target: '_blank', rel: 'noopener noreferrer', onClick: systemLinkClick(url) } as const };
}

/** The Instagram mark on its brand gradient. */
function InstagramMark({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center bg-[radial-gradient(circle_at_30%_107%,#fdf497_0%,#fdf497_5%,#fd5949_45%,#d6249f_60%,#285aeb_90%)] text-[#fff] ${className}`}>
      <Instagram className="h-[55%] w-[55%]" strokeWidth={2} />
    </span>
  );
}

/** A row of the profile menu, under the WhatsApp support line. */
export function InstagramRow() {
  const ig = useInstagram();
  if (!ig) return null;
  return (
    <a {...ig.link} className="flex items-center gap-3 px-5 py-3.5 text-sm text-mist transition hover:bg-white/[0.03] hover:text-white">
      <InstagramMark className="h-5 w-5 rounded-md" />
      <span className="flex-1">
        <span className="block">{tx('Instagram’da takip edin', 'Follow us on Instagram')}</span>
        <span className="block text-xs text-mist-2">@{ig.handle}</span>
      </span>
      <ChevronRight className="h-4 w-4 text-mist-3" aria-hidden="true" />
    </a>
  );
}

/** A card at the end of the app's Keşfet page (guests see it too). */
export function InstagramCard() {
  const ig = useInstagram();
  if (!ig) return null;
  return (
    <a {...ig.link} className="flex items-center gap-4 rounded-[24px] border border-line bg-coal p-4 pr-5 transition-colors hover:border-white/40 sm:p-5">
      <InstagramMark className="h-14 w-14 rounded-2xl" />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold leading-5 text-white">{tx('Rango Instagram’da', 'Rango on Instagram')}</span>
        <span className="mt-0.5 block text-[13px] leading-[18px] text-mist">{tx('Kampanyalar, yeni işletmeler ve mahallenden ipuçları.', 'Offers, new businesses and tips from your area.')}</span>
        <span className="mt-1 block truncate text-[13px] font-semibold text-mist-2">@{ig.handle}</span>
      </span>
      <span className="inline-flex h-10 shrink-0 items-center rounded-full bg-white px-4 text-sm font-bold text-ink">{tx('Takip et', 'Follow')}</span>
    </a>
  );
}
