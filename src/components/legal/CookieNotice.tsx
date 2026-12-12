import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { LEGAL_VERSIONS, legalPath } from '@/lib/legal';
import { tx } from '@/i18n/locale';

const KEY = 'rango.cookie-notice';

function alreadySeen(): boolean {
  try {
    return localStorage.getItem(KEY) === LEGAL_VERSIONS.cookies;
  } catch {
    return false;
  }
}

/**
 * Height of the page's sticky booking bar (business page, booking steps). The bar grows with a package
 * suggestion or the "İlk müsait saat" line, so the notice follows its real height instead of a fixed one.
 */
function useBookingBarHeight(enabled: boolean): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled || typeof ResizeObserver === 'undefined') return;
    let bar: Element | null = null;
    const resize = new ResizeObserver(() => setHeight(bar ? Math.ceil(bar.getBoundingClientRect().height) : null));
    // The bar comes and goes with the page (and its step): follow whichever one is on screen.
    const follow = () => {
      const next = document.querySelector('[data-booking-bar]');
      if (next === bar) return;
      if (bar) resize.unobserve(bar);
      bar = next;
      if (bar) resize.observe(bar);
      else setHeight(null);
    };
    follow();
    const pages = new MutationObserver(follow);
    pages.observe(document.body, { childList: true, subtree: true });
    return () => {
      pages.disconnect();
      resize.disconnect();
    };
  }, [enabled]);
  return height;
}

/**
 * Informational notice only: the app uses strictly necessary and
 * user-requested preference storage, so no consent is collected (KVKK Çerez
 * Uygulamaları Rehberi). If analytics/marketing cookies are ever added, this
 * must become an opt-in consent banner that blocks them until accepted.
 * Shown on the website only (App.tsx): the iOS/Android app does not render it.
 */
export function CookieNotice() {
  const [open, setOpen] = useState(() => !alreadySeen());
  const barHeight = useBookingBarHeight(open);
  if (!open) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(KEY, LEGAL_VERSIONS.cookies);
    } catch {
      /* storage unavailable: hide for this visit only */
    }
    setOpen(false);
  };

  return (
    <div
      role="region"
      data-cookie-notice
      aria-label={tx('Çerez bilgilendirmesi', 'Cookie notice')}
      // Above a booking bar: the tab bar (60px), the bar itself (76px unless measured) and a 20px gap.
      style={barHeight ? ({ '--booking-bar-h': `${barHeight}px` } as CSSProperties) : undefined}
      className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[80] animate-fade-up rounded-xl border border-line bg-coal p-4 shadow-pop md:inset-x-auto md:bottom-[calc(1.25rem+env(safe-area-inset-bottom))] md:left-5 md:max-w-sm [body:has([data-booking-bar])_&]:bottom-[calc(var(--booking-bar-h,76px)+80px+env(safe-area-inset-bottom))] lg:[body:has([data-booking-bar])_&]:bottom-[calc(1.25rem+env(safe-area-inset-bottom))] [body:has([data-bulk-bar])_&]:hidden"
    >
      <div className="flex items-end gap-4 md:flex-col md:items-start md:gap-3">
        <p className="flex-1 text-xs leading-relaxed text-mist">
          {tx('Reklam veya analitik çerezi kullanmıyoruz. Tarayıcınızda yalnızca oturumunuzu ve seçtiğiniz tema/konum/dil tercihlerini saklıyoruz.', 'We use no advertising or analytics cookies. We only store your session and your theme, location and language choices on this device.')}{' '}
          <Link to={legalPath('cerez-politikasi')} className="font-medium text-white underline underline-offset-2">
            {tx('Çerez Politikası', 'Cookie Policy')}
          </Link>
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="shrink-0 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-fg transition-colors hover:bg-primary/90"
        >
          {tx('Anladım', 'Got it')}
        </button>
      </div>
    </div>
  );
}
