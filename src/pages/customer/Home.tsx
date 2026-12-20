import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Clock, MapPin, Search, Store } from 'lucide-react';
import { useBusinessSearch, type DiscoveryItem } from '@/lib/useDiscovery';
import { useCategories, useCityListing } from '@/lib/landingApi';
import { fetchFirstSlots, type FirstSlot } from '@/lib/api';
import { fetchUpcomingAppointment } from '@/lib/homeData';
import { formatDate, formatTime } from '@/lib/format';
import { isDemoBusiness } from '@/lib/demo';
import { isSlotToday } from '@/lib/firstSlot';
import { businessCover } from '@/lib/placeholderImages';
import { SECTORS, categorySector, type SectorId } from '@/lib/sectors';
import { isTestBusiness } from '@/lib/seo/config';
import { useAsync } from '@/lib/useAsync';
import { useFavorites } from '@/lib/useFavorites';
import { useAuth } from '@/contexts/AuthContext';
import { useUserLocation } from '@/contexts/LocationContext';
import { ErrorState } from '@/components/ui/Feedback';
import { SectorFilter } from '@/components/sector/SectorFilter';
import { HomeBusinessSection } from './HomeSections';
import { categoryName } from '@/i18n/categories';
import { dict, locale, tx } from '@/i18n/locale';
import { CITIES, DEFAULT_CITY, dativeTr, locativeQuestionTr, locativeTr } from '@/lib/seo/places';
import { sectorAnchorPath } from '@/lib/seo/pages/common';
import { heroCollageHtml } from '@/lib/seo/homeArt';
import { HOME_STYLES as H } from '@/lib/seo/homeStyles';
import { homeMeta } from '@/lib/seo/meta';
import { homeExtraBlocks, homeLead, homeSchemas, popularCategories } from '@/lib/seo/pages/home';
import { collageLinks, sectorItems } from '@/lib/seo/pages/sectorBlocks';
import { useSeo } from '@/lib/seo/useSeo';
import { Blocks } from '@/components/seo/Blocks';
import type { Block } from '@/lib/seo/blocks';
import { isNative } from '@/lib/platform';
import { NeighborhoodSection } from '@/components/home/NeighborhoodSection';
import { InstagramCard } from '@/components/InstagramFollow';

/** How many businesses the home page asks for; only bookable ones are listed (no sample or test businesses). */
const HOME_PAGE_SIZE = 36;
const MAX_BOOKABLE = 9;

/**
 * The blocks under the list that the app keeps: the common questions and the link to all of them.
 * How it works, the links to the city's service and area pages and the call to business owners are
 * the website's (search engines, new visitors).
 */
const APP_EXTRAS: ReadonlySet<Block['kind']> = new Set(['faq', 'notice']);

/** How often the first free times on the cards are refreshed while the page is visible. */
const SLOTS_REFRESH_MS = 5 * 60000;

export default function Home() {
  const { profile } = useAuth();
  const { location, hasChosen, hasArea } = useUserLocation();
  const categoriesQ = useCategories();
  const listingQ = useCityListing(DEFAULT_CITY.name);
  // One request feeds every list on the page, limited to the chosen city: nearest first when the
  // person's area is known, most booked otherwise (a city chosen as a whole has no "near").
  const discoveryQ = useBusinessSearch({ sort: hasArea ? 'mesafe' : 'populer' }, HOME_PAGE_SIZE);
  const inCity = discoveryQ.items;
  // The search, service and area links below lead to the city's own pages; only some cities have them.
  const pagesCity = CITIES.find((c) => c.name === location.city);
  const listable = useMemo(
    () => inCity.filter((i) => !isDemoBusiness(i.business) && !isTestBusiness(i.business.slug) && Number(i.business.min_price) > 0),
    [inCity],
  );
  const bookable = useMemo(() => listable.slice(0, MAX_BOOKABLE), [listable]);
  const upcomingQ = useAsync(() => fetchUpcomingAppointment(profile?.role === 'customer' ? profile.id : undefined), [profile?.id, profile?.role]);
  // Each card's first free time comes with the list (one first_free_slots request). Every 5 minutes
  // while the page is visible, and when it is shown again, only those times are asked for again,
  // quietly: the cards keep what they show until the answer arrives, and keep it if the request fails.
  const [freshSlots, setFreshSlots] = useState<{ of: DiscoveryItem[]; slots: Map<string, FirstSlot | null> } | null>(null);
  useEffect(() => {
    if (!bookable.length) return;
    const ids = bookable.map((i) => i.business.id);
    let live = true;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      fetchFirstSlots(ids)
        .then((found) => { if (live) setFreshSlots({ of: bookable, slots: new Map(ids.map((id) => [id, found.get(id) ?? null])) }); })
        .catch((e) => console.error(e));
    };
    const timer = window.setInterval(refresh, SLOTS_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [bookable]);
  const shown = useMemo(() => {
    if (freshSlots?.of !== bookable) return bookable;
    return bookable.map((i) => {
      const firstSlot = freshSlots.slots.get(i.business.id) ?? null;
      return { ...i, firstSlot, availableToday: isSlotToday(firstSlot) };
    });
  }, [bookable, freshSlots]);
  // "Mahallende neler var?" draws from the same list (all of it, not only the first nine), with the
  // refreshed first free times where the refresh covered the business.
  const nearby = useMemo(() => {
    if (freshSlots?.of !== bookable) return listable;
    return listable.map((i) => {
      if (!freshSlots.slots.has(i.business.id)) return i;
      const firstSlot = freshSlots.slots.get(i.business.id) ?? null;
      return { ...i, firstSlot, availableToday: isSlotToday(firstSlot) };
    });
  }, [listable, bookable, freshSlots]);
  const { ids, toggle } = useFavorites();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    navigate(`/ara${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`);
  };
  const shared = { favorites: ids, toggle, showDistance: hasArea, loading: discoveryQ.loading, error: discoveryQ.error, reload: discoveryQ.reload };
  const lang = locale();
  // The sector cards, how it works, links by service and area, the common questions and the call to
  // business owners: the same blocks (and structured data) the static home page carries.
  const extrasInput = useMemo(
    () => ({
      lang,
      city: DEFAULT_CITY,
      categories: (categoriesQ.data ?? []).map((c) => ({ id: c.id, slug: c.slug, name: categoryName(c), sector: c.sector })),
      businesses: listingQ.data,
      supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
    }),
    [lang, categoriesQ.data, listingQ.data],
  );
  const blocks = useMemo(() => homeExtraBlocks(extrasInput), [extrasInput]);
  // The photographs lead where the sector cards lead (an open sector's page, otherwise its part of /kategoriler).
  const collageHtml = useMemo(
    () => {
      const items = sectorItems(lang, extrasInput.city, extrasInput.businesses, extrasInput.categories);
      // Without city pages each photograph leads to its sector's part of the category list.
      return heroCollageHtml(lang, import.meta.env.BASE_URL, collageLinks(pagesCity ? items : items.map((item) => ({ ...item, path: undefined }))));
    },
    [lang, extrasInput, pagesCity],
  );
  // The collage is plain HTML: a click on one of its links is handed to the router, so the app does not reload.
  const openCollageLink = (event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[data-collage-link]');
    const href = link?.getAttribute('href');
    if (!href || !href.startsWith('/')) return;
    event.preventDefault();
    navigate(href);
  };
  // The bookable businesses are listed by the live section below, with their first free times; the
  // service and area links are about the pilot city, so they are left out for other cities.
  const extras = useMemo(
    () =>
      blocks.filter(
        (block) => block.kind !== 'sectors' && block.kind !== 'businesses' && (pagesCity || block.kind !== 'links') && (!isNative || APP_EXTRAS.has(block.kind)),
      ),
    [blocks, pagesCity],
  );
  const popular = useMemo(() => (pagesCity ? popularCategories(extrasInput) : []), [extrasInput, pagesCity]);
  useSeo(useMemo(() => ({ ...homeMeta(lang), jsonLd: [...(homeMeta(lang).jsonLd ?? []), ...homeSchemas(extrasInput)] }), [lang, extrasInput]));

  // The sector pills appear once the list spans more than one sector.
  const [sector, setSector] = useState<SectorId | null>(null);
  const listedSectors = useMemo(() => SECTORS.filter((s) => bookable.some((i) => categorySector(i.business.categories) === s.id)), [bookable]);
  // In a city without its own pages, the sector cards are open where the city has businesses of
  // that sector and lead to the sector's part of the category list. Until the list has answered,
  // the sectors open by default are shown as cards, so the block keeps its slim shape and height
  // (one row of cards and the "Yakında" line) and only its contents change when the answer comes.
  const sectorsLoading = discoveryQ.loading;
  const sectorBlocks = useMemo(() => {
    const own = blocks.filter((block) => block.kind === 'sectors');
    if (pagesCity) return own;
    const here = new Set(
      sectorsLoading
        ? own.flatMap((block) => (block.kind === 'sectors' ? block.items.filter((item) => item.path).map((item) => item.id) : []))
        : listedSectors.map((s) => s.id),
    );
    return own.map((block) =>
      block.kind !== 'sectors'
        ? block
        : {
            ...block,
            items: block.items.map((item) => ({
              ...item,
              path: here.has(item.id) ? sectorAnchorPath(item.id) : undefined,
              more: here.has(item.id) ? tx('Keşfet', 'Explore') : undefined,
              note: here.has(item.id) ? undefined : tx('Yakında', 'Coming soon'),
            })),
          },
    );
  }, [blocks, pagesCity, listedSectors, sectorsLoading]);
  // Nothing to book in the chosen city yet (the list answered and is empty).
  const cityEmpty = hasChosen && !discoveryQ.loading && !discoveryQ.error && !bookable.length;
  // "Bugün müsait olanlar": in the pilot city always (the static page shows it too); elsewhere only once
  // the list has answered with something to book, so the hero does not shrink when a city turns out empty.
  const showToday = pagesCity ? !cityEmpty : !discoveryQ.loading && !discoveryQ.error && bookable.length > 0;
  const activeSector = sector && listedSectors.some((s) => s.id === sector) ? sector : null;
  const listed = useMemo(() => (activeSector ? shown.filter((i) => categorySector(i.business.categories) === activeSector) : shown), [shown, activeSector]);

  const upcoming = upcomingQ.data;
  const upcomingCover = upcoming?.businesses ? businessCover(upcoming.businesses) : null;
  const firstName = profile?.full_name?.trim().split(/\s+/)[0];
  const searchLabel = tx('Hizmet veya işletme ara', 'Search services or businesses');

  return (
    <div className={H.page}>
      <section className={H.hero}>
        <div className="min-w-0">
          {firstName && <p className={H.greeting}>{tx(`Merhaba, ${firstName}`, `Hello, ${firstName}`)}</p>}
          <h1 className={H.title}>{tx('Randevunun', 'The new way')}<br />{tx('yeni yolu.', 'to book.')}</h1>
          <p className={H.lead}>{homeLead(lang, location.city, extrasInput.businesses, extrasInput.categories)}</p>
          <form onSubmit={submit} role="search" className={H.search}>
            <label className={H.searchField}>
              <Search className="h-[19px] w-[19px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <input type="search" aria-label={searchLabel} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchLabel} enterKeyHint="search" className={H.searchInput} />
            </label>
            <Link to="/konum" aria-label={tx(`Konum: ${location.label}. Değiştir`, `Location: ${location.label}. Change`)} className={H.searchPlace}>
              <MapPin className="h-[18px] w-[18px] shrink-0 text-mist-2" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">{location.label}</span>
            </Link>
            <button type="submit" className={H.searchButton}>{tx('Ara', 'Search')}</button>
          </form>
          <Link to="/konum" className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm text-mist sm:hidden">
            <MapPin className="h-4 w-4 shrink-0 text-mist-2" strokeWidth={1.75} aria-hidden="true" />
            {hasChosen ? location.label : tx('Şehrinizi seçin', 'Choose your city')}
            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
          {/* A shortcut to what can still be booked today, then the city's most searched services. */}
          {(showToday || popular.length > 0) && (
            <ul className={H.popular} aria-label={tx('Çok arananlar', 'Popular searches')}>
              {showToday && (
                <li>
                  <Link to="/ara?gun=bugun" className={`${H.popularChip} gap-1.5`}>
                    <Clock className="h-4 w-4 shrink-0 text-success-300" strokeWidth={2} aria-hidden="true" />
                    {tx('Bugün müsait olanlar', 'Available today')}
                  </Link>
                </li>
              )}
              {popular.map((link) => (
                <li key={link.path}><Link to={link.path} className={H.popularChip}>{link.label}</Link></li>
              ))}
            </ul>
          )}
        </div>
        {/* A fixed illustration built from constants (src/lib/seo/homeArt.ts); it carries no user data. */}
        <div className={H.collage} aria-hidden="true" onClick={openCollageLink} dangerouslySetInnerHTML={{ __html: collageHtml }} />
      </section>

      {profile?.role === 'customer' && (upcomingQ.loading ? <div className="skeleton h-[76px] !rounded-2xl" aria-label={tx('Yaklaşan randevu yükleniyor', 'Loading your upcoming booking')} /> : upcomingQ.error ? <ErrorState message={tx('Yaklaşan randevunuz şu anda yüklenemedi.', 'Your upcoming booking could not be loaded right now.')} onRetry={upcomingQ.reload} /> : upcoming && (
        <section aria-label={tx('Yaklaşan randevunuz', 'Your upcoming booking')}>
          <Link to="/randevularim" className="flex items-center gap-3.5 rounded-2xl bg-band p-3 pr-4 text-band-fg sm:p-4 sm:pr-5">
            {upcomingCover?.src && !upcomingCover.placeholder && <img src={upcomingCover.src} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-xl object-cover sm:h-14 sm:w-14" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold leading-4 text-band-sub">{tx('Yaklaşan randevunuz', 'Your upcoming booking')} · {dict().appointmentStatus[upcoming.status]}</span>
              <span className="mt-0.5 block truncate text-[15px] font-bold leading-[21px] sm:text-base">{[upcoming.service_name, upcoming.businesses?.name].filter(Boolean).join(' · ')}</span>
              <span className="block truncate text-[13px] leading-[18px] tabular-nums text-band-sub sm:text-sm">{[`${formatDate(upcoming.starts_at, { day: 'numeric', month: 'long', weekday: 'short' })} ${formatTime(upcoming.starts_at)}`, upcoming.employee_name, upcoming.businesses?.district].filter(Boolean).join(' · ')}</span>
            </span>
            <ArrowRight className="h-[18px] w-[18px] shrink-0 text-band-sub" aria-hidden="true" />
          </Link>
        </section>
      ))}

      {/* What is within walking distance of the person's area; without an area it asks for one. */}
      {!cityEmpty && <NeighborhoodSection items={nearby} loading={discoveryQ.loading} />}

      {/* In a city with nothing to book yet every sector would say "Yakında"; the note below explains instead. */}
      {cityEmpty ? (
        <CityComingSoon city={location.city} />
      ) : (
        <>
          <Blocks blocks={sectorBlocks} />
          <HomeBusinessSection
            {...shared}
            soft
            items={listed}
            title={tx(`${locativeTr(location.city)} randevu alabileceğiniz işletmeler`, `Businesses you can book in ${location.city}`)}
            href="/ara"
            filter={listedSectors.length > 1 ? <SectorFilter value={activeSector} onChange={setSector} sectors={listedSectors} className="-mx-4 mt-5 px-4 sm:mx-0 sm:px-0" /> : undefined}
          />
        </>
      )}

      <Blocks blocks={extras} />
      {isNative && <InstagramCard />}
    </div>
  );
}

/** In place of the business list, for a chosen city that has no bookable business yet. */
function CityComingSoon({ city }: { city: string }) {
  return (
    <section aria-labelledby="city-soon-title" className="overflow-hidden rounded-[28px] bg-soft px-6 py-10 sm:px-12 sm:py-14">
      <p className="text-[13px] font-semibold text-mist">{tx('Seçtiğiniz şehir', 'Your city')} · {city}</p>
      <h2 id="city-soon-title" className="mt-2 max-w-xl font-display text-[28px] font-semibold leading-[1.12] tracking-[-0.02em] text-white sm:text-[36px]">
        {tx(`Rango ${dativeTr(city)} yeni geliyor.`, `Rango is just arriving in ${city}.`)}
      </h2>
      <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-mist">
        {tx(
          `${locativeTr(city)} henüz Rango’dan randevu alınabilen bir işletme yok. İşletmeler katıldıkça burada, şehrinize göre listelenecek.`,
          `There is no business in ${city} you can book on Rango yet. As businesses join, they will be listed here for your city.`,
        )}
      </p>
      <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
        <Link to="/isletmeler-icin" className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-6 text-[15px] font-semibold text-primary-fg transition-colors hover:bg-primary/90">
          <Store className="h-[18px] w-[18px]" aria-hidden="true" />
          {tx(`İşletmeniz ${locativeQuestionTr(city)}? Katılın`, `Business in ${city}? Join`)}
        </Link>
        <Link to="/konum" className="inline-flex h-12 items-center justify-center gap-1.5 rounded-full px-5 text-[15px] font-semibold text-white transition-colors hover:bg-coal">
          {tx('Başka bir şehir seçin', 'Choose another city')}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
