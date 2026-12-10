import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, MapPin, Search } from 'lucide-react';
import { useBusinessSearch } from '@/lib/useDiscovery';
import { useCategories, useCityListing } from '@/lib/landingApi';
import { checkTodayAvailability, fetchUpcomingAppointment } from '@/lib/homeData';
import { formatDate, formatTime } from '@/lib/format';
import { isDemoBusiness } from '@/lib/demo';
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
import { DEFAULT_CITY, locativeTr } from '@/lib/seo/places';
import { heroCollageHtml } from '@/lib/seo/homeArt';
import { HOME_STYLES as H } from '@/lib/seo/homeStyles';
import { homeMeta } from '@/lib/seo/meta';
import { homeExtraBlocks, homeLead, homeSchemas, popularCategories } from '@/lib/seo/pages/home';
import { collageLinks, sectorItems } from '@/lib/seo/pages/sectorBlocks';
import { useSeo } from '@/lib/seo/useSeo';
import { Blocks } from '@/components/seo/Blocks';

/** How many businesses the home page asks for; it shows the bookable ones first and a few samples after them. */
const HOME_PAGE_SIZE = 36;
const MAX_BOOKABLE = 9;
const MAX_SAMPLES = 6;

export default function Home() {
  const { profile } = useAuth();
  const { location, hasChosen } = useUserLocation();
  const categoriesQ = useCategories();
  const listingQ = useCityListing(DEFAULT_CITY.name);
  // One request feeds every list on the page: nearest first once a location is chosen, most booked otherwise.
  const discoveryQ = useBusinessSearch({ sort: hasChosen ? 'mesafe' : 'populer' }, HOME_PAGE_SIZE);
  // Discovery is not limited to a city; the sections below are titled with the chosen one, so keep to it.
  const inCity = useMemo(() => discoveryQ.items.filter((i) => (i.business.city || 'İzmir') === location.city), [discoveryQ.items, location.city]);
  const bookable = useMemo(
    () => inCity.filter((i) => !isDemoBusiness(i.business) && !isTestBusiness(i.business.slug) && Number(i.business.min_price) > 0).slice(0, MAX_BOOKABLE),
    [inCity],
  );
  const samples = useMemo(() => inCity.filter((i) => isDemoBusiness(i.business)).slice(0, MAX_SAMPLES), [inCity]);
  const upcomingQ = useAsync(() => fetchUpcomingAppointment(profile?.role === 'customer' ? profile.id : undefined), [profile?.id, profile?.role]);
  const [availabilityVersion, setAvailabilityVersion] = useState(0);
  useEffect(() => {
    // Refresh "free today" every 5 minutes, and only while the tab is visible (each refresh costs slot RPCs).
    const refresh = () => { if (document.visibilityState === 'visible') setAvailabilityVersion((v) => v + 1); };
    const timer = window.setInterval(refresh, 300000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  // Today's next free times, shown on the card of each bookable business that still has one.
  const availabilityQ = useAsync(async () => (discoveryQ.loading ? null : checkTodayAvailability(bookable.filter((i) => i.availableToday))), [bookable, discoveryQ.loading, availabilityVersion]);
  const { ids, toggle } = useFavorites();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    navigate(`/ara${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`);
  };
  const shared = { favorites: ids, toggle, showDistance: hasChosen, loading: discoveryQ.loading, error: discoveryQ.error, reload: discoveryQ.reload };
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
    () => heroCollageHtml(lang, import.meta.env.BASE_URL, collageLinks(sectorItems(lang, extrasInput.city, extrasInput.businesses, extrasInput.categories))),
    [lang, extrasInput],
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
  const sectorBlocks = useMemo(() => blocks.filter((block) => block.kind === 'sectors'), [blocks]);
  // The bookable businesses are listed by the live section below, with today's free times.
  const extras = useMemo(() => blocks.filter((block) => block.kind !== 'sectors' && block.kind !== 'businesses'), [blocks]);
  const popular = useMemo(() => popularCategories(extrasInput), [extrasInput]);
  useSeo(useMemo(() => ({ ...homeMeta(lang), jsonLd: [...(homeMeta(lang).jsonLd ?? []), ...homeSchemas(extrasInput)] }), [lang, extrasInput]));

  // The sector pills appear once the list spans more than one sector.
  const [sector, setSector] = useState<SectorId | null>(null);
  const listedSectors = useMemo(() => SECTORS.filter((s) => bookable.some((i) => categorySector(i.business.categories) === s.id)), [bookable]);
  const activeSector = sector && listedSectors.some((s) => s.id === sector) ? sector : null;
  const listed = useMemo(() => (activeSector ? bookable.filter((i) => categorySector(i.business.categories) === activeSector) : bookable), [bookable, activeSector]);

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
            {hasChosen ? location.label : tx('Yakınınızdaki işletmeler için konum seçin', 'Choose a location to see businesses near you')}
            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
          {popular.length > 0 && (
            <ul className={H.popular} aria-label={tx('Çok arananlar', 'Popular searches')}>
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

      <Blocks blocks={sectorBlocks} />

      <HomeBusinessSection
        {...shared}
        soft
        items={listed}
        availability={availabilityQ.data ?? undefined}
        title={tx(`${locativeTr(location.city)} randevu alabileceğiniz işletmeler`, `Businesses you can book in ${location.city}`)}
        href="/ara"
        filter={listedSectors.length > 1 ? <SectorFilter value={activeSector} onChange={setSector} sectors={listedSectors} className="-mx-4 mt-5 px-4 sm:mx-0 sm:px-0" /> : undefined}
      />
      <HomeBusinessSection {...shared} items={samples} quiet title={tx('Örnek profiller', 'Sample profiles')} description={tx('Bir işletme sayfasının Rango’da nasıl göründüğünü gösteren örnekler. Bu profillerden randevu alınamaz.', 'Examples of how a business page looks on Rango. These profiles cannot be booked.')} />

      <Blocks blocks={extras} />
    </div>
  );
}
