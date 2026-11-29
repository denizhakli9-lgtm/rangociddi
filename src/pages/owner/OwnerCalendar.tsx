import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Lock, Plus, Trash2, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { addDays, dateKey, formatTime, isoWeekday, keyLabel, nowMinutesIstanbul, timeToMinutes } from '@/lib/format';
import { friendlyError } from '@/lib/errors';
import { fetchUnreadMessageCounts } from '@/lib/appointmentMessages';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Segmented } from '@/components/ui/Brand';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import type { Appointment, BlockedSlot, Employee, WorkingHours } from '@/lib/types';
import { useOwnerBusiness } from './OwnerContext';
import { customerName, fetchOwnerAppointment, fetchOwnerAppointments, istanbulDayStart } from './ownerApi';
import { weekStart } from './ledgerApi';
import { AppointmentDetailModal } from './AppointmentDetailModal';
import { NewAppointmentModal, type NewAppointmentPrefill } from './NewAppointmentModal';
import { OwnerApptRow } from './OwnerApptRow';
import { ApptStatus, CalendarLegend, CalendarWeek, SourceStripe, SourceTag } from './CalendarWeek';

/** Pixels per minute: 84px per hour, so a 30-minute appointment is a 42px touch target. */
const PX = 1.4;
/** Narrowest employee column: two columns fit next to the time gutter on a 390px phone. */
const COL_MIN = 148;
const GUTTER = 56;
const MIN_TILE = 26;
/** Taps on the grid snap to this many minutes. */
const STEP = 15;
const HIDDEN = ['cancelled', 'rejected'];
/** Hatching for hours the business is closed (outside opening hours, breaks, closed days). Theme tokens only. */
const HATCH = 'bg-[repeating-linear-gradient(45deg,transparent,transparent_6px,rgb(var(--line)/0.55)_6px,rgb(var(--line)/0.55)_12px)]';

type View = 'day' | 'week';
const VIEW_OPTIONS: { value: View; label: string }[] = [
  { value: 'day', label: 'Gün' },
  { value: 'week', label: 'Hafta' },
];

interface CalendarColumn {
  key: string;
  employee: Employee | null;
  title: string;
  subtitle: string;
  inactive: boolean;
}

interface WeekData {
  ws: string;
  appts: Appointment[];
  employees: Employee[];
  hours: WorkingHours[];
  blocks: BlockedSlot[];
}

function hhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

interface Placed {
  appt: Appointment;
  start: number;
  end: number;
  /** Visual bottom (a tile is at least MIN_TILE px tall), used to keep tiles from covering each other. */
  bottom: number;
  lane: number;
  lanes: number;
}

/**
 * Side-by-side lanes for tiles that overlap in one column. The server prevents double bookings of an
 * employee, but a completed visit can overlap a later booking, and the "Diğer" column mixes employees.
 */
function placeTiles(list: Appointment[], minuteOf: (iso: string) => number): Placed[] {
  const items: Placed[] = list
    .map((appt) => {
      const start = minuteOf(appt.starts_at);
      const end = Math.max(start + 1, appt.ends_at ? minuteOf(appt.ends_at) : start + appt.duration_minutes);
      return { appt, start, end, bottom: Math.max(end, start + MIN_TILE / PX), lane: 0, lanes: 1 };
    })
    .sort((x, y) => x.start - y.start || y.end - x.end);
  let cluster: Placed[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const p of cluster) p.lanes = laneEnds.length;
    cluster = [];
    laneEnds = [];
  };
  for (const p of items) {
    if (cluster.length && p.start >= clusterEnd) flush();
    let lane = laneEnds.findIndex((e) => e <= p.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(p.bottom);
    } else {
      laneEnds[lane] = p.bottom;
    }
    p.lane = lane;
    cluster.push(p);
    clusterEnd = Math.max(clusterEnd, p.bottom);
  }
  flush();
  return items;
}

export default function OwnerCalendar() {
  const { business } = useOwnerBusiness();
  const [view, setView] = useState<View>('day');
  const [today, setToday] = useState(() => dateKey());
  const [nowMin, setNowMin] = useState(() => nowMinutesIstanbul());
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState<Appointment | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [newPrefill, setNewPrefill] = useState<NewAppointmentPrefill | null>(null);

  const ws = weekStart(day);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(ws, i)), [ws]);

  // One load per Monday..Sunday week: both views and the day strip counts use it, so moving between
  // days of the same week needs no request.
  const { data, error, reload } = useAsync(async (): Promise<WeekData> => {
    const from = istanbulDayStart(ws);
    const to = istanbulDayStart(addDays(ws, 7));
    const [appts, employees, hours, blocks] = await Promise.all([
      fetchOwnerAppointments(business.id, { from, to }),
      // Inactive employees are loaded too, so their remaining appointments stay visible (see `columns`).
      supabase.from('employees').select('*').eq('business_id', business.id).order('sort_order').order('created_at'),
      supabase.from('working_hours').select('*').eq('business_id', business.id),
      supabase.from('time_slots').select('*').eq('business_id', business.id).lt('starts_at', to).gt('ends_at', from),
    ]);
    if (employees.error) throw employees.error;
    if (hours.error) throw hours.error;
    if (blocks.error) throw blocks.error;
    return {
      ws,
      appts: appts.filter((a) => !HIDDEN.includes(a.status)),
      employees: (employees.data ?? []) as Employee[],
      hours: (hours.data ?? []) as WorkingHours[],
      blocks: (blocks.data ?? []) as BlockedSlot[],
    };
  }, [business.id, ws]);
  // While another week loads, the previous week's rows must not be drawn under the new dates.
  const week = data && data.ws === ws ? data : null;
  // Chat badges load separately: if they fail, the calendar still shows.
  const unread = useAsync(() => fetchUnreadMessageCounts('business'), [business.id]);
  const reloadUnread = unread.reload;

  const byDay = useMemo(() => {
    const m = new Map<string, Appointment[]>();
    for (const a of week?.appts ?? []) {
      const k = dateKey(new Date(a.starts_at));
      const list = m.get(k);
      if (list) list.push(a);
      else m.set(k, [a]);
    }
    return m;
  }, [week]);

  // Stay current: coming back to the app (tab or Capacitor resume) reloads, since new Rango bookings are
  // not pushed to this page; the "now" line and the today marker move with the clock.
  const reloadRef = useRef(reload);
  const reloadUnreadRef = useRef(reloadUnread);
  useEffect(() => {
    reloadRef.current = reload;
    reloadUnreadRef.current = reloadUnread;
  }, [reload, reloadUnread]);
  useEffect(() => {
    const tick = () => {
      setToday(dateKey());
      setNowMin(nowMinutesIstanbul());
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      tick();
      void reloadRef.current();
      void reloadUnreadRef.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(tick, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, []);

  // Keep the open sheet on the freshest copy of its appointment after a reload.
  useEffect(() => {
    if (!week) return;
    setOpen((cur) => (cur ? (week.appts.find((a) => a.id === cur.id) ?? cur) : cur));
  }, [week]);

  const removeBlock = useCallback(
    async (b: BlockedSlot) => {
      const { error: err } = await supabase.from('time_slots').delete().eq('id', b.id);
      if (err) return friendlyError(err);
      void reload();
      return null;
    },
    [reload],
  );

  /** After a save, show the day the appointment landed on (the sheet lets the owner change the date). */
  const afterSaved = async (id: string) => {
    setNewPrefill(null);
    let k: string | null = null;
    try {
      const a = await fetchOwnerAppointment(business.id, id);
      if (a) k = dateKey(new Date(a.starts_at));
    } catch {
      // The reload below still shows it.
    }
    if (k && weekStart(k) !== ws) {
      setDay(k); // the other week loads by itself
      return;
    }
    if (k) setDay(k);
    void reload();
  };

  const dayHours = week?.hours.find((h) => h.weekday === isoWeekday(day));
  const dayAppts = byDay.get(day) ?? [];
  const dayStartMs = Date.parse(istanbulDayStart(day));
  const dayEndMs = Date.parse(istanbulDayStart(addDays(day, 1)));
  const dayBlocks = (week?.blocks ?? []).filter((b) => Date.parse(b.starts_at) < dayEndMs && Date.parse(b.ends_at) > dayStartMs);
  const activeEmployees = (week?.employees ?? []).filter((e) => e.is_active);
  const hasUnknown = (week?.appts ?? []).some((a) => (a.source ?? a.extra?.source) === 'unknown');

  const title =
    view === 'day'
      ? keyLabel(day, { weekday: 'long', day: 'numeric', month: 'long' })
      : `${keyLabel(ws, { day: 'numeric', month: 'short' })} – ${keyLabel(addDays(ws, 6), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const text =
    view === 'week'
      ? 'Haftanın tüm randevuları. Bir günün başlığına dokunarak o günün takvimini açın.'
      : !week
        ? undefined
        : !dayHours
          ? 'Bu gün için çalışma saati girilmemiş.'
          : dayHours.is_closed
            ? 'Bu gün kapalı olarak ayarlı.'
            : 'Boş bir saate dokunarak o uzmana randevu ekleyin. Randevuya dokunarak ayrıntıları açın.';

  return (
    <div>
      <PageHeader
        eyebrow="Takvim"
        title={title}
        text={text}
        action={
          <>
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setNewPrefill({ date: day })}>
              Randevu
            </Button>
            <Button variant="outline" icon={<Lock className="h-4 w-4" />} onClick={() => setBlockOpen(true)}>
              Saat kapat
            </Button>
          </>
        }
      />

      <div className="mb-3 flex items-center justify-between gap-3">
        <Segmented value={view} onChange={setView} options={VIEW_OPTIONS} />
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDay(addDays(day, -7))}
            className="grid h-10 w-10 place-items-center rounded-xl border border-line text-mist transition hover:border-white/30 hover:text-white"
            aria-label="Önceki hafta"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <Button variant="dark" size="sm" className="min-h-10" onClick={() => setDay(dateKey())}>
            Bugün
          </Button>
          <button
            type="button"
            onClick={() => setDay(addDays(day, 7))}
            className="grid h-10 w-10 place-items-center rounded-xl border border-line text-mist transition hover:border-white/30 hover:text-white"
            aria-label="Sonraki hafta"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-7 gap-1 sm:gap-2" role="group" aria-label="Haftanın günleri">
        {days.map((k) => {
          const selected = view === 'day' && k === day;
          const isToday = k === today;
          const n = byDay.get(k)?.length ?? 0;
          return (
            <button
              key={k}
              type="button"
              onClick={() => {
                setDay(k);
                setView('day');
              }}
              aria-pressed={view === 'day' ? selected : undefined}
              aria-label={`${keyLabel(k, { weekday: 'long', day: 'numeric', month: 'long' })}${isToday ? ', bugün' : ''}${week ? `, ${n ? `${n} randevu` : 'randevu yok'}` : ''}`}
              className={`flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border py-1.5 transition ${
                selected ? 'border-gold-500 bg-gold-500/10 text-gold-300' : isToday ? 'border-mist-3 text-white' : 'border-line text-mist hover:border-white/30'
              }`}
            >
              <span className="text-[10px] uppercase tracking-wider">{isToday ? 'Bugün' : keyLabel(k, { weekday: 'short' })}</span>
              <span className="text-base font-semibold leading-none tabular-nums">{keyLabel(k, { day: 'numeric' })}</span>
              <span className={`h-3 text-[10px] leading-3 tabular-nums ${selected ? 'text-gold-300' : 'text-mist-2'}`}>{week && n ? n : ''}</span>
            </button>
          );
        })}
      </div>

      <CalendarLegend showUnknown={hasUnknown} showBlocks={view === 'day' && dayBlocks.length > 0} />

      {!!error && week && (
        <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-error-500/30 bg-error-500/5 px-4 py-2.5 text-sm text-error-300">
          <span>Takvim güncellenemedi.</span>
          <Button variant="dark" size="sm" className="min-h-10" onClick={() => void reload()}>
            Tekrar dene
          </Button>
        </div>
      )}

      {!week ? (
        error ? (
          <ErrorState onRetry={reload} error={error} />
        ) : view === 'day' ? (
          <SkeletonList count={1} className="h-96" />
        ) : (
          <SkeletonList count={4} className="h-24" />
        )
      ) : view === 'week' ? (
        <CalendarWeek
          days={days}
          byDay={byDay}
          hours={week.hours}
          today={today}
          onOpen={setOpen}
          onPickDay={(k) => {
            setDay(k);
            setView('day');
          }}
        />
      ) : (
        <>
          <DayGrid
            day={day}
            isToday={day === today}
            nowMin={nowMin}
            appts={dayAppts}
            employees={week.employees}
            blocks={dayBlocks}
            dayHours={dayHours}
            onOpen={setOpen}
            onPick={(employeeId, time) => setNewPrefill({ employeeId, date: day, time })}
            onRemoveBlock={removeBlock}
          />
          {dayAppts.length > 0 && (
            <section className="mt-6">
              <h2 className="mb-3 text-xs font-medium uppercase tracking-[0.18em] text-mist-2">Günün randevuları · {dayAppts.length}</h2>
              <div className="space-y-2">
                {dayAppts.map((a) => (
                  <OwnerApptRow key={a.id} appt={a} onOpen={setOpen} unread={unread.data?.get(a.id) ?? 0} />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <AppointmentDetailModal
        appt={open}
        onClose={() => setOpen(null)}
        onDone={() => {
          setOpen(null);
          void reload();
        }}
        onChanged={() => void reload()}
        onMessagesRead={() => void reloadUnread()}
      />
      <NewAppointmentModal
        open={!!newPrefill}
        prefill={newPrefill ?? undefined}
        onClose={() => {
          setNewPrefill(null);
          // After a request that got no answer the appointment may exist: show what the server has.
          void reload();
        }}
        onSaved={(id) => void afterSaved(id)}
      />
      <BlockModal
        key={`${day}-${blockOpen}`}
        open={blockOpen}
        day={day}
        employees={activeEmployees}
        onClose={() => setBlockOpen(false)}
        onSaved={() => {
          setBlockOpen(false);
          void reload();
        }}
      />
    </div>
  );
}

/**
 * "Gün": one column per employee on a time grid. A tap on an empty spot of an active employee's column
 * opens "+ Randevu" for that employee and time (snapped down to 15 minutes).
 */
function DayGrid({
  day,
  isToday,
  nowMin,
  appts,
  employees,
  blocks,
  dayHours,
  onOpen,
  onPick,
  onRemoveBlock,
}: {
  day: string;
  isToday: boolean;
  nowMin: number;
  appts: Appointment[];
  employees: Employee[];
  blocks: BlockedSlot[];
  dayHours: WorkingHours | undefined;
  onOpen: (a: Appointment) => void;
  onPick: (employeeId: string, time: string) => void;
  onRemoveBlock: (b: BlockedSlot) => Promise<string | null>;
}) {
  const dayStart = Date.parse(istanbulDayStart(day));
  const dayEnd = Date.parse(istanbulDayStart(addDays(day, 1)));
  /** Istanbul minutes since midnight of `day`, clamped to the day (Turkey is UTC+3 all year). */
  const minuteOf = (iso: string) => {
    const t = Date.parse(iso);
    if (t <= dayStart) return 0;
    if (t >= dayEnd) return 1440;
    return Math.round((t - dayStart) / 60000);
  };

  const isOpen = !!dayHours && !dayHours.is_closed;
  const openMin = dayHours && isOpen ? timeToMinutes(dayHours.open_time) : null;
  const closeMin = dayHours && isOpen ? timeToMinutes(dayHours.close_time) : null;

  // Opening hours, widened to whole hours and to any appointment outside them (e.g. a late walk-in).
  let start = openMin !== null ? Math.floor(openMin / 60) * 60 : 9 * 60;
  let end = closeMin !== null ? Math.ceil(closeMin / 60) * 60 : 20 * 60;
  for (const a of appts) {
    start = Math.min(start, Math.floor(minuteOf(a.starts_at) / 60) * 60);
    end = Math.max(end, Math.ceil(minuteOf(a.ends_at) / 60) * 60);
  }
  start = Math.max(0, start);
  end = Math.min(1440, Math.max(end, start + 60));
  const height = (end - start) * PX;
  const hoursList = Array.from({ length: (end - start) / 60 }, (_, i) => start + i * 60);

  const shade: [number, number][] = [];
  if (openMin === null || closeMin === null) {
    shade.push([start, end]);
  } else {
    if (openMin > start) shade.push([start, openMin]);
    if (closeMin < end) shade.push([closeMin, end]);
    if (dayHours?.break_start && dayHours.break_end) {
      const bs = timeToMinutes(dayHours.break_start);
      const be = timeToMinutes(dayHours.break_end);
      if (be > bs) shade.push([bs, be]);
    }
  }

  const known = new Set(employees.map((e) => e.id));
  const columns: CalendarColumn[] = employees
    .filter((e) => e.is_active || appts.some((a) => a.employee_id === e.id))
    .map((e) => ({ key: e.id, employee: e, title: e.full_name, subtitle: e.is_active ? e.title || 'Uzman' : 'Pasif çalışan', inactive: !e.is_active }));
  // Appointments whose employee is not in the list at all still need a place on the board.
  if (appts.some((a) => !known.has(a.employee_id))) {
    columns.push({ key: '__other', employee: null, title: 'Diğer', subtitle: 'Listede olmayan uzman', inactive: true });
  }

  if (!columns.length) {
    return (
      <EmptyState
        icon={<Users />}
        title="Henüz çalışan yok"
        text="Takvim uzman bazında gösterilir. Randevu eklemek için önce bir çalışan ekleyin."
        action={
          <Link to="/isletme/calisanlar" className="inline-flex min-h-10 items-center text-sm font-medium text-gold-400 underline-offset-2 hover:text-gold-300 hover:underline">
            Çalışanlara git →
          </Link>
        }
      />
    );
  }

  const pick = (e: MouseEvent<HTMLButtonElement>, employeeId: string, hourStart: number) => {
    const rect = e.currentTarget.getBoundingClientRect();
    // Keyboard activation has no pointer position: use the start of the hour.
    const offset = e.detail === 0 ? 0 : e.clientY - rect.top;
    const quarter = Math.min(60 / STEP - 1, Math.max(0, Math.floor(offset / PX / STEP)));
    onPick(employeeId, hhmm(hourStart + quarter * STEP));
  };

  return (
    <div className="card overflow-x-auto overscroll-x-contain">
      <div className="flex" style={{ minWidth: GUTTER + columns.length * COL_MIN }}>
        <div className="sticky left-0 z-20 w-14 shrink-0 border-r border-line bg-coal">
          <div className="h-14 border-b border-line" />
          <div className="relative" style={{ height }}>
            {hoursList.map((m, i) => (
              <span key={m} className={`absolute right-2 text-[10px] tabular-nums text-mist-3 ${i === 0 ? 'mt-1' : '-mt-1.5'}`} style={{ top: (m - start) * PX }}>
                {hhmm(m)}
              </span>
            ))}
          </div>
        </div>
        {columns.map((col) => {
          const emp = col.employee;
          const bookable = emp && emp.is_active ? emp : null;
          const list = emp ? appts.filter((a) => a.employee_id === emp.id) : appts.filter((a) => !known.has(a.employee_id));
          const colBlocks = blocks.filter((b) => !b.employee_id || (emp && b.employee_id === emp.id));
          return (
            <div key={col.key} className={`min-w-0 flex-1 basis-0 border-r border-line-soft last:border-r-0 ${col.inactive ? 'bg-coal-3/30' : ''}`} style={{ minWidth: COL_MIN }}>
              <div className="flex h-14 flex-col justify-center border-b border-line px-3">
                <p className={`truncate text-sm font-medium ${col.inactive ? 'text-mist' : 'text-white'}`}>{col.title}</p>
                <p className={`truncate text-[11px] ${col.inactive ? 'text-warning-300' : 'text-mist-2'}`}>{col.subtitle}</p>
              </div>
              <div className="relative" style={{ height }}>
                {shade.map(([s, e]) => (
                  <div key={`${s}-${e}`} aria-hidden className={`pointer-events-none absolute inset-x-0 ${HATCH}`} style={{ top: (s - start) * PX, height: (e - s) * PX }} />
                ))}
                {hoursList.map((m) =>
                  bookable ? (
                    <button
                      key={m}
                      type="button"
                      onClick={(e) => pick(e, bookable.id, m)}
                      aria-label={`${bookable.full_name}, ${hhmm(m)}: randevu ekle`}
                      className="group absolute inset-x-0 border-b border-line-soft transition-colors hover:bg-white/[0.03] focus-visible:z-[3]"
                      style={{ top: (m - start) * PX, height: 60 * PX }}
                    >
                      <Plus aria-hidden className="pointer-events-none absolute right-1.5 top-1.5 hidden h-3.5 w-3.5 text-mist-3 group-hover:block" />
                    </button>
                  ) : (
                    <div key={m} aria-hidden className="pointer-events-none absolute inset-x-0 border-b border-line-soft" style={{ top: (m - start) * PX, height: 60 * PX }} />
                  ),
                )}
                {colBlocks.map((b) => {
                  const bs = minuteOf(b.starts_at);
                  const be = minuteOf(b.ends_at);
                  const top = Math.max(start, bs);
                  const bottom = Math.min(end, be);
                  if (bottom <= top) return null;
                  return (
                    <BlockChip
                      key={b.id}
                      block={b}
                      label={`${hhmm(bs)}–${hhmm(be)}`}
                      top={(top - start) * PX}
                      height={Math.max(24, (bottom - top) * PX)}
                      onRemove={onRemoveBlock}
                    />
                  );
                })}
                {placeTiles(list, minuteOf).map((p) => {
                  const a = p.appt;
                  const tileHeight = Math.max(MIN_TILE, (p.end - p.start) * PX - 2);
                  const roomy = tileHeight >= 56;
                  const pending = a.status === 'pending_approval';
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onOpen(a)}
                      style={{
                        top: (p.start - start) * PX + 1,
                        height: tileHeight,
                        left: `calc(4px + (100% - 8px) * ${p.lane / p.lanes})`,
                        width: `calc((100% - 8px) / ${p.lanes} - ${p.lanes > 1 ? 2 : 0}px)`,
                      }}
                      className={`absolute z-[2] overflow-hidden rounded-lg border bg-coal-2 py-1 pl-2.5 pr-1.5 text-left text-[11px] leading-tight text-white shadow-sm transition hover:z-10 hover:border-white/30 focus-visible:z-10 ${
                        pending ? 'border-dashed border-mist-2' : 'border-line'
                      } ${a.status === 'pending_payment' ? 'opacity-80' : ''}`}
                    >
                      <SourceStripe appt={a} />
                      <span className="flex min-w-0 items-center gap-1 font-semibold">
                        <span className="shrink-0 tabular-nums">{formatTime(a.starts_at)}</span>
                        <span className="min-w-0 truncate">{customerName(a)}</span>
                        {!roomy && <ApptStatus appt={a} iconOnly hideConfirmed className="ml-auto shrink-0" />}
                      </span>
                      <span className="block truncate text-mist-2">
                        <SourceTag appt={a} /> · {a.service_name}
                      </span>
                      {roomy && <ApptStatus appt={a} hideConfirmed className="mt-0.5 max-w-full" />}
                    </button>
                  );
                })}
                {isToday && nowMin >= start && nowMin <= end && (
                  <div aria-hidden className="pointer-events-none absolute inset-x-0 z-[3] h-px bg-error-500" style={{ top: (nowMin - start) * PX }} />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BlockChip({ block, label, top, height, onRemove }: { block: BlockedSlot; label: string; top: number; height: number; onRemove: (b: BlockedSlot) => Promise<string | null> }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <div style={{ top, height }} className="absolute inset-x-1 z-[1] flex items-start justify-between gap-1 overflow-hidden rounded-lg border border-line bg-coal-3/90 py-1 pl-2 pr-0.5 text-[11px] text-mist-2">
      <span className="flex min-w-0 items-center gap-1 truncate">
        <Lock className="h-3 w-3 shrink-0" aria-hidden />
        <span className="truncate">
          <span className="tabular-nums">{label}</span> {block.reason || 'Kapalı'}
        </span>
      </span>
      <button
        type="button"
        disabled={busy}
        aria-label={`Kapalı saati kaldır (${label})`}
        onClick={async () => {
          setBusy(true);
          const err = await onRemove(block);
          setBusy(false);
          if (err) toast(err, 'error');
          else toast('Kapalı saat kaldırıldı.', 'success');
        }}
        className="grid h-6 w-6 shrink-0 place-items-center rounded text-mist-3 transition hover:text-error-300 disabled:opacity-50"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function BlockModal({ open, day, employees, onClose, onSaved }: { open: boolean; day: string; employees: Employee[]; onClose: () => void; onSaved: () => void }) {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const [form, setForm] = useState({ employee_id: '', date: day < dateKey() ? dateKey() : day, start: '12:00', end: '13:00', reason: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const date = form.date || day;
    if (timeToMinutes(form.end) <= timeToMinutes(form.start)) {
      setErr('Bitiş saati başlangıçtan sonra olmalıdır.');
      return;
    }
    setErr('');
    setSaving(true);
    const { error } = await supabase.from('time_slots').insert({
      business_id: business.id,
      employee_id: form.employee_id || null,
      starts_at: new Date(`${date}T${form.start}:00+03:00`).toISOString(),
      ends_at: new Date(`${date}T${form.end}:00+03:00`).toISOString(),
      reason: form.reason.trim().slice(0, 200),
    });
    setSaving(false);
    if (error) {
      toast(friendlyError(error), 'error');
      return;
    }
    toast('Saatler kapatıldı. Bu aralıkta randevu alınamaz.', 'success');
    onSaved();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Saat kapat"
      subtitle="İzin, toplantı veya özel durumlar için bu aralıkta yeni randevu alınmasını engelleyin."
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="block-form" loading={saving} icon={<Lock className="h-4 w-4" />}>
            Kapat
          </Button>
        </div>
      }
    >
      <form id="block-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Select label="Kimin için" value={form.employee_id} disabled={saving} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}>
            <option value="">Tüm işletme</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.full_name}
              </option>
            ))}
          </Select>
        </div>
        <div className="sm:col-span-2">
          <Input label="Tarih" type="date" value={form.date} min={dateKey()} disabled={saving} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </div>
        <Input label="Başlangıç" type="time" step={900} value={form.start} disabled={saving} onChange={(e) => setForm({ ...form, start: e.target.value })} />
        <Input label="Bitiş" type="time" step={900} value={form.end} error={err} disabled={saving} onChange={(e) => setForm({ ...form, end: e.target.value })} />
        <div className="sm:col-span-2">
          <Input label="Not (isteğe bağlı)" value={form.reason} maxLength={200} disabled={saving} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="ör. Eğitim, izin" />
        </div>
      </form>
    </Modal>
  );
}
