import { supabase } from '@/lib/supabase';
import type { ApptExtra, Appointment } from '@/lib/types';
import { fetchAppointmentExtras } from './ledgerApi';

// Card details are not selected: no owner screen shows them (KVKK data minimisation).
const OWNER_APPT_COLUMNS = '*, payments(id, status, amount, provider_payment_id, payment_type)';

/**
 * Loads the business's appointments with the customer the business is allowed to see and the money
 * state of each row (salon collections, online deposit, Rango transfer). Both come from the server
 * (business_appointment_extras), which applies the same visibility rule as before: a Rango customer's
 * name and phone only for real bookings at this business in the last 24 months.
 * With `includeAllPending`, pending_approval requests are always included, whatever their date,
 * so the owner can never miss a request that falls outside the date range.
 */
export async function fetchOwnerAppointments(
  businessId: string,
  range?: { from?: string; to?: string },
  opts?: { includeAllPending?: boolean },
): Promise<Appointment[]> {
  let q = supabase.from('appointments').select(OWNER_APPT_COLUMNS).eq('business_id', businessId);
  if (range?.from) q = q.gte('starts_at', range.from);
  if (range?.to) q = q.lt('starts_at', range.to);
  const bounded = !!(range?.from || range?.to);
  const pendingQ =
    opts?.includeAllPending && bounded
      ? supabase.from('appointments').select(OWNER_APPT_COLUMNS).eq('business_id', businessId).eq('status', 'pending_approval').order('starts_at', { ascending: true })
      : null;
  const [{ data, error }, pending] = await Promise.all([
    q.order('starts_at', { ascending: true }),
    pendingQ ?? Promise.resolve({ data: [] as unknown[], error: null }),
  ]);
  if (error) throw error;
  if (pending.error) throw pending.error;

  let rows = (data ?? []) as Appointment[];
  const seen = new Set(rows.map((r) => r.id));
  const extraRows = ((pending.data ?? []) as Appointment[]).filter((p) => !seen.has(p.id));
  if (extraRows.length) rows = [...rows, ...extraRows].sort((a, b) => (a.starts_at < b.starts_at ? -1 : a.starts_at > b.starts_at ? 1 : 0));

  const extras = await fetchExtrasInChunks(businessId, rows.map((r) => r.id));

  // Only name, phone and e-mail are kept: owners have no use for other profile fields (KVKK data minimisation).
  return rows.map((a) => {
    const x = extras[a.id];
    return {
      ...a,
      source: a.source ?? 'rango',
      extra: x,
      profiles: x && (x.customer_name || x.customer_phone) ? { full_name: x.customer_name, phone: x.customer_phone, email: x.customer_email } : null,
    } as Appointment;
  });
}

/** One appointment of the business, loaded like fetchOwnerAppointments (null when it is not this business's). */
export async function fetchOwnerAppointment(businessId: string, appointmentId: string): Promise<Appointment | null> {
  const { data, error } = await supabase.from('appointments').select(OWNER_APPT_COLUMNS).eq('business_id', businessId).eq('id', appointmentId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const a = data as Appointment;
  const x = (await fetchAppointmentExtras(businessId, [a.id]))[a.id];
  return {
    ...a,
    source: a.source ?? 'rango',
    extra: x,
    profiles: x && (x.customer_name || x.customer_phone) ? { full_name: x.customer_name, phone: x.customer_phone, email: x.customer_email } : null,
  } as Appointment;
}

/** The extras RPC accepts at most 2000 ids per call. */
async function fetchExtrasInChunks(businessId: string, ids: string[]): Promise<Record<string, ApptExtra>> {
  const out: Record<string, ApptExtra> = {};
  for (let i = 0; i < ids.length; i += 2000) Object.assign(out, await fetchAppointmentExtras(businessId, ids.slice(i, i + 2000)));
  return out;
}

/** Name to show for an appointment in the owner panel. */
export function customerName(a: Appointment): string {
  return a.extra?.customer_name || a.profiles?.full_name || 'Müşteri';
}

export function istanbulDayStart(key: string): string {
  return new Date(`${key}T00:00:00+03:00`).toISOString();
}

/**
 * A payment is a test payment when it was created by the test checkout (provider id 'TEST-…')
 * or while the platform runs in test mode. No money was taken from a card for these.
 */
export function isTestPayment(p: { provider_payment_id?: string | null; status?: string } | null | undefined, paymentMode?: string | null): boolean {
  if (!p) return false;
  // A real PayTR capture stays real even if the platform is switched back to test mode later.
  if (typeof p.provider_payment_id === 'string' && p.provider_payment_id.startsWith('PAYTR-')) return false;
  if (paymentMode === 'test') return true;
  return typeof p.provider_payment_id === 'string' && p.provider_payment_id.startsWith('TEST-');
}

/**
 * A paid booking that was confirmed automatically and not yet answered by the business: the
 * business can still approve it (locks it in) or decline it (full deposit refund) until it starts.
 * approved_at is undefined before the migration that adds it; such rows are treated as answered.
 */
export function awaitsOwnerDecision(a: Pick<Appointment, 'status' | 'approved_at' | 'starts_at'>, now = Date.now()): boolean {
  return a.status === 'confirmed' && a.approved_at === null && new Date(a.starts_at).getTime() > now;
}

export type OwnerAction = 'approve' | 'reject' | 'complete' | 'no_show';

export async function runOwnerAction(appointmentId: string, action: OwnerAction, reason = ''): Promise<void> {
  // p_reason is only sent when there is one, so the call also works against the older two-argument function.
  const args: Record<string, string> = { p_appointment: appointmentId, p_action: action };
  if (reason) args.p_reason = reason;
  const { error } = await supabase.rpc('business_update_appointment', args);
  if (error) throw error;
}

export async function ownerCancel(appointmentId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_appointment', { p_appointment: appointmentId, p_reason: reason });
  if (error) throw error;
}
