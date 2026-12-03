import { dict } from '@/i18n/locale';
import type { tr as trDictionary } from '@/i18n/tr';
import { ERROR_CODE_PREFIX, findErrorCode } from '@/lib/legacyNames';

type ErrorKey = keyof typeof trDictionary.errors;

function messageOf(err: unknown): string {
  if (typeof err === 'string') return err;
  return typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message ?? '') : '';
}

/**
 * The server's error code in an error (or in a message string), as a RANGO_ code, e.g. 'RANGO_SLOT_TAKEN'.
 * Codes sent with the former prefix are returned with RANGO_ as well (see legacyNames.ts).
 */
export function errorCode(err: unknown): string | null {
  return findErrorCode(messageOf(err));
}

/** True when the error carries one of these codes (RANGO_ names; the former prefix matches too). */
export function hasErrorCode(err: unknown, ...codes: string[]): boolean {
  const code = errorCode(err);
  return !!code && codes.includes(code);
}

/** Maps backend errors to safe, user-facing messages in the current language. Raw details stay in the console. */
export function friendlyError(err: unknown, fallback?: string): string {
  console.error(err);
  const tr = dict();
  fallback ??= tr.errors.generic;
  const message = messageOf(err);
  const code = typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
  const serverCode = findErrorCode(message);
  if (serverCode) {
    if (serverCode in tr.errors) return tr.errors[serverCode as ErrorKey];
    // A more specific server code (e.g. RANGO_LIMIT_HOLDS) falls back to its family message (RANGO_LIMIT).
    const family = (Object.keys(tr.errors) as ErrorKey[])
      .filter((k) => k.startsWith(ERROR_CODE_PREFIX) && serverCode.startsWith(`${k}_`))
      .sort((a, b) => b.length - a.length)[0];
    if (family) return tr.errors[family];
  }
  if (/invalid login credentials/i.test(message)) return tr.errors.invalidCredentials;
  if (code === 'user_already_exists' || code === 'email_exists' || /user already registered/i.test(message)) return tr.errors.userExists;
  if (code === 'same_password' || /different from the old password/i.test(message)) return tr.errors.samePassword;
  const reasons = typeof err === 'object' && err && 'reasons' in err ? (err as { reasons: unknown }).reasons : null;
  if ((Array.isArray(reasons) && reasons.includes('pwned')) || /known to be weak|pwned|data breach/i.test(message)) return tr.errors.leakedPassword;
  if (/password/i.test(message) && /least|short|weak/i.test(message)) return tr.errors.weakPassword;
  if (/rate limit/i.test(message) || /rate_limit/i.test(code)) return tr.errors.rateLimit;
  if (code === '23505') return tr.errors.duplicate;
  if (/failed to fetch|network/i.test(message)) return tr.errors.network;
  return fallback;
}
