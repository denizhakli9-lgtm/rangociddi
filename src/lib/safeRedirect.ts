/**
 * Validates a redirect target taken from a URL parameter (`?sonra=`) or a
 * stored link (notifications) before it is passed to `navigate()`.
 *
 * Only same-origin app paths are accepted: the value must start with a single
 * '/', must not contain backslashes, whitespace or control characters (browsers
 * turn '/\evil.tld' or '/\t/evil.tld' into '//evil.tld'), and must resolve to
 * this origin. Auth pages are rejected so a login never loops back to itself.
 * Returns the normalised path (pathname + search + hash) or null.
 */
const AUTH_PAGES = /^\/(giris|kayit|sifremi-unuttum|sifre-yenile)(\/|$)/i;
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\\\s\u0000-\u001f\u007f-\u009f]/;
const MAX_LENGTH = 2048;

export function safeInternalPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_LENGTH) return null;
  if (raw[0] !== '/' || raw[1] === '/') return null;
  if (UNSAFE_CHARS.test(raw) || /javascript:/i.test(raw)) return null;
  try {
    // Compared by scheme and host rather than `URL.origin`: the iOS app runs at capacitor://localhost, and
    // the URL standard gives a non-special scheme the opaque origin "null", which would reject every path
    // there. A relative path that starts with a single '/' can only resolve to this scheme and host anyway;
    // the check stays as a second line of defence.
    const { protocol, host } = window.location;
    const url = new URL(raw, `${protocol}//${host}/`);
    if (url.protocol !== protocol || url.host !== host) return null;
    // '/..//evil.tld' normalises to the path '//evil.tld', which a router or browser reads as another host.
    if (url.pathname.startsWith('//')) return null;
    if (AUTH_PAGES.test(url.pathname)) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
