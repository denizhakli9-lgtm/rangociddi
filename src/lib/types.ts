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
  /** One of the sector ids in src/lib/sectors.ts. Absent in rows read before the column existed. */
  sector?: string;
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
  /**
   * Registered contact of the business. NOT loaded by BUSINESS_LIST_COLUMNS / PUBLIC_BUSINESS_COLUMNS:
   * panels read it with fetchBusinessContact() and customers never receive it.
   */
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
  categories?: Pick<Category, 'name' | 'slug' | 'icon' | 'sector'> | null;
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
  /** Business-defined service category (20261207100000). Undefined before that migration; null = uncategorised. */
  category_id?: string | null;
  /**
   * The services this package covers (20261213100000): 2–6 non-package services of the same business.
   * Empty or undefined (older data, prerendered seed) = a normal service.
   */
  package_items?: string[] | null;
}

/** A business's own service heading (not the platform business category). */
export interface ServiceCategory {
  id: string;
  business_id: string;
  name: string;
  sort_order: number;
  created_at: string;
}

/** One row of the business_service_prices RPC: server-computed price after the single best campaign. */
export interface ServicePrice {
  service_id: string;
  list_price: number;
  discount_amount: number;
  final_price: number;
  campaign_id: string | null;
  campaign_name: string | null;
  campaign_ends_at: string | null;
  discount_type: DiscountType | null;
  discount_value: number | null;
  funded_by: CampaignOwnerType | null;
}

export type DiscountType = 'percentage' | 'fixed';
export type CampaignOwnerType = 'business' | 'platform';
export type CampaignScope = 'business' | 'selected' | 'platform';
export type CampaignServiceScope = 'all' | 'category' | 'services';

export interface Campaign {
  id: string;
  name: string;
  owner_type: CampaignOwnerType;
  scope: CampaignScope;
  business_id: string | null;
  discount_type: DiscountType;
  discount_value: number;
  service_scope: CampaignServiceScope;
  service_category_id: string | null;
  starts_at: string;
  ends_at: string;
  status: 'active' | 'stopped';
  stopped_at: string | null;
  created_at: string;
  updated_at: string;
  campaign_businesses?: { business_id: string }[];
  campaign_services?: { service_id: string }[];
}

/** Derived display state of a campaign. */
export type CampaignState = 'scheduled' | 'active' | 'ended' | 'stopped';

/** Result of prepare_payment / the price-changed answer of paytr-token. */
export interface PaymentQuote {
  changed: boolean;
  status: AppointmentStatus;
  list_price: number;
  discount_amount: number;
  service_fee: number;
  total_price: number;
  deposit_amount: number;
  remaining_amount: number;
  campaign_name: string | null;
}

/** appointment_chat_info RPC. Never contains the business phone or e-mail. */
export interface AppointmentChatInfo {
  appointment_id: string;
  booking_code: string;
  role: 'customer' | 'business';
  title: string;
  business_name: string;
  business_slug: string;
  business_logo_url: string | null;
  service_name: string;
  employee_name: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  conversation_open: boolean;
  can_send: boolean;
  unread: number;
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

export interface Appointment {
  id: string;
  booking_code: string;
  customer_id: string;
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
  /**
   * Campaign snapshot taken when the booking was made / paid (20261207110000). total_price,
   * deposit_amount and remaining_amount are already the discounted, payable amounts.
   * list_price is null on older bookings: use total_price + discount_amount (see priceBreakdown()).
   */
  list_price?: number | null;
  discount_amount?: number;
  campaign_id?: string | null;
  campaign_name?: string | null;
  campaign_funded_by?: CampaignOwnerType | null;
  /** Rango service fee charged to the customer: 0 today, kept as its own line in the summary. */
  service_fee?: number;
  created_at: string;
  businesses?: Pick<Business, 'id' | 'name' | 'slug' | 'cover_url' | 'address' | 'district' | 'city' | 'latitude' | 'longitude' | 'cancellation_hours'> & Partial<Pick<Business, 'owner_id' | 'phone' | 'auto_confirm' | 'gallery'>> | null;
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
  /** Rango-funded campaign discount owed to the business (never deducted automatically). */
  platform_discount_amount?: number;
  platform_discount_status?: 'none' | 'pending' | 'settled';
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
