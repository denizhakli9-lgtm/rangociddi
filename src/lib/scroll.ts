/**
 * Scrolls to the element a hash ("#saglik") names. False when there is none, also for a hash
 * that cannot be read (a visitor can type anything after "#").
 */
export function scrollToHash(hash: string): boolean {
  let id: string;
  try {
    id = decodeURIComponent(hash.slice(1));
  } catch {
    return false;
  }
  const target = id ? document.getElementById(id) : null;
  target?.scrollIntoView();
  return Boolean(target);
}

let scrollLocks = 0;
/** The page's own inline styles on <body>, put back by the last release. */
let pageStyle = { overflow: '', position: '', top: '', width: '' };
let pageScroll = { x: 0, y: 0 };
let pagePath = '';
let fixedLock = false;

/**
 * Keeps the page behind a dialog from scrolling; call the returned function when the dialog closes.
 * Dialogs can be open at the same time (the city question under the new-account notice, a modal over the
 * appointment chat): the first lock saves the page's own value and the last release puts it back, in
 * whatever order they close. Each dialog saving and restoring the value itself could leave it 'hidden'.
 *
 * WebKit before iOS 16 ignores overflow: hidden on <body> for touch scrolling, and has no
 * overscroll-behavior either (which the dialogs' own lists use to keep a scroll from running on into
 * the page), so the page still moved under an open sheet. Where overscroll-behavior is missing, the
 * body is pinned with position: fixed instead, shifted up by the scroll position so the page stays
 * where it was, and the last release scrolls back to exactly that position. Everywhere else
 * (iOS 16+, Android, desktop) overflow: hidden is enough and is all that changes.
 */
export function lockBodyScroll(): () => void {
  const body = document.body;
  if (scrollLocks === 0) {
    const { overflow, position, top, width } = body.style;
    pageStyle = { overflow, position, top, width };
    fixedLock = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && !CSS.supports('overscroll-behavior', 'contain');
    if (fixedLock) {
      pageScroll = { x: window.scrollX, y: window.scrollY };
      pagePath = window.location.pathname;
      body.style.position = 'fixed';
      body.style.top = `${-pageScroll.y}px`;
      body.style.width = '100%';
    }
    body.style.overflow = 'hidden';
  }
  scrollLocks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    scrollLocks -= 1;
    if (scrollLocks > 0) return;
    Object.assign(body.style, pageStyle);
    // Unless the dialog led to another page: that one opens at the top (ScrollToTop could not
    // scroll the pinned body), which is where the page is once the body is let go.
    if (fixedLock && window.location.pathname === pagePath) window.scrollTo(pageScroll.x, pageScroll.y);
  };
}
