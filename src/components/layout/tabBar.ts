import { useLayoutEffect, type RefObject } from 'react';
import { isNative } from '@/lib/platform';

/*
 * The phone tab bar ([data-tabbar]) of CustomerLayout and DashboardLayout is 60px high plus the gesture
 * bar / home indicator at normal text size, but Android's system font size makes it taller. In the app
 * its real height is kept in `--tabbar-h` on <html>, so the bars that sit on it and the page's bottom
 * padding follow it. Without the variable (website, before the first measurement) the class names
 * below fall back to 60px, so the website keeps its layout.
 */

/** Bottom offset of a sticky or fixed bar that sits right on top of the phone tab bar. */
export const onTabBar = 'bottom-[var(--tabbar-h,calc(60px+env(safe-area-inset-bottom)))]';

/**
 * Sticky action bar on the customer pages (business page, booking steps): on phones it sits on the tab
 * bar, from md (no tab bar) on the bottom of the screen. It has to be the last thing on the page: at the
 * end of the scroll a sticky bar goes back to its place in the page, and in the app (no website footer
 * below) its negative margin takes back the room `customerAppMainPadding` leaves under it, so it still
 * ends right on the tab bar instead of 2.25rem above it, and from md on the bottom of the screen instead
 * of 6rem and the home indicator above it (the bar has its own padding for the home indicator, and the
 * WhatsApp button moves above the bar).
 */
export const customerStickyBar = `${onTabBar} md:bottom-0 ${isNative ? '-mb-9 md:-mb-[calc(6rem+env(safe-area-inset-bottom))]' : ''}`;

/**
 * CustomerLayout's <main> in the app: room for the tab bar plus a 2.25rem gap, so the end of a page
 * is not hidden behind it. From md there is no tab bar, only the WhatsApp button and the home indicator.
 */
export const customerAppMainPadding = 'pb-[calc(var(--tabbar-h,calc(60px+env(safe-area-inset-bottom)))+2.25rem)] md:pb-[calc(6rem+env(safe-area-inset-bottom))]';

/**
 * DashboardLayout's <main>: room for the tab bar plus a 3.25rem gap (7rem + the inset with the 60px
 * fallback, as on the website).
 */
export const dashboardMainPadding = 'pb-[calc(var(--tabbar-h,calc(60px+env(safe-area-inset-bottom)))+3.25rem)]';

/**
 * Floating sticky card in the panels (bulk actions on Hizmetler): 0.75rem above the tab bar on phones.
 * Like `customerStickyBar` it has to be last on the page; in the app its negative margin takes back the
 * rest of `dashboardMainPadding`'s gap, so it does not jump 2.5rem up at the end of the scroll.
 */
export const dashboardStickyCard = `bottom-[calc(var(--tabbar-h,calc(60px+env(safe-area-inset-bottom)))+0.75rem)] lg:bottom-4 ${isNative ? '-mb-10 lg:mb-0' : ''}`;

/**
 * Keeps `--tabbar-h` up to date while the layout is on screen (app only). While the tab bar is hidden
 * (html.kb-open with the on-screen keyboard up, or a wide screen) the last height is kept, so the page
 * does not change height when a field gets focus.
 */
export function useTabBarHeight(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!isNative || !bar) return;
    const root = document.documentElement;
    const measure = () => {
      const height = bar.getBoundingClientRect().height;
      if (height > 0) root.style.setProperty('--tabbar-h', `${height}px`);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(bar, { box: 'border-box' });
    // The safe-area padding changes on rotation, which a content-box observer (older WebKit) does not see.
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--tabbar-h');
    };
  }, [ref]);
}
