import { supabase } from '@/lib/supabase';
import type { Service, ServiceCategory } from '@/lib/types';

/**
 * A business's own service headings (service_categories, 20261207100000). Not the platform's
 * business categories. Writes go through the RPCs only (owner, admin or the business's field agent).
 */

export const SERVICE_CATEGORY_COLUMNS = 'id, business_id, name, sort_order, created_at';

/** Most service ids assign_services_category accepts in one call. */
export const MAX_ASSIGN = 1000;
/** Most categories a business may have (server-checked). */
export const MAX_SERVICE_CATEGORIES = 100;

export async function fetchServiceCategories(businessId: string): Promise<ServiceCategory[]> {
  const { data, error } = await supabase.from('service_categories').select(SERVICE_CATEGORY_COLUMNS).eq('business_id', businessId).order('sort_order').order('created_at');
  if (error) throw error;
  return (data ?? []) as ServiceCategory[];
}

/** Creates (id null) or renames a category; returns its id. */
export async function saveServiceCategory(businessId: string, id: string | null, name: string): Promise<string> {
  const { data, error } = await supabase.rpc('save_service_category', { p_business: businessId, p_id: id, p_name: name.trim() });
  if (error) throw error;
  return data as string;
}

/** Deletes a category; its services stay and become uncategorised. */
export async function deleteServiceCategory(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_service_category', { p_id: id });
  if (error) throw error;
}

/** The array order is the new order. */
export async function reorderServiceCategories(businessId: string, ids: string[]): Promise<void> {
  const { error } = await supabase.rpc('reorder_service_categories', { p_business: businessId, p_ids: ids });
  if (error) throw error;
}

/** Moves up to MAX_ASSIGN services into a category (null = uncategorised) in one transaction; returns the rows changed. */
export async function assignServicesCategory(businessId: string, serviceIds: string[], categoryId: string | null): Promise<number> {
  const { data, error } = await supabase.rpc('assign_services_category', { p_business: businessId, p_services: serviceIds, p_category: categoryId });
  if (error) throw error;
  return Number(data ?? 0);
}

/**
 * Search key: lower case without Turkish or other diacritics, so "sac" finds "Saç", "ombre" finds
 * "Ombré" / "OMBRE" and "isil" finds "IŞIL" or "ışıl" whatever the device locale.
 */
export function foldSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ServiceGroup<S> {
  /** null = services without a (known) category. */
  category: ServiceCategory | null;
  services: S[];
}

/**
 * Services under their categories in the categories' sort order, uncategorised ones last. A service
 * whose category is unknown (deleted meanwhile) counts as uncategorised. Service order is kept.
 * `keepEmpty` also returns categories without services (the owner's view).
 */
export function groupServices<S extends Pick<Service, 'category_id'>>(services: S[], categories: ServiceCategory[], keepEmpty = false): ServiceGroup<S>[] {
  const byId = new Map<string, S[]>(categories.map((c) => [c.id, []]));
  const rest: S[] = [];
  for (const s of services) {
    const bucket = s.category_id ? byId.get(s.category_id) : undefined;
    if (bucket) bucket.push(s);
    else rest.push(s);
  }
  const sorted = [...categories].sort((a, z) => a.sort_order - z.sort_order || a.created_at.localeCompare(z.created_at));
  const groups: ServiceGroup<S>[] = sorted.map((c) => ({ category: c, services: byId.get(c.id) ?? [] })).filter((g) => keepEmpty || g.services.length > 0);
  if (rest.length || keepEmpty) groups.push({ category: null, services: rest });
  return groups;
}
