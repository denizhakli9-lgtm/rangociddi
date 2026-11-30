/**
 * An UPDATE or DELETE that matched no row did not save anything: the row is gone or the access
 * rules refused it (for example a field agent whose referral was moved while the screen was open).
 * Passed to friendlyError so it shows "Kayıt bulunamadı veya erişim yetkiniz yok." instead of a
 * success message.
 */
export const NOT_SAVED = { message: 'VEYRA_NOT_FOUND' } as const;
