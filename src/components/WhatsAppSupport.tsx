import { useEffect, useRef, type RefObject } from 'react';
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

/** The pages' action bars: booking bar (business page, booking steps), panel save bar, bulk actions card. */
const ACTION_BARS = '[data-booking-bar], [data-save-bar], [data-bulk-bar]';

/**
 * Boxes that are no bottom bar but reach down into the button's corner on short screens (the business page's
 * sticky sidebar card at lg): only their controls are kept clear, so the button may still lie over the rest.
 */
const AVOID_BOXES = '[data-fab-avoid]';
const CONTROLS = 'a[href], button, input, select, textarea';

/** Space between the button and an action bar under it, as between the button and the screen edge. */
const BAR_GAP = 20;

/**
 * Keeps the button off the action bars. In its corner it would sit on the bar's last button (the business
 * page's "Randevu al" on tablets, "Kaydet" and the bulk actions in the panels): a tap there would open
 * WhatsApp instead. Where it would cover the content of a bar that is on screen it moves up to sit BAR_GAP
 * above it; with no room above (a bar that fills the screen) it is hidden rather than left on the bar.
 * It also moves above the controls of an AVOID_BOXES box it would cover.
 * Bars come and go with the page, grow, and a sticky bar moves with the end of its page, so the place is
 * worked out again on each of those changes and on scrolling. Measured in script, not with :has() (iOS
 * before 15.4), the same way as the cookie notice (useClearOfBars in CookieNotice.tsx).
 */
function useClearOfBars(ref: RefObject<HTMLAnchorElement | null>): void {
  useEffect(() => {
    const fab = ref.current;
    if (!fab) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      // Back to its corner to be measured there. Only written when it was moved, so scrolling a page where
      // the button is not shown (phones) changes no style.
      if (fab.style.bottom || fab.style.visibility) {
        fab.style.bottom = '';
        fab.style.visibility = '';
      }
      const n = fab.getBoundingClientRect();
      // Not shown at this width (on phones the line is in a menu).
      if (!n.width) return;
      // Bottom edge of the area the button is fixed in, from its own place in the corner (the cookie notice
      // rule included).
      const area = n.bottom + parseFloat(getComputedStyle(fab).bottom);
      let bottom = 0;
      for (const bar of document.querySelectorAll(ACTION_BARS)) {
        const r = bar.getBoundingClientRect();
        // Hidden (lg:hidden), off screen, or beside the button.
        if (!r.height || r.bottom <= 0 || r.top >= area || r.right <= n.left || r.left >= n.right) continue;
        // Only the bar's content counts: the button may lie over its padding.
        const cs = getComputedStyle(bar);
        if (r.bottom - parseFloat(cs.paddingBottom) <= n.top || r.top + parseFloat(cs.paddingTop) >= n.bottom) continue;
        bottom = Math.max(bottom, area - r.top + BAR_GAP);
      }
      // Then above each control of an AVOID_BOXES box it would still cover, one after the other: moving above
      // one ("Randevu al") can put it on the next one up ("İlk müsait saat"). Each move passes one control for
      // good, so this ends.
      const controls = [...document.querySelectorAll(AVOID_BOXES)].flatMap((box) => [...box.querySelectorAll(CONTROLS)]);
      // Bottom edge of the button where the bars left it.
      const start = bottom ? area - bottom : n.bottom;
      let end = start;
      for (let moved = controls.length > 0; moved; ) {
        moved = false;
        for (const control of controls) {
          const r = control.getBoundingClientRect();
          if (!r.height || r.right <= n.left || r.left >= n.right || r.bottom <= end - n.height || r.top >= end) continue;
          end = r.top - BAR_GAP;
          moved = true;
        }
      }
      if (end < start) bottom = area - end;
      if (!bottom) return;
      if (bottom + n.height > area) fab.style.visibility = 'hidden';
      else fab.style.bottom = `${bottom}px`;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    let watched: Element[] = [];
    const follow = () => {
      const bars = [...document.querySelectorAll(`${ACTION_BARS}, ${AVOID_BOXES}`)];
      if (bars.length !== watched.length || bars.some((bar, i) => bar !== watched[i])) {
        sizes?.disconnect();
        bars.forEach((bar) => sizes?.observe(bar));
        watched = bars;
      }
      schedule();
    };
    follow();
    // Also sees the cookie notice come and go, which moves the button's corner place.
    const pages = new MutationObserver(follow);
    pages.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    // The booking steps slide in (animate-fade-up): measure again where they come to rest.
    document.addEventListener('animationend', schedule);
    return () => {
      cancelAnimationFrame(frame);
      pages.disconnect();
      sizes?.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('animationend', schedule);
      fab.style.bottom = '';
      fab.style.visibility = '';
    };
  }, [ref]);
}

/**
 * Floating WhatsApp support button, on computers only: it appears from the breakpoint where the
 * layout's bottom tab bar disappears (`md` on the customer pages, `lg` in the panels). On phones
 * the line is reached from a menu instead. It is a compact round button; the label slides out on
 * hover or keyboard focus. While the cookie notice is open the button moves up so the two never
 * overlap, and it moves above an action bar it would cover (useClearOfBars). `message` is pre-filled
 * in WhatsApp's message box.
 */
export function WhatsAppFab({ message, from = 'md' }: { message?: string; from?: 'md' | 'lg' }) {
  const ref = useRef<HTMLAnchorElement>(null);
  useClearOfBars(ref);
  return (
    <a
      ref={ref}
      {...whatsAppLinkProps(message)}
      aria-label={tx(`WhatsApp destek hattı: ${WHATSAPP_SUPPORT.display}`, `WhatsApp support line: ${WHATSAPP_SUPPORT.display}`)}
      className={`group fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-5 z-40 hidden h-12 items-center rounded-full bg-[#25D366] text-sm font-semibold text-[#fff] shadow-[0_6px_20px_-8px_rgba(0,0,0,0.45)] transition-colors hover:bg-[#1EBE5B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-500 ${from === 'lg' ? 'lg:flex' : 'md:flex'} [body:has([data-cookie-notice])_&]:bottom-[calc(7rem+env(safe-area-inset-bottom))]`}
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
