import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Footprints, LocateFixed, MapPin, MapPinHouse } from 'lucide-react';
import type { DiscoveryItem } from '@/lib/useDiscovery';
import { firstSlotStatus, slotLabel, upcomingSlots } from '@/lib/firstSlot';
import { formatDistance } from '@/lib/format';
import { businessCover } from '@/lib/placeholderImages';
import { HOOD_STYLES as S } from '@/lib/seo/homeStyles';
import { useDeviceArea } from '@/lib/useDeviceArea';
import { useUserLocation } from '@/contexts/LocationContext';
import { categoryName } from '@/i18n/categories';
import { tx } from '@/i18n/locale';

/** Walking distance: the neighbourhood. With fewer than MIN_NEAR businesses this close, the circle widens to WIDE_KM. */
const NEAR_KM = 2;
const WIDE_KM = 5;
const MIN_NEAR = 3;
const MAX_ROWS = 6;
/** A business that joined Rango in the last month carries the "Yeni" label. */
const NEW_DAYS = 30;
/** An unhurried walk, for the minutes under the distance. */
const WALK_KMH = 4.8;

type Filter = 'all' | 'today' | 'open' | 'new';

interface Props {
  /** The city's bookable businesses, nearest first (Home's discovery list, sorted by distance when hasArea). */
  items: DiscoveryItem[];
  loading: boolean;
}

const isNew = (iso: string, now: number) => now - new Date(iso).getTime() < NEW_DAYS * 86400000;
const walkMinutes = (km: number) => Math.max(1, Math.round((km / WALK_KMH) * 60));

/**
 * "Mahallende neler var?": the businesses within walking distance of the person's area, with what
 * is going on there today (a free time today, open now, new on Rango), filterable in one tap. The
 * area is a district or the device position rounded to about 1 km (src/lib/useDeviceArea.ts), so
 * "the neighbourhood" is the circle around it. Without an area (only a city chosen) it asks for one.
 */
export function NeighborhoodSection({ items, loading }: Props) {
  const { location, hasArea } = useUserLocation();
  const [filter, setFilter] = useState<Filter>('all');
  // "Yeni" is judged once per visit to the page.
  const [now] = useState(() => Date.now());
  const { near, radius } = useMemo(() => {
    const placed = items.filter((i) => i.distance != null).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    const close = placed.filter((i) => (i.distance ?? Infinity) <= NEAR_KM);
    if (close.length >= MIN_NEAR) return { near: close, radius: NEAR_KM };
    return { near: placed.filter((i) => (i.distance ?? Infinity) <= WIDE_KM), radius: WIDE_KM };
  }, [items]);
  const groups = useMemo(
    () => ({
      all: near,
      today: near.filter((i) => i.availableToday),
      open: near.filter((i) => i.openNow),
      new: near.filter((i) => isNew(i.business.created_at, now)),
    }),
    [near, now],
  );

  if (!hasArea) return <AskLocation />;
  if (loading) return <div className="skeleton h-[420px] !rounded-[28px]" aria-label={tx('Mahallen yükleniyor', 'Loading your neighbourhood')} aria-busy="true" />;
  if (!near.length) return null;

  // "Bornova (Konumum)" → "Bornova".
  const area = location.label.replace(/\s*\(.*\)$/, '');
  // A filter whose group emptied (times refreshed) falls back to all.
  const active: Filter = groups[filter].length ? filter : 'all';
  const shown = groups[active].slice(0, MAX_ROWS);
  const chips: { id: Filter; label: string }[] = [
    { id: 'all', label: tx('Hepsi', 'All') },
    { id: 'today', label: tx('Bugün boş saat', 'Free today') },
    { id: 'open', label: tx('Şu an açık', 'Open now') },
    { id: 'new', label: tx('Yeni', 'New') },
  ];
  const seeAll = `/ara?sirala=mesafe${active === 'today' ? '&gun=bugun' : ''}`;

  return (
    <section aria-labelledby="hood-title" className={S.section}>
      <div aria-hidden="true" className={S.grid} />
      <div className="relative">
        <p className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-[13px] font-semibold text-white shadow-sm">
          <MapPinHouse className="h-4 w-4 shrink-0 text-primary" strokeWidth={2} aria-hidden="true" />
          <span className="truncate">{area}</span>
          <span className="shrink-0 font-normal text-mist">· {radius === NEAR_KM ? tx('yürüme mesafesi', 'walking distance') : tx(`${radius} km içinde`, `within ${radius} km`)}</span>
        </p>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
          <h2 id="hood-title" className={S.title}>{tx('Mahallende neler var?', 'What’s in your neighbourhood?')}</h2>
          <Link to={seeAll} className="hidden min-h-11 shrink-0 items-center gap-1.5 text-[15px] font-semibold text-white underline-offset-4 hover:underline sm:inline-flex">
            {tx('Tümünü gör', 'See all')}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <p className="mt-1 max-w-xl text-[15px] leading-relaxed text-mist">
          {groups.today.length
            ? tx(`${area} çevresinde ${near.length} işletme, bugün ${groups.today.length} tanesinde boş saat var.`, `${near.length} businesses around ${area}, ${groups.today.length} with free times today.`)
            : tx(`${area} çevresinde ${near.length} işletme.`, `${near.length} businesses around ${area}.`)}
        </p>

        {/* The chips are drawn 40px tall; their ::before reaches 2px past the border above and below (44px to the touch;
            a ::before is placed from the padding box, hence 3px). The row scrolls, which clips at its padding box, so it
            has 2px of vertical padding for that, given back by its margins. */}
        <div role="group" aria-label={tx('İşletmeleri süz', 'Filter businesses')} className="no-scrollbar relative -mx-4 -mb-0.5 mt-[18px] flex gap-2 overflow-x-auto px-4 py-0.5 sm:mx-0 sm:flex-wrap sm:px-0">
          {chips
            .filter((c) => c.id === 'all' || groups[c.id].length > 0)
            .map((c) => {
              const on = active === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFilter(c.id)}
                  className={`relative inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors before:absolute before:inset-x-0 before:-inset-y-[3px] ${on ? 'border-white bg-white text-ink' : 'border-line-strong bg-ink text-white hover:border-white/60'}`}
                >
                  {c.id === 'today' && <span className={`h-2 w-2 rounded-full ${on ? 'bg-success-500' : 'bg-success-300'}`} aria-hidden="true" />}
                  {c.label}
                  <span className={`tabular-nums ${on ? 'text-ink/60' : 'text-mist-2'}`}>{groups[c.id].length}</span>
                </button>
              );
            })}
        </div>

        <ul className="mt-4 grid grid-cols-1 gap-2 lg:grid-cols-2">
          {shown.map((item) => (
            <li key={item.business.id} className="min-w-0">
              <HoodRow item={item} isNew={isNew(item.business.created_at, now)} />
            </li>
          ))}
        </ul>
        <Link to={seeAll} className="mt-3 flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-line-strong text-[15px] font-semibold text-white sm:hidden">
          {tx('Yakınımdaki tüm işletmeler', 'Everything near me')}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

/** What is going on at the business now: a free time today, open now, or its next free time. */
function statusLine(item: DiscoveryItem): { text: string; cls: string; dot?: boolean } {
  const status = firstSlotStatus(item.firstSlot, { worksToday: item.worksToday });
  if (status?.tone === 'free' && item.firstSlot) {
    const next = upcomingSlots(item.firstSlot)[0];
    if (next) return { text: tx(`${slotLabel(next)} boş`, `Free ${slotLabel(next)}`), cls: 'font-semibold text-success-300', dot: true };
  }
  if (item.openNow) return { text: tx('Şu an açık', 'Open now'), cls: 'font-medium text-white' };
  if (status) return { text: status.text, cls: 'text-mist' };
  return { text: tx('Şu an kapalı', 'Closed now'), cls: 'text-mist-2' };
}

function HoodRow({ item, isNew: fresh }: { item: DiscoveryItem; isNew: boolean }) {
  const b = item.business;
  const cover = businessCover(b);
  const line = statusLine(item);
  const km = item.distance ?? 0;
  return (
    <Link to={`/i/${b.slug}`} className="flex items-center gap-3 rounded-2xl bg-ink p-2.5 pr-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.06)] transition-colors hover:bg-coal">
      <span className="relative shrink-0">
        {cover.src ? <img src={cover.src} alt="" loading="lazy" decoding="async" className="h-16 w-16 rounded-xl object-cover" /> : <span className="block h-16 w-16 rounded-xl bg-coal-2" />}
        {fresh && <span className="absolute -left-1 -top-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wide text-primary-fg">{tx('Yeni', 'New')}</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold leading-5 text-white">{b.name}</span>
        <span className="block truncate text-[13px] leading-[18px] text-mist">{[categoryName(b.categories), b.district].filter(Boolean).join(' · ')}</span>
        <span className={`mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] ${line.cls}`}>
          {line.dot && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success-300" aria-hidden="true" />}
          <span className="truncate">{line.text}</span>
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
        <span className="text-[15px] font-bold tabular-nums text-white">{formatDistance(km)}</span>
        {km <= NEAR_KM && (
          <span className="inline-flex items-center gap-1 text-xs text-mist-2">
            <Footprints className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">{tx('Yürüyerek', 'On foot')}</span>
            {tx(`${walkMinutes(km)} dk`, `${walkMinutes(km)} min`)}
          </span>
        )}
      </span>
    </Link>
  );
}

/** Without the person's own area there is no neighbourhood: ask for it (the static home page draws the same card). */
function AskLocation() {
  const { setLocation } = useUserLocation();
  const { locate, locating } = useDeviceArea();
  const [message, setMessage] = useState<string | null>(null);
  const useMine = async () => {
    setMessage(null);
    const result = await locate();
    if (result.ok) await setLocation(result.location);
    else setMessage(result.message);
  };
  return (
    <section aria-labelledby="hood-ask" className={S.askSection}>
      <div aria-hidden="true" className={S.askGrid} />
      <div className={S.askBody}>
        <span className={S.askIcon}>
          <MapPinHouse className="h-6 w-6 text-primary" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <h2 id="hood-ask" className={`mt-4 ${S.title}`}>{tx('Mahallende neler var?', 'What’s in your neighbourhood?')}</h2>
        <p className={S.text}>
          {tx(
            'Konumunu paylaş; yürüme mesafesindeki kuaför, berber, güzellik ve bakım yerlerini, bugün boş saati olanları gösterelim.',
            'Share your location and we will show the salons, barbers and studios within walking distance, and which have free times today.',
          )}
        </p>
        <div className={S.askActions}>
          <button type="button" onClick={useMine} disabled={locating} className={S.askPrimary}>
            <LocateFixed className={`h-[18px] w-[18px] ${locating ? 'animate-pulse' : ''}`} aria-hidden="true" />
            {locating ? tx('Konum alınıyor…', 'Finding you…') : tx('Konumumu kullan', 'Use my location')}
          </button>
          <Link to="/konum" className={S.askSecondary}>
            <MapPin className="h-[18px] w-[18px]" aria-hidden="true" />
            {tx('Semtimi seçeyim', 'Pick my area')}
          </Link>
        </div>
        {message && <p role="alert" className="mt-3 text-sm text-error-300">{message}</p>}
        <p className={S.askNote}>{tx('Konumun yaklaşık 1 km hassasiyetle kullanılır, adresin kaydedilmez.', 'Your location is used to about 1 km; your address is never stored.')}</p>
      </div>
    </section>
  );
}
