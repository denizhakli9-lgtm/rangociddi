import { useCallback, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { useCached } from '@/lib/useCached';
import { cityByName, type City } from '@/lib/cities';
import { isTestBusiness } from '@/lib/seo/config';

/**
 * The cities that have a live business: one approved business with an owner (not a seeded
 * sample, not a test business) is enough. One request for all 81 cities.
 *
 * The answer is capped at what the API returns in one page (1000 rows). Past that, a city whose
 * only businesses fall outside the page would be shown as "no businesses yet" in the city list,
 * which is harmless: every city can be chosen, and its businesses are still listed.
 */
async function fetchLiveCities(): Promise<string[]> {
  const { data, error } = await supabase
    .from('businesses')
    .select('city, slug')
    .eq('status', 'approved')
    .not('owner_id', 'is', null)
    .limit(1000);
  if (error) throw error;
  const live = new Set<string>();
  for (const b of data ?? []) {
    const city = cityByName(b.city);
    if (city && !isTestBusiness(b.slug)) live.add(city.name);
  }
  return [...live];
}

/**
 * Which cities already have businesses customers can book. Every city can be chosen; this only
 * orders the city list and decides between the listing and the "coming soon" message. Until the
 * check answers (or if it fails) only the always-open cities count as open.
 */
export function useOpenCities() {
  const q = useCached<string[]>('open-cities', fetchLiveCities);
  const live = useMemo(() => new Set(q.data ?? []), [q.data]);
  const isOpen = useCallback((c: City) => c.status === 'open' || live.has(c.name), [live]);
  return { isOpen, loading: q.loading };
}
