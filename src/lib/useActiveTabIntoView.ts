import { useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * For a horizontally scrolling row of NavLink tabs: after every navigation, scrolls the row (never the
 * page) so the active tab (aria-current="page") is fully visible. On a phone the later tabs of the
 * field and admin edit screens otherwise sit off-screen, and nothing shows which section is open.
 * `shown`: whether the row is rendered now (screens render it only once their data has loaded).
 */
export function useActiveTabIntoView<T extends HTMLElement>(shown = true) {
  const ref = useRef<T>(null);
  const { pathname } = useLocation();

  // Before paint, so the row never shows scrolled to the start and then jumps.
  useLayoutEffect(() => {
    const row = ref.current;
    const active = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !active) return;
    const r = row.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    if (a.left >= r.left && a.right <= r.right) return;
    // Centre the active tab where possible; scrollLeft is clamped by the browser.
    row.scrollLeft += a.left - r.left - (r.width - a.width) / 2;
  }, [pathname, shown]);

  return ref;
}
