import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, MapPin, Search, Settings } from 'lucide-react';
import { cityByName, knownDistricts, type City } from '@/lib/cities';
import type { District } from '@/lib/geo';
import { useOpenCities } from '@/lib/useOpenCities';
import { useDeviceArea } from '@/lib/useDeviceArea';
import { dativeTr, locativeQuestionTr, locativeTr } from '@/lib/seo/places';
import { cityLocation, useUserLocation, type UserLocation } from '@/contexts/LocationContext';
import { useToast } from '@/contexts/ToastContext';
import { CityPicker, type CityPick } from '@/components/location/CityPicker';
import { foldSearch as fold } from '@/lib/serviceCategories';
import { Button } from '@/components/ui/Button';
import { canOpenAppSettings, openAppSettings } from '@/lib/platform';
import { tx } from '@/i18n/locale';

/**
 * Choosing the location: first the city (any of the 81), then, in cities whose districts have
 * known positions, optionally the district, which lets lists show the nearest businesses first.
 */
export default function LocationSelect() {
  const { location, hasChosen, setLocation } = useUserLocation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { isOpen } = useOpenCities();
  const { locate, locating } = useDeviceArea();
  // iOS asks for location only once; after "Don't Allow" it can only be turned on in Settings.
  const [denied, setDenied] = useState(false);
  // The city whose districts are being shown (step 2), if any.
  const [areaCity, setAreaCity] = useState<City | null>(null);
  const [query, setQuery] = useState('');

  const choose = async (loc: UserLocation) => {
    await setLocation(loc);
    toast(loc.label === loc.city ? tx(`Şehriniz ${loc.city} olarak ayarlandı`, `Your city is set to ${loc.city}`) : tx(`Konum ${loc.label}, ${loc.city} olarak ayarlandı`, `Location set to ${loc.label}, ${loc.city}`), 'success');
    // Opened directly (shared link, new tab): there is no in-app page to go back to.
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate('/kesfet', { replace: true });
  };

  const pickDistrict = (city: City, d: District) => choose({ label: d.name, city: city.name, lat: d.lat, lng: d.lng, precise: true });

  const pickCity = ({ city, district }: CityPick) => {
    if (district) return pickDistrict(city, district);
    // Cities whose districts have known positions offer them next; elsewhere the city is the choice.
    if (knownDistricts(city).length) {
      setAreaCity(city);
      setQuery('');
      window.scrollTo({ top: 0 });
    } else {
      choose(cityLocation(city.name));
    }
  };

  const useDevice = async () => {
    setDenied(false);
    const result = await locate();
    if (result.ok) return choose(result.location);
    if (result.denied) setDenied(true);
    toast(result.message, 'error');
  };

  const districts = useMemo(() => {
    if (!areaCity) return [];
    const q = fold(query.trim());
    const list = knownDistricts(areaCity);
    return q ? list.filter((d) => fold(d.name).includes(q)) : list;
  }, [areaCity, query]);

  if (areaCity) {
    const wholeActive = hasChosen && location.city === areaCity.name && location.precise === false;
    return (
      <div className="mx-auto max-w-xl animate-fade-up">
        <button type="button" onClick={() => setAreaCity(null)} className="-ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm font-medium text-mist transition-colors hover:text-white">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {tx('Şehri değiştir', 'Change city')}
        </button>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-[28px]">{tx(`${locativeTr(areaCity.name)} semtiniz`, `Your area in ${areaCity.name}`)}</h1>
        <p className="mt-2 text-sm text-mist">{tx('Semtinizi seçerseniz size en yakın işletmeleri önce gösteririz. İsterseniz şehrin tamamını da seçebilirsiniz.', 'Choose your area to see the nearest businesses first, or choose the whole city.')}</p>

        <div className="relative mt-6">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-2" aria-hidden="true" />
          <input type="search" aria-label={tx('Semt ara', 'Search areas')} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx(`${areaCity.name} içinde semt ara`, `Search areas in ${areaCity.name}`)} className="h-12 w-full rounded-xl border border-line-strong bg-coal pl-11 pr-4 text-sm text-white placeholder:text-mist-3 focus:border-white/60 focus:outline-none" />
        </div>

        <div className="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-coal">
          {!query.trim() && (
            <button type="button" aria-current={wholeActive ? 'true' : undefined} onClick={() => choose(cityLocation(areaCity.name))} className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-soft">
              <MapPin className="h-4 w-4 text-white" aria-hidden="true" />
              <span className="flex-1">
                <span className="block text-sm font-semibold text-white">{tx(`Tüm ${areaCity.name}`, `All of ${areaCity.name}`)}</span>
                <span className="text-xs text-mist-2">{tx('Şehrin tüm işletmeleri, en popülerler önce', 'Every business in the city, most popular first')}</span>
              </span>
              {wholeActive && <Check className="h-4 w-4 text-white" aria-hidden="true" />}
            </button>
          )}
          {districts.map((d) => {
            const active = hasChosen && location.city === areaCity.name && location.label === d.name;
            return (
              <button key={d.name} type="button" aria-current={active ? 'true' : undefined} onClick={() => pickDistrict(areaCity, d)} className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-soft">
                <MapPin className={`h-4 w-4 ${active ? 'text-white' : 'text-mist-2'}`} aria-hidden="true" />
                <span className="flex-1 text-sm text-white">{d.name}</span>
                {active && <Check className="h-4 w-4 text-white" aria-hidden="true" />}
              </button>
            );
          })}
          {query.trim() && !districts.length && <p className="px-5 py-6 text-center text-sm text-mist-2">{tx('Bu isimde bir semt bulunamadı.', 'No area found with this name.')}</p>}
        </div>
        {!isOpen(areaCity) && <SoonNote city={areaCity} />}
      </div>
    );
  }

  const current = hasChosen ? cityByName(location.city) : undefined;
  return (
    <div className="mx-auto max-w-2xl animate-fade-up">
      <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[28px]">{tx('Hangi şehirdesiniz?', 'Which city are you in?')}</h1>
      <p className="mt-2 text-sm text-mist">{tx('Seçtiğiniz şehrin işletmelerini listeleriz. Türkiye’nin 81 ilinden birini seçin ya da konumunuzu kullanın.', 'We list the businesses of the city you choose. Pick one of Türkiye’s 81 provinces or use your location.')}</p>
      {hasChosen && (
        <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-soft px-3 py-1.5 text-[13px] text-white">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          {tx('Şu an:', 'Now:')} <span className="font-semibold">{location.label === location.city ? location.city : `${location.label}, ${location.city}`}</span>
        </p>
      )}

      <div className="mt-6">
        {denied && canOpenAppSettings && (
          <Button variant="ghost" full className="mb-2" icon={<Settings className="h-4 w-4" />} onClick={openAppSettings}>
            {tx('Ayarlar’da konum iznini aç', 'Turn on location in Settings')}
          </Button>
        )}
        <CityPicker current={current?.name} onPick={pickCity} onUseDevice={useDevice} locating={locating} />
      </div>
      <p className="mt-4 text-xs leading-relaxed text-mist-2">{tx('Konumunuz yalnızca size en yakın semti bulmak için cihazınızda kullanılır; tam konumunuz saklanmaz, yalnızca seçilen semt kaydedilir.', 'Your location is only used on your device to find the nearest area; your exact position is never stored, only the chosen area.')}</p>
    </div>
  );
}

/** Under the district list of a city that has no bookable business yet. */
function SoonNote({ city }: { city: City }) {
  return (
    <div className="mt-5 rounded-2xl bg-soft px-5 py-4 text-sm leading-relaxed text-mist">
      <p className="font-semibold text-white">{tx(`Rango ${dativeTr(city.name)} yeni geliyor`, `Rango is just arriving in ${city.name}`)}</p>
      <p className="mt-1">{tx(`${locativeTr(city.name)} henüz randevu alınabilen işletme yok; işletmeler katıldıkça burada listelenecek.`, `There are no bookable businesses in ${city.name} yet; they will be listed here as they join.`)}</p>
      <Link to="/isletmeler-icin" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-white underline-offset-4 hover:underline">
        {tx(`İşletmeniz ${locativeQuestionTr(city.name)}? Rango’ya katılın`, `Business in ${city.name}? Join Rango`)}
      </Link>
    </div>
  );
}
