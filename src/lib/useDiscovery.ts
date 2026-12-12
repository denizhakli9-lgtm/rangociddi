import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchFirstSlots, fetchWorkingHoursFor, searchBusinesses, type DiscoveryQuery, type FirstSlot, type SearchMatch } from '@/lib/api';
import { hasTimeLeftToday, isOpenNow, todayHours } from '@/lib/hours';
import { dateKey } from '@/lib/format';
import { isDemoBusiness } from '@/lib/demo';
import { useUserLocation } from '@/contexts/LocationContext';
import type { Business } from '@/lib/types';

export interface DiscoveryItem {
  business: Business;
  distance: number | null;
  /** From working hours: open at this moment. */
  openNow: boolean;
  /** From working hours: open now or still opening later today (whether or not any time is free). */
  worksToday: boolean;
  /** Free time left today: from the first free slot when known, otherwise from working hours. */
  availableToday: boolean;
  /** Search results only: the service the query matched and its exact price. */
  match: SearchMatch | null;
  /**
   * The first free appointment time (in the search's time window, else the next 7 days).
   * undefined = unknown (older database or a failed request), null = nothing bookable.
   */
  firstSlot?: FirstSlot | null;
}

/** What a page asks for; the location (point and city) comes from the chosen location. */
export type DiscoveryFilters = Omit<DiscoveryQuery, 'lat' | 'lng' | 'city' | 'limit' | 'offset'>;

async function loadPage(query: DiscoveryQuery) {
  const page = await searchBusinesses(query);
  const ids = page.rows.map((r) => r.business.id);
  const bookable = page.rows.filter((r) => !isDemoBusiness(r.business));
  const [hours, slots] = await Promise.all([
    ids.length ? fetchWorkingHoursFor(ids) : Promise.resolve([]),
    bookable.length
      ? fetchFirstSlots(
          bookable.map((r) => r.business.id),
          { window: query.slotWindow, services: bookable.flatMap((r) => (r.match?.serviceId ? [r.match.serviceId] : [])) },
        ).catch((e) => {
          // Older database (no first_free_slots yet) or a network error: fall back to working hours.
          console.error(e);
          return null;
        })
      : Promise.resolve(null),
  ]);
  const today = dateKey();
  const items: DiscoveryItem[] = page.rows.map(({ business, distance, match }) => {
    const h = todayHours(hours, business.id);
    const firstSlot = slots ? (slots.get(business.id) ?? null) : undefined;
    const availableToday = firstSlot !== undefined && firstSlot !== null
      ? !!firstSlot.slotStart && dateKey(new Date(firstSlot.slotStart)) === today
      : firstSlot === null
        ? false
        : hasTimeLeftToday(h);
    return { business, distance, match, firstSlot, openNow: isOpenNow(h), worksToday: isOpenNow(h) || hasTimeLeftToday(h, 0), availableToday };
  });
  return { items, total: page.total, fetched: page.fetched, serverTotal: page.serverTotal };
}

export function useBusinessSearch(filters: DiscoveryFilters, pageSize = 24) {
  const { location } = useUserLocation();
  const [items, setItems] = useState<DiscoveryItem[]>([]);
  const [total, setTotal] = useState(0);
  // Server-side paging: rows fetched so far and the server's own total (rows dropped on the client,
  // e.g. before a migration, must not shift the offset).
  const [fetched, setFetched] = useState(0);
  const [serverTotal, setServerTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const callId = useRef(0);
  const key = JSON.stringify(filters);

  const base = useCallback(
    (offset: number): DiscoveryQuery => ({ ...(JSON.parse(key) as DiscoveryFilters), lat: location.lat, lng: location.lng, city: location.city, limit: pageSize, offset }),
    [key, location.lat, location.lng, location.city, pageSize],
  );

  const reload = useCallback(async () => {
    const id = ++callId.current;
    setLoading(true);
    setError(null);
    try {
      const res = await loadPage(base(0));
      if (id !== callId.current) return;
      setItems(res.items);
      setTotal(res.total);
      setFetched(res.fetched);
      setServerTotal(res.serverTotal);
    } catch (e) {
      console.error(e);
      if (id === callId.current) setError(e);
    } finally {
      if (id === callId.current) setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    reload();
  }, [reload]);

  const loadMore = useCallback(async () => {
    if (loadingMore) return;
    const id = callId.current;
    setLoadingMore(true);
    try {
      const res = await loadPage(base(fetched));
      if (id !== callId.current) return;
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.business.id));
        return [...prev, ...res.items.filter((i) => !seen.has(i.business.id))];
      });
      setTotal(res.total);
      // A page that came back empty ends paging, whatever the count said.
      setFetched((f) => (res.fetched ? f + res.fetched : Number.MAX_SAFE_INTEGER));
      setServerTotal(res.serverTotal);
    } catch (e) {
      console.error(e);
      if (id === callId.current) setError(e);
    } finally {
      setLoadingMore(false);
    }
  }, [base, fetched, loadingMore]);

  return { items, total, loading, loadingMore, hasMore: fetched < serverTotal, loadMore, error, reload };
}
