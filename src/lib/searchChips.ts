/**
 * The category chips on the search page (/ara): only categories in which the visitor can find something.
 *
 * - With a search text: the categories (primary and extra) of the businesses that match it in the
 *   chosen city, from one light search without the page's other filters, kept for this visit. So
 *   "Saç kesimi" offers Kuaför and Berber, never Matematik.
 * - Without a search text, or when the text matches nothing: the categories that have a bookable
 *   business in the city (the city listing the home and category pages use too).
 * - The chosen category is always there, so it can be turned off.
 *
 * While this is being worked out only the chosen category is shown (not every category for a
 * moment), and `loading` is true so the page keeps the row's place instead of moving what is under it. If the city listing cannot be read, every category of the open sectors is offered, so
 * the row is never left empty by mistake.
 */
import { useMemo } from 'react';
import { searchBusinesses } from '@/lib/api';
import { useCityListing } from '@/lib/landingApi';
import { useCached } from '@/lib/useCached';
import { buildFacets, categorySlugsOf } from '@/lib/seo/listing';
import { CITIES, slugifyTr, type PlaceCity } from '@/lib/seo/places';
import { categorySector, sectorStatuses } from '@/lib/sectors';
import { foldSearch } from '@/lib/serviceCategories';
import type { Business, Category } from '@/lib/types';

type CategoryOwner = Pick<Business, 'categories' | 'extra_category_ids'>;

/** How many matching businesses the chips are worked out from. */
const MATCH_LIMIT = 50;

/** The categories (as on the businesses) of what a search text finds in a city, without any other filter. */
async function fetchMatchingBusinesses(query: string, city: string): Promise<CategoryOwner[]> {
  const page = await searchBusinesses({ query, city, limit: MATCH_LIMIT, sort: 'populer' });
  return page.rows.map(({ business: b }) => ({ categories: b.categories, extra_category_ids: b.extra_category_ids }));
}

/**
 * The chips, in the categories' own order: the selected category and those in `slugs`. With `slugs`
 * null (nothing could be read) every category of an open sector.
 */
export function chipCategories<C extends Pick<Category, 'slug' | 'sector'>>(categories: readonly C[], selected: string, slugs: ReadonlySet<string> | null): C[] {
  const status = sectorStatuses(null);
  return categories.filter((c) => c.slug === selected || (slugs ? slugs.has(c.slug) : status[categorySector(c)] === 'open'));
}

/** The category chips for a search in `city` (a name from src/lib/cities.ts). */
export function useSearchChips(
  categories: readonly Category[],
  { query, selected, city }: { query: string; selected: string; city: string },
): { chips: Category[]; loading: boolean } {
  const q = query.trim();
  const matches = useCached(`search-chips:${city}:${foldSearch(q)}`, () => (q ? fetchMatchingBusinesses(q, city) : Promise.resolve([] as CategoryOwner[])));
  const listing = useCityListing(city);

  return useMemo(() => {
    const none = new Set<string>();
    if (q) {
      if (matches.loading) return { chips: chipCategories(categories, selected, none), loading: true };
      // A failed request counts as no match: the city's categories are offered instead.
      if (matches.data?.length) return { chips: chipCategories(categories, selected, new Set(matches.data.flatMap((b) => categorySlugsOf(b, categories)))), loading: false };
    }
    if (listing.loading) return { chips: chipCategories(categories, selected, none), loading: true };
    if (!listing.data) return { chips: chipCategories(categories, selected, null), loading: false };
    const place: PlaceCity = CITIES.find((c) => c.name === city) ?? { name: city, slug: slugifyTr(city), districts: [] };
    const counts = buildFacets(place, listing.data, categories).byCategory;
    return { chips: chipCategories(categories, selected, new Set([...counts].filter(([, n]) => n > 0).map(([slug]) => slug))), loading: false };
  }, [q, matches.loading, matches.data, listing.loading, listing.data, categories, selected, city]);
}
