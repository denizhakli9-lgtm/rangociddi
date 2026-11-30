import { supabase } from '@/lib/supabase';
import { addDays, dateKey, isoWeekday, keyLabel } from '@/lib/format';
import type {
  ApptExtra,
  BusinessPayout,
  CustomerCard,
  CustomerDetail,
  ExpenseCategory,
  LedgerData,
  PaymentMethod,
  PayoutCandidate,
} from '@/lib/types';

export { newRequestKey } from '@/lib/requestKey';
export * from '@/lib/ledgerLabels';

// ---------------------------------------------------------------------------------------------
// Phone matching. Mirrors private.phone_key() in the migration exactly; keep the two in sync.

/** Digits used to match phone numbers: 0532 111 22 33, +90 532 111 2233 and 5321112233 all give 5321112233. */
export function phoneKey(raw: string | null | undefined): string | null {
  let d = (raw ?? '').replace(/\D/g, '');
  if (d.startsWith('0090')) d = d.slice(4);
  else if (d.length === 12 && d.startsWith('90')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d.length < 7 ? null : d;
}

// ---------------------------------------------------------------------------------------------
// Report periods (Istanbul calendar dates; a week runs Monday to Sunday).

export type PeriodKind = 'today' | 'week' | 'month';

export const PERIOD_OPTIONS: { value: PeriodKind; label: string }[] = [
  { value: 'today', label: 'Bugün' },
  { value: 'week', label: 'Bu hafta' },
  { value: 'month', label: 'Bu ay' },
];

export function weekStart(key: string): string {
  return addDays(key, 1 - isoWeekday(key));
}

export function periodRange(kind: PeriodKind, today: string = dateKey()): { from: string; to: string; label: string } {
  if (kind === 'today') {
    return { from: today, to: today, label: keyLabel(today, { day: 'numeric', month: 'long', weekday: 'long' }) };
  }
  if (kind === 'week') {
    const from = weekStart(today);
    const to = addDays(from, 6);
    return { from, to, label: `${keyLabel(from, { day: 'numeric', month: 'short' })} – ${keyLabel(to, { day: 'numeric', month: 'short' })}` };
  }
  const from = `${today.slice(0, 7)}-01`;
  const [y, m] = today.split('-').map(Number);
  const to = addDays(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1);
  return { from, to, label: keyLabel(from, { month: 'long', year: 'numeric' }) };
}

/** Istanbul wall time (date key + 'HH:mm') → ISO instant. Turkey has used UTC+3 all year since 2016. */
export function istanbulInstant(date: string, time: string): string {
  return new Date(`${date}T${time}:00+03:00`).toISOString();
}

// ---------------------------------------------------------------------------------------------
// RPC wrappers. Every write takes the request key of the form that issued it: retries and double
// taps return the first result instead of creating a second record.

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export interface CreateAppointmentInput {
  businessId: string;
  serviceId: string;
  employeeId: string;
  startsAt: string;
  requestKey: string;
  customerId?: string | null;
  customerName?: string;
  customerPhone?: string;
  note?: string;
  /** The owner chose "Farklı kişi, yeni kart" although a card with the same phone exists. */
  confirmNew?: boolean;
  /** Save a past appointment directly as completed. */
  completed?: boolean;
}

export function createBusinessAppointment(i: CreateAppointmentInput): Promise<string> {
  return call<string>('business_create_appointment', {
    p_business: i.businessId,
    p_service: i.serviceId,
    p_employee: i.employeeId,
    p_starts_at: i.startsAt,
    p_request_key: i.requestKey,
    p_customer: i.customerId ?? null,
    p_customer_name: i.customerId ? null : (i.customerName ?? null),
    p_customer_phone: i.customerId ? null : (i.customerPhone || null),
    p_note: i.note ?? '',
    p_confirm_new: !!i.confirmNew,
    p_completed: !!i.completed,
  });
}

export function rescheduleBusinessAppointment(appointmentId: string, employeeId: string, startsAt: string, requestKey: string): Promise<void> {
  return call<void>('business_reschedule_appointment', {
    p_appointment: appointmentId,
    p_employee: employeeId,
    p_starts_at: startsAt,
    p_request_key: requestKey,
  });
}

export interface FreeSlot {
  slot_start: string;
  employee_id: string;
}

export async function fetchFreeSlots(
  businessId: string,
  serviceId: string,
  employeeId: string | null,
  date: string,
  opts?: { step?: number; includePast?: boolean; exclude?: string | null },
): Promise<FreeSlot[]> {
  const rows = await call<FreeSlot[] | null>('business_free_slots', {
    p_business: businessId,
    p_service: serviceId,
    p_employee: employeeId,
    p_date: date,
    p_step: opts?.step ?? 15,
    p_include_past: !!opts?.includePast,
    p_exclude: opts?.exclude ?? null,
  });
  return rows ?? [];
}

export async function fetchCustomerList(businessId: string): Promise<CustomerCard[]> {
  return (await call<CustomerCard[] | null>('business_customer_list', { p_business: businessId })) ?? [];
}

export function fetchCustomerDetail(customerId: string): Promise<CustomerDetail> {
  return call<CustomerDetail>('business_customer_detail', { p_customer: customerId });
}

export interface SaveCustomerInput {
  businessId: string;
  requestKey: string;
  customerId?: string | null;
  /** undefined = unchanged. */
  fullName?: string;
  /** undefined = unchanged, '' = clear. */
  phone?: string;
  /** undefined = unchanged. */
  note?: string;
  confirmNew?: boolean;
}

export function saveCustomer(i: SaveCustomerInput): Promise<string> {
  return call<string>('business_save_customer', {
    p_business: i.businessId,
    p_request_key: i.requestKey,
    p_customer: i.customerId ?? null,
    p_full_name: i.fullName ?? null,
    p_phone: i.phone ?? null,
    p_note: i.note ?? null,
    p_confirm_new: !!i.confirmNew,
  });
}

export function eraseCustomer(customerId: string): Promise<void> {
  return call<void>('business_erase_customer', { p_customer: customerId });
}

export async function fetchAppointmentExtras(businessId: string, ids: string[]): Promise<Record<string, ApptExtra>> {
  if (!ids.length) return {};
  return (await call<Record<string, ApptExtra> | null>('business_appointment_extras', { p_business: businessId, p_ids: ids })) ?? {};
}

export function recordCollection(i: {
  appointmentId: string;
  amount: number;
  method: PaymentMethod;
  requestKey: string;
  date?: string;
  allowOver?: boolean;
  /** This payment settles the bill: the rest is waived (discount), nothing stays "Ödeme bekliyor". */
  closesDue?: boolean;
}): Promise<string> {
  return call<string>('business_record_collection', {
    p_appointment: i.appointmentId,
    p_amount: i.amount,
    p_method: i.method,
    p_request_key: i.requestKey,
    p_date: i.date ?? null,
    p_allow_over: !!i.allowOver,
    p_closes_due: !!i.closesDue,
  });
}

/** After a cancellation: the business keeps this payment (not owed back), so no refund is expected. */
export function retainCollection(collectionId: string, note = ''): Promise<void> {
  return call<void>('business_retain_collection', { p_collection: collectionId, p_note: note });
}

/**
 * Moves the appointments of a card the business entered itself onto another card of the same person
 * (e.g. their Rango card), after the owner confirmed it. The emptied card is closed. Never automatic.
 */
export function moveCustomerAppointments(fromId: string, toId: string, requestKey: string): Promise<void> {
  return call<void>('business_move_customer_appointments', { p_from: fromId, p_to: toId, p_request_key: requestKey });
}

export function recordRefund(i: {
  collectionId: string;
  amount: number;
  method: PaymentMethod;
  requestKey: string;
  date?: string;
  note?: string;
}): Promise<string> {
  return call<string>('business_record_refund', {
    p_collection: i.collectionId,
    p_amount: i.amount,
    p_method: i.method,
    p_request_key: i.requestKey,
    p_date: i.date ?? null,
    p_note: i.note ?? '',
  });
}

export function addExpense(i: {
  businessId: string;
  amount: number;
  date: string;
  category: ExpenseCategory;
  requestKey: string;
  description?: string;
}): Promise<string> {
  return call<string>('business_add_expense', {
    p_business: i.businessId,
    p_amount: i.amount,
    p_date: i.date,
    p_category: i.category,
    p_request_key: i.requestKey,
    p_description: i.description ?? '',
  });
}

export function voidLedgerEntry(entryId: string, reason = ''): Promise<void> {
  return call<void>('business_void_ledger_entry', { p_entry: entryId, p_reason: reason });
}

/**
 * `summaryOnly`: only the summary is needed (Bugün); the server may then leave `cash` and `pending` empty.
 * The flag is sent only when set; a server without the parameter yet (PGRST202) is asked again without it.
 */
export async function fetchLedger(businessId: string, from: string, to: string, opts?: { summaryOnly?: boolean }): Promise<LedgerData> {
  const args: Record<string, unknown> = { p_business: businessId, p_from: from, p_to: to };
  if (!opts?.summaryOnly) return call<LedgerData>('business_ledger', args);
  try {
    return await call<LedgerData>('business_ledger', { ...args, p_summary_only: true });
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code !== 'PGRST202') throw e;
    return call<LedgerData>('business_ledger', args);
  }
}

// Admin: Rango → business transfers.

export async function fetchPayoutCandidates(): Promise<PayoutCandidate[]> {
  return (await call<PayoutCandidate[] | null>('admin_payout_candidates', {})) ?? [];
}

export function recordBusinessPayout(i: {
  businessId: string;
  paymentIds: string[];
  transferredOn: string;
  requestKey: string;
  commissionIds?: string[];
  otherDeduction?: number;
  otherNote?: string;
  reference?: string;
  note?: string;
}): Promise<string> {
  return call<string>('admin_record_business_payout', {
    p_business: i.businessId,
    p_payment_ids: i.paymentIds,
    p_transferred_on: i.transferredOn,
    p_request_key: i.requestKey,
    p_commission_ids: i.commissionIds ?? [],
    p_other_deduction: i.otherDeduction ?? 0,
    p_other_note: i.otherNote ?? '',
    p_reference: i.reference ?? '',
    p_note: i.note ?? '',
  });
}

export function voidBusinessPayout(payoutId: string, reason: string): Promise<void> {
  return call<void>('admin_void_business_payout', { p_payout: payoutId, p_reason: reason });
}

export async function fetchBusinessPayouts(businessId?: string): Promise<BusinessPayout[]> {
  return (await call<BusinessPayout[] | null>('admin_business_payouts', { p_business: businessId ?? null })) ?? [];
}
