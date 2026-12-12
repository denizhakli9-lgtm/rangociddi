/**
 * Şehir ve semt sayfalarının adresleri (`/izmir`, `/izmir/karsiyaka`, `/izmir/karsiyaka/berber`).
 *
 * Semt listesi uygulamanın kendi listesidir (`src/lib/cities.ts`); işletme sahipleri ilçeyi bu
 * listeden seçtiği için işletmelerin `district` alanı buradaki adlarla birebir aynıdır.
 * Saf veri/işlev dosyasıdır: hem tarayıcıda hem derleme eklentisinde kullanılır.
 */
import { cityOrDefault } from '../cities';

export interface PlaceDistrict {
  name: string;
  slug: string;
  lat: number;
  lng: number;
}

export interface PlaceCity {
  name: string;
  slug: string;
  districts: PlaceDistrict[];
}

const FOLD: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/** "Karşıyaka" → "karsiyaka", "Güzelbahçe" → "guzelbahce". */
export function slugifyTr(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşüâîû]/g, (c) => FOLD[c] ?? c)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const BACK_VOWELS = 'aıou';
const FRONT_VOWELS = 'eiöü';
const VOICELESS = 'fstkçşhp';

/**
 * Turkish locative for a place name: "Karşıyaka’da", "Konak’ta", "Narlıdere’de", "İzmir’de".
 * Add "ki" for "the ones in": `${locativeTr('Konak')}ki` → "Konak’taki".
 */
export function locativeTr(name: string): string {
  const lower = name.toLocaleLowerCase('tr-TR');
  let vowel = 'a';
  for (let i = lower.length - 1; i >= 0; i--) {
    if (BACK_VOWELS.includes(lower[i])) {
      vowel = 'a';
      break;
    }
    if (FRONT_VOWELS.includes(lower[i])) {
      vowel = 'e';
      break;
    }
  }
  const consonant = VOICELESS.includes(lower[lower.length - 1]) ? 't' : 'd';
  return `${name}’${consonant}${vowel}`;
}

/**
 * "İzmir" → "İzmir’e", "Ankara" → "Ankara’ya", "Van" → "Van’a": the place name with the Turkish
 * dative ending ("to …"), written after an apostrophe as proper names are.
 */
export function dativeTr(name: string): string {
  const lower = name.toLocaleLowerCase('tr-TR');
  let vowel = 'a';
  for (let i = lower.length - 1; i >= 0; i--) {
    if (BACK_VOWELS.includes(lower[i])) break;
    if (FRONT_VOWELS.includes(lower[i])) {
      vowel = 'e';
      break;
    }
  }
  const last = lower[lower.length - 1];
  const endsInVowel = BACK_VOWELS.includes(last) || FRONT_VOWELS.includes(last);
  return `${name}’${endsInVowel ? 'y' : ''}${vowel}`;
}

/** The question word after a locative: "İzmir’de mi", "Ankara’da mı". */
export function locativeQuestionTr(name: string): string {
  const loc = locativeTr(name);
  return `${loc} ${loc.endsWith('a') ? 'mı' : 'mi'}`;
}

/**
 * Kendi sayfaları (`/izmir`, `/izmir/karsiyaka`, …) olan şehirler.
 *
 * Uygulama `src/lib/cities.ts` içindeki tüm açık şehirlerde çalışır, ama bir şehrin sayfaları
 * ancak o şehirde işletme kayıtları başladığında açılır; boş şehir sayfası üretilmez. Şimdilik
 * yalnızca kayıtlı işletmesi olan pilot şehir İzmir burada.
 *
 * Yeni bir şehrin sayfalarını açmak: adını bu listeye ekleyin. Not: statik derleme
 * (seo/prerender.ts) şu an yalnızca `DEFAULT_CITY` için sayfa ve sitemap üretiyor; ikinci şehir
 * açılırken orası da bu listeyi dolaşacak şekilde güncellenmeli.
 */
const CITIES_WITH_PAGES = ['İzmir'];

// District pages are made only for districts whose own position is known (the city's curated list);
// the other official districts only carry the city centre (src/lib/cities.ts).
export const CITIES: PlaceCity[] = CITIES_WITH_PAGES.map((name) => {
  const city = cityOrDefault(name);
  const districts = city.districts.filter((d) => !d.approx);
  return { name: city.name, slug: slugifyTr(city.name), districts: districts.map((d) => ({ name: d.name, slug: slugifyTr(d.name), lat: d.lat, lng: d.lng })) };
});

/** Rango's pilot city; every landing address currently starts with it. */
export const DEFAULT_CITY = CITIES[0];

/**
 * The landing-page city a business belongs to, or undefined while its city has no pages yet
 * (its page then links to neither a city nor a city category). Records saved before cities
 * existed have no other city than İzmir.
 */
export function pagesCityOf(cityName: string | null | undefined): PlaceCity | undefined {
  const name = (cityName?.trim() || DEFAULT_CITY.name).toLocaleLowerCase('tr-TR');
  return CITIES.find((c) => c.name.toLocaleLowerCase('tr-TR') === name);
}

export function findCity(slug: string | undefined): PlaceCity | undefined {
  return CITIES.find((c) => c.slug === slug);
}

export function findDistrict(city: PlaceCity, slug: string | undefined): PlaceDistrict | undefined {
  return city.districts.find((d) => d.slug === slug);
}

/** Matches a business's stored district name ("Karşıyaka") to its place entry. */
export function districtByName(city: PlaceCity, name: string | null | undefined): PlaceDistrict | undefined {
  if (!name) return undefined;
  const slug = slugifyTr(name);
  return city.districts.find((d) => d.slug === slug);
}

export function cityPath(city: PlaceCity): string {
  return `/${city.slug}`;
}

/** `/izmir/kuafor` */
export function cityCategoryPath(city: PlaceCity, categorySlug: string): string {
  return `/${city.slug}/${categorySlug}`;
}

/** `/izmir/guzellik-ve-bakim`: a sector's page (slugs: src/lib/sectors.ts). */
export function citySectorPath(city: PlaceCity, sectorSlug: string): string {
  return `/${city.slug}/${sectorSlug}`;
}

/** `/izmir/karsiyaka` */
export function districtPath(city: PlaceCity, district: PlaceDistrict): string {
  return `/${city.slug}/${district.slug}`;
}

/** `/izmir/karsiyaka/berber` */
export function districtCategoryPath(city: PlaceCity, district: PlaceDistrict, categorySlug: string): string {
  return `/${city.slug}/${district.slug}/${categorySlug}`;
}
