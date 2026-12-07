import { supabase } from '@/lib/supabase';
import { toKurus } from '@/lib/format';
import type { Appointment, Campaign, CampaignState, DiscountType, PaymentQuote, ServicePrice } from '@/lib/types';

/**
 * Campaign prices. The server is the only source of truth (private.best_campaign): the profile,
 * the booking wizard and the payment summary all show these numbers; the client never applies
 * a discount on its own except for the campaign-form preview (campaignDiscount below).
 */

/** Server prices for every active service of a business, keyed by service id. Empty map if the RPC is missing. */
export async function fetchServicePrices(businessId: string): Promise<Map<string, ServicePrice>> {
  const { data, error } = await supabase.rpc('business_service_prices', { p_business: businessId });
  if (error) {
    console.error(error);
    return new Map();
  }
  return new Map(((data ?? []) as ServicePrice[]).map((r) => [r.service_id, {
    ...r,
    list_price: Number(r.list_price),
    discount_amount: Number(r.discount_amount),
    final_price: Number(r.final_price),
    discount_value: r.discount_value == null ? null : Number(r.discount_value),
  }]));
}

/** Same formula as private.campaign_discount: percentage half-up to kuruş, capped at the price (never below 0). */
export function campaignDiscount(type: DiscountType, value: number, listPrice: number): number {
  const cents = toKurus(listPrice);
  const raw = type === 'percentage'
    ? Math.round((cents * Math.round(Number(value) * 100)) / 10000)
    : toKurus(value);
  return Math.max(0, Math.min(cents, raw)) / 100;
}

/** "%20" / "150 ₺" style label of a discount. */
export function discountLabel(type: DiscountType | null | undefined, value: number | null | undefined): string {
  if (!type || value == null) return '';
  if (type === 'percentage') return `%${Number(value).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`;
  return `${Number(value).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ₺`;
}

export function campaignState(c: Pick<Campaign, 'status' | 'starts_at' | 'ends_at'>, now = new Date()): CampaignState {
  if (c.status === 'stopped') return 'stopped';
  if (new Date(c.ends_at) <= now) return 'ended';
  if (new Date(c.starts_at) > now) return 'scheduled';
  return 'active';
}

export interface PriceBreakdown {
  /** Service price before any discount. */
  listPrice: number;
  discount: number;
  campaignName: string | null;
  /** Rango service fee (0 today, still shown as its own line). */
  serviceFee: number;
  /** What the customer pays in total: deposit online + the rest at the business. */
  total: number;
  deposit: number;
  remaining: number;
}

/** Summary lines of a booking from its server snapshot (works for bookings made before campaigns existed). */
export function priceBreakdown(appt: Pick<Appointment, 'total_price' | 'deposit_amount' | 'remaining_amount'> & Partial<Pick<Appointment, 'list_price' | 'discount_amount' | 'campaign_name' | 'service_fee'>>): PriceBreakdown {
  const discount = Number(appt.discount_amount ?? 0);
  const total = Number(appt.total_price);
  const serviceFee = Number(appt.service_fee ?? 0);
  return {
    listPrice: appt.list_price != null ? Number(appt.list_price) : total + discount - serviceFee,
    discount,
    campaignName: appt.campaign_name ?? null,
    serviceFee,
    total,
    deposit: Number(appt.deposit_amount),
    remaining: Number(appt.remaining_amount),
  };
}

/** Re-checks the campaign of a pending booking on the server before the customer pays. */
export async function preparePayment(appointmentId: string): Promise<PaymentQuote | null> {
  const { data, error } = await supabase.rpc('prepare_payment', { p_appointment: appointmentId });
  if (error) {
    // Older backend without the RPC: the payment page keeps working with the booking snapshot.
    if (/prepare_payment|PGRST202|404/.test(error.message ?? '') || error.code === 'PGRST202') return null;
    throw error;
  }
  return data as PaymentQuote;
}

/** True when an error (RPC or Edge Function) says the price changed and must be approved again. */
export function isPriceChanged(err: unknown): boolean {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err ?? '');
  return /VEYRA_INVALID_STATE_PRICE_CHANGED/.test(message);
}
