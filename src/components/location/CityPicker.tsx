import { useMemo, useState } from 'react';
import { Check, LocateFixed, MapPin, Search } from 'lucide-react';
import { ALL_DISTRICTS, CITIES_BY_NAME, POPULAR_CITY_NAMES, cityByName, type City } from '@/lib/cities';
import type { District } from '@/lib/geo';
import { useOpenCities } from '@/lib/useOpenCities';
import { foldSearch } from '@/lib/serviceCategories';
import { Button } from '@/components/ui/Button';
import { tx } from '@/i18n/locale';

// Lower case without Turkish letters, so "karsiyaka" finds Karşıyaka and "izmir" finds İzmir.
const fold = foldSearch;

const plate = (c: City) => String(c.plate).padStart(2, '0');
const POPULAR = POPULAR_CITY_NAMES.map((n) => cityByName(n)).filter((c): c is City => !!c);

export interface CityPick {
  city: City;
  /** Set when a district whose position is known was picked from the search results. */
  district?: District;
}

interface Props {
  /** The city chosen now, marked in the lists. */
  current?: string;
  onPick: (pick: CityPick) => void;
  /** Shows "Use my location" when given. */
  onUseDevice?: () => void;
  locating?: boolean;
  autoFocus?: boolean;
}

/** A small mark for the cities that already have businesses customers can book. */
function LiveMark({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold text-success-300 ${className}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-success-500" aria-hidden="true" />
      {tx('Randevu açık', 'Booking open')}
    </span>
  );
}

/**
 * Picks one of the 81 cities: a search (city, district or plate number), the most populous
 * cities as tiles, then every city A to Z. Cities that already have businesses carry a mark.
 */
export function CityPicker({ current, onPick, onUseDevice, locating, autoFocus }: Props) {
  const [query, setQuery] = useState('');
  const { isOpen } = useOpenCities();
  const q = fold(query.trim());

  const results = useMemo(() => {
    if (!q) return [];
    const cities = CITIES_BY_NAME.filter((c) => fold(c.name).includes(q) || plate(c) === q.padStart(2, '0')).map((city) => ({ city, district: undefined as District | undefined }));
    // A district search (including districts without a known position) leads to its city.
    const districts = q.length < 2 ? [] : ALL_DISTRICTS.filter((e) => fold(e.district.name).includes(q) && e.district.name !== e.city.name);
    // Cities first, then districts; within each, names that start with the search come first.
    const starts = (name: string) => Number(!fold(name).startsWith(q));
    cities.sort((a, z) => starts(a.city.name) - starts(z.city.name));
    districts.sort((a, z) => starts(a.district.name) - starts(z.district.name));
    return [...cities, ...districts].slice(0, 40);
  }, [q]);

  return (
    <div>
      {onUseDevice && (
        <Button variant="outline" full size="lg" loading={locating} icon={<LocateFixed className="h-4 w-4" />} onClick={onUseDevice}>
          {tx('Konumumu kullan', 'Use my location')}
        </Button>
      )}

      <div className={`relative ${onUseDevice ? 'mt-3' : ''}`}>
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-2" aria-hidden="true" />
        <input
          type="search"
          aria-label={tx('Şehir veya ilçe ara', 'Search for a city or district')}
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tx('Şehir, ilçe ya da plaka ara', 'Search city, district or plate code')}
          enterKeyHint="search"
          className="h-12 w-full rounded-xl border border-line-strong bg-coal pl-11 pr-4 text-[15px] text-white placeholder:text-mist-3 focus:border-white/60 focus:outline-none"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results[0]) onPick({ city: results[0].city, district: results[0].district?.approx ? undefined : results[0].district });
          }}
        />
      </div>

      {q ? (
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line" aria-label={tx('Arama sonuçları', 'Search results')}>
          {results.map(({ city, district }) => (
            <li key={`${city.name}/${district?.name ?? ''}`}>
              <button
                type="button"
                onClick={() => onPick({ city, district: district?.approx ? undefined : district })}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-soft"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-soft text-xs font-semibold tabular-nums text-mist">{district ? <MapPin className="h-4 w-4" aria-hidden="true" /> : plate(city)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-white">{district ? district.name : city.name}</span>
                  <span className="block truncate text-xs text-mist-2">{district ? tx(`${city.name} ili`, `${city.name} province`) : tx(`${city.districts.length} ilçe`, `${city.districts.length} districts`)}</span>
                </span>
                {isOpen(city) && <LiveMark className="shrink-0" />}
                {!district && current === city.name && <Check className="h-4 w-4 shrink-0 text-white" aria-label={tx('seçili', 'selected')} />}
              </button>
            </li>
          ))}
          {!results.length && <li className="px-4 py-6 text-center text-sm text-mist-2">{tx('Bu isimde bir şehir ya da ilçe bulunamadı.', 'No city or district found with this name.')}</li>}
        </ul>
      ) : (
        <>
          <h3 className="mt-6 text-[13px] font-semibold text-mist">{tx('Büyük şehirler', 'Largest cities')}</h3>
          <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {POPULAR.map((c) => {
              const selected = current === c.name;
              return (
                <button
                  key={c.name}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onPick({ city: c })}
                  className={`group flex min-h-[68px] flex-col items-start justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors ${selected ? 'border-white bg-soft' : 'border-line hover:border-line-strong hover:bg-soft'}`}
                >
                  <span className="text-[11px] font-semibold tabular-nums text-mist-3">{plate(c)}</span>
                  <span className="flex w-full items-center justify-between gap-2">
                    <span className="truncate text-[15px] font-semibold text-white">{c.name}</span>
                    {isOpen(c) && <span className="h-2 w-2 shrink-0 rounded-full bg-success-500" aria-label={tx('Randevu açık', 'Booking open')} />}
                  </span>
                </button>
              );
            })}
          </div>

          <h3 className="mt-6 text-[13px] font-semibold text-mist">{tx('Tüm şehirler', 'All cities')} <span className="font-normal text-mist-3">· 81</span></h3>
          <ul className="mt-2 grid grid-cols-1 gap-x-4 sm:grid-cols-2 md:grid-cols-3" aria-label={tx('Tüm şehirler', 'All cities')}>
            {CITIES_BY_NAME.map((c) => {
              const selected = current === c.name;
              return (
                <li key={c.name}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onPick({ city: c })}
                    className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[15px] transition-colors hover:bg-soft ${selected ? 'bg-soft font-semibold text-white' : 'text-white'}`}
                  >
                    <span className="w-6 shrink-0 text-xs tabular-nums text-mist-3">{plate(c)}</span>
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    {isOpen(c) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success-500" aria-label={tx('Randevu açık', 'Booking open')} />}
                    {selected && <Check className="h-4 w-4 shrink-0" aria-label={tx('seçili', 'selected')} />}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-4 flex items-center gap-1.5 text-xs text-mist-2">
            <span className="h-1.5 w-1.5 rounded-full bg-success-500" aria-hidden="true" />
            {tx('Yeşil nokta: bu şehirde Rango’dan randevu alınabilen işletmeler var.', 'Green dot: this city has businesses you can book on Rango.')}
          </p>
        </>
      )}
    </div>
  );
}
