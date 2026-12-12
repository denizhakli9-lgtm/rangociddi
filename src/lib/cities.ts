/**
 * Rango'nun şehirleri: Türkiye'nin 81 ili (src/lib/provinces.ts). İşletmeler her ilden kayıt
 * olabilir; müşteriler her ili seçebilir ve o ilin işletmelerini görür.
 *
 * İlçe listesi her ilin resmî ilçeleridir. Dört büyükşehrin (İstanbul, Ankara, İzmir, Bursa)
 * listesi bunlardan önce, kalabalık semtleri de kapsayan ve her birinin yaklaşık konumunu taşıyan
 * elle hazırlanmış listeyle başlar (CURATED); kalan resmî ilçeler arkasından gelir. Konumu
 * bilinmeyen ilçeler il merkezinin konumunu taşır ve `approx` ile işaretlidir: bu ilçelerde
 * mesafe gösterilmez, en yakın işletme sıralaması yapılmaz.
 *
 * Önemli: işletmelerin `district` alanı buradaki adlarla birebir eşleşir. Var olan bir semtin
 * adını değiştirmek o semtteki işletmelerin eşleşmesini bozar; yeni semt eklemek güvenlidir.
 */
import { distanceKm, type District } from './geo';
import { PROVINCES } from './provinces';

/**
 * - `open`: pilot şehir, her zaman işletmeleri listelenir.
 * - `soon`: işletmeler kayıt olabilir, müşteriler şehri seçebilir. Şehirde henüz yayında işletme
 *   yoksa "çok yakında" mesajı görülür; onaylı ilk gerçek işletme yayına girdiği an şehir
 *   kendiliğinden açılır (src/lib/useOpenCities.ts).
 */
export type CityStatus = 'open' | 'soon';

export interface City {
  name: string;
  /** Plaka kodu. */
  plate: number;
  status: CityStatus;
  /** Şehir merkezi: konum seçilmemişken ve konumu bilinmeyen ilçelerde kullanılan nokta. */
  center: District;
  districts: District[];
}

const d = (name: string, lat: number, lng: number): District => ({ name, lat, lng });

/** Pilot şehir: müşterilere her zaman açık. */
const ALWAYS_OPEN = new Set(['İzmir']);

const CURATED: Record<string, { center: District; districts: District[] }> = {
  'İstanbul': {
    center: d('Şişli', 41.06, 28.987),
    districts: [
      d('Kadıköy', 40.9906, 29.029),
      d('Beşiktaş', 41.043, 29.007),
      d('Şişli', 41.06, 28.987),
      d('Nişantaşı', 41.051, 28.994),
      d('Beyoğlu', 41.037, 28.977),
      d('Üsküdar', 41.026, 29.015),
      d('Ataşehir', 40.992, 29.124),
      d('Bakırköy', 40.98, 28.872),
      d('Fatih', 41.019, 28.94),
      d('Sarıyer', 41.167, 29.05),
      d('Maltepe', 40.935, 29.13),
      d('Kartal', 40.889, 29.19),
      d('Pendik', 40.877, 29.235),
      d('Ümraniye', 41.016, 29.125),
      d('Kağıthane', 41.08, 28.97),
      d('Eyüpsultan', 41.048, 28.934),
      d('Bahçelievler', 41.001, 28.86),
      d('Bağcılar', 41.039, 28.857),
      d('Küçükçekmece', 41.0, 28.78),
      d('Başakşehir', 41.093, 28.802),
      d('Beylikdüzü', 40.982, 28.64),
      d('Esenyurt', 41.034, 28.68),
    ],
  },
  'Ankara': {
    center: d('Kızılay', 39.9208, 32.8541),
    districts: [
      d('Kızılay', 39.9208, 32.8541),
      d('Tunalı', 39.9045, 32.8606),
      d('Çankaya', 39.8936, 32.8597),
      d('Bahçelievler', 39.922, 32.824),
      d('Çayyolu', 39.884, 32.683),
      d('Ümitköy', 39.892, 32.7),
      d('Yenimahalle', 39.97, 32.81),
      d('Batıkent', 39.97, 32.73),
      d('Keçiören', 39.99, 32.865),
      d('Etimesgut', 39.945, 32.67),
      d('Eryaman', 39.975, 32.638),
      d('Mamak', 39.93, 32.915),
      d('Sincan', 39.97, 32.58),
      d('Gölbaşı', 39.79, 32.805),
      d('Pursaklar', 40.035, 32.9),
    ],
  },
  'İzmir': {
    center: d('Konak', 38.4189, 27.1287),
    // Pilot şehrin listesi: kayıtlı işletmeler bu adları kullanıyor, sıra ve adlar korunmalı.
    districts: [
      d('Alsancak', 38.4375, 27.1435),
      d('Konak', 38.4189, 27.1287),
      d('Karşıyaka', 38.4594, 27.1153),
      d('Bostanlı', 38.4561, 27.0975),
      d('Bornova', 38.4697, 27.2211),
      d('Bayraklı', 38.4622, 27.1667),
      d('Buca', 38.3886, 27.1756),
      d('Karabağlar', 38.3739, 27.1286),
      d('Göztepe', 38.3969, 27.0848),
      d('Balçova', 38.3897, 27.0497),
      d('Narlıdere', 38.3947, 27.0019),
      d('Gaziemir', 38.3197, 27.1336),
      d('Çiğli', 38.4961, 27.0697),
      d('Güzelbahçe', 38.3706, 26.8906),
      d('Urla', 38.3228, 26.7647),
      d('Çeşme', 38.3236, 26.3036),
    ],
  },
  'Bursa': {
    center: d('Osmangazi', 40.195, 29.06),
    districts: [
      d('Nilüfer', 40.215, 28.985),
      d('Osmangazi', 40.195, 29.06),
      d('Yıldırım', 40.188, 29.115),
      d('Görükle', 40.228, 28.845),
      d('Kestel', 40.198, 29.212),
      d('Mudanya', 40.375, 28.883),
      d('Gemlik', 40.432, 29.156),
      d('İnegöl', 40.078, 29.51),
    ],
  },
};

export const CITY_LIST: City[] = PROVINCES.map(([plate, name, lat, lng, list]) => {
  const curated = CURATED[name];
  const center = curated?.center ?? d(name, lat, lng);
  const known = curated?.districts ?? [];
  const listed = new Set(known.map((x) => x.name));
  const rest = list
    .split('|')
    .filter((n) => !listed.has(n))
    .map((n): District => ({ name: n, lat: center.lat, lng: center.lng, approx: true }));
  return { name, plate, status: ALWAYS_OPEN.has(name) ? 'open' : 'soon', center, districts: [...known, ...rest] };
});

const collator = new Intl.Collator('tr-TR');

/** The 81 cities in alphabetical order, for lists people pick from. */
export const CITIES_BY_NAME: City[] = [...CITY_LIST].sort((a, b) => collator.compare(a.name, b.name));

/** A city's districts in alphabetical order, for drop-downs. */
export function districtsByName(city: City): District[] {
  return [...city.districts].sort((a, b) => collator.compare(a.name, b.name));
}

/** The districts whose own position is known, in the city's order: the ones a customer can pick as their area. */
export function knownDistricts(city: City): District[] {
  return city.districts.filter((x) => !x.approx);
}

/** The most populous cities, offered first where people pick a city. */
export const POPULAR_CITY_NAMES = ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Antalya', 'Konya', 'Adana', 'Gaziantep'] as const;

/** Cities where businesses can sign up: all 81. */
export const REGISTRATION_CITIES = CITIES_BY_NAME;

export function acceptsBusinesses(city: City | undefined): boolean {
  return !!city;
}

/** Pilot şehir: eski kayıtlarda şehir bilgisi yoksa bu kabul edilir. */
export const DEFAULT_CITY_NAME = 'İzmir';

const BY_NAME = new Map(CITY_LIST.map((c) => [c.name.toLocaleLowerCase('tr-TR'), c]));

export function cityByName(name: string | null | undefined): City | undefined {
  if (!name) return undefined;
  return BY_NAME.get(name.trim().toLocaleLowerCase('tr-TR'));
}

/** The city, falling back to the pilot city for records saved before cities existed. */
export function cityOrDefault(name: string | null | undefined): City {
  return cityByName(name) ?? cityByName(DEFAULT_CITY_NAME)!;
}

export function findCityDistrict(cityName: string | null | undefined, districtName: string | null | undefined): District | undefined {
  if (!districtName) return undefined;
  return cityOrDefault(cityName).districts.find((x) => x.name === districtName);
}

/** Every district of every city, with its city: for search and nearest-area lookups. */
export const ALL_DISTRICTS: { city: City; district: District }[] = CITY_LIST.flatMap((city) => city.districts.map((district) => ({ city, district })));

/**
 * How far from its centre a point may lie and still be taken as being in a city. Provinces are
 * not circles; this is generous on purpose (the farthest town of Antalya or Mersin is under 200 km
 * from the centre) and only catches a pin dropped in the wrong part of the country.
 */
const CITY_REACH_KM = 230;

/** True when the point is within reach of the city (see CITY_REACH_KM). */
export function isNearCity(city: City, lat: number, lng: number): boolean {
  return distanceKm(lat, lng, city.center.lat, city.center.lng) <= CITY_REACH_KM;
}

/** How far a point is from a city: from its centre or its nearest district whose position is known. */
function kmToCity(city: City, lat: number, lng: number): number {
  let best = distanceKm(lat, lng, city.center.lat, city.center.lng);
  for (const x of city.districts) if (!x.approx) best = Math.min(best, distanceKm(lat, lng, x.lat, x.lng));
  return best;
}

/**
 * No point in Turkey is farther than this from every city centre; a point farther than this from
 * all of them is taken as being outside the country.
 */
const OUTSIDE_KM = 150;

/**
 * The city a point most likely lies in: the one whose centre (or known district) is closest.
 * Provinces are not circles: near a provincial border, and in the far corners of large provinces,
 * this can name the neighbour, so it is only ever a suggestion the person can change. Undefined
 * well outside Turkey.
 */
export function cityAt(lat: number, lng: number): City | undefined {
  let best: City | undefined;
  let bestKm = Infinity;
  for (const c of CITY_LIST) {
    const km = kmToCity(c, lat, lng);
    if (km < bestKm) {
      best = c;
      bestKm = km;
    }
  }
  return best && bestKm <= OUTSIDE_KM ? best : undefined;
}

/** A known district within this distance of a point is taken as the point's district. */
const DISTRICT_REACH_KM = 12;

/**
 * The city a point lies in and, where one is close enough, that city's nearest district whose
 * position is known. Districts that only carry the city centre are never guessed.
 */
export function areaAt(lat: number, lng: number): { city: City; district?: District } | undefined {
  const city = cityAt(lat, lng);
  if (!city) return undefined;
  let best: District | undefined;
  let bestKm = DISTRICT_REACH_KM;
  for (const x of city.districts) {
    if (x.approx) continue;
    const km = distanceKm(lat, lng, x.lat, x.lng);
    if (km < bestKm) {
      best = x;
      bestKm = km;
    }
  }
  return { city, district: best };
}
