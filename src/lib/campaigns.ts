import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { addDays, dateKey, TZ } from '@/lib/format';
import { campaignDiscount, campaignState } from '@/lib/pricing';
import { parseTrNumber } from '@/pages/owner/number';
import type { Campaign, CampaignScope, CampaignServiceScope, CampaignState, DiscountType, Service, ServiceCategory } from '@/lib/types';

/**
 * Campaign screens (owner + admin). Every permission and rule is enforced by the server
 * (supabase/migrations/20261207110000_campaigns.sql); the checks here only mirror it so the
 * form can explain a problem before the request is sent.
 */

/** A campaign row with its link tables (and, for the admin list, the owning business). */
export type CampaignRow = Campaign & { businesses?: { id: string; name: string } | null };

/** The fields of a business the admin pickers need. Never phone/e-mail. */
export interface BusinessOption {
  id: string;
  name: string;
  slug: string;
  city: string;
  district: string;
  status: string;
}

export type CatalogService = Pick<Service, 'id' | 'name' | 'price' | 'is_active' | 'sort_order' | 'category_id'>;

export interface Catalog {
  services: CatalogService[];
  categories: ServiceCategory[];
}

export const CAMPAIGN_SELECT = '*, campaign_businesses(business_id), campaign_services(service_id)';

export const STATE_LABEL: Record<CampaignState, string> = { scheduled: 'Planlandı', active: 'Aktif', ended: 'Sona erdi', stopped: 'Durduruldu' };
export const STATE_TONE = { scheduled: 'info', active: 'success', ended: 'neutral', stopped: 'warning' } as const satisfies Record<CampaignState, string>;
/** List order: what is running first, history last. */
export const STATE_ORDER: Record<CampaignState, number> = { active: 0, scheduled: 1, stopped: 2, ended: 3 };

export const NAME_MIN = 2;
export const NAME_MAX = 80;
export const MAX_DAYS = 366;
export const MAX_SERVICES = 1000;
export const MAX_BUSINESSES = 500;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// İstanbul wall-clock time <-> ISO timestamptz
// ---------------------------------------------------------------------------

/**
 * "2026-12-24" + "09:30" in İstanbul time → ISO string. Turkey has been on permanent UTC+3
 * (no daylight saving) since 2016, the same assumption the calendar screen makes.
 */
export function istanbulToIso(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const d = new Date(`${date}T${time}:00+03:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** ISO timestamp → { date: 'YYYY-MM-DD', time: 'HH:mm' } in İstanbul time (for date/time inputs). */
export function isoToIstanbul(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return { date: dateKey(d), time };
}

/** "24 Ara 2026 09:30" in İstanbul time. */
export function formatCampaignDate(iso: string): string {
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TZ }).format(new Date(iso));
}

export function formatPeriod(c: Pick<Campaign, 'starts_at' | 'ends_at'>): string {
  return `${formatCampaignDate(c.starts_at)} – ${formatCampaignDate(c.ends_at)}`;
}

// ---------------------------------------------------------------------------
// Form draft
// ---------------------------------------------------------------------------

/**
 * 'now': starts when saved. 'later': scheduled for startDate/startTime.
 * 'started': editing a campaign that has already started; its real start is kept by the server.
 */
export type StartMode = 'now' | 'later' | 'started';

export interface CampaignDraft {
  id?: string;
  name: string;
  startMode: StartMode;
  /** Only for 'started': the stored start. */
  startedAt?: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  discountType: DiscountType;
  amount: string;
  serviceScope: CampaignServiceScope;
  categoryId: string;
  serviceIds: string[];
  /** Admin only. */
  scope: CampaignScope;
  businessIds: string[];
}

export type DraftErrors = Partial<Record<'name' | 'start' | 'end' | 'amount' | 'category' | 'services' | 'businesses', string>>;

export function emptyDraft(scope: CampaignScope = 'business', businessIds: string[] = []): CampaignDraft {
  const today = dateKey();
  return {
    name: '',
    startMode: 'now',
    startDate: addDays(today, 1),
    startTime: '09:00',
    endDate: addDays(today, 7),
    endTime: '23:59',
    discountType: 'percentage',
    amount: '',
    serviceScope: 'all',
    categoryId: '',
    serviceIds: [],
    scope,
    businessIds,
  };
}

export function draftFromCampaign(c: Campaign, now = new Date()): CampaignDraft {
  const start = isoToIstanbul(c.starts_at);
  const end = isoToIstanbul(c.ends_at);
  const started = new Date(c.starts_at) <= now;
  return {
    id: c.id,
    name: c.name,
    startMode: started ? 'started' : 'later',
    startedAt: started ? c.starts_at : undefined,
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    discountType: c.discount_type,
    amount: String(Number(c.discount_value)).replace('.', ','),
    serviceScope: c.service_scope,
    categoryId: c.service_category_id ?? '',
    serviceIds: (c.campaign_services ?? []).map((s) => s.service_id),
    scope: c.scope,
    businessIds: c.scope === 'business' ? (c.business_id ? [c.business_id] : []) : (c.campaign_businesses ?? []).map((b) => b.business_id),
  };
}

export interface CheckedDraft {
  name: string;
  startsAt: string;
  endsAt: string;
  value: number;
}

/** Same rules as private.write_campaign. Returns the errors, or the values ready for the RPC. */
export function checkDraft(d: CampaignDraft, opts: { admin: boolean }, now = new Date()): { errors: DraftErrors; values: CheckedDraft | null } {
  const errors: DraftErrors = {};
  const name = d.name.trim().replace(/\s+/g, ' ');
  if (name.length < NAME_MIN || name.length > NAME_MAX) errors.name = `Kampanya adı ${NAME_MIN}–${NAME_MAX} karakter olmalıdır.`;

  let startsAt: string | null;
  if (d.startMode === 'now') startsAt = now.toISOString();
  else if (d.startMode === 'started') startsAt = d.startedAt ?? now.toISOString();
  else {
    startsAt = istanbulToIso(d.startDate, d.startTime);
    if (!startsAt) errors.start = 'Başlangıç tarihi ve saatini seçin.';
    else if (new Date(startsAt) <= now) errors.start = 'Planlanan başlangıç ileri bir tarih olmalıdır. Hemen başlatmak için “Hemen başlasın”ı seçin.';
    else if (new Date(startsAt).getTime() - now.getTime() > 365 * DAY_MS) errors.start = 'Başlangıç en fazla 1 yıl sonrası olabilir.';
  }

  const endsAt = istanbulToIso(d.endDate, d.endTime);
  if (!endsAt) errors.end = 'Bitiş tarihi ve saatini seçin.';
  else if (new Date(endsAt) <= now) errors.end = 'Bitiş tarihi ileri bir tarih olmalıdır.';
  else if (startsAt && new Date(endsAt) <= new Date(startsAt)) errors.end = 'Bitiş, başlangıçtan sonra olmalıdır.';
  else if (startsAt && new Date(endsAt).getTime() - new Date(startsAt).getTime() > MAX_DAYS * DAY_MS) {
    errors.end = `Kampanya en fazla ${MAX_DAYS} gün sürebilir.`;
  }

  const value = parseTrNumber(d.amount);
  if (d.discountType === 'percentage') {
    if (value == null || value < 1 || value > 100) errors.amount = 'İndirim oranı %1 ile %100 arasında olmalıdır.';
  } else if (value == null || value <= 0 || value > 1_000_000) {
    errors.amount = 'Geçerli bir indirim tutarı girin (ör. 150 veya 99,90).';
  }

  if (d.serviceScope === 'category' && !d.categoryId) errors.category = 'Bir kategori seçin.';
  if (d.serviceScope === 'services') {
    if (!d.serviceIds.length) errors.services = 'En az bir hizmet seçin.';
    else if (d.serviceIds.length > MAX_SERVICES) errors.services = `En fazla ${MAX_SERVICES} hizmet seçebilirsiniz.`;
  }

  if (opts.admin) {
    if (d.scope === 'business' && d.businessIds.length !== 1) errors.businesses = 'Bir işletme seçin.';
    if (d.scope === 'selected') {
      if (!d.businessIds.length) errors.businesses = 'En az bir işletme seçin.';
      else if (d.businessIds.length > MAX_BUSINESSES) errors.businesses = `En fazla ${MAX_BUSINESSES} işletme seçebilirsiniz.`;
    }
  }

  const ok = !Object.keys(errors).length && startsAt && endsAt && value != null;
  return { errors, values: ok ? { name, startsAt: startsAt as string, endsAt: endsAt as string, value: value as number } : null };
}

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

/** Services the campaign covers within one business catalogue (active ones first). */
export function servicesInScope(d: Pick<CampaignDraft, 'serviceScope' | 'categoryId' | 'serviceIds'>, services: CatalogService[]): CatalogService[] {
  const ids = new Set(d.serviceIds);
  const list = services.filter((s) =>
    d.serviceScope === 'all' ? true : d.serviceScope === 'category' ? !!d.categoryId && s.category_id === d.categoryId : ids.has(s.id),
  );
  return [...list.filter((s) => s.is_active), ...list.filter((s) => !s.is_active)];
}

/** Final price for a sample service: never below 0 (server formula). */
export function previewPrice(type: DiscountType, value: number, listPrice: number): { discount: number; final: number } {
  const discount = campaignDiscount(type, value, listPrice);
  return { discount, final: Math.max(0, Math.round((listPrice - discount) * 100) / 100) };
}

/** "Tüm hizmetler" / "Kategori: Saç" / "3 hizmet: Fön, Kesim, …". */
export function serviceScopeSummary(c: Pick<Campaign, 'service_scope' | 'service_category_id' | 'campaign_services'>, catalog?: Catalog | null): string {
  if (c.service_scope === 'all') return 'Tüm hizmetler';
  if (c.service_scope === 'category') {
    if (!c.service_category_id) return 'Kategori silinmiş (hiçbir hizmete uygulanmıyor)';
    const cat = catalog?.categories.find((x) => x.id === c.service_category_id);
    return cat ? `Kategori: ${cat.name}` : 'Bir kategori';
  }
  const ids = (c.campaign_services ?? []).map((s) => s.service_id);
  if (!catalog) return `${ids.length} seçili hizmet`;
  const names = ids.map((id) => catalog.services.find((s) => s.id === id)?.name).filter(Boolean) as string[];
  if (!names.length) return `${ids.length} seçili hizmet`;
  const shown = names.slice(0, 3).join(', ');
  return `${ids.length} hizmet: ${shown}${names.length > 3 ? ', …' : ''}`;
}

export function businessScopeSummary(c: Pick<Campaign, 'scope' | 'campaign_businesses'>, businessName?: string | null): string {
  if (c.scope === 'platform') return 'Tüm Rango işletmeleri';
  if (c.scope === 'selected') return businessName ?? `${c.campaign_businesses?.length ?? 0} seçili işletme`;
  return businessName ?? 'Tek işletme';
}

export function sortCampaigns<T extends Campaign>(list: T[], now = new Date()): T[] {
  return [...list].sort((a, b) => {
    const s = STATE_ORDER[campaignState(a, now)] - STATE_ORDER[campaignState(b, now)];
    if (s) return s;
    return new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime();
  });
}

/** friendlyError plus the campaign-specific meaning of two generic server codes. */
export function campaignError(err: unknown, action: 'save' | 'status' = 'save'): string {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  if (/VEYRA_LIMIT\b/.test(message)) {
    console.error(err);
    return 'Aynı anda en fazla 20 aktif veya planlı kampanyanız olabilir. Yeni kampanya için birini durdurun ya da bitmesini bekleyin.';
  }
  if (action === 'status' && /VEYRA_INVALID_STATE\b/.test(message)) {
    console.error(err);
    return 'Süresi dolan kampanya devam ettirilemez. Önce düzenleyip bitiş tarihini uzatın.';
  }
  return friendlyError(err);
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

function normalize<T extends Campaign>(rows: T[]): T[] {
  return rows.map((r) => ({ ...r, discount_value: Number(r.discount_value) }));
}

/** Campaigns visible to the owner that concern this business: its own + Rango campaigns covering it. */
export async function fetchOwnerCampaigns(businessId: string): Promise<{ own: CampaignRow[]; platform: CampaignRow[] }> {
  const { data, error } = await supabase
    .from('campaigns')
    .select(CAMPAIGN_SELECT)
    .or(`business_id.eq.${businessId},scope.in.(platform,selected)`)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw error;
  const rows = normalize((data ?? []) as CampaignRow[]);
  const own = rows.filter((c) => c.owner_type === 'business' && c.business_id === businessId);
  const platform = rows.filter(
    (c) =>
      c.owner_type === 'platform' &&
      (c.scope === 'platform' || (c.scope === 'business' && c.business_id === businessId) || (c.scope === 'selected' && (c.campaign_businesses ?? []).some((b) => b.business_id === businessId))),
  );
  return { own: sortCampaigns(own), platform: sortCampaigns(platform) };
}

/** Admin list. The FK hint is needed: campaigns reach businesses both directly and through campaign_businesses. */
export async function fetchAllCampaigns(): Promise<CampaignRow[]> {
  const { data, error } = await supabase
    .from('campaigns')
    .select(`${CAMPAIGN_SELECT}, businesses!campaigns_business_id_fkey(id, name)`)
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw error;
  return sortCampaigns(normalize((data ?? []) as CampaignRow[]));
}

/** Services and service categories of one business (categories empty if the table is not there yet). */
export async function fetchCatalog(businessId: string): Promise<Catalog> {
  const [services, categories] = await Promise.all([
    supabase.from('services').select('*').eq('business_id', businessId).order('sort_order').order('created_at').limit(2000),
    supabase.from('service_categories').select('*').eq('business_id', businessId).order('sort_order').order('created_at'),
  ]);
  if (services.error) throw services.error;
  return {
    services: ((services.data ?? []) as Service[]).map((s) => ({ id: s.id, name: s.name, price: Number(s.price), is_active: s.is_active, sort_order: s.sort_order, category_id: s.category_id ?? null })),
    categories: categories.error ? [] : ((categories.data ?? []) as ServiceCategory[]),
  };
}

export async function fetchApprovedBusinesses(): Promise<BusinessOption[]> {
  const { data, error } = await supabase.from('businesses').select('id,name,slug,city,district,status').eq('status', 'approved').order('name').limit(5000);
  if (error) throw error;
  return (data ?? []) as BusinessOption[];
}

function serviceArgs(d: CampaignDraft) {
  return {
    p_service_scope: d.serviceScope,
    p_category: d.serviceScope === 'category' ? d.categoryId : null,
    p_services: d.serviceScope === 'services' ? d.serviceIds : null,
  };
}

export async function saveOwnerCampaign(businessId: string, d: CampaignDraft, v: CheckedDraft): Promise<string> {
  const { data, error } = await supabase.rpc('save_campaign', {
    p_business: businessId,
    p_id: d.id ?? null,
    p_name: v.name,
    p_starts_at: v.startsAt,
    p_ends_at: v.endsAt,
    p_discount_type: d.discountType,
    p_discount_value: v.value,
    ...serviceArgs(d),
  });
  if (error) throw error;
  return data as string;
}

export async function saveAdminCampaign(d: CampaignDraft, v: CheckedDraft): Promise<string> {
  const single = d.scope === 'business';
  const { data, error } = await supabase.rpc('admin_save_campaign', {
    p_id: d.id ?? null,
    p_scope: d.scope,
    p_businesses: d.scope === 'platform' ? null : d.businessIds,
    p_name: v.name,
    p_starts_at: v.startsAt,
    p_ends_at: v.endsAt,
    p_discount_type: d.discountType,
    p_discount_value: v.value,
    ...(single ? serviceArgs(d) : { p_service_scope: 'all', p_category: null, p_services: null }),
  });
  if (error) throw error;
  return data as string;
}

export async function setCampaignStatus(id: string, status: 'active' | 'stopped'): Promise<void> {
  const { error } = await supabase.rpc('set_campaign_status', { p_id: id, p_status: status });
  if (error) throw error;
}
