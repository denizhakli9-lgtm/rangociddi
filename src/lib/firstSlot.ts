import { tx } from '@/i18n/locale';
import { addDays, dateKey, formatTime, keyLabel } from '@/lib/format';
import type { FirstSlot } from '@/lib/api';

/** "Bugün" / "Yarın" / "Pzt 14 Ara" (English: Today / Tomorrow / Mon 14 Dec) for an instant, in İstanbul. */
export function slotDayLabel(iso: string, now: Date = new Date()): string {
  const key = dateKey(new Date(iso));
  const today = dateKey(now);
  if (key === today) return tx('Bugün', 'Today');
  if (key === addDays(today, 1)) return tx('Yarın', 'Tomorrow');
  return `${keyLabel(key, { weekday: 'short' })} ${keyLabel(key, { day: 'numeric', month: 'short' })}`;
}

/** "Bugün 18:30" / "Pzt 14 Ara 09:00". */
export function slotLabel(iso: string, now: Date = new Date()): string {
  return `${slotDayLabel(iso, now)} ${formatTime(iso)}`;
}

/** True when the first free time falls on today (İstanbul). */
export function isSlotToday(slot: FirstSlot | null | undefined, now: Date = new Date()): boolean {
  return !!slot?.slotStart && dateKey(new Date(slot.slotStart)) === dateKey(now);
}

/** The first slot's free times that have not passed yet (a page may have been left open). */
export function upcomingSlots(slot: FirstSlot, now: Date = new Date()): string[] {
  return (slot.slotStart ? [slot.slotStart, ...slot.slots] : slot.slots)
    .filter((s, i, all) => all.indexOf(s) === i && new Date(s).getTime() > now.getTime());
}

export interface FirstSlotStatus {
  text: string;
  /** 'free': a free time today; 'later': first free time on another day; 'none': no free time in the window. */
  tone: 'free' | 'later' | 'none';
}

/**
 * The availability line on cards and the business page, from the real first free time:
 * - "İlk müsait: Bugün 18:30"
 * - "Bugün dolu · ilk boş: Yarın 10:00" (a booking could still start today, but every time is taken;
 *   the database says so in slot.todayOpen, otherwise the caller's worksToday is used)
 * - "İlk müsait: Pzt 14 Ara 09:00" (closed today or after hours)
 * - "7 gün içinde boş saat yok" / with a search window "Bu aralıkta boş saat yok"
 * Returns null when the first slot is unknown or already in the past: the caller keeps its
 * working-hours text ("Şu an açık / kapalı").
 */
export function firstSlotStatus(
  slot: FirstSlot | null | undefined,
  opts: { worksToday?: boolean; inWindow?: boolean; now?: Date } = {},
): FirstSlotStatus | null {
  if (!slot) return null;
  const now = opts.now ?? new Date();
  if (!slot.slotStart) {
    return { text: opts.inWindow ? tx('Bu aralıkta boş saat yok', 'No free time in this window') : tx('7 gün içinde boş saat yok', 'No free time in the next 7 days'), tone: 'none' };
  }
  const next = upcomingSlots(slot, now)[0];
  if (!next) return null;
  const label = slotLabel(next, now);
  if (dateKey(new Date(next)) === dateKey(now)) return { text: tx(`İlk müsait: ${label}`, `First available: ${label}`), tone: 'free' };
  if ((slot.todayOpen ?? opts.worksToday) && !opts.inWindow) return { text: tx(`Bugün dolu · ilk boş: ${label}`, `Fully booked today · next free: ${label}`), tone: 'later' };
  return { text: tx(`İlk müsait: ${label}`, `First available: ${label}`), tone: 'later' };
}
