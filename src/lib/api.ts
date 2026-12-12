import { supabase, MEDIA_BUCKET } from '@/lib/supabase';
import type { Business, Category, Employee, PlatformSettings, ReportReason, ReportTargetType, Review, Service, ServiceCategory, Slot, WorkingHours } from '@/lib/types';
import { PUBLIC_BUSINESS_FIELDS, PUBLIC_REVIEW_FIELDS } from '@/lib/seo/queries';
import { isDemoBusiness } from '@/lib/demo';
import { isTestBusiness } from '@/lib/seo/config';
import { addDays } from '@/lib/format';
import { fetchServiceCategories, foldSearch } from '@/lib/serviceCategories';

/**
 * Keep owner_id: isDemoBusiness() (src/lib/demo.ts) uses owner_id === null to mark seeded sample businesses.
 * phone and email are NOT selected here any more: panels that show or edit them read them with
 * fetchBusinessContact() (RPC business_private_contact), so the column grant on businesses.phone/email
 * can later be revoked from customers (supabase/bekleyen/hide_business_phone_from_customers.sql).
 */
export const BUSINESS_LIST_COLUMNS =
  'id, owner_id, category_id, extra_category_ids, name, slug, description, address, district, city, latitude, longitude, logo_url, cover_url, gallery, gender_focus, deposit_type, deposit_value, cancellation_hours, auto_confirm, status, is_verified, is_featured, rating_avg, review_count, booking_count, min_price, created_at, categories(name, slug, icon, sector)';

/** A business's registered phone and e-mail, for its owner, admins and its field agent only. */
export async function fetchBusinessContact(businessId: string): Promise<{ phone: string | null; email: string | null }> {
  const { data, error } = await supabase.rpc('business_private_contact', { p_business: businessId });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as { phone: string | null; email: string | null } | undefined;
  return { phone: row?.phone ?? null, email: row?.email ?? null };
}

/**
 * What customers and visitors get: the same, minus the business's phone and e-mail.
 * Customers book through Rango, so a business's contact details are never sent to the
 * customer side (this prevents scraping and off-platform bookings). The business and admin
 * panels keep using BUSINESS_LIST_COLUMNS.
 */
export const PUBLIC_BUSINESS_COLUMNS = PUBLIC_BUSINESS_FIELDS;

const CATEGORY_TTL_MS = 5 * 60 * 1000;
let activeCategoriesCache: { at: number; data: Category[] } | null = null;

export async function fetchCategories(includeInactive = false): Promise<Category[]> {
  if (!includeInactive && activeCategoriesCache && Date.now() - activeCategoriesCache.at < CATEGORY_TTL_MS) {
    return activeCategoriesCache.data;
  }
  let q = supabase.from('categories').select('*').order('sort_order');
  if (!includeInactive) q = q.eq('is_active', true);
  const { data, error } = await q;
  if (error) throw error;
  const list = (data ?? []) as Category[];
  if (!includeInactive) activeCategoriesCache = { at: Date.now(), data: list };
  return list;
}

export type DiscoverySort = 'mesafe' | 'populer' | 'puan' | 'fiyat';

export interface DiscoveryQuery {
  lat?: number | null;
  lng?: number | null;
  /** Only businesses in this city (a name from src/lib/cities.ts). */
  city?: string | null;
  category?: string | null;
  query?: string | null;
  maxPrice?: number | null;
  minRating?: number | null;
  gender?: string | null;
  availableToday?: boolean;
  /** Only businesses with a real free slot in this window (20261213090000_search_businesses_v2.sql). */
  slotWindow?: SlotWindow | null;
  featured?: boolean;
  sort?: DiscoverySort;
  limit?: number;
  offset?: number;
}

/**
 * A date/time window for "free time" searches: `days` Istanbul days from `from` (YYYY-MM-DD,
 * at most 7), optionally only appointments that START in [timeFrom, timeTo) ("17:00", "20:00").
 */
export interface SlotWindow {
  from: string;
  days: number;
  timeFrom?: string | null;
  timeTo?: string | null;
}

/** The service a search text matched at a business, with its exact (list) price. */
export interface SearchMatch {
  serviceId: string | null;
  name: string;
  price: number;
}

export interface DiscoveryRow {
  business: Business;
  distance: number | null;
  /** Search results only: the service the query matched (cheapest within the price filter); null otherwise. */
  match: SearchMatch | null;
}

export interface DiscoveryPage {
  rows: DiscoveryRow[];
  /** Matching businesses in all pages, as shown to the customer. */
  total: number;
  /** Rows the server returned for this page before any client-side drop: the next page's offset step. */
  fetched: number;
  /** The server's own total, the bound for paging with `fetched`. */
  serverTotal: number;
}

/**
 * Set once the database answers that `search_businesses` has no `p_city` parameter (the site was
 * published before migration 20261212120000_search_businesses_city.sql was applied). The city is
 * then filtered here instead, which is only right while nearly every business is in one city.
 */
let cityParamMissing = false;

export async function searchBusinesses(q: DiscoveryQuery): Promise<DiscoveryPage> {
  const city = q.city?.trim() || null;
  if (city && !cityParamMissing) {
    try {
      return await callSearch(q, city);
    } catch (e) {
      // PGRST202: no function with these parameters. With a time window the database lacks the
      // window parameters too: show the error rather than silently unfiltered results.
      if ((e as { code?: string } | null)?.code !== 'PGRST202' || q.slotWindow) throw e;
      cityParamMissing = true;
    }
  }
  const page = await callSearch(q, null);
  if (!city) return page;
  const rows = page.rows.filter((r) => (r.business.city || 'İzmir') === city);
  // Rows of other cities were dropped: the count no longer holds, so no further pages are offered.
  if (rows.length === page.rows.length) return page;
  const total = (q.offset ?? 0) + rows.length;
  return { rows, total, fetched: page.fetched, serverTotal: (q.offset ?? 0) + page.fetched };
}

/**
 * Customer search lists only businesses that can be booked. The database leaves out sample and test
 * businesses itself since 20261213090000; this also covers a site published before that migration.
 * The App Store review salon ("Rango Demo Kuaför") is still found by a search that contains "demo".
 */
function shownInSearch(b: Business, query: string): boolean {
  if (isDemoBusiness(b)) return false;
  if (!isTestBusiness(b.slug)) return true;
  const q = foldSearch(query);
  return q.includes('demo') && foldSearch(b.name).includes(q);
}

type SearchRow = { business: Business & { match_service_id?: string | null; match_service?: string | null; match_price?: number | string | null }; distance_km: number | null; total_count: number };

async function callSearch(q: DiscoveryQuery, city: string | null): Promise<DiscoveryPage> {
  const w = q.slotWindow;
  const days = w ? Math.min(Math.max(Math.round(w.days) || 1, 1), 7) : 0;
  const { data, error } = await supabase.rpc('search_businesses', {
    p_lat: q.lat ?? null,
    p_lng: q.lng ?? null,
    p_category: q.category || null,
    p_query: q.query?.trim() || null,
    p_max_price: q.maxPrice || null,
    p_min_rating: q.minRating || null,
    p_gender: q.gender || null,
    p_available_today: !!q.availableToday,
    p_featured: !!q.featured,
    p_sort: q.sort ?? 'mesafe',
    p_limit: q.limit ?? 24,
    p_offset: q.offset ?? 0,
    // Left out, not sent as null, so the call also matches older versions of the function.
    ...(city ? { p_city: city } : {}),
    ...(w
      ? {
          p_free_from: w.from,
          p_free_to: addDays(w.from, days - 1),
          ...(w.timeFrom ? { p_free_time_from: w.timeFrom } : {}),
          ...(w.timeTo ? { p_free_time_to: w.timeTo } : {}),
        }
      : {}),
  });
  if (error) throw error;
  const all = (Array.isArray(data) ? data : []) as SearchRow[];
  const list = all.filter((r) => shownInSearch(r.business, q.query ?? ''));
  const serverTotal = all.length ? Number(all[0].total_count) : 0;
  return {
    rows: list.map((r) => {
      const price = Number(r.business.match_price);
      const match = r.business.match_service && price > 0 ? { serviceId: r.business.match_service_id ?? null, name: r.business.match_service, price } : null;
      return { business: r.business, distance: r.distance_km, match };
    }),
    // The total drops by what this page removed (nothing once the database filters them itself).
    total: Math.max(0, serverTotal - (all.length - list.length)),
    fetched: all.length,
    serverTotal,
  };
}

/**
 * A business's first free appointment time (20261213090000). `slotStart` null: bookable, but no free
 * time in the window. Prices are list prices, as on cards.
 */
export interface FirstSlot {
  slotStart: string | null;
  /** Up to 3 free start times on the first free day (ISO). */
  slots: string[];
  serviceId: string;
  serviceName: string;
  price: number;
  duration: number;
  /**
   * Whether a booking could still start today if nothing were taken (working hours, the platform's
   * earliest-booking time, the service's length). Only then does "fully booked today" make sense;
   * undefined when the database does not say.
   */
  todayOpen?: boolean;
}

/**
 * First free time for up to 50 businesses within a window (default: the next 7 days). `services` are
 * preferred services (e.g. the matched search service of each business); otherwise the business's
 * shortest services are checked. Businesses that cannot be booked are absent from the map.
 */
export async function fetchFirstSlots(businessIds: string[], opts: { window?: SlotWindow | null; services?: string[] } = {}): Promise<Map<string, FirstSlot>> {
  const ids = [...new Set(businessIds)].slice(0, 50);
  const out = new Map<string, FirstSlot>();
  if (!ids.length) return out;
  const w = opts.window;
  const { data, error } = await supabase.rpc('first_free_slots', {
    p_businesses: ids,
    p_days: w ? Math.min(Math.max(Math.round(w.days) || 1, 1), 7) : 7,
    ...(w ? { p_from: w.from } : {}),
    ...(w?.timeFrom ? { p_time_from: w.timeFrom } : {}),
    ...(w?.timeTo ? { p_time_to: w.timeTo } : {}),
    ...(opts.services?.length ? { p_services: [...new Set(opts.services)] } : {}),
  });
  if (error) throw error;
  for (const r of (Array.isArray(data) ? data : []) as {
    business_id: string; slot_start: string | null; slots: string[] | null; service_id: string; service_name: string; price: number | string; duration_minutes: number;
    today_open?: boolean | null;
  }[]) {
    out.set(r.business_id, {
      slotStart: r.slot_start,
      slots: r.slots ?? [],
      serviceId: r.service_id,
      serviceName: r.service_name,
      price: Number(r.price),
      duration: Number(r.duration_minutes),
      todayOpen: typeof r.today_open === 'boolean' ? r.today_open : undefined,
    });
  }
  return out;
}

export interface CategoryStat {
  category_id: string;
  business_count: number;
  min_price: number | null;
}

export async function fetchCategoryStats(): Promise<CategoryStat[]> {
  const { data, error } = await supabase.rpc('category_stats');
  if (error) throw error;
  return ((Array.isArray(data) ? data : []) as CategoryStat[]).map((s) => ({
    ...s,
    business_count: Number(s.business_count),
    min_price: s.min_price == null ? null : Number(s.min_price),
  }));
}

export async function fetchWorkingHoursFor(businessIds: string[]): Promise<WorkingHours[]> {
  if (!businessIds.length) return [];
  const { data, error } = await supabase.from('working_hours').select('*').in('business_id', businessIds);
  if (error) throw error;
  return (data ?? []) as WorkingHours[];
}

export interface BusinessDetail {
  business: Business;
  services: Service[];
  employees: Employee[];
  hours: WorkingHours[];
  /** The business's own service headings in display order; empty when it has none (flat service list). */
  categories: ServiceCategory[];
}

export async function fetchBusinessDetail(slug: string): Promise<BusinessDetail | null> {
  const { data: business, error } = await supabase.from('businesses').select(PUBLIC_BUSINESS_COLUMNS).eq('slug', slug).maybeSingle();
  if (error) throw error;
  if (!business) return null;
  const b = business as unknown as Business;
  const [services, employees, hours, categories] = await Promise.all([
    supabase.from('services').select('*').eq('business_id', b.id).eq('is_active', true).order('sort_order'),
    supabase.from('employees').select('*, employee_services(service_id)').eq('business_id', b.id).eq('is_active', true).order('sort_order'),
    supabase.from('working_hours').select('*').eq('business_id', b.id).order('weekday'),
    // Headings are optional: if they cannot be read the profile shows the flat list as before.
    fetchServiceCategories(b.id).catch((err: unknown) => {
      console.error(err);
      return [] as ServiceCategory[];
    }),
  ]);
  if (services.error) throw services.error;
  if (employees.error) throw employees.error;
  if (hours.error) throw hours.error;
  return {
    business: b,
    services: (services.data ?? []) as Service[],
    employees: (employees.data ?? []) as Employee[],
    hours: (hours.data ?? []) as WorkingHours[],
    categories,
  };
}

/**
 * Public review columns. customer_id is deliberately left out: the list is read by guests, and a
 * later column-level REVOKE on reviews.customer_id must not break /i/<slug>.
 */
const PUBLIC_REVIEW_COLUMNS = PUBLIC_REVIEW_FIELDS;

export async function fetchBusinessReviews(businessId: string, limit = 20): Promise<Review[]> {
  const { data, error } = await supabase
    .from('reviews')
    .select(PUBLIC_REVIEW_COLUMNS)
    .eq('business_id', businessId)
    .eq('is_hidden', false)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as Review[];
}

/**
 * Free start times for a service. With several services it is a cart: the times are for all of them done
 * back to back by one specialist (get_cart_slots). One service keeps the call every app version knows.
 */
export async function fetchSlots(services: string | string[], employeeId: string | null, date: string, excludeAppointment?: string): Promise<Slot[]> {
  const ids = Array.isArray(services) ? services : [services];
  const { data, error } = ids.length > 1
    ? await supabase.rpc('get_cart_slots', { p_services: ids, p_employee: employeeId, p_date: date, p_exclude: excludeAppointment ?? null })
    : await supabase.rpc('get_available_slots', { p_service: ids[0], p_employee: employeeId, p_date: date, p_exclude: excludeAppointment ?? null });
  if (error) throw error;
  return (data ?? []) as Slot[];
}

export async function fetchSettings(): Promise<PlatformSettings> {
  const { data, error } = await supabase.from('platform_settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('settings missing');
  return data as PlatformSettings;
}

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export type UploadCheck = 'ok' | 'type' | 'size';

export function checkImage(file: File): UploadCheck {
  if (!ALLOWED_TYPES.includes(file.type)) return 'type';
  if (file.size > 5 * 1024 * 1024) return 'size';
  return 'ok';
}

export async function uploadBusinessImage(businessId: string, file: File, kind: 'logo' | 'cover' | 'gallery' | 'staff' | 'work'): Promise<string> {
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${businessId}/${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Reports a review, owner reply, booking message or business page to the Rango moderators. */
export async function reportContent(targetType: ReportTargetType, targetId: string, reason: ReportReason, note = ''): Promise<void> {
  const { error } = await supabase.rpc('report_content', { p_target_type: targetType, p_target_id: targetId, p_reason: reason, p_note: note.trim() });
  if (error) throw error;
}

/** Whether the signed-in user blocked the other side of this booking's chat. */
export async function fetchChatBlocked(appointmentId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('appointment_chat_blocked', { p_appointment: appointmentId });
  if (error) throw error;
  return data === true;
}

/** Blocks (or unblocks) the other side of this booking's chat. Bookings themselves are not affected. */
export async function setChatBlocked(appointmentId: string, blocked: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_appointment_chat_block', { p_appointment: appointmentId, p_blocked: blocked });
  if (error) throw error;
}
