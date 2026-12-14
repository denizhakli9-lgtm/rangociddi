/**
 * "Ne zaman?" on the search page (/ara): the day and the time of day a customer wants a free
 * appointment in, as the page's URL keeps them and as the window the search sends
 * (`SlotWindow`, src/lib/api.ts).
 *
 * - `gun`: bugun | yarin | haftasonu | YYYY-MM-DD (today up to MAX_DAYS_AHEAD days ahead).
 * - `saat`: sabah (09:00–12:00) | ogle (12:00–17:00) | aksam (17:00–22:00) | HH:MM-HH:MM.
 *   A time is the appointment's START, [from, to), and only counts with a day.
 *
 * Days are İstanbul days (src/lib/format.ts). Pure functions; labels follow the visitor's language.
 */
import { tx } from '@/i18n/locale';
import { addDays, dateKey, isoWeekday, keyLabel, timeToMinutes } from '@/lib/format';
import type { SlotWindow } from '@/lib/api';

export const TIME_PRESETS = {
  sabah: { from: '09:00', to: '12:00' },
  ogle: { from: '12:00', to: '17:00' },
  aksam: { from: '17:00', to: '22:00' },
} as const;
export type TimePreset = keyof typeof TIME_PRESETS;

/** How far ahead a day can be picked. */
export const MAX_DAYS_AHEAD = 60;

/** Where "Saat aralığı…" starts when no part of the day was chosen ("Bugün 17.00–20.00"). */
export const DEFAULT_CUSTOM_TIME: TimeRange = { from: '17:00', to: '20:00' };

export interface DayRange {
  from: string;
  days: number;
}

export interface TimeRange {
  from: string;
  to: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RANGE = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isTimePreset(value: string | null | undefined): value is TimePreset {
  return !!value && Object.prototype.hasOwnProperty.call(TIME_PRESETS, value);
}

/** Sunday: today. Saturday: today and Sunday. Any other day: the coming Saturday and Sunday. */
export function weekend(today: string): DayRange {
  const wd = isoWeekday(today);
  if (wd === 7) return { from: today, days: 1 };
  if (wd === 6) return { from: today, days: 2 };
  return { from: addDays(today, 6 - wd), days: 2 };
}

/** The days a `gun` value covers; null when it is missing or not valid (a past day, too far ahead, no such date). */
export function parseDay(value: string | null | undefined, today: string = dateKey()): DayRange | null {
  if (value === 'bugun') return { from: today, days: 1 };
  if (value === 'yarin') return { from: addDays(today, 1), days: 1 };
  if (value === 'haftasonu') return weekend(today);
  if (!value || !DATE.test(value) || addDays(value, 0) !== value) return null;
  return value >= today && value <= addDays(today, MAX_DAYS_AHEAD) ? { from: value, days: 1 } : null;
}

/** The part of the day a `saat` value covers; null when it is missing or not valid (the end must come after the start). */
export function parseTime(value: string | null | undefined): TimeRange | null {
  if (isTimePreset(value)) return { ...TIME_PRESETS[value] };
  const m = value ? RANGE.exec(value) : null;
  if (!m || !HHMM.test(m[1]) || !HHMM.test(m[2]) || m[2] <= m[1]) return null;
  return { from: m[1], to: m[2] };
}

/** The `saat` value of a custom range: "17:00-20:00". */
export function customTime(range: TimeRange): string {
  return `${range.from}-${range.to}`;
}

/** The `gun` value for a picked date: today and tomorrow get their own names. */
export function dayOfDate(date: string, today: string = dateKey()): string {
  if (date === today) return 'bugun';
  if (date === addDays(today, 1)) return 'yarin';
  return date;
}

/** The window the search sends; null for "any time" (no valid day). */
export function slotWindowOf(gun: string | null, saat: string | null, today: string = dateKey()): SlotWindow | null {
  const day = parseDay(gun, today);
  if (!day) return null;
  const time = parseTime(saat);
  return { from: day.from, days: day.days, ...(time ? { timeFrom: time.from, timeTo: time.to } : {}) };
}

/**
 * "Bugün", "Yarın", "Hafta sonu" or "Per 17 Ara" (English: Today, Tomorrow, This weekend, Thu 17 Dec).
 * `inSentence` writes the named days in lower case, for the middle of a sentence.
 */
export function dayLabel(gun: string, today: string = dateKey(), inSentence = false): string {
  const day = DATE.test(gun) ? dayOfDate(gun, today) : gun;
  if (day === 'bugun') return inSentence ? tx('bugün', 'today') : tx('Bugün', 'Today');
  if (day === 'yarin') return inSentence ? tx('yarın', 'tomorrow') : tx('Yarın', 'Tomorrow');
  if (day === 'haftasonu') return inSentence ? tx('hafta sonu', 'this weekend') : tx('Hafta sonu', 'This weekend');
  return `${keyLabel(day, { weekday: 'short' })} ${keyLabel(day, { day: 'numeric', month: 'short' })}`;
}

/** "Bugün 17:00–20:00", "Hafta sonu", "Per 17 Ara" (see dayLabel for `inSentence`). */
export function windowLabel(gun: string, saat: string | null, today: string = dateKey(), inSentence = false): string {
  const time = parseTime(saat);
  return `${dayLabel(gun, today, inSentence)}${time ? ` ${time.from}–${time.to}` : ''}`;
}

/** "HH:MM" from `first` to `last`, every `step` minutes: the choices of the custom time range. */
export function timeSteps(first = '06:00', last = '23:30', step = 30): string[] {
  const out: string[] = [];
  for (let m = timeToMinutes(first); m <= timeToMinutes(last); m += step) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  return out;
}
