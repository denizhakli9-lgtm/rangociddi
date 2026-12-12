import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarSearch, CalendarX2 } from 'lucide-react';
import { fetchSlots } from '@/lib/api';
import { addDays, dateKey, formatTime, isoWeekday, keyLabel } from '@/lib/format';
import { friendlyError } from '@/lib/errors';
import { Spinner } from '@/components/ui/Feedback';
import type { Slot, WorkingHours } from '@/lib/types';
import { tx } from '@/i18n/locale';

/** How far the picker looks ahead by itself when the first day it shows is full: a week, as "İlk müsait saat". */
const LOOK_AHEAD_DAYS = 7;

const uniqueSlots = (rows: Slot[]) => {
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.slot_start) ? false : (seen.add(r.slot_start), true)));
};

interface Props {
  /** One service, or the services of a cart (the times then fit all of them, back to back). */
  serviceId: string | string[];
  employeeId: string | null;
  hours: WorkingHours[];
  days?: number;
  excludeAppointment?: string;
  value: Slot | null;
  onChange: (slot: Slot | null) => void;
}

export function SlotPicker({ serviceId, employeeId, hours, days = 30, excludeAppointment, value, onChange }: Props) {
  // A cart is a new array on every render: the effect follows its content, not its identity.
  const servicesKey = Array.isArray(serviceId) ? serviceId.join(',') : serviceId;
  const today = dateKey();
  const dates = useMemo(() => Array.from({ length: days }, (_, i) => addDays(today, i)), [today, days]);
  const isClosed = (key: string) => {
    const h = hours.find((x) => x.weekday === isoWeekday(key));
    return !h || h.is_closed;
  };
  const [date, setDate] = useState(() => dates.find((d) => !isClosed(d)) ?? today);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  /**
   * The first day shown is checked for free times before anything else; when it has none, the picker
   * moves on by itself to the first day within a week that has some (only once, never after a click).
   * `movedFrom` is the day it started from; `weekFull` says that no day in that week had a free time.
   */
  const lookAhead = useRef(true);
  const [movedFrom, setMovedFrom] = useState<string | null>(null);
  const [weekFull, setWeekFull] = useState(false);
  /** The request whose slots the look-ahead already loaded, so changing to that day does not load it again. */
  const loaded = useRef<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  /** The services and specialist the shown day was worked out for. */
  const who = useRef(`${servicesKey}|${employeeId}`);
  /** The visitor chose a day themselves: it is kept when the services or the specialist change. */
  const clicked = useRef(false);

  useEffect(() => {
    // Other services or another specialist (e.g. in the reschedule window): a day the look-ahead chose,
    // and its note, were about the previous choice, so it looks again from the day it started from.
    // A day the visitor clicked stays.
    const choice = `${servicesKey}|${employeeId}`;
    if (who.current !== choice) {
      who.current = choice;
      if (!clicked.current) {
        lookAhead.current = true;
        setMovedFrom(null);
        setWeekFull(false);
        if (movedFrom && movedFrom !== date) {
          loaded.current = null;
          setDate(movedFrom);
          return;
        }
      }
    }
    const request = (day: string) => `${servicesKey}|${employeeId}|${excludeAppointment ?? ''}|${day}`;
    if (loaded.current === request(date)) {
      loaded.current = null;
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    onChange(null);
    const load = (day: string) => fetchSlots(servicesKey.split(','), employeeId, day, excludeAppointment).then(uniqueSlots);
    (async () => {
      let day = date;
      let rows = await load(day);
      const ahead = lookAhead.current && !rows.length;
      if (ahead) {
        const limit = addDays(date, LOOK_AHEAD_DAYS);
        // One day at a time, so a typical full evening costs one more request (the next open day).
        for (const next of dates.filter((d) => d > date && d < limit && !isClosed(d))) {
          // A click on a day (even this one) ends the look-ahead.
          if (!active || !lookAhead.current) break;
          const found = await load(next);
          if (found.length && lookAhead.current) {
            day = next;
            rows = found;
            break;
          }
        }
      }
      if (!active) return;
      const auto = lookAhead.current;
      lookAhead.current = false;
      setWeekFull(ahead && auto && !rows.length);
      if (day !== date) {
        loaded.current = request(day);
        setMovedFrom(date);
        setDate(day);
      }
      setSlots(rows);
      setLoading(false);
    })().catch((err) => {
      if (!active) return;
      setError(friendlyError(err));
      setLoading(false);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servicesKey, employeeId, date, excludeAppointment]);

  // Moved on by itself: the chosen day is scrolled into the strip (on a phone it can be off screen).
  useEffect(() => {
    const row = strip.current;
    const chosen = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!movedFrom || !row || !chosen) return;
    const offset = chosen.getBoundingClientRect().right - row.getBoundingClientRect().right;
    if (offset > 0) row.scrollLeft += offset + 8;
  }, [movedFrom, date]);

  const pick = (d: string) => {
    clicked.current = true;
    lookAhead.current = false;
    setMovedFrom(null);
    setWeekFull(false);
    setDate(d);
  };

  const groups = useMemo(() => {
    const morning: Slot[] = [];
    const afternoon: Slot[] = [];
    const evening: Slot[] = [];
    slots.forEach((s) => {
      const hour = Number(formatTime(s.slot_start).slice(0, 2));
      (hour < 12 ? morning : hour < 17 ? afternoon : evening).push(s);
    });
    return ([[tx('Sabah', 'Morning'), morning], [tx('Öğleden sonra', 'Afternoon'), afternoon], [tx('Akşam', 'Evening'), evening]] as [string, Slot[]][]).filter(([, list]) => list.length);
  }, [slots]);

  return (
    <div>
      <div ref={strip} data-days className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
        {dates.map((d) => {
          const closed = isClosed(d);
          const active = d === date;
          return (
            <button
              key={d}
              type="button"
              disabled={closed}
              aria-pressed={active}
              onClick={() => pick(d)}
              className={`flex w-16 shrink-0 flex-col items-center rounded-2xl border py-3 transition ${
                active ? 'border-gold-500 bg-primary text-primary-fg' : closed ? 'cursor-not-allowed border-line-soft text-mist-3' : 'border-line bg-coal text-white hover:border-white/30'
              }`}
            >
              <span className={`text-[10px] uppercase tracking-wider ${active ? 'text-ink/70' : 'text-mist-2'}`}>{d === today ? tx('Bugün', 'Today') : keyLabel(d, { weekday: 'short' })}</span>
              <span className="mt-1 text-lg font-semibold tracking-tight leading-none">{keyLabel(d, { day: 'numeric' })}</span>
              <span className={`mt-1 text-[10px] ${active ? 'text-ink/70' : 'text-mist-2'}`}>{closed ? tx('Kapalı', 'Closed') : keyLabel(d, { month: 'short' })}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-6 min-h-[160px]">
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : error ? (
          <p className="rounded-xl border border-error-500/30 bg-error-500/10 px-4 py-3 text-sm text-error-300">{error}</p>
        ) : !slots.length ? (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-line py-10 text-center">
            <CalendarX2 className="mb-3 h-7 w-7 text-mist-2" />
            <p className="text-sm text-white">{tx('Bu gün için boş saat kalmadı', 'No free times left on this day')}</p>
            <p className="mt-1 text-xs text-mist-2">
              {weekFull
                ? tx('Önümüzdeki 7 günde boş saat bulunamadı. Daha ileri bir gün veya başka bir uzman seçebilirsiniz.', 'No free time in the next 7 days. You can choose a later day or another specialist.')
                : tx('Lütfen başka bir gün veya uzman seçin.', 'Please choose another day or specialist.')}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {movedFrom && movedFrom !== date && (
              <p data-moved-note role="status" className="flex items-start gap-2 rounded-xl border border-line bg-soft px-3.5 py-2.5 text-xs leading-relaxed text-mist">
                <CalendarSearch className="mt-px h-3.5 w-3.5 shrink-0 text-mist-2" />
                {movedFrom === today
                  ? tx('Bugün boş saat kalmadı, ilk müsait gün gösteriliyor.', 'No free time left today; showing the first available day.')
                  : tx(`${keyLabel(movedFrom, { day: 'numeric', month: 'long', weekday: 'long' })} için boş saat yok, ilk müsait gün gösteriliyor.`, `No free time on ${keyLabel(movedFrom, { weekday: 'long', day: 'numeric', month: 'long' })}; showing the first available day.`)}
              </p>
            )}
            {groups.map(([label, list]) => (
              <div key={label}>
                <p className="mb-2.5 text-xs font-semibold uppercase tracking-[0.18em] text-mist">{label}</p>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {list.map((s) => {
                    const active = value?.slot_start === s.slot_start;
                    return (
                      <button
                        key={s.slot_start}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChange(s)}
                        className={`h-11 rounded-xl border text-sm font-medium transition ${active ? 'border-gold-500 bg-primary text-primary-fg' : 'border-line bg-coal text-white hover:border-white/30'}`}
                      >
                        {formatTime(s.slot_start)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
