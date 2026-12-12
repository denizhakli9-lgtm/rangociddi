import { supabase, MEDIA_BUCKET } from '@/lib/supabase';
import type { Business, Category, Employee, PlatformSettings, ReportReason, ReportTargetType, Review, Service, ServiceCategory, Slot, WorkingHours } from '@/lib/types';
import { PUBLIC_BUSINESS_FIELDS, PUBLIC_REVIEW_FIELDS } from '@/lib/seo/queries';
import { withoutAppSamples } from '@/lib/demo';
import { fetchServiceCategories } from '@/lib/serviceCategories';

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
  featured?: boolean;
  sort?: DiscoverySort;
  limit?: number;
  offset?: number;
}

export interface DiscoveryPage {
  rows: { business: Business; distance: number | null }[];
  total: number;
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
      // PGRST202: no function with these parameters.
      if ((e as { code?: string } | null)?.code !== 'PGRST202') throw e;
      cityParamMissing = true;
    }
  }
  const page = await callSearch(q, null);
  if (!city) return page;
  const rows = page.rows.filter((r) => (r.business.city || 'İzmir') === city);
  // Rows of other cities were dropped: the count no longer holds, so no further pages are offered.
  return { rows, total: rows.length === page.rows.length ? page.total : (q.offset ?? 0) + rows.length };
}

async function callSearch(q: DiscoveryQuery, city: string | null): Promise<DiscoveryPage> {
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
    // Left out, not sent as null, so the call also matches the function before the city migration.
    ...(city ? { p_city: city } : {}),
  });
  if (error) throw error;
  const all = (Array.isArray(data) ? data : []) as { business: Business; distance_km: number | null; total_count: number }[];
  // The app leaves sample businesses out (see withoutAppSamples); the total drops by what this page removed.
  const list = withoutAppSamples(all, (r) => r.business);
  return {
    rows: list.map((r) => ({ business: r.business, distance: r.distance_km })),
    total: all.length ? Math.max(0, Number(all[0].total_count) - (all.length - list.length)) : 0,
  };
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
