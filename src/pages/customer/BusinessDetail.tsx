import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, CalendarClock, ChevronLeft, ChevronRight, Clock, Heart, MapPin, MessageSquare, Navigation, Share2, ShieldCheck, Star, Store, X } from 'lucide-react';
import { fetchBusinessDetail, fetchBusinessReviews, fetchFirstSlots, type FirstSlot } from '@/lib/api';
import { fetchServicePrices } from '@/lib/pricing';
import { fetchBusinessWorks, type BusinessWork } from '@/lib/works';
import type { ServicePrice } from '@/lib/types';
import { useCached } from '@/lib/useCached';
import { useCategories } from '@/lib/landingApi';
import type { Category } from '@/lib/types';
import { prerendered } from '@/lib/prerenderData';
import { useFavorites } from '@/lib/useFavorites';
import { formatDuration, formatRelative, formatTRY, isoWeekday, dateKey, shortTime } from '@/lib/format';
import { cartBlock, cartParam, cartTotals, packageOffer } from '@/lib/cart';
import { hasTimeLeftToday, isOpenNow } from '@/lib/hours';
import { firstSlotStatus, slotLabel, upcomingSlots } from '@/lib/firstSlot';
import { distanceKm, formatDistance } from '@/lib/geo';
import { fullAddress, hasExactPin } from '@/lib/maps';
import { isDemoBusiness } from '@/lib/demo';
import { safeImageUrl } from '@/lib/safeUrl';
import { leadPhoto } from '@/lib/sectorCovers';
import { categoryName } from '@/i18n/categories';
import { businessCover, businessOwnPhotos } from '@/lib/placeholderImages';
import { PlaceholderTag } from '@/components/ui/PlaceholderTag';
import { publicUrl, shareLink } from '@/lib/platform';
import { useUserLocation } from '@/contexts/LocationContext';
import { useToast } from '@/contexts/ToastContext';
import { useT } from '@/i18n/I18nProvider';
import { DirectionsButton } from '@/components/DirectionsSheet';
import { ServiceMenu } from '@/components/ServiceMenu';
import { PackageOfferBanner } from '@/components/PackageOffer';
import { Avatar, Segmented, Stars } from '@/components/ui/Brand';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, PageLoader } from '@/components/ui/Feedback';
import { locale, tx } from '@/i18n/locale';
import { businessMeta } from '@/lib/seo/meta';
import { cityCategoryPath, cityPath, pagesCityOf } from '@/lib/seo/places';
import { Blocks } from '@/components/seo/Blocks';
import { ReportButton } from '@/components/ReportContent';
import { useAuth } from '@/contexts/AuthContext';
import { useSeo } from '@/lib/seo/useSeo';
import { customerStickyBar } from '@/components/layout/tabBar';

type Tab = 'services' | 'works' | 'staff' | 'reviews' | 'info';

const heroButton = 'relative flex h-10 w-10 items-center justify-center rounded-full bg-[#fff]/90 text-[#0a0a0a] shadow-sm backdrop-blur-sm transition-colors before:absolute before:-inset-1 hover:bg-[#fff]';
/**
 * The small "Şikâyet et" link under a review and on the business's reply: 44px tall to the touch, with
 * negative margins that keep it taking 20px of the layout (as the 32px default did).
 */
const reportLink = '-my-3 inline-flex min-h-11 items-center gap-1 text-[11px] text-mist-2 transition-colors hover:text-white';

/** Colour of the availability line, as on the business cards. */
const SLOT_TONE = { free: 'text-success-300', later: 'text-mist', none: 'text-mist-2' } as const;

/** The business's own first photo (never a ready-made sector cover), for share previews and structured data. */
function ownPhoto(b: Parameters<typeof leadPhoto>[0]): string | undefined {
  const photo = leadPhoto(b, import.meta.env.VITE_SUPABASE_URL as string | undefined, import.meta.env.DEV);
  return photo.placeholder ? undefined : photo.src;
}

export default function BusinessDetail() {
  const t = useT();
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { profile } = useAuth();
  const { location, hasArea } = useUserLocation();
  const { ids, toggle } = useFavorites();
  const [tab, setTab] = useState<Tab>('services');
  const tabsRef = useRef<HTMLDivElement>(null);
  /** Index of the work photo opened large; null while closed. */
  const [openWork, setOpenWork] = useState<number | null>(null);
  const [photo, setPhoto] = useState(0);
  /** The cart: ids of the services added on this page, booked together in one appointment. */
  const [cart, setCart] = useState<string[]>([]);
  /** Packages whose offer the customer closed: not suggested again during this visit. */
  const [dismissedOffers, setDismissedOffers] = useState<ReadonlySet<string>>(() => new Set());
  /** The business's first free time (first_free_slots), with the business it is for; unset while unknown. */
  const [first, setFirst] = useState<{ id: string; slot: FirstSlot | null }>();
  // Resolves the business's extra categories (stored as ids) to names and slugs.
  const categoriesQ = useCategories();

  // A page published as static HTML embeds its data, so the app shows the business at once
  // instead of a spinner; it is always refreshed from the server (ttl 0) because prices and
  // hours must be current.
  const { data, loading, error, reload } = useCached(
    `business:${slug}`,
    async () => {
      const detail = await fetchBusinessDetail(slug);
      if (!detail) return null;
      // Campaign prices fall back to the normal prices (empty map) when they cannot be loaded.
      // Work photos are optional: the page is shown without them when they cannot be loaded.
      const [reviews, prices, works] = await Promise.all([
        fetchBusinessReviews(detail.business.id),
        fetchServicePrices(detail.business.id),
        fetchBusinessWorks(detail.business.id).catch(() => [] as BusinessWork[]),
      ]);
      return { ...detail, reviews, prices, works };
    },
    {
      ttl: 0,
      seed: () => {
        const embedded = prerendered('business');
        if (!embedded || embedded.slug !== slug || !embedded.business) return undefined;
        // The embedded data has no service headings or campaign prices: the flat list shows until the refresh.
        return { business: embedded.business, services: embedded.services ?? [], employees: embedded.employees ?? [], hours: embedded.hours ?? [], categories: [], reviews: embedded.reviews ?? [], prices: new Map<string, ServicePrice>(), works: [] as BusinessWork[] };
      },
    },
  );

  const bizId = data?.business.id;
  const sample = isDemoBusiness(data?.business);
  useEffect(() => {
    if (!bizId || sample) return;
    let active = true;
    const load = () =>
      fetchFirstSlots([bizId])
        .then((slots) => active && setFirst({ id: bizId, slot: slots.get(bizId) ?? null }))
        // Not available yet (database not updated) or a network error: the working-hours text stays.
        .catch((err: unknown) => console.error(err));
    load();
    // A page left open in another tab is refreshed when the visitor comes back to it.
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [bizId, sample]);

  // A missing business answers 200 (single-page app), so it is explicitly kept out of search results.
  useSeo(
    loading || error
      ? null
      : data
        ? businessMeta(locale(), data.business, data.services, data.hours, categoryName(data.business.categories), { photo: ownPhoto(data.business), reviews: data.reviews })
        : { title: `${tx('İşletme bulunamadı', 'Business not found')} | Rango`, description: tx('Aradığınız işletme yayından kaldırılmış olabilir.', 'The business you are looking for may have been removed.'), path: `/i/${slug}`, noindex: true },
  );

  if (loading) return <PageLoader />;
  // Raw backend details only in development; visitors see the Turkish message.
  if (error) return <ErrorState onRetry={reload} error={import.meta.env.DEV ? error : undefined} />;
  if (!data) {
    return <EmptyState icon={<Store className="h-6 w-6" />} title={tx('İşletme bulunamadı', 'Business not found')} text={tx('Aradığınız işletme yayından kaldırılmış olabilir.', 'The business you are looking for may have been removed.')} action={<Button onClick={() => navigate('/ara')}>{tx('İşletmeleri keşfet', 'Discover businesses')}</Button>} />;
  }

  const { business: b, services, employees, hours, reviews, categories, prices } = data;
  // Only pictures stored in this project's own bucket are shown.
  const works = data.works.flatMap((w) => {
    const src = safeImageUrl(w.image_url);
    return src ? [{ id: w.id, caption: w.caption, src }] : [];
  });
  const shownWork = openWork === null ? undefined : works[openWork];
  const demo = isDemoBusiness(b);
  // The owner viewing their own page: no "Report" on their own business or replies.
  const ownBusiness = !!profile && !!b.owner_id && profile.id === b.owner_id;
  // A profile can be booked once it is a real business that lists at least one service.
  const bookable = !demo && services.length > 0;
  // The business's own photos (stock photos do not count); without any, a labelled sector photo instead
  // of an empty header. Same rule as the cards and the static page (sectorCovers.ts coverChoice), so the
  // header does not change once the page has loaded; work photos are in the "Çalışmalar" tab.
  const ownPhotos = businessOwnPhotos(b);
  const placeholderPhoto = ownPhotos.length === 0;
  const photos = placeholderPhoto ? [businessCover(b).src] : ownPhotos;
  const shownPhoto = photo < photos.length ? photo : 0;
  const categoryLabel = categoryName(b.categories);
  const photoAlt = [b.name, [b.district, categoryLabel].filter(Boolean).join(' ')].filter(Boolean).join(' – ');
  // City and category links only while the business's city has its own pages (places.ts).
  const pageCity = pagesCityOf(b.city);
  const categoryHref = pageCity && b.categories?.slug ? cityCategoryPath(pageCity, b.categories.slug) : null;
  const extraCategories = (b.extra_category_ids ?? [])
    .map((id) => categoriesQ.data?.find((c) => c.id === id))
    .filter((c): c is Category => !!c);
  const crumbs = [
    { name: 'Rango', path: '/' },
    ...(pageCity ? [{ name: pageCity.name, path: cityPath(pageCity) }] : []),
    ...(categoryHref ? [{ name: categoryLabel, path: categoryHref }] : []),
    { name: b.name },
  ];
  const todayWd = isoWeekday(dateKey());
  const todayH = hours.find((h) => h.weekday === todayWd);
  const open = isOpenNow(todayH);
  // The real first free time replaces "Şu an açık" when it is known.
  const firstSlot = first?.id === b.id ? first.slot : undefined;
  const slotStatus = demo ? null : firstSlotStatus(firstSlot, { worksToday: open || hasTimeLeftToday(todayH, 0) });
  const nextFree = firstSlot ? upcomingSlots(firstSlot)[0] : undefined;
  const firstService = firstSlot && services.find((s) => s.id === firstSlot.serviceId);
  // "İlk müsait saat" opens the booking summary for that service and time, with any specialist
  // (BookingWizard checks the time again and says so if it was taken meanwhile).
  const firstFree = bookable && nextFree && firstService
    ? { label: `${slotLabel(nextFree)} · ${firstService.name}`, href: `/i/${b.slug}/randevu?hizmet=${firstService.id}&personel=farketmez&saat=${encodeURIComponent(nextFree)}&adim=3` }
    : null;
  const fav = ids.has(b.id);
  // Only services that are still on the page count (the list can change on a reload).
  const cartServices = cart.flatMap((id) => services.find((s) => s.id === id) ?? []);
  const cartIds = cartServices.map((s) => s.id);
  const totals = cartTotals(cartServices, prices);
  const toggleCart = (id: string) => setCart((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  // A cheaper package for what is in the cart (or a service the package in the cart already includes).
  const offer = demo ? null : packageOffer(cartIds, services, prices, employees, dismissedOffers);
  const acceptOffer = () => {
    if (!offer) return;
    setCart(offer.nextIds);
    const removed = offer.removes.map((s) => s.name).join(', ');
    toast(offer.inCart ? tx(`${removed} sepetten çıkarıldı.`, `${removed} removed from your cart.`) : tx(`Sepetiniz “${offer.pkg.name}” ile güncellendi.`, `Your cart now has “${offer.pkg.name}”.`), 'success');
  };
  const dismissOffer = () => offer && setDismissedOffers((d) => new Set(d).add(offer.pkg.id));
  const cartLabel = tx(`${totals.count} hizmet · ${formatDuration(totals.duration)}`, `${totals.count} ${totals.count === 1 ? 'service' : 'services'} · ${formatDuration(totals.duration)}`);
  /** Opens the booking steps: with the cart if there is one, otherwise at the service list. */
  const book = () => {
    if (demo) return;
    navigate(`/i/${b.slug}/randevu${cartIds.length ? `?hizmet=${cartParam(cartIds)}` : ''}`);
  };
  const goBack = () => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate('/kesfet', { replace: true }));
  /** The rating line: opens the reviews tab and brings the tabs into view. */
  const showReviews = () => {
    setTab('reviews');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // A frame later, once the reviews panel has replaced the (longer) services: the page height changes with the tab.
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }));
  };
  const depositLabel = b.deposit_type === 'percentage' ? `%${Number(b.deposit_value)}` : formatTRY(b.deposit_value);
  const address = fullAddress(b);
  const distance = hasArea && b.latitude != null && b.longitude != null ? formatDistance(distanceKm(location.lat, location.lng, b.latitude, b.longitude)) : null;

  const share = async () => {
    // In the app window.location is https://localhost, so share the public site address.
    const url = publicUrl(window.location.pathname + window.location.search);
    try {
      if ((await shareLink(b.name, url)) === 'copied') toast(tx('Bağlantı kopyalandı', 'Link copied'), 'success');
    } catch {
      /* user dismissed share sheet */
    }
  };

  return (
    <div>
      <div className="relative -mx-4 -mt-6 sm:mx-0 sm:mt-0">
        <div data-business-photos className="relative aspect-[4/3] overflow-hidden sm:aspect-[21/9] sm:rounded-3xl">
          {photos.map((src, i) => (
            <img key={src + i} src={src} alt={i === 0 ? photoAlt : `${photoAlt} (${i + 1})`} loading={i === 0 ? 'eager' : 'lazy'} fetchPriority={i === 0 ? 'high' : 'auto'} decoding="async" className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${i === shownPhoto ? 'opacity-100' : 'opacity-0'}`} />
          ))}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/35 to-transparent" />
          {placeholderPhoto && <PlaceholderTag className="bottom-4 left-4" />}
          {/* The ::before of each 40px button makes it a 48px touch target; Paylaş and Favori are 8px apart, so theirs just meet. */}
          <div className="absolute inset-x-4 top-4 flex justify-between">
            <button onClick={goBack} className={heroButton} aria-label={t.common.back}>
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="flex gap-2">
              <button onClick={share} className={heroButton} aria-label={tx('Paylaş', 'Share')}>
                <Share2 className="h-4 w-4" />
              </button>
              <button onClick={() => toggle(b.id)} className={heroButton} aria-label={fav ? tx('Favorilerden çıkar', 'Remove from favourites') : tx('Favorilere ekle', 'Add to favourites')} aria-pressed={fav}>
                <Heart className={`h-4 w-4 ${fav ? 'fill-[#e11d48] text-[#e11d48]' : ''}`} strokeWidth={1.9} />
              </button>
            </div>
          </div>
          {photos.length > 1 && (
            // The dots stay 6px, but each one's ::before is a 44px tall strip (down to the photo's bottom edge) that takes
            // half of the gap on each side, so neighbours never overlap; the outer two also reach 16px outwards.
            <div className="absolute bottom-4 right-4 flex gap-1.5">
              {photos.map((_, i) => (
                <button key={i} onClick={() => setPhoto(i)} aria-label={tx(`Fotoğraf ${i + 1}`, `Photo ${i + 1}`)} className={`relative h-1.5 rounded-full transition-all before:absolute before:-inset-x-[3px] before:-bottom-4 before:-top-[22px] first:before:-left-4 last:before:-right-4 ${i === shownPhoto ? 'w-6 bg-[#fff]' : 'w-1.5 bg-[#fff]/55'}`} />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <div>
            <div className="mb-4"><Blocks blocks={[{ kind: 'breadcrumb', items: crumbs }]} /></div>
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-mist">
              {categoryHref ? <Link to={categoryHref} className="hover:underline">{categoryLabel}</Link> : categoryLabel}
              {extraCategories.map((c) => (
                <Fragment key={c.id}>
                  <span className="text-mist-3">·</span>
                  {pageCity ? <Link to={cityCategoryPath(pageCity, c.slug)} className="hover:underline">{categoryName(c)}</Link> : categoryName(c)}
                </Fragment>
              ))}
              <span className="text-mist-3">·</span>
              <span>{t.genderFocus[b.gender_focus]}</span>
            </div>
            <h1 className="mt-2 flex items-center gap-2.5 font-display text-4xl leading-[1.08] tracking-[-0.02em] text-white sm:text-5xl">
              {b.name}
              {b.is_verified && !demo && <BadgeCheck className="h-6 w-6 shrink-0 text-gold-500" aria-label={t.common.verified} />}
            </h1>
            {demo && (
              <div className="mt-4 flex max-w-2xl flex-col items-start gap-2 rounded-xl border border-line bg-coal-2 px-4 py-3 text-sm leading-relaxed text-mist sm:flex-row sm:items-start sm:gap-3">
                <Badge tone="neutral">{t.demo.badge}</Badge>
                <span>{t.demo.explanation}</span>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-mist">
              {b.review_count > 0 ? (
                // Opens the reviews: on phones that tab is often scrolled out of sight in the tab row.
                <button type="button" onClick={showReviews} className="group -my-3 flex items-center gap-1.5 py-3 text-left">
                  <Star className="h-4 w-4 fill-gold-500 text-gold-500" />
                  <span className="font-semibold text-white">{Number(b.rating_avg).toFixed(1)}</span>
                  <span className="underline decoration-mist-3 underline-offset-4 transition-colors can-hover:group-hover:decoration-current">({tx(`${b.review_count} değerlendirme`, b.review_count === 1 ? '1 review' : `${b.review_count} reviews`)})</span>
                </button>
              ) : !demo && <Badge tone="neutral">{tx('Rango’da yeni', 'New on Rango')}</Badge>}
              {slotStatus ? (
                <span data-availability className={`flex items-center gap-1.5 ${SLOT_TONE[slotStatus.tone]}`}><Clock className="h-4 w-4" />{slotStatus.text}</span>
              ) : (
                <span data-availability className={`flex items-center gap-1.5 ${open ? 'text-success-300' : 'text-mist-2'}`}><Clock className="h-4 w-4" />{open ? tx('Şu an açık', 'Open now') : tx('Şu an kapalı', 'Closed now')}</span>
              )}
            </div>
            <div className="mt-5 flex flex-col gap-4 rounded-2xl border border-line bg-coal p-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <MapPin className="mt-0.5 h-[18px] w-[18px] shrink-0 text-mist-3" strokeWidth={1.75} />
                <div className="min-w-0">
                  <p className="text-sm leading-relaxed text-white">{address}</p>
                  {distance && <p className="mt-0.5 text-xs text-mist-2">{hasExactPin(b) ? tx(`Size ${distance} uzaklıkta`, `${distance} away`) : tx(`${b.district} merkezine ${distance}`, `${distance} from central ${b.district}`)}</p>}
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                {/* 40px to look at; the ::before (from the padding box, inside the 1px border) makes a 44px tall target. */}
                <DirectionsButton target={b} className="relative inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-line bg-coal px-4 text-sm font-semibold text-white transition-colors before:absolute before:inset-x-0 before:-inset-y-[3px] hover:border-white/40 sm:flex-none">
                  <Navigation className="h-4 w-4" /> {tx('Yol tarifi al', 'Get directions')}
                </DirectionsButton>
              </div>
            </div>
            {b.description && <p className="mt-5 max-w-2xl text-[15px] leading-relaxed text-mist">{b.description}</p>}
          </div>

          {/* Five tabs do not fit a phone: compact reads the counts out below sm (still part of each tab's name)
              and tightens the padding, so more tabs show. */}
          <div ref={tabsRef} className="mt-8 scroll-mt-[calc(5rem+env(safe-area-inset-top))]">
            <Segmented<Tab>
              compact
              value={tab}
              onChange={setTab}
              options={[
                { value: 'services', label: tx('Hizmetler', 'Services'), count: services.length },
                ...(works.length ? [{ value: 'works' as const, label: tx('Çalışmalar', 'Our work'), count: works.length }] : []),
                { value: 'staff', label: tx('Uzmanlar', 'Specialists'), count: employees.length },
                { value: 'reviews', label: tx('Yorumlar', 'Reviews'), count: reviews.length },
                { value: 'info', label: tx('Bilgi', 'Info') },
              ]}
            />
          </div>

          {/* Every panel stays in the page (the unselected ones are hidden), so services, team, reviews and opening hours are all part of the page's content. */}
          <div className="mt-6">
            <section hidden={tab !== 'services'}>
              <h2 className="sr-only">{tx('Hizmetler ve fiyatlar', 'Services and prices')}</h2>
              {services.length ? (
                <ServiceMenu services={services} categories={categories} prices={prices} business={b} disabled={demo} disabledTitle={t.demo.notBookable} cart={cartIds} onToggle={toggleCart} blocked={(id) => cartBlock(id, cartIds, employees)} />
              ) : (
                <EmptyState icon={<CalendarClock className="h-6 w-6" />} title={tx('Henüz hizmet yok', 'No services yet')} text={tx('Bu işletme yakında hizmetlerini ekleyecek.', 'This business will add its services soon.')} />
              )}
            </section>

            <section hidden={tab !== 'works'}>
              <h2 className="sr-only">{tx('Çalışmalar', 'Our work')}</h2>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {works.map((w, i) => (
                  <li key={w.id}>
                    {/* Every tile is the same square; the caption lies over the photo (literal white: it sits on the picture, not on the page). */}
                    <button type="button" onClick={() => setOpenWork(i)} className="group relative block aspect-square w-full overflow-hidden rounded-2xl border border-line bg-coal-3 text-left">
                      <img
                        src={w.src}
                        alt={w.caption || tx(`${b.name} çalışması ${i + 1}`, `Work by ${b.name} ${i + 1}`)}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-300 can-hover:group-hover:scale-[1.03]"
                      />
                      {w.caption && (
                        <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-[#000]/75 to-transparent px-3 pb-2.5 pt-8 text-xs font-medium text-[#fff]">{w.caption}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <section hidden={tab !== 'staff'}>
              <h2 className="sr-only">{tx('Uzmanlar', 'Specialists')}</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {employees.map((e) => (
                  <div key={e.id} className="card flex items-center gap-4 p-4">
                    <Avatar name={e.full_name} src={safeImageUrl(e.avatar_url)} size="h-14 w-14 text-base" />
                    <div className="min-w-0">
                      <p className="font-medium text-white">{e.full_name}</p>
                      <p className="text-xs text-mist-2">{e.title}</p>
                      {e.bio && <p className="mt-1 line-clamp-2 text-xs text-mist-2">{e.bio}</p>}
                    </div>
                  </div>
                ))}
                {!employees.length && <p className="text-sm text-mist-2">{tx('Uzman bilgisi yakında eklenecek.', 'Specialist details coming soon.')}</p>}
              </div>
            </section>

            <section hidden={tab !== 'reviews'}>
              <h2 className="sr-only">{tx('Değerlendirmeler', 'Reviews')}</h2>
              {reviews.length ? (
                <div className="space-y-3">
                  {reviews.map((r) => (
                    <div key={r.id} className="card p-5">
                      <div className="flex items-center gap-3">
                        <Avatar name={r.reviewer_name} size="h-10 w-10 text-xs" />
                        <div className="flex-1">
                          <p className="text-sm font-medium text-white">{r.reviewer_name}</p>
                          <p className="text-xs text-mist-2">{r.service_name} · {formatRelative(r.created_at)}</p>
                        </div>
                        <Stars value={r.rating} />
                      </div>
                      {r.comment && <p className="mt-3 text-sm leading-relaxed text-mist">{r.comment}</p>}
                      <div className="mt-3 flex justify-end">
                        <ReportButton targetType="review" targetId={r.id} className={reportLink} />
                      </div>
                      {r.owner_reply && (
                        <div className="mt-3 rounded-xl bg-coal-2 px-4 py-3">
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-xs font-semibold text-white">{tx('İşletme yanıtı', 'Reply from the business')}</p>
                            {!ownBusiness && <ReportButton targetType="review_reply" targetId={r.id} className={reportLink} />}
                          </div>
                          <p className="mt-1 text-sm text-mist">{r.owner_reply}</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={<MessageSquare className="h-6 w-6" />} title={tx('Henüz yorum yok', 'No reviews yet')} text={tx('İlk değerlendirmeyi siz yapın.', 'Be the first to leave a review.')} />
              )}
            </section>

            <section hidden={tab !== 'info'}>
              <h2 className="sr-only">{tx('Çalışma saatleri ve adres', 'Opening hours and address')}</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="card p-5">
                  <p className="eyebrow mb-4">{tx('Çalışma saatleri', 'Opening hours')}</p>
                  <ul className="space-y-2 text-sm">
                    {[1, 2, 3, 4, 5, 6, 7].map((wd) => {
                      const h = hours.find((x) => x.weekday === wd);
                      return (
                        <li key={wd} className={`flex justify-between ${wd === todayWd ? 'font-semibold text-white' : 'text-mist'}`}>
                          <span>{t.weekdays[wd - 1]}</span>
                          <span>{!h || h.is_closed ? tx('Kapalı', 'Closed') : `${shortTime(h.open_time)} – ${shortTime(h.close_time)}`}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <div className="space-y-4">
                  <div className="card p-5">
                    <p className="eyebrow mb-3">{tx('Adres', 'Address')}</p>
                    <p className="text-sm text-mist">{address}</p>
                    {/* pt-3 in place of the old mt-3, and bottom padding given back with a negative margin: the same text link with a 44px touch target. */}
                    <DirectionsButton target={b} className="-mb-4 inline-flex items-center gap-1.5 pb-4 pt-3 text-[13px] font-medium text-white underline underline-offset-4" />
                  </div>
                  <div className="card p-5">
                    <p className="eyebrow mb-3">{tx('Randevu politikası', 'Booking policy')}</p>
                    <p className="text-sm text-mist">{tx('Kapora', 'Deposit')}: <span className="text-white">{depositLabel}</span>. {tx('Kalan tutar işletmede ödenir.', 'The rest is paid at the business.')}</p>
                    <p className="mt-2 text-sm text-mist">{tx('Randevuya ', 'Free cancellation and rescheduling up to ')}<span className="text-white">{tx(`${b.cancellation_hours} saat`, `${b.cancellation_hours} hours`)}</span>{tx(' kalaya kadar ücretsiz iptal ve erteleme.', ' before the appointment.')}</p>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {!demo && !ownBusiness && (
            <div className="mt-8 flex justify-center sm:justify-start">
              <ReportButton
                targetType="business"
                targetId={b.id}
                label={tx('Bu işletmeyi, fotoğraflarını veya metinlerini şikâyet et', 'Report this business, its photos or texts')}
                className="inline-flex min-h-11 items-center gap-1.5 text-xs text-mist-2 transition-colors hover:text-white"
              />
            </div>
          )}
        </div>

        <aside className="hidden lg:block">
          {/* data-fab-avoid: on short screens its last buttons reach the WhatsApp button's corner (WhatsAppSupport.tsx). */}
          <div data-fab-avoid className="card sticky top-24 p-6">
            {cartServices.length ? (
              <div data-cart-summary>
                <p className="text-[13px] text-mist-2">{tx('Sepetiniz', 'Your cart')} · {cartLabel}</p>
                <p className="mt-1 text-[28px] font-semibold leading-none tracking-tight text-white">{formatTRY(totals.final)}</p>
                <ul className="mt-4 space-y-1.5">
                  {cartServices.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2 text-sm text-white">
                      <span className="min-w-0 truncate">{s.name}</span>
                      <button type="button" onClick={() => toggleCart(s.id)} aria-label={tx(`${s.name}: sepetten çıkar`, `Remove ${s.name} from the cart`)} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-mist-2 transition-colors hover:bg-white/5 hover:text-white">
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
                {offer && <PackageOfferBanner offer={offer} onAccept={acceptOffer} onDismiss={dismissOffer} className="mt-4" />}
              </div>
            ) : bookable ? (
              <>
                <p className="text-[13px] text-mist-2">{tx('Başlangıç fiyatı', 'Prices from')}</p>
                <p className="mt-1 text-[28px] font-semibold leading-none tracking-tight text-white">{formatTRY(b.min_price)}</p>
                {firstFree && (
                  <Link data-first-slot to={firstFree.href} className="mt-4 flex items-center gap-3 rounded-xl border border-line bg-soft px-3.5 py-2.5 transition-colors hover:border-white/40">
                    <CalendarClock className="h-4 w-4 shrink-0 text-success-300" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs text-mist-2">{tx('İlk müsait saat', 'First available time')}</span>
                      <span className="block truncate text-sm font-medium text-white">{firstFree.label}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-mist-2" />
                  </Link>
                )}
              </>
            ) : (
              <p className="text-base font-semibold text-white">{demo ? t.demo.badge : tx('Hizmetler yakında', 'Services coming soon')}</p>
            )}
            <ul className="mt-5 space-y-3 text-sm text-mist">
              <li className="flex gap-2.5"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-mist-3" />{tx(`${depositLabel} kapora ile yeriniz garanti`, `Your spot is secured with a ${depositLabel} deposit`)}</li>
              <li className="flex gap-2.5"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-mist-3" />{tx(`${b.cancellation_hours} saat öncesine kadar ücretsiz iptal`, `Free cancellation up to ${b.cancellation_hours} hours before`)}</li>
              <li className="flex gap-2.5"><BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-mist-3" />{b.auto_confirm ? tx('Anında onay (aynı gün randevuları hariç)', 'Instant confirmation (except same-day bookings)') : tx('İşletme onaylı randevu', 'Confirmed by the business')}</li>
            </ul>
            <Button full size="lg" className="mt-6" disabled={!bookable} onClick={() => book()}>{bookable ? tx('Randevu al', 'Book now') : tx('Randevu alınamaz', 'Not bookable')}</Button>
            {demo && <p className="mt-2 text-center text-xs text-mist-2">{t.demo.notBookable}</p>}
            <DirectionsButton target={b} className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-line text-sm font-medium text-white transition-colors hover:border-white/40">
              <Navigation className="h-4 w-4 text-mist-2" /> {tx('Yol tarifi al', 'Get directions')}
            </DirectionsButton>
            <Link to="/ara" className="mt-4 block text-center text-[13px] text-mist-2 transition-colors hover:text-white">{tx('Benzer işletmeleri gör', 'See similar businesses')}</Link>
          </div>
        </aside>
      </div>

      {/* Sits on the tab bar on phones; last on the page (see customerStickyBar). */}
      <div data-booking-bar className={`sticky z-30 -mx-4 mt-10 border-t border-line bg-ink/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 md:pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:hidden ${customerStickyBar}`}>
        {offer ? (
          <PackageOfferBanner compact offer={offer} onAccept={acceptOffer} onDismiss={dismissOffer} className="mx-auto mb-3 max-w-6xl" />
        ) : !cartServices.length && firstFree ? (
          // The ::before takes the bar's top padding and the gap below as touch area (38px around the 16px line): any
          // taller and it would reach over "Randevu al" in the row under it.
          <Link data-first-slot to={firstFree.href} className="relative mx-auto mb-2.5 flex max-w-6xl items-center gap-1.5 text-xs text-mist-2 before:absolute before:inset-x-0 before:-bottom-2.5 before:-top-3">
            <CalendarClock className="h-3.5 w-3.5 shrink-0 text-success-300" />
            <span className="shrink-0">{tx('İlk müsait saat:', 'First available time:')}</span>
            <span className="min-w-0 truncate font-medium text-white">{firstFree.label}</span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          </Link>
        ) : null}
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="min-w-0">
            {demo ? (
              <>
                <p className="text-xs font-medium text-white">{t.demo.badge}</p>
                <p className="text-xs text-mist">{t.demo.notBookable}</p>
              </>
            ) : cartServices.length ? (
              <div data-cart-summary>
                <p className="truncate text-xs text-mist-2">{cartLabel}</p>
                <p className="font-semibold text-white">{formatTRY(totals.final)}</p>
              </div>
            ) : (
              <>
                <p className="text-xs text-mist-2">{bookable ? tx('Başlangıç fiyatı', 'Prices from') : tx('Hizmetler yakında', 'Services coming soon')}</p>
                {bookable && <p className="font-semibold text-white">{formatTRY(b.min_price)}</p>}
              </>
            )}
          </div>
          <div className="flex flex-1 items-center justify-end gap-2 sm:flex-none">
            <DirectionsButton target={b} ariaLabel={tx('Yol tarifi al', 'Get directions')} className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-xl border border-line text-white transition-colors hover:border-white/40">
              <Navigation className="h-5 w-5" />
            </DirectionsButton>
            {/* Never "Randevu / al" on two lines with large system text: the price column on the left gives way instead.
                The longer disabled label may still wrap, or it would push "Hizmetler yakında" under the directions button. */}
            <Button size="lg" disabled={!bookable} onClick={() => book()} className={`flex-1 sm:flex-none ${bookable ? 'whitespace-nowrap' : ''}`}>{bookable ? tx('Randevu al', 'Book now') : tx('Randevu alınamaz', 'Not bookable')}</Button>
          </div>
        </div>
      </div>

      <Modal
        open={!!shownWork}
        onClose={() => setOpenWork(null)}
        title={tx('Çalışmalar', 'Our work')}
        subtitle={works.length > 1 && openWork !== null ? `${openWork + 1} / ${works.length}` : undefined}
        wide
        footer={
          works.length > 1 ? (
            <div className="flex justify-between gap-2">
              <Button variant="outline" icon={<ChevronLeft className="h-4 w-4" />} onClick={() => setOpenWork((i) => (i === null ? i : (i + works.length - 1) % works.length))}>
                {tx('Önceki', 'Previous')}
              </Button>
              <Button variant="outline" onClick={() => setOpenWork((i) => (i === null ? i : (i + 1) % works.length))}>
                {tx('Sonraki', 'Next')} <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          ) : undefined
        }
      >
        {shownWork && (
          <figure>
            <img src={shownWork.src} alt={shownWork.caption || tx(`${b.name} çalışması`, `Work by ${b.name}`)} className="mx-auto max-h-[65vh] w-auto max-w-full rounded-xl object-contain" />
            {shownWork.caption && <figcaption className="mt-3 text-center text-sm text-mist">{shownWork.caption}</figcaption>}
          </figure>
        )}
      </Modal>
    </div>
  );
}
