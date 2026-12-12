import { useLayoutEffect, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useCategories, useCityListing } from '@/lib/landingApi';
import { ErrorState } from '@/components/ui/Feedback';
import { categoryDescription, categoryName } from '@/i18n/categories';
import { locale } from '@/i18n/locale';
import { categoriesMeta } from '@/lib/seo/meta';
import { CATEGORIES_STYLES as C } from '@/lib/seo/homeStyles';
import { inCategory, isBookable, isLandingIndexable } from '@/lib/seo/listing';
import { categoriesPageModel } from '@/lib/seo/pages/categories';
import { useSeo } from '@/lib/seo/useSeo';
import { scrollToHash } from '@/lib/scroll';
import { CITIES, slugifyTr, type PlaceCity } from '@/lib/seo/places';
import { useUserLocation } from '@/contexts/LocationContext';

/** Every category under its sector. The static page (seo/prerender.ts) draws the same model. */
export default function Categories() {
  // Both are known at once when the page was opened as static HTML (embedded data), so the
  // list appears without a loading state.
  const { data, loading, error, reload } = useCategories();
  // The chosen city's businesses. Cities with their own pages link to them; elsewhere a category
  // leads to the search, which lists the chosen city.
  const { location } = useUserLocation();
  const pagesCity = CITIES.find((c) => c.name === location.city);
  const city: PlaceCity = useMemo(() => pagesCity ?? { name: location.city, slug: slugifyTr(location.city), districts: [] }, [pagesCity, location.city]);
  const listingQ = useCityListing(city.name);
  const lang = locale();
  const categories = useMemo(() => (data ?? []).map((c) => ({ id: c.id, slug: c.slug, name: categoryName(c), description: categoryDescription(c), sector: c.sector })), [data]);
  const page = useMemo(() => {
    const model = categoriesPageModel(lang, city, categories, listingQ.data);
    if (pagesCity) return model;
    return {
      ...model,
      groups: model.groups.map((g) => ({
        sector: { ...g.sector, path: undefined, more: undefined },
        categories: g.categories.map((entry) => ({ ...entry, path: `/ara?kategori=${encodeURIComponent(entry.slug)}` })),
      })),
    };
  }, [lang, city, pagesCity, categories, listingQ.data]);
  const meta = useMemo(() => {
    if (!data) return null;
    // The structured list names only the categories whose own page may be indexed.
    const bookable = (listingQ.data ?? []).filter(isBookable);
    const indexable = categories.filter((c) => isLandingIndexable('cityCategory', bookable.filter((b) => inCategory(b, c.slug, categories)).length));
    return categoriesMeta(lang, indexable);
  }, [data, categories, listingQ.data, lang]);
  useSeo(meta);

  // "/kategoriler#saglik" opens at that sector, also when the list is drawn after the page has loaded.
  // Before the browser paints, so the page is not shown at another place first (ScrollToTop).
  const { hash } = useLocation();
  useLayoutEffect(() => {
    if (!hash || loading) return;
    scrollToHash(hash);
  }, [hash, loading]);

  return (
    <div className={C.page}>
      <h1 className={C.title}>{page.title}</h1>
      <p className={C.lead}>{page.lead}</p>

      {error ? (
        <div className="mt-8"><ErrorState onRetry={reload} error={error} /></div>
      ) : (
        <div className={C.groups}>
          {page.groups.map(({ sector, categories: entries }) => (
            <section key={sector.id} id={sector.id} data-sector={sector.id} className={C.group} aria-label={sector.name}>
              <div className={C.sector}>
                <img src={sector.image.src} alt="" width={640} height={427} loading="lazy" decoding="async" className={C.sectorImage} />
                <div className={C.sectorCopy}>
                  <h2 className={C.sectorName}>{sector.name}</h2>
                  {sector.text && <p className={C.sectorText}>{sector.text}</p>}
                </div>
                {sector.path ? (
                  <Link to={sector.path} className={C.sectorMore} aria-label={`${sector.name}: ${sector.more}`}>{sector.more}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
                ) : (
                  sector.note && <span className={C.sectorNote}>{sector.note}</span>
                )}
              </div>
              {loading && sector.id === 'guzellik' ? (
                <ul className={C.list}>
                  {Array.from({ length: 6 }).map((_, i) => <li key={i} className="border-b border-line py-4"><div className="skeleton h-12" /></li>)}
                </ul>
              ) : entries.length > 0 && (
                <ul className={C.list}>
                  {entries.map((entry) => (
                    <li key={entry.slug}>
                      <Link to={entry.path} className={C.item}>
                        <span className="min-w-0">
                          <span className={C.itemName}>{entry.name}</span>
                          {entry.description && <span className={C.itemText}>{entry.description}</span>}
                          <span className={C.itemDetail}>
                            {entry.count ? (
                              <>
                                <span className={C.itemCount}>{entry.count}</span>
                                {entry.priceFrom && <> · {entry.priceFrom}</>}
                              </>
                            ) : (
                              entry.note
                            )}
                          </span>
                        </span>
                        <ArrowRight className={C.itemArrow} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
