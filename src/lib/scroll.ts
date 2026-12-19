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
let pageOverflow = '';

/**
 * Keeps the page behind a dialog from scrolling; call the returned function when the dialog closes.
 * Dialogs can be open at the same time (the city question under the new-account notice, a modal over the
 * appointment chat): the first lock saves the page's own value and the last release puts it back, in
 * whatever order they close. Each dialog saving and restoring the value itself could leave it 'hidden'.
 */
export function lockBodyScroll(): () => void {
  if (scrollLocks === 0) {
    pageOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLocks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    scrollLocks -= 1;
    if (scrollLocks === 0) document.body.style.overflow = pageOverflow;
  };
}
