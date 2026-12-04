import { ChevronRight, MessageCircle } from 'lucide-react';
import { AppointmentStatusBadge, Badge } from '@/components/ui/Badge';
import { awaitsOwnerDecision, isTestPayment } from './ownerApi';
import { depositPayment } from '@/lib/demo';
import { appointmentPrice, atBusinessPrice, formatDate, formatTime, isOpenRange } from '@/lib/format';
import type { Appointment } from '@/lib/types';

export function OwnerApptRow({ appt, onOpen, showDate, unread = 0 }: { appt: Appointment; onOpen: (a: Appointment) => void; showDate?: boolean; unread?: number }) {
  // A started range booking can only be completed with its final price, so flag it in the list.
  const needsFinalPrice = appt.status === 'confirmed' && isOpenRange(appt) && new Date(appt.starts_at).getTime() <= Date.now();
  return (
    <button
      type="button"
      onClick={() => onOpen(appt)}
      className="card group flex w-full items-center gap-4 p-4 text-left transition hover:-translate-y-0.5 hover:border-white/30"
    >
      <div className="flex w-16 shrink-0 flex-col items-center rounded-xl border border-line bg-ink/50 py-2">
        <span className="text-base font-semibold text-white">{formatTime(appt.starts_at)}</span>
        {showDate ? (
          <span className="text-[10px] uppercase tracking-wider text-mist-2">{formatDate(appt.starts_at, { day: 'numeric', month: 'short' })}</span>
        ) : (
          <span className="text-[10px] text-mist-2">{appt.duration_minutes} dk</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-white">{appt.profiles?.full_name ?? 'Müşteri'}</p>
        <p className="truncate text-xs text-mist-2">
          {appt.service_name} · {appt.employee_name}
        </p>
        {/* Phones: the price column is hidden, so the price (a range until the final fee is entered) goes here; it may wrap. */}
        <p className="text-xs text-mist sm:hidden">{appointmentPrice(appt)}</p>
      </div>
      {/* Open range bookings show the range (and the remaining amount as a range) until the final price is entered. */}
      <div className="hidden whitespace-nowrap text-right sm:block">
        <p className="text-sm text-white">{appointmentPrice(appt)}</p>
        {/* A test deposit moved no money: the whole fee is collected at the business. */}
        <p className="text-[11px] text-mist-2">Kalan {atBusinessPrice(appt, isTestPayment(depositPayment(appt.payments)))}</p>
      </div>
      {unread > 0 && (
        <span className="inline-flex items-center gap-1 rounded-full bg-gold-500/15 px-2 py-0.5 text-[11px] font-semibold text-gold-300" aria-label={`${unread} okunmamış mesaj`}>
          <MessageCircle className="h-3 w-3" /> {unread}
        </span>
      )}
      {awaitsOwnerDecision(appt) ? (
        <Badge tone="info">Yanıtınızı bekliyor</Badge>
      ) : needsFinalPrice ? (
        <Badge tone="gold">Bedel girilecek</Badge>
      ) : (
        <AppointmentStatusBadge status={appt.status} />
      )}
      <ChevronRight className="h-4 w-4 shrink-0 text-mist-3 transition group-hover:translate-x-0.5 group-hover:text-gold-400" />
    </button>
  );
}
