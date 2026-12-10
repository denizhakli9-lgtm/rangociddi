import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { scrollToHash } from '@/lib/scroll';

/**
 * Where a page opens.
 *
 * A new address opens at the top. This happens before the browser paints: done later, the new
 * page is first drawn at the old scroll position, and for a visitor who came from the foot of a
 * long page that is the foot of the new one. Not on the first render: a new document starts at
 * the top anyway, and a visitor who is already reading a page that was served as static HTML
 * must not be thrown back up when the app takes over.
 *
 * A link to the page that is already open goes to its top, or to the part it names
 * ("/kategoriler#guzellik"): the footer's own links at the foot of that page, the logo on the home
 * page, a sector that was chosen a moment ago. The address does not change then, so nothing else
 * would move the page and the link would seem dead.
 */
export function ScrollToTop() {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useLayoutEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    window.scrollTo({ top: 0 });
  }, [pathname]);

  useEffect(() => {
    // Capture phase: the router has not changed the address yet, so it is still the open page's.
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const here = window.location;
      if (link.origin !== here.origin || link.pathname !== here.pathname || link.search !== here.search) return;
      if (!link.hash) window.scrollTo({ top: 0 });
      else scrollToHash(link.hash);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  return null;
}
