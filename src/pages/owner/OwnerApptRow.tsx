import { ChevronRight, MessageCircle } from 'lucide-react';
import { AppointmentStatusBadge, Badge, CollectionBadge, SourceBadge } from '@/components/ui/Badge';
import { awaitsOwnerDecision, customerName } from './ownerApi';
import { formatDate, formatTime, formatTRY } from '@/lib/format';
import type { Appointment, AppointmentStatus, CollectionStatus } from '@/lib/types';

/** No amount is owed at the salon for these (a no-show fee is optional, never "Kalan"). */
const NO_DUE: AppointmentStatus[] = ['cancelled', 'rejected', 'no_show'];
/** Partly settled: the badge alone does not say how much is left, so "Kalan" also shows on a phone. */
const SHOW_DUE_ON_PHONE: CollectionStatus[] = ['partly_paid', 'partly_refunded'];

/**
 * One appointment in the owner panel (Bugün, Randevular, Takvim day list, customer history).
 * Three short lines so it fits a 390px phone: who + status / time · service · employee / source,
 * salon collection state and unread chat messages.
 */
export function OwnerApptRow({ appt, onOpen, showDate, unread = 0 }: { appt: Appointment; onOpen: (a: Appointment) => void; showDate?: boolean; unread?: number }) {
  const name = customerName(appt);
  const rawDue = appt.extra ? Number(appt.extra.due_at_business) : Number(appt.remaining_amount);
  const due = NO_DUE.includes(appt.status) ? 0 : rawDue;
  const dueOnPhone = due > 0 && !!appt.extra && SHOW_DUE_ON_PHONE.includes(appt.extra.collection_status);
  const when = showDate
    ? `${formatDate(appt.starts_at, { day: 'numeric', month: 'short', weekday: 'short' })} · ${formatTime(appt.starts_at)}`
    : `${formatTime(appt.starts_at)}–${formatTime(appt.ends_at)}`;
  return (
    <button
      type="button"
      onClick={() => onOpen(appt)}
      className="card group flex w-full min-w-0 items-center gap-3 p-4 text-left transition hover:-translate-y-0.5 hover:border-white/30"
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <p className="min-w-0 truncate font-medium text-white">{name}</p>
          <span className="shrink-0">
            {awaitsOwnerDecision(appt) ? <Badge tone="info">Yanıtınızı bekliyor</Badge> : <AppointmentStatusBadge status={appt.status} owner />}
          </span>
        </div>
        <p className="flex min-w-0 gap-1.5 text-xs text-mist-2">
          <span className="shrink-0 font-medium tabular-nums text-mist">{when}</span>
          <span aria-hidden>·</span>
          <span className="min-w-0 truncate">
            {appt.service_name} · {appt.employee_name}
          </span>
        </p>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <SourceBadge source={appt.source ?? appt.extra?.source} />
            <CollectionBadge status={appt.extra?.collection_status} />
            {unread > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-gold-500/15 px-2 py-0.5 text-[11px] font-semibold text-gold-300" aria-label={`${unread} okunmamış mesaj`}>
                <MessageCircle className="h-3 w-3" aria-hidden /> {unread}
              </span>
            )}
          </div>
          <p className={`shrink-0 text-right text-xs tabular-nums text-mist-2 ${dueOnPhone ? '' : 'hidden sm:block'}`}>
            <span className="hidden text-white sm:inline">{formatTRY(appt.total_price)}</span>
            {due > 0 && (
              <span>
                <span className="hidden sm:inline"> · </span>
                <span className={dueOnPhone ? 'font-medium text-warning-300' : undefined}>Kalan {formatTRY(due)}</span>
              </span>
            )}
          </p>
        </div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-mist-3 transition group-hover:translate-x-0.5 group-hover:text-gold-400" aria-hidden />
    </button>
  );
}
