/**
 * The platform's former working name, kept in this one file only for compatibility. Everything else in
 * the app uses Rango names.
 *
 * 1. Error codes. The database and the Edge Functions still send codes with the old prefix
 *    (e.g. <old>_SLOT_TAKEN), because app builds already in the stores only recognise that prefix. The
 *    app accepts both prefixes and always works with RANGO_ codes. Once builds containing this file are
 *    the only ones in use, the database and Edge Functions switch to RANGO_ (YAYINLAMA-REHBERI.md,
 *    "Hata kodları: VEYRA_ → RANGO_", 2. adım) and this compatibility can be removed.
 * 2. Device storage. Older versions saved the chosen location and the onboarding flag under keys with
 *    the old name; they are moved to the new keys once, at start-up, so nobody loses their choice.
 */
const OLD = 'VEYRA';

/** Prefix of every error code the app works with. */
export const ERROR_CODE_PREFIX = 'RANGO_';

const CODE_PATTERN = new RegExp(`(?:RANGO|${OLD})_[A-Z0-9_]+`);

/** The first error code in a text (old or new prefix), always returned with the RANGO_ prefix. */
export function findErrorCode(text: string | null | undefined): string | null {
  const match = text?.match(CODE_PATTERN)?.[0];
  if (!match) return null;
  return match.startsWith(ERROR_CODE_PREFIX) ? match : ERROR_CODE_PREFIX + match.slice(OLD.length + 1);
}

/** Storage keys renamed from the old name (old key → new key). */
const STORAGE_KEYS: [string, string][] = [
  [`${OLD.toLowerCase()}.location`, 'rango.location'],
  [`${OLD.toLowerCase()}.onboarded`, 'rango.onboarded'],
];

/**
 * Moves values saved by older versions to the new keys. Runs before the first render. A value already
 * saved under the new key wins; the old key is removed once the value is safe. Storage can be unavailable
 * (private mode, blocked site data): then nothing happens.
 */
export function migrateLegacyStorage(): void {
  for (const [oldKey, newKey] of STORAGE_KEYS) {
    // Each key on its own: a failure on one (e.g. storage full) does not hold back the others.
    try {
      const value = localStorage.getItem(oldKey);
      if (value === null) continue;
      if (localStorage.getItem(newKey) === null) localStorage.setItem(newKey, value);
      localStorage.removeItem(oldKey);
    } catch {
      /* storage unavailable: the older value stays where it is and is moved on a later start-up */
    }
  }
}
