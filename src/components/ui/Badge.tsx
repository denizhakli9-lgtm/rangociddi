import type { ReactNode } from 'react';
import { HelpCircle, Store } from 'lucide-react';
import type { AppointmentSource, AppointmentStatus, BusinessStatus, CollectionStatus, PaymentStatus, PayoutAccountStatus } from '@/lib/types';
import { COLLECTION_LABEL, SOURCE_LABEL } from '@/lib/ledgerLabels';
import { dict, tx } from '@/i18n/locale';

type Tone = 'gold' | 'success' | 'warning' | 'error' | 'info' | 'neutral';

const tones: Record<Tone, string> = {
  gold: 'border-gold-500/40 bg-gold-500/10 text-gold-300',
  success: 'border-success-500/30 bg-success-500/10 text-success-300',
  warning: 'border-warning-500/30 bg-warning-500/10 text-warning-300',
  error: 'border-error-500/30 bg-error-500/10 text-error-300',
  info: 'border-info-500/30 bg-info-500/10 text-info-300',
  neutral: 'border-line bg-coal-2 text-mist',
};

export function Badge({ tone = 'neutral', children, icon }: { tone?: Tone; children: ReactNode; icon?: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium ${tones[tone]}`}>
      {icon}
      {children}
    </span>
  );
}

const apptTone: Record<AppointmentStatus, Tone> = {
  pending_payment: 'warning',
  pending_approval: 'info',
  confirmed: 'success',
  completed: 'gold',
  cancelled: 'neutral',
  rejected: 'error',
  no_show: 'error',
};

/**
 * `owner`: wording for the business panel. There "Ödeme bekliyor" is reserved for money the customer
 * still owes the salon, so an unpaid online deposit hold reads "Kapora bekleniyor".
 */
export function AppointmentStatusBadge({ status, owner = false }: { status: AppointmentStatus; owner?: boolean }) {
  const label = owner && status === 'pending_payment' ? 'Kapora bekleniyor' : dict().appointmentStatus[status];
  return <Badge tone={apptTone[status]}>{label}</Badge>;
}

/**
 * Where an appointment came from, always as text (colour alone is not enough). Rango: gold with the
 * brand initial; İşletme: neutral with a shop icon; old rows of unknown origin: neutral with a question mark.
 */
export function SourceBadge({ source }: { source: AppointmentSource | null | undefined }) {
  const s: AppointmentSource = source ?? 'rango';
  if (s === 'rango') {
    return (
      <Badge tone="gold" icon={<span aria-hidden className="font-display text-[11px] font-semibold leading-none">R</span>}>
        {SOURCE_LABEL.rango}
      </Badge>
    );
  }
  if (s === 'business') return <Badge tone="neutral" icon={<Store className="h-3 w-3" aria-hidden />}>{SOURCE_LABEL.business}</Badge>;
  return <Badge tone="neutral" icon={<HelpCircle className="h-3 w-3" aria-hidden />}>{SOURCE_LABEL.unknown}</Badge>;
}

const collectionTone: Record<CollectionStatus, Tone> = {
  paid: 'success',
  partly_paid: 'warning',
  awaiting: 'warning',
  covered_online: 'success',
  refund_open: 'error',
  retained: 'neutral',
  refunded: 'neutral',
  partly_refunded: 'neutral',
  not_tracked: 'neutral',
  not_due: 'neutral',
};

/** Salon collection state of an appointment. Renders nothing for 'not_due'. */
export function CollectionBadge({ status }: { status: CollectionStatus | null | undefined }) {
  if (!status || status === 'not_due') return null;
  return <Badge tone={collectionTone[status]}>{COLLECTION_LABEL[status]}</Badge>;
}

const payTone: Record<PaymentStatus, Tone> = {
  pending: 'warning',
  paid: 'success',
  failed: 'error',
  cancelled: 'neutral',
  refund_pending: 'info',
  refunded: 'gold',
};

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return <Badge tone={payTone[status]}>{dict().paymentStatus[status]}</Badge>;
}

/** Marks a payment made in test mode: no money was charged to (or refunded to) a card. */
export function TestBadge({ label = 'Test' }: { label?: string }) {
  return (
    <span title={tx('Test ödemesi: karttan gerçek tahsilat yapılmadı.', 'Test payment: no money was charged to the card.')} className="inline-flex">
      <Badge tone="warning">{label}</Badge>
    </span>
  );
}

const bizTone: Record<BusinessStatus, Tone> = { pending: 'warning', approved: 'success', rejected: 'error', suspended: 'neutral' };

export function BusinessStatusBadge({ status }: { status: BusinessStatus }) {
  return <Badge tone={bizTone[status]}>{dict().businessStatus[status]}</Badge>;
}

const payoutTone: Record<PayoutAccountStatus, Tone> = { pending: 'warning', verified: 'success', rejected: 'error' };
const payoutLabel: Record<PayoutAccountStatus, string> = { pending: 'Onay bekliyor', verified: 'Onaylandı', rejected: 'Reddedildi' };

export function PayoutStatusBadge({ status }: { status: PayoutAccountStatus | null }) {
  if (!status) return <Badge tone="neutral">IBAN eklenmedi</Badge>;
  return <Badge tone={payoutTone[status]}>{payoutLabel[status]}</Badge>;
}
