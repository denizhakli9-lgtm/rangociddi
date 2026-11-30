import type { ReactNode } from 'react';
import { Ban, CalendarCheck, Check, ChevronRight, CreditCard, Hourglass, Lock, UserX, type LucideIcon } from 'lucide-react';
import { SourceBadge } from '@/components/ui/Badge';
import { formatTime, isoWeekday, keyLabel } from '@/lib/format';
import { SOURCE_LABEL } from '@/lib/ledgerLabels';
import type { Appointment, AppointmentSource, WorkingHours } from '@/lib/types';
import { awaitsOwnerDecision, customerName } from './ownerApi';

// Pieces shared by the two Takvim views (Gün in OwnerCalendar.tsx, Hafta below). The source of an
// appointment is a coloured left stripe plus a word; its status is a word or an icon with a label, so
// neither depends on colour alone.

function sourceOf(a: Appointment): AppointmentSource {
  return a.source ?? a.extra?.source ?? 'rango';
}

const STRIPE: Record<AppointmentSource, string> = {
  rango: 'bg-gold-500',
  business: 'bg-info-500',
  unknown: 'bg-mist-3',
};

const TAG_TONE: Record<AppointmentSource, string> = {
  rango: 'text-gold-300',
  business: 'text-info-300',
  unknown: 'text-mist-2',
};

/** The source stripe along the left edge of an appointment tile (the tile must be `relative overflow-hidden`). */
export function SourceStripe({ appt }: { appt: Appointment }) {
  return <span aria-hidden className={`pointer-events-none absolute inset-y-0 left-0 w-1 ${STRIPE[sourceOf(appt)]}`} />;
}

/** Visible word for an old row of unknown origin in a small tile; the full label is in the legend, tooltip and screen reader text. */
const UNKNOWN_SHORT = 'Belirsiz';

/** Short source word for small calendar tiles: "Rango", "İşletme" or "Belirsiz" (read out as "Kaynak belirtilmemiş"). */
export function SourceTag({ appt }: { appt: Appointment }) {
  const s = sourceOf(appt);
  if (s === 'unknown') {
    return (
      <span className={`font-semibold ${TAG_TONE.unknown}`} title={SOURCE_LABEL.unknown}>
        <span aria-hidden>{UNKNOWN_SHORT}</span>
        <span className="sr-only">{SOURCE_LABEL.unknown}</span>
      </span>
    );
  }
  return <span className={`font-semibold ${TAG_TONE[s]}`}>{SOURCE_LABEL[s]}</span>;
}

interface StatusMeta {
  label: string;
  icon: LucideIcon;
  tone: string;
  /** An ordinary confirmed appointment: nothing to point out in a small tile. */
  plain?: boolean;
}

function statusMeta(a: Appointment): StatusMeta {
  switch (a.status) {
    case 'completed':
      return { label: 'Tamamlandı', icon: Check, tone: 'text-success-300' };
    case 'no_show':
      return { label: 'Gelmedi', icon: UserX, tone: 'text-error-300' };
    case 'pending_approval':
      return { label: 'Onay bekliyor', icon: Hourglass, tone: 'text-warning-300' };
    case 'pending_payment':
      // An online deposit hold. In the owner panel "Ödeme bekliyor" only means money owed to the salon.
      return { label: 'Kapora bekleniyor', icon: CreditCard, tone: 'text-mist-2' };
    case 'confirmed':
      return awaitsOwnerDecision(a)
        ? { label: 'Yanıtınızı bekliyor', icon: Hourglass, tone: 'text-warning-300' }
        : { label: 'Onaylandı', icon: CalendarCheck, tone: 'text-mist-2', plain: true };
    case 'cancelled':
      return { label: 'İptal edildi', icon: Ban, tone: 'text-mist-2' };
    case 'rejected':
      return { label: 'Reddedildi', icon: Ban, tone: 'text-mist-2' };
  }
}

/**
 * Status as icon + word. `iconOnly` keeps the word for screen readers and as a tooltip; `hideConfirmed`
 * renders nothing for an ordinary confirmed appointment (the default state needs no label in a tile).
 */
export function ApptStatus({ appt, iconOnly = false, hideConfirmed = false, className = '' }: { appt: Appointment; iconOnly?: boolean; hideConfirmed?: boolean; className?: string }) {
  const m = statusMeta(appt);
  if (hideConfirmed && m.plain) return null;
  const Icon = m.icon;
  return (
    <span className={`inline-flex items-center gap-1 ${m.tone} ${className}`} title={iconOnly ? m.label : undefined}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden />
      {iconOnly ? <span className="sr-only">{m.label}</span> : m.label}
    </span>
  );
}

function LegendItem({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {swatch}
      {children}
    </span>
  );
}

/** Explains the stripes (and, in the day view, the dashed outline and closed hours). */
export function CalendarLegend({ showUnknown = false, showBlocks = false }: { showUnknown?: boolean; showBlocks?: boolean }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-mist-2">
      <span className="text-mist-3">Sol şerit:</span>
      <LegendItem swatch={<span aria-hidden className="h-3.5 w-1 rounded-full bg-gold-500" />}>{SOURCE_LABEL.rango}</LegendItem>
      <LegendItem swatch={<span aria-hidden className="h-3.5 w-1 rounded-full bg-info-500" />}>{SOURCE_LABEL.business}</LegendItem>
      {showUnknown && <LegendItem swatch={<span aria-hidden className="h-3.5 w-1 rounded-full bg-mist-3" />}>{SOURCE_LABEL.unknown}</LegendItem>}
      <LegendItem swatch={<span aria-hidden className="h-3.5 w-5 rounded border border-dashed border-mist-2" />}>Onay bekliyor</LegendItem>
      {showBlocks && <LegendItem swatch={<Lock className="h-3.5 w-3.5 text-mist-3" aria-hidden />}>Kapalı saat</LegendItem>}
    </div>
  );
}

function WeekItem({ appt, onOpen }: { appt: Appointment; onOpen: (a: Appointment) => void }) {
  const pending = appt.status === 'pending_approval';
  return (
    <button
      type="button"
      onClick={() => onOpen(appt)}
      className={`relative block w-full min-w-0 overflow-hidden rounded-xl border bg-coal-2 py-2.5 pl-4 pr-3 text-left transition hover:border-white/30 lg:rounded-lg lg:py-2 lg:pl-3 lg:pr-2 ${pending ? 'border-dashed border-mist-2' : 'border-line'}`}
    >
      <SourceStripe appt={appt} />
      <span className="flex min-w-0 items-baseline gap-2 lg:flex-col lg:gap-0">
        <span className="shrink-0 text-sm font-semibold tabular-nums text-white lg:text-xs">{formatTime(appt.starts_at)}</span>
        <span className="min-w-0 truncate text-sm text-white lg:w-full lg:text-xs">{customerName(appt)}</span>
      </span>
      <span className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mist-2 lg:mt-1 lg:gap-x-1.5 lg:text-[11px]">
        <span className="inline-flex max-w-full overflow-hidden">
          <SourceBadge source={appt.source ?? appt.extra?.source} />
        </span>
        <span className="min-w-0 max-w-full truncate">{appt.employee_name}</span>
        <ApptStatus appt={appt} />
      </span>
    </button>
  );
}

/**
 * "Hafta": the seven days Monday..Sunday as an agenda. Phones get stacked day sections, large screens
 * seven day cards side by side. A day's header switches to the day view for that day.
 */
export function CalendarWeek({
  days,
  byDay,
  hours,
  today,
  onOpen,
  onPickDay,
}: {
  days: string[];
  byDay: Map<string, Appointment[]>;
  hours: WorkingHours[];
  today: string;
  onOpen: (a: Appointment) => void;
  onPickDay: (day: string) => void;
}) {
  return (
    <div className="grid gap-3 lg:grid-cols-7 lg:gap-2">
      {days.map((k) => {
        const list = byDay.get(k) ?? [];
        const h = hours.find((x) => x.weekday === isoWeekday(k));
        const closed = !h || h.is_closed;
        const isToday = k === today;
        const weekday = keyLabel(k, { weekday: 'long' });
        const date = keyLabel(k, { day: 'numeric', month: 'short' });
        return (
          <section key={k} aria-label={`${weekday} ${date}`} className={`card min-w-0 overflow-hidden ${isToday ? 'border-mist-3' : ''}`}>
            <button
              type="button"
              onClick={() => onPickDay(k)}
              className="flex min-h-12 w-full items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5 text-left transition hover:bg-white/[0.03] lg:min-h-0 lg:flex-col lg:items-stretch lg:gap-1 lg:px-3"
            >
              <span className="min-w-0 truncate text-sm font-semibold text-white lg:hidden">
                {weekday} {date}
              </span>
              <span className="hidden min-w-0 lg:block">
                <span className="block text-[11px] font-medium uppercase tracking-wider text-mist-2">{keyLabel(k, { weekday: 'short' })}</span>
                <span className="block text-base font-semibold leading-tight text-white">{date}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-mist-2 lg:flex-wrap lg:gap-x-1.5 lg:gap-y-0.5 lg:text-[11px]">
                {isToday && <span className="font-semibold text-white">Bugün</span>}
                {closed && <span>Kapalı</span>}
                {list.length > 0 && <span className="tabular-nums">{list.length} randevu</span>}
                <ChevronRight className="h-4 w-4 text-mist-3 lg:hidden" aria-hidden />
                <span className="sr-only">Gün görünümünü aç</span>
              </span>
            </button>
            {list.length ? (
              <ul className="space-y-2 p-3 lg:space-y-1.5 lg:p-2">
                {list.map((a) => (
                  <li key={a.id}>
                    <WeekItem appt={a} onOpen={onOpen} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-xs text-mist-3 lg:px-3">Randevu yok</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
