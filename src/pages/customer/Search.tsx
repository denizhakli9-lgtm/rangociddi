import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, Clock, LayoutGrid, List, MapPin, Search as SearchIcon, SearchX, SlidersHorizontal, X } from 'lucide-react';
import { searchBusinesses, type DiscoverySort } from '@/lib/api';
import { useCategories } from '@/lib/landingApi';
import { useBusinessSearch } from '@/lib/useDiscovery';
import { useFavorites } from '@/lib/useFavorites';
import { useSearchChips } from '@/lib/searchChips';
import { DEFAULT_CUSTOM_TIME, MAX_DAYS_AHEAD, customTime, dayLabel, dayOfDate, isTimePreset, parseDay, parseTime, slotWindowOf, timeSteps, windowLabel } from '@/lib/slotWindow';
import { useUserLocation } from '@/contexts/LocationContext';
import { addDays, dateKey, formatTRY, timeToMinutes } from '@/lib/format';
import { BusinessCard } from '@/components/BusinessCard';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/Feedback';
import { useT } from '@/i18n/I18nProvider';
import { categoryDescription, categoryName, englishQueryToCategory } from '@/i18n/categories';
import type { GenderFocus } from '@/lib/types';
import { locale, tx } from '@/i18n/locale';
import { searchMeta } from '@/lib/seo/meta';
import { useSeo } from '@/lib/seo/useSeo';
import { locativeTr } from '@/lib/seo/places';

type Sort = DiscoverySort;
const SORTS: { value: Sort; label: [string, string] }[] = [
  { value: 'mesafe', label: ['En yakın', 'Nearest'] },
  { value: 'populer', label: ['En popüler', 'Most popular'] },
  { value: 'puan', label: ['En yüksek puan', 'Highest rated'] },
  { value: 'fiyat', label: ['En uygun fiyat', 'Lowest price'] },
];
const PRICE_STEPS = [0, 300, 500, 800, 1200, 2000];
const RATING_STEPS = [0, 3.5, 4, 4.5];
/** A chip row: one line that scrolls sideways on phones, wrapping on wider screens. */
const CHIP_ROW = 'no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0';

export default function SearchPage() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const { ids, toggle } = useFavorites();
  const { data: categoryData } = useCategories();
  const categories = useMemo(() => categoryData ?? [], [categoryData]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState<'grid' | 'row'>('grid');
  const [text, setText] = useState(params.get('q') ?? '');

  const q = params.get('q') ?? '';
  const category = params.get('kategori') ?? '';
  const { location, hasArea } = useUserLocation();
  // "Nearest" needs the person's area; with only the city chosen the most popular come first.
  const sort = (params.get('sirala') as Sort) || (hasArea ? 'mesafe' : 'populer');
  const maxPrice = Number(params.get('fiyat') ?? 0);
  const minRating = Number(params.get('puan') ?? 0);
  const gender = (params.get('cinsiyet') as GenderFocus | null) ?? null;
  // "Ne zaman?": a day (old links say ?bugun=1) and, with it, a part of the day. Values that are not
  // valid (a past date, a time without a day) are ignored and taken out of the address below.
  const today = dateKey();
  const dayParam = params.get('gun') ?? (params.get('bugun') === '1' ? 'bugun' : null);
  const day = parseDay(dayParam, today) ? dayParam : null;
  const time = day && parseTime(params.get('saat')) ? params.get('saat') : null;
  const slotWindow = useMemo(() => slotWindowOf(day, time, today), [day, time, today]);

  const filters = useMemo(
    () => ({ query: q, category, sort, maxPrice, minRating, gender, slotWindow }),
    [q, category, sort, maxPrice, minRating, gender, slotWindow],
  );
  const { items: results, total, loading, loadingMore, hasMore, loadMore, error, reload } = useBusinessSearch(filters);
  const { chips, loading: chipsLoading } = useSearchChips(categories, { query: q, selected: category, city: location.city });
  // Once the row is on screen for this city and text it stays, even if no category turns out to have
  // anything (then only "Tümü"), so what is under it does not jump up after the placeholders.
  const chipKey = `${location.city ?? ''}|${q}`;
  const [chipsShownFor, setChipsShownFor] = useState<string | null>(null);
  const showChips = chips.length > 0 || !!category || chipsLoading || chipsShownFor === chipKey;
  if (showChips && chipsShownFor !== chipKey) setChipsShownFor(chipKey);

  useEffect(() => setText(q), [q]);

  // The address says what is searched, in one step (two replacements in a row would undo each other):
  // - English visitors searching for a category ("barber", "nails") get that category, since
  //   business and service names are stored in Turkish;
  // - ?bugun=1 becomes ?gun=bugun, and day or time values that are not valid go.
  useEffect(() => {
    const next = new URLSearchParams(params);
    const slug = englishQueryToCategory(q);
    if (slug) {
      next.delete('q');
      next.set('kategori', slug);
    }
    next.delete('bugun');
    if (day) next.set('gun', day);
    else next.delete('gun');
    if (time) next.set('saat', time);
    else next.delete('saat');
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [params, q, day, time, setParams]);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };

  // Nothing at or under the price limit for the service searched for: say what the lowest price is.
  const priceMiss = !loading && !error && results.length === 0 && !!q && maxPrice > 0;
  const missKey = priceMiss ? JSON.stringify([filters, location.city]) : '';
  const [cheapest, setCheapest] = useState<{ key: string; price: number | null } | null>(null);
  useEffect(() => {
    if (!missKey) return;
    let live = true;
    searchBusinesses({ ...filters, maxPrice: null, sort: 'fiyat', limit: 1, lat: location.lat, lng: location.lng, city: location.city })
      .then(({ rows: [row] }) => (row ? (row.match?.price ?? Number(row.business.min_price)) : 0))
      .catch((e: unknown) => {
        console.error(e);
        return 0;
      })
      .then((price) => {
        if (live) setCheapest({ key: missKey, price: price > maxPrice ? price : null });
      });
    return () => {
      live = false;
    };
    // missKey stands for the filters and the city.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missKey]);
  /** undefined while it is being looked up, null when there is nothing to suggest. */
  const lowestPrice = priceMiss ? (cheapest?.key === missKey ? cheapest.price : undefined) : null;
  const pending = loading || lowestPrice === undefined;

  const activeFilters = [maxPrice, minRating, gender, day, time].filter(Boolean).length;
  const currentCategory = categories.find((c) => c.slug === category);
  const timeLabel = day ? windowLabel(day, time, today, true) : '';

  // The search page is never indexed (see searchMeta); it only names the category it is showing.
  useSeo(
    category && !categoryData
      ? null
      : searchMeta(locale(), { category: currentCategory ? { slug: currentCategory.slug, name: categoryName(currentCategory), description: categoryDescription(currentCategory) } : null }),
  );

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-[30px] font-extrabold leading-[1.1] tracking-[-0.035em] text-white sm:text-4xl">{currentCategory ? categoryName(currentCategory) : q ? tx(`“${q}” için sonuçlar`, `Results for “${q}”`) : tx('Tüm işletmeler', 'All businesses')}</h1>
        {currentCategory?.description && <p className="mt-2.5 max-w-xl text-[15px] leading-relaxed text-mist">{categoryDescription(currentCategory)}</p>}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: text.trim() || null });
        }}
        role="search"
        className="flex items-center gap-2"
      >
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-mist-2" strokeWidth={1.75} />
          <input aria-label={tx('İşletme, hizmet veya semt ara', 'Search businesses, services or areas')} value={text} onChange={(e) => setText(e.target.value)} placeholder={tx('Hizmet, salon veya semt', 'Service, salon or area')} className="h-12 w-full rounded-2xl border border-line-strong bg-coal pl-12 pr-12 text-[15px] text-white placeholder:text-mist-2 focus:border-white/60 focus:outline-none" />
          {/* The ::before makes the 24px clear button a 44px touch target; the field's right padding (pr-12) keeps the
              typed text out from under it, so a tap at the end of the text never clears it. */}
          {text && (
            <button type="button" onClick={() => { setText(''); update({ q: null }); }} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-mist-2 before:absolute before:-inset-2.5 hover:text-white" aria-label={tx('Temizle', 'Clear')}>
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <button type="button" onClick={() => setFiltersOpen(true)} aria-label={activeFilters > 0 ? tx(`Filtreler (${activeFilters} etkin)`, `Filters (${activeFilters} active)`) : tx('Filtreler', 'Filters')} className="relative flex h-12 shrink-0 items-center gap-2 rounded-2xl border border-line-strong bg-coal px-4 text-sm font-semibold text-white transition-colors hover:border-white/60">
          <SlidersHorizontal className="h-4 w-4" />
          <span className="hidden sm:inline">{tx('Filtreler', 'Filters')}</span>
          {activeFilters > 0 && <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-fg">{activeFilters}</span>}
        </button>
      </form>

      <div className="mt-4 space-y-2">
        {/* Only categories with something to find (src/lib/searchChips.ts); a lone "Tümü" is left out unless
            the row was already shown. While they are worked out the row keeps its place (placeholders), so
            nothing under it moves. */}
        {showChips && (
          <ChipRow label={tx('Kategoriler', 'Categories')} chosen={`${category}:${chips.length}`}>
            <Chip active={!category} onClick={() => update({ kategori: null })}>{t.common.all}</Chip>
            {chips.map((c) => (
              <Chip key={c.id} active={category === c.slug} onClick={() => update({ kategori: category === c.slug ? null : c.slug })}>{categoryName(c)}</Chip>
            ))}
            {chipsLoading && [0, 1, 2].map((i) => <span key={`wait-${i}`} aria-hidden="true" className="skeleton h-10 w-24 shrink-0 rounded-full" />)}
          </ChipRow>
        )}
        <WhenFilter day={day} time={time} today={today} onChange={update} />
      </div>

      <div className="mb-5 mt-6 flex flex-wrap items-center gap-x-3 gap-y-1">
        {/* With a time chosen the sentence is longer: on phones it gets a line of its own under the sorting. */}
        <p className={`text-sm font-medium text-mist ${day ? 'max-sm:order-last max-sm:basis-full' : 'shrink-0'}`}>
          {pending ? (
            t.common.loading
          ) : day && total > 0 ? (
            <>
              {tx(`${total} işletmede `, `${total} ${total === 1 ? 'business' : 'businesses'} with free time `)}
              <span className="whitespace-nowrap">{timeLabel}</span>
              {tx(' boş saat var', '')}
            </>
          ) : (
            tx(`${total} işletme`, total === 1 ? '1 business' : `${total} businesses`)
          )}
        </p>
        {/* The header shows the location on wider screens only; distances here are measured from it. */}
        <Link to="/konum" aria-label={tx(`Konum: ${location.label}. Değiştir`, `Location: ${location.label}. Change`)} className="inline-flex min-h-11 min-w-0 items-center gap-1 text-sm text-mist lg:hidden">
          <MapPin className="h-4 w-4 shrink-0 text-mist-2" strokeWidth={1.75} />
          <span className="truncate">{location.label}</span>
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <select aria-label={tx('Sıralama', 'Sort by')} value={sort} onChange={(e) => update({ sirala: e.target.value })} className="h-10 rounded-xl border border-line-strong bg-coal px-3 text-sm font-medium text-white focus:border-white/60 focus:outline-none">
            {SORTS.map((s) => <option key={s.value} value={s.value}>{tx(...s.label)}</option>)}
          </select>
          <div className="hidden h-10 items-center rounded-xl border border-line-strong bg-coal p-1 sm:flex">
            {/* 28px squares in the 40px box; the ::before reaches past the box above and below for a 44px tall target. */}
            <button type="button" onClick={() => setView('grid')} className={`relative rounded-lg p-1.5 before:absolute before:inset-x-0 before:-inset-y-2 ${view === 'grid' ? 'bg-primary text-primary-fg' : 'text-mist'}`} aria-label={tx('Izgara görünümü', 'Grid view')} aria-pressed={view === 'grid'}><LayoutGrid className="h-4 w-4" /></button>
            <button type="button" onClick={() => setView('row')} className={`relative rounded-lg p-1.5 before:absolute before:inset-x-0 before:-inset-y-2 ${view === 'row' ? 'bg-primary text-primary-fg' : 'text-mist'}`} aria-label={tx('Liste görünümü', 'List view')} aria-pressed={view === 'row'}><List className="h-4 w-4" /></button>
          </div>
        </div>
      </div>

      {error ? (
        <ErrorState onRetry={reload} error={import.meta.env.DEV ? error : undefined} />
      ) : pending ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-[330px] !rounded-2xl" />)}</div>
      ) : results.length === 0 && !q && !category && !day && !maxPrice && !minRating && !gender ? (
        <EmptyState
          icon={<MapPin className="h-6 w-6" />}
          title={tx(`${locativeTr(location.city)} henüz işletme yok`, `No businesses in ${location.city} yet`)}
          text={tx('Rango’ya katılan işletmeler şehrinize göre burada listelenecek.', 'Businesses that join Rango will be listed here for your city.')}
          action={<Link to="/konum" className="inline-flex h-11 items-center rounded-full border border-line-strong px-5 text-sm font-semibold text-white transition-colors hover:bg-soft">{tx('Başka bir şehir seçin', 'Choose another city')}</Link>}
        />
      ) : results.length === 0 && lowestPrice ? (
        <EmptyState
          icon={<SearchX className="h-6 w-6" />}
          title={tx(`${formatTRY(maxPrice)} ve altında “${q}” bulunamadı`, `No “${q}” at ${formatTRY(maxPrice)} or less`)}
          text={tx(`En uygun fiyat: ${formatTRY(lowestPrice)}.`, `Lowest price: ${formatTRY(lowestPrice)}.`)}
          action={<Button variant="outline" onClick={() => update({ fiyat: null })}>{tx('Fiyat filtresini kaldır', 'Remove price filter')}</Button>}
        />
      ) : results.length === 0 && day ? (
        <EmptyState
          icon={<CalendarDays className="h-6 w-6" />}
          title={tx('Bu zaman aralığında boş saati olan işletme bulunamadı', 'No business has free time in this window')}
          text={tx('Başka bir gün veya saat deneyin.', 'Try another day or time.')}
          action={<Button variant="outline" onClick={() => update({ gun: null, saat: null })}>{tx('Zamanı temizle', 'Clear time')}</Button>}
        />
      ) : results.length === 0 ? (
        <EmptyState
          icon={<SearchX className="h-6 w-6" />}
          title={tx('Sonuç bulunamadı', 'No results')}
          text={tx(`${locativeTr(location.city)} aradık. Filtreleri gevşetmeyi veya farklı bir arama yapmayı deneyin.`, `We searched in ${location.city}. Try loosening the filters or searching for something else.`)}
          action={<Button variant="outline" onClick={() => setParams({}, { replace: true })}>{tx('Filtreleri temizle', 'Clear filters')}</Button>}
        />
      ) : (
        <div className={view === 'grid' ? 'grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3' : 'grid grid-cols-1 gap-3 lg:grid-cols-2'}>
          {results.map((i) => (
            <BusinessCard
              key={i.business.id}
              variant={view}
              business={i.business}
              distance={hasArea ? i.distance : null}
              openNow={i.openNow}
              worksToday={i.worksToday}
              firstSlot={i.firstSlot}
              match={i.match}
              inWindow={!!slotWindow}
              favorite={ids.has(i.business.id)}
              onToggleFavorite={toggle}
            />
          ))}
        </div>
      )}

      {!pending && !error && hasMore && (
        <div className="mt-8 flex justify-center">
          <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? t.common.loading : tx(`Daha fazla göster (${total - results.length})`, `Show more (${total - results.length})`)}
          </Button>
        </div>
      )}

      <Modal
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title={tx('Filtreler', 'Filters')}
        footer={
          <div className="flex gap-3">
            <Button variant="ghost" full onClick={() => update({ fiyat: null, puan: null, cinsiyet: null, gun: null, saat: null, bugun: null })}>{tx('Temizle', 'Clear')}</Button>
            <Button full onClick={() => setFiltersOpen(false)}>{pending ? t.common.loading : tx(`${total} sonucu göster`, total === 1 ? 'Show 1 result' : `Show ${total} results`)}</Button>
          </div>
        }
      >
        <div className="space-y-7">
          <FilterGroup label={tx('Ne zaman?', 'When?')} stack>
            <WhenFilter day={day} time={time} today={today} onChange={update} wrap />
          </FilterGroup>
          {/* With a search text the price is that of the service searched for (search_businesses v2). */}
          <FilterGroup
            label={q ? tx('Aradığınız hizmetin fiyatı', 'Price of the service you searched for') : tx('En düşük hizmet fiyatı', 'Starting price')}
            hint={q ? tx(`Adında “${q}” geçen hizmetin fiyatı. Böyle bir hizmeti olmayan işletmelerde en düşük hizmet fiyatı kullanılır.`, `The price of the service whose name contains “${q}”. For businesses without one, their lowest service price is used.`) : undefined}
          >
            {PRICE_STEPS.map((p) => (
              <Chip key={p} active={maxPrice === p} onClick={() => update({ fiyat: p ? String(p) : null })}>{p ? tx(`${formatTRY(p)} ve altı`, `${formatTRY(p)} or less`) : tx('Fark etmez', 'Any')}</Chip>
            ))}
          </FilterGroup>
          <FilterGroup label={tx('Minimum puan', 'Minimum rating')}>
            {RATING_STEPS.map((r) => (
              <Chip key={r} active={minRating === r} onClick={() => update({ puan: r ? String(r) : null })}>{r ? tx(`${r}+ yıldız`, `${r}+ stars`) : tx('Fark etmez', 'Any')}</Chip>
            ))}
          </FilterGroup>
          <FilterGroup label={tx('Hizmet verilen', 'Serves')}>
            <Chip active={!gender} onClick={() => update({ cinsiyet: null })}>{tx('Herkes', 'Everyone')}</Chip>
            <Chip active={gender === 'female'} onClick={() => update({ cinsiyet: 'female' })}>{tx('Kadın', 'Women')}</Chip>
            <Chip active={gender === 'male'} onClick={() => update({ cinsiyet: 'male' })}>{tx('Erkek', 'Men')}</Chip>
          </FilterGroup>
        </div>
      </Modal>
    </div>
  );
}

interface WhenProps {
  /** A valid `gun` value (src/lib/slotWindow.ts), or null for any time. */
  day: string | null;
  /** A valid `saat` value; only with a day. */
  time: string | null;
  today: string;
  onChange: (patch: { gun?: string | null; saat?: string | null }) => void;
  /** In the filter sheet the chips wrap; on the page each row scrolls sideways on phones. */
  wrap?: boolean;
}

/**
 * "Ne zaman?": the day, then (once a day is chosen) the part of the day, then (for a custom range)
 * its start and end in half hours. Only businesses with a free time then are listed.
 */
function WhenFilter({ day, time, today, onChange, wrap }: WhenProps) {
  const id = useId();
  const range = parseTime(time);
  const custom = !!range && !isTimePreset(time);
  const picked = day && /^\d{4}-/.test(day) ? day : '';
  const steps = useMemo(() => timeSteps(), []);
  // A range typed into the address may fall between the half hours: it is offered as it is.
  const withValue = (list: string[], value: string) => (list.includes(value) ? list : [...list, value].sort());
  const setStart = (from: string) => {
    if (!range) return;
    const to = range.to > from ? range.to : (steps.find((s) => timeToMinutes(s) >= timeToMinutes(from) + 60) ?? steps[steps.length - 1]);
    onChange({ saat: customTime({ from, to }) });
  };
  const lead = (icon: ReactNode, label: string) => (
    <span aria-hidden="true" className="flex h-10 shrink-0 items-center gap-1.5 text-sm font-medium text-mist sm:w-[6.5rem]">
      {icon}
      <span className="max-sm:hidden">{label}</span>
    </span>
  );

  return (
    <>
      <ChipRow label={tx('Ne zaman?', 'When?')} chosen={day} wrap={wrap}>
        {!wrap && lead(<CalendarDays className="h-4 w-4 shrink-0" strokeWidth={1.75} />, tx('Ne zaman?', 'When?'))}
        <Chip active={!day} onClick={() => onChange({ gun: null, saat: null })}>{tx('Her zaman', 'Any time')}</Chip>
        <Chip active={day === 'bugun'} onClick={() => onChange({ gun: 'bugun' })}>{tx('Bugün', 'Today')}</Chip>
        <Chip active={day === 'yarin'} onClick={() => onChange({ gun: 'yarin' })}>{tx('Yarın', 'Tomorrow')}</Chip>
        <Chip active={day === 'haftasonu'} onClick={() => onChange({ gun: 'haftasonu' })}>{tx('Hafta sonu', 'This weekend')}</Chip>
        <DateChip
          value={picked}
          label={picked ? dayLabel(picked, today) : tx('Tarih seç…', 'Pick a date')}
          min={today}
          max={addDays(today, MAX_DAYS_AHEAD)}
          onPick={(date) => onChange({ gun: dayOfDate(date, today) })}
        />
      </ChipRow>
      {day && (
        <ChipRow label={tx('Saat', 'Time of day')} chosen={time} wrap={wrap}>
          {!wrap && lead(<Clock className="h-4 w-4 shrink-0" strokeWidth={1.75} />, tx('Saat', 'Time'))}
          <Chip active={!time} onClick={() => onChange({ saat: null })}>{tx('Tüm gün', 'All day')}</Chip>
          <Chip active={time === 'sabah'} onClick={() => onChange({ saat: 'sabah' })}>{tx('Sabah', 'Morning')}</Chip>
          <Chip active={time === 'ogle'} onClick={() => onChange({ saat: 'ogle' })}>{tx('Öğleden sonra', 'Afternoon')}</Chip>
          <Chip active={time === 'aksam'} onClick={() => onChange({ saat: 'aksam' })}>{tx('Akşam', 'Evening')}</Chip>
          {/* Starts from the part of the day chosen so far, else from 17:00–20:00. */}
          <Chip active={custom} onClick={() => { if (!custom) onChange({ saat: customTime(range ?? DEFAULT_CUSTOM_TIME) }); }}>{tx('Saat aralığı…', 'Custom time')}</Chip>
        </ChipRow>
      )}
      {day && custom && range && (
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${wrap ? '' : 'sm:pl-[7rem]'}`}>
          <TimeSelect id={`${id}-from`} label={tx('Başlangıç', 'From')} value={range.from} options={withValue(steps.slice(0, -1), range.from)} onChange={setStart} />
          <TimeSelect id={`${id}-to`} label={tx('Bitiş', 'To')} value={range.to} options={withValue(steps, range.to).filter((s) => s > range.from)} onChange={(to) => onChange({ saat: customTime({ from: range.from, to }) })} />
        </div>
      )}
    </>
  );
}

/**
 * A row of chips. On phones it is one line that scrolls sideways; when the chosen chip (`chosen`
 * changes, or on the first paint) is out of sight, the row scrolls to it.
 */
function ChipRow({ label, chosen, wrap, children }: { label: string; chosen: string | null; wrap?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = ref.current;
    const chip = row?.querySelector<HTMLElement>('[aria-pressed="true"], [data-chosen]');
    if (!row || !chip || row.scrollWidth <= row.clientWidth) return;
    const r = row.getBoundingClientRect();
    const c = chip.getBoundingClientRect();
    if (c.left < r.left || c.right > r.right) row.scrollLeft += c.left - r.left - (r.width - c.width) / 2;
  }, [chosen]);
  return (
    <div ref={ref} role="group" aria-label={label} className={wrap ? 'flex flex-wrap gap-2' : CHIP_ROW}>
      {children}
    </div>
  );
}

function TimeSelect({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-sm text-mist">{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-10 rounded-xl border border-line-strong bg-coal px-3 text-sm font-medium tabular-nums text-white focus:border-white/60 focus:outline-none">
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

/** "Tarih seç…" as a chip: the phone's own date picker opens over it; a chosen day is shown in its place. */
function DateChip({ value, label, min, max, onPick }: { value: string; label: string; min: string; max: string; onPick: (date: string) => void }) {
  return (
    <label data-chosen={value ? '' : undefined} className={`${chipClass(!!value)} relative cursor-pointer focus-within:ring-2 focus-within:ring-white/30`}>
      {label}
      <input
        type="date"
        aria-label={tx('Tarih seç', 'Pick a date')}
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          const date = e.target.value;
          if (parseDay(date, min)) onPick(date);
        }}
        onClick={(e) => {
          // Desktop browsers open their calendar only from its small icon; the whole chip opens it here.
          try {
            e.currentTarget.showPicker?.();
          } catch {
            /* not allowed here: the field still takes typing */
          }
        }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </label>
  );
}

function FilterGroup({ label, hint, stack, children }: { label: string; hint?: string; stack?: boolean; children: ReactNode }) {
  return (
    <div>
      <p className="mb-3 text-sm font-bold text-white">{label}</p>
      {hint && <p className="-mt-2 mb-3 text-xs leading-5 text-mist">{hint}</p>}
      <div className={stack ? 'space-y-3' : 'flex flex-wrap gap-2'}>{children}</div>
    </div>
  );
}

function chipClass(active: boolean) {
  return `inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-sm transition-colors ${active ? 'border-primary bg-primary font-semibold text-primary-fg' : 'border-line-strong font-medium text-white hover:border-white/60'}`;
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={chipClass(active)}>
      {children}
    </button>
  );
}
