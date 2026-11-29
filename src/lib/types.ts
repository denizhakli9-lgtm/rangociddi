export type Role = 'customer' | 'business' | 'admin';
export type Gender = 'female' | 'male' | 'other' | 'unspecified';
export type GenderFocus = 'unisex' | 'female' | 'male';
export type BusinessStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type AppointmentStatus =
  | 'pending_payment'
  | 'pending_approval'
  | 'confirmed'
  | 'completed'
  | 'cancelled'
  | 'rejected'
  | 'no_show';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'refund_pending' | 'refunded';
export type RefundStatus = 'pending' | 'approved' | 'rejected';
export type CommissionStatus = 'pending' | 'invoiced' | 'paid';
export type PayoutAccountStatus = 'pending' | 'verified' | 'rejected';

export interface Profile {
  id: string;
  role: Role;
  full_name: string;
  email: string | null;
  phone: string | null;
  gender: Gender;
  city: string;
  district: string | null;
  latitude: number | null;
  longitude: number | null;
  avatar_url: string | null;
  locale: 'tr' | 'en';
  is_suspended: boolean;
  onboarding_done: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string;
  image_url: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface Business {
  id: string;
  owner_id: string | null;
  /** The primary category. */
  category_id: string;
  /** Up to 4 more categories besides the primary one, in the owner's order. */
  extra_category_ids?: string[] | null;
  name: string;
  slug: string;
  description: string;
  phone: string | null;
  email: string | null;
  address: string;
  district: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  logo_url: string | null;
  cover_url: string | null;
  gallery: string[];
  gender_focus: GenderFocus;
  deposit_type: 'percentage' | 'fixed';
  deposit_value: number;
  cancellation_hours: number;
  auto_confirm: boolean;
  status: BusinessStatus;
  is_verified: boolean;
  is_featured: boolean;
  rating_avg: number;
  review_count: number;
  booking_count: number;
  min_price: number;
  created_at: string;
  categories?: Pick<Category, 'name' | 'slug' | 'icon'> | null;
}

export interface Service {
  id: string;
  business_id: string;
  name: string;
  description: string;
  price: number;
  duration_minutes: number;
  is_active: boolean;
  sort_order: number;
}

export interface Employee {
  id: string;
  business_id: string;
  full_name: string;
  title: string;
  bio: string;
  avatar_url: string | null;
  is_active: boolean;
  sort_order: number;
  employee_services?: { service_id: string }[];
}

export interface WorkingHours {
  id: string;
  business_id: string;
  weekday: number;
  is_closed: boolean;
  open_time: string;
  close_time: string;
  break_start: string | null;
  break_end: string | null;
}

export interface BlockedSlot {
  id: string;
  business_id: string;
  employee_id: string | null;
  starts_at: string;
  ends_at: string;
  reason: string;
}

/**
 * Where an appointment came from. Set by the server: 'rango' for the Rango booking flow, 'business' for
 * appointments the business entered itself (phone, WhatsApp, walk-in). 'unknown' marks old rows whose
 * origin could not be proven when the field was introduced ("Kaynak belirtilmemiş").
 */
export type AppointmentSource = 'rango' | 'business' | 'unknown';

export interface Appointment {
  id: string;
  booking_code: string;
  /** Null only for business-entered appointments (source 'business'): those customers have no Rango account link. */
  customer_id: string | null;
  /** Undefined only before the business-panel migration runs (treated as 'rango'). */
  source?: AppointmentSource;
  /** The business's customer card this appointment belongs to (owner panel only). */
  business_customer_id?: string | null;
  /** Owner panel only: customer display data and money state from business_appointment_extras. */
  extra?: ApptExtra;
  business_id: string;
  service_id: string | null;
  employee_id: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  service_name: string;
  employee_name: string;
  duration_minutes: number;
  total_price: number;
  deposit_amount: number;
  remaining_amount: number;
  customer_note: string;
  cancelled_by: 'customer' | 'business' | 'admin' | 'system' | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  reschedule_count: number;
  /**
   * Cancellation window snapshotted at booking time by the security-hardening migration.
   * Undefined before that migration runs (and null on rows it could not backfill), so callers
   * fall back to businesses.cancellation_hours.
   */
  cancellation_hours?: number | null;
  /**
   * Set when the business explicitly approved the booking. A confirmed booking with null here was
   * confirmed automatically after payment and can still be declined by the business until it starts.
   * Undefined before the 20261124150000 migration runs.
   */
  approved_at?: string | null;
  created_at: string;
  businesses?: Pick<Business, 'id' | 'name' | 'slug' | 'cover_url' | 'address' | 'district' | 'city' | 'latitude' | 'longitude' | 'cancellation_hours'> & Partial<Pick<Business, 'owner_id' | 'phone' | 'auto_confirm'>> | null;
  profiles?: Pick<Profile, 'full_name' | 'phone' | 'email' | 'gender'> | null;
  payments?: Pick<Payment, 'id' | 'status' | 'amount' | 'card_last4' | 'provider_payment_id'>[];
  reviews?: { id: string }[];
}

export interface AppointmentMessage {
  id: string;
  appointment_id: string;
  sender_role: 'customer' | 'business';
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface Payment {
  id: string;
  appointment_id: string;
  customer_id: string;
  business_id: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  provider: string;
  provider_payment_id: string | null;
  /** 'overpayment': a second PayTR payment for an already paid booking; it is always refunded. */
  payment_type?: 'deposit' | 'overpayment';
  card_brand: string | null;
  card_last4: string | null;
  paid_at: string | null;
  refunded_amount: number;
  refunded_at: string | null;
  created_at: string;
}

export interface Review {
  id: string;
  appointment_id: string;
  business_id: string;
  /** Not selected by the public review list (src/lib/api.ts fetchBusinessReviews). */
  customer_id?: string;
  employee_id?: string | null;
  rating: number;
  comment: string;
  reviewer_name: string;
  service_name: string;
  owner_reply: string | null;
  is_hidden: boolean;
  created_at: string;
}

export interface AppNotification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface CommissionRecord {
  id: string;
  appointment_id: string;
  business_id: string;
  total_amount: number;
  commission_rate: number;
  commission_amount: number;
  status: CommissionStatus;
  created_at: string;
}

export interface PayoutAccount {
  business_id: string;
  iban: string;
  account_holder: string;
  bank_name: string;
  status: PayoutAccountStatus;
  rejection_reason: string | null;
  verified_at: string | null;
  updated_at: string;
}

export interface RefundRequest {
  id: string;
  appointment_id: string;
  payment_id: string;
  customer_id: string;
  business_id: string;
  amount: number;
  reason: string;
  status: RefundStatus;
  admin_note: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface PlatformSettings {
  id: number;
  commission_rate: number;
  payment_mode: 'test' | 'live';
  payment_provider: string;
  /** PayTR orders go out with test_mode=1 (PayTR test cards, no real charge) while true. */
  paytr_test_mode?: boolean;
  pending_payment_minutes: number;
  slot_interval_minutes: number;
  min_lead_minutes: number;
  max_booking_days: number;
  max_reschedules: number;
}

export interface Slot {
  slot_start: string;
  slot_employee_id: string;
}

/** Content a signed-in user can report (App Review guideline 1.2). Mirrors content_reports.target_type. */
export type ReportTargetType = 'review' | 'review_reply' | 'message' | 'business';
export type ReportReason = 'spam' | 'harassment' | 'inappropriate' | 'fake' | 'other';
export type ReportStatus = 'open' | 'actioned' | 'dismissed';

/** A row of content_reports; only admins can read them. */
export interface ContentReport {
  id: string;
  reporter_id: string;
  target_type: ReportTargetType;
  target_id: string;
  business_id: string | null;
  reported_user_id: string | null;
  reason: ReportReason;
  note: string;
  content_snapshot: string;
  status: ReportStatus;
  admin_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

// ---------------------------------------------------------------------------------------------
// Business panel: customer cards, salon collections, expenses and Rango transfers.
// Shapes mirror the jsonb returned by the business_* RPCs (supabase/migrations/20261129120*.sql).
// Money values arrive as JSON numbers; dates as 'YYYY-MM-DD' (Istanbul calendar), instants as ISO strings.

export type PaymentMethod = 'cash' | 'card' | 'bank_transfer' | 'other';
export type ExpenseCategory = 'rent' | 'salary' | 'supplies' | 'other';

/** State of the online deposit (kapora) of a Rango booking, from the business's point of view. */
export type DepositState =
  | 'none'
  | 'test'
  | 'pending'
  | 'refund_pending'
  | 'refunded'
  | 'transferred'
  | 'eligible'
  | 'after_appointment'
  | 'needs_review'
  /** Paid before collection tracking started: Rango reconciles it with the business first (never auto "pending"). */
  | 'legacy';

/** Whether the business has collected the amount due at the salon. Derived on the server. */
export type CollectionStatus =
  | 'paid'
  | 'partly_paid'
  | 'awaiting'
  | 'covered_online'
  | 'refund_open'
  /** Cancelled, but the business kept what was paid (owner marked it as retained). */
  | 'retained'
  | 'refunded'
  | 'partly_refunded'
  | 'not_tracked'
  | 'not_due';

export interface CollectionEntry {
  id: string;
  amount: number;
  method: PaymentMethod;
  entry_date: string;
  /** Σ active refunds recorded against this collection. */
  refunded: number;
  voidable: boolean;
  /** The payment closed the bill: the rest was waived (discount). */
  closes_due: boolean;
  /** Kept by the business after a cancellation (not owed back). */
  retained: boolean;
}

export interface ApptExtra {
  customer_name: string;
  customer_phone: string | null;
  customer_email: string | null;
  is_rango_customer: boolean;
  business_customer_id: string | null;
  source: AppointmentSource;
  /** Σ real (PayTR) deposit paid online and still held or transferred. */
  deposit_amount_real: number;
  deposit_state: DepositState;
  deposit_transferred_on: string | null;
  collected_gross: number;
  refunded: number;
  collected_net: number;
  /** total_price minus the real online deposit. */
  price_due: number;
  /** What is still to be collected at the salon (0 for cancelled/rejected/pending rows). */
  due_at_business: number;
  collection_status: CollectionStatus;
  last_collection_method: PaymentMethod | null;
  last_collected_on: string | null;
  collections: CollectionEntry[];
}

export interface CustomerCard {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  /** Normalised digits (see phoneKey in src/pages/owner/ledgerApi.ts); null when there is no usable phone. */
  phone_key: string | null;
  is_rango: boolean;
  profile_visible: boolean;
  note: string;
  visits: number;
  rango_visits: number;
  business_visits: number;
  no_shows: number;
  last_visit: string | null;
  next_visit: string | null;
  collected: number;
  created_at: string;
  erased: boolean;
  /** Name/phone the business itself entered (for a Rango card: shown only while the profile is hidden). */
  own_name: string | null;
  own_phone: string | null;
}

export interface CustomerMatch {
  id: string;
  name: string;
  phone: string | null;
  is_rango: boolean;
}

/** One appointment in a customer card's history: core fields plus its money state. */
export type CustomerHistoryItem = Pick<
  Appointment,
  'id' | 'booking_code' | 'starts_at' | 'ends_at' | 'status' | 'service_name' | 'employee_name' | 'total_price' | 'duration_minutes'
> & { source: AppointmentSource } & ApptExtra;

export interface CustomerDetail {
  customer: CustomerCard;
  matches: CustomerMatch[];
  appointments: CustomerHistoryItem[];
}

export type LedgerCashKind = 'collection' | 'refund' | 'expense' | 'transfer' | 'deduction';
export type LedgerPendingKind = 'awaiting' | 'refund_open' | 'pending_transfer' | 'after_appointment' | 'deposit_refund_pending' | 'needs_review' | 'legacy_deposit';
export type LedgerStatus =
  | 'collected'
  | 'refunded'
  | 'paid_expense'
  | 'transferred'
  | 'deducted'
  | 'voided'
  | 'awaiting_payment'
  | 'refund_open'
  | 'pending_transfer'
  | 'after_appointment'
  | 'refund_pending'
  | 'partly_paid'
  | 'needs_review'
  | 'legacy_deposit';

export interface LedgerCashRow {
  id: string;
  kind: LedgerCashKind;
  date: string;
  description: string;
  /** null for expenses (general costs are never assigned to a channel). */
  source: AppointmentSource | null;
  /** Signed: income positive, refunds/expenses/deductions negative. */
  amount: number;
  status: LedgerStatus;
  appointment_id: string | null;
  method: PaymentMethod | null;
  category: ExpenseCategory | null;
  voidable: boolean;
  voided: boolean;
  voided_at: string | null;
}

export interface LedgerPendingRow {
  id: string;
  kind: LedgerPendingKind;
  date: string;
  description: string;
  source: AppointmentSource | null;
  amount: number;
  status: LedgerStatus;
  appointment_id: string | null;
}

export interface LedgerSummary {
  business_collected: number;
  rango_in_salon: number;
  rango_transfers_gross: number;
  rango_deductions: number;
  rango_collected: number;
  unknown_collected: number;
  expenses: number;
  net: number;
  awaiting_count: number;
  awaiting_amount: number;
  awaiting_older_count: number;
  awaiting_older_amount: number;
  refund_open_count: number;
  refund_open_amount: number;
  pending_transfer_count: number;
  pending_transfer_amount: number;
  after_appointment_count: number;
  after_appointment_amount: number;
  test_deposits_ignored: number;
  /** Real deposits paid before tracking started: Rango reconciles them; not in pending_transfer. */
  legacy_deposit_count: number;
  legacy_deposit_amount: number;
  /** Deposits kept on a rejected / business- or system-cancelled booking: Rango reviews them. */
  needs_review_count: number;
  needs_review_amount: number;
}

export interface LedgerData {
  from: string;
  to: string;
  tracking_since: string;
  summary: LedgerSummary;
  cash: LedgerCashRow[];
  pending: LedgerPendingRow[];
}

/** Admin transfer screen: one business with deposits Rango can transfer. */
export interface PayoutCandidateItem {
  payment_id: string;
  appointment_id: string;
  booking_code: string;
  service_name: string;
  starts_at: string;
  appointment_status: AppointmentStatus;
  amount: number;
  paid_at: string | null;
}

export interface PayoutCandidate {
  business_id: string;
  business_name: string;
  iban_status: PayoutAccountStatus | null;
  iban_masked: string | null;
  holder: string | null;
  items: PayoutCandidateItem[];
  /** Kept on a rejected / business- or system-cancelled booking: transferable only when ticked explicitly. */
  needs_review: PayoutCandidateItem[];
  /** Paid before tracking started: may already have been settled outside Rango; tick only after reconciling. */
  legacy: PayoutCandidateItem[];
  commissions: { id: string; appointment_id: string; commission_amount: number; status: CommissionStatus; created_at: string; booking_code?: string; service_name?: string }[];
  total_eligible: number;
}

export interface BusinessPayout {
  id: string;
  business_id: string;
  business_name: string;
  gross_amount: number;
  deduction_amount: number;
  amount: number;
  transferred_on: string;
  reference: string;
  note: string;
  item_count: number;
  deduction_count: number;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
}
