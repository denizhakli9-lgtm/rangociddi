import { useEffect, useRef, useState, type RefObject } from 'react';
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

/** Space between the notice and an action bar under it, as between the notice and the phone tab bar. */
const BAR_GAP = 20;

/**
 * Keeps the notice off the page's action bars: the sticky booking bar (business page, booking steps),
 * which holds the chosen services, date and time, and the panel's save bar. Where the notice would cover
 * the content of one that is on screen, it moves up to sit BAR_GAP above it; where a bar is beside it
 * (wide screens) or has scrolled up the page, it stays in its corner. A bar grows (package suggestion,
 * "İlk müsait saat"), comes and goes with the page and its step, and a sticky bar moves with the end of
 * its page, so the place is worked out again on each of those changes and on scrolling.
 */
function useClearOfBars(ref: RefObject<HTMLDivElement | null>, enabled: boolean): void {
  useEffect(() => {
    const notice = ref.current;
    if (!enabled || !notice) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      notice.style.bottom = '';
      const n = notice.getBoundingClientRect();
      // Bottom edge of the area the notice is fixed in, from its own place in the corner.
      const area = n.bottom + parseFloat(getComputedStyle(notice).bottom);
      let bottom = 0;
      for (const bar of document.querySelectorAll('[data-booking-bar], [data-save-bar]')) {
        const r = bar.getBoundingClientRect();
        // Hidden (lg:hidden), off screen, or beside the notice.
        if (!r.height || r.bottom <= 0 || r.top >= area || r.right <= n.left || r.left >= n.right) continue;
        // Only the bar's content counts: the notice's edge may lie over its padding.
        const cs = getComputedStyle(bar);
        if (r.bottom - parseFloat(cs.paddingBottom) <= n.top || r.top + parseFloat(cs.paddingTop) >= n.bottom) continue;
        const lifted = area - r.top + BAR_GAP;
        // No room above a bar that fills the screen: better to cover it than to push "Anladım" off the top.
        if (lifted + n.height > area) continue;
        bottom = Math.max(bottom, lifted);
      }
      if (bottom) notice.style.bottom = `${bottom}px`;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    let watched: Element[] = [];
    const follow = () => {
      const bars = [...document.querySelectorAll('[data-booking-bar], [data-save-bar]')];
      if (bars.length !== watched.length || bars.some((bar, i) => bar !== watched[i])) {
        sizes?.disconnect();
        sizes?.observe(notice);
        bars.forEach((bar) => sizes?.observe(bar));
        watched = bars;
      }
      schedule();
    };
    follow();
    const pages = new MutationObserver(follow);
    pages.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    // The notice and the booking steps slide in (animate-fade-up): measure again where they come to rest.
    document.addEventListener('animationend', schedule);
    return () => {
      cancelAnimationFrame(frame);
      pages.disconnect();
      sizes?.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('animationend', schedule);
      notice.style.bottom = '';
    };
  }, [ref, enabled]);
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
  const box = useRef<HTMLDivElement>(null);
  useClearOfBars(box, open);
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
      ref={box}
      role="region"
      data-cookie-notice
      aria-label={tx('Çerez bilgilendirmesi', 'Cookie notice')}
      // In its corner: 16px above the phone tab bar (60px), 1.25rem from the edge on wider screens.
      // Above a booking or save bar on screen: useClearOfBars sets `bottom` itself.
      className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[80] animate-fade-up rounded-xl border border-line bg-coal p-4 shadow-pop md:inset-x-auto md:bottom-[calc(1.25rem+env(safe-area-inset-bottom))] md:left-5 md:max-w-sm [body:has([data-bulk-bar])_&]:hidden"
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
