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
