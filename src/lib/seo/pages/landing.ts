/**
 * Şehir, sektör, semt ve kategori sayfaları: `/izmir`, `/izmir/guzellik-ve-bakim`, `/izmir/kuafor`,
 * `/izmir/karsiyaka`, `/izmir/karsiyaka/berber`.
 *
 * Sayfanın tamamı (başlık, açıklama, metin, işletme listesi, fiyat tablosu, sık sorulan
 * sorular, iç bağlantılar, yapısal veri) işletme verisinden üretilir; elle yazılmış, yere
 * özgü bir iddia yoktur. Aynı işlev uygulamada (`pages/customer/Landing.tsx`) ve derleme
 * sırasında (`seo/prerender.ts`) çalışır, bu yüzden statik sayfa ile uygulama aynıdır.
 *
 * Dizin kuralı: sayfa yalnızca yeterli sayıda gerçek ve randevu alınabilir işletme
 * listeliyorsa dizine girer (`INDEX_THRESHOLDS`). Örnek işletmeler sayılmaz; yalnızca hiç
 * gerçek işletme yokken, sayfa boş kalmasın diye "örnek" olarak gösterilir (noindex).
 * Sektör sayfası ayrıca şehir sayfasından farklı bir liste gösteriyorsa dizine girer: şehrin
 * bütün işletmeleri tek sektördeyken iki sayfa aynı listeyi tekrarlar.
 */
import type { Block, BlockLink, FaqItem, PageModel } from '../blocks';
import { SITE_NAME, breadcrumbSchema, clip, faqSchema, itemListSchema, type PageMeta, type SeoCategory, type SeoLang } from '../meta';
import { cityCategoryPath, cityPath, citySectorPath, districtCategoryPath, districtPath, locativeTr, type PlaceCity, type PlaceDistrict } from '../places';
import {
  aggregateServicePrices,
  buildFacets,
  categorySlugsOf,
  filterByScope,
  formatPrice,
  formatPriceRange,
  inSector,
  isBookable,
  isLandingIndexable,
  isSampleBusiness,
  landingKind,
  lowestPrice,
  openOnWeekday,
  sortForListing,
  toSummary,
  type Facets,
  type LandingKind,
  type ListingBusiness,
} from '../listing';
import { bookingFaqItems, howItWorksBlock, ownerCtaBlock } from './common';
import { categoryLeadPhoto, sectorItems } from './sectorBlocks';
import { categoriesOfSector, categorySector, sectorById, sectorPhoto, type Sector } from '../../sectors';

export interface LandingInput {
  lang: SeoLang;
  city: PlaceCity;
  district?: PlaceDistrict;
  /** The page's category, with name and description in the page's language. */
  category?: SeoCategory;
  /** The page's sector (a city-wide page of its own; not combined with a district or a category). */
  sector?: Sector;
  /** Every active category in display order, in the page's language. */
  categories: SeoCategory[];
  /** Every approved business of the city (real and sample) with its active services. */
  businesses: ListingBusiness[];
  /** The project's Supabase URL, needed to show a business's own photo (see sectorCovers.ts). */
  supabaseUrl?: string;
}

export interface LandingModel extends PageModel {
  kind: LandingKind;
  path: string;
  /** Bookable businesses listed on the page. */
  count: number;
  indexable: boolean;
}

/** How many businesses a page lists; the rest stay reachable through search. */
const MAX_LISTED = 60;
const MAX_SAMPLES = 6;

const pick = (lang: SeoLang, tr: string, en: string) => (lang === 'en' ? en : tr);
const lowerTr = (text: string) => text.toLocaleLowerCase('tr-TR');

export function landingPath(city: PlaceCity, district?: PlaceDistrict, categorySlug?: string): string {
  if (district) return categorySlug ? districtCategoryPath(city, district, categorySlug) : districtPath(city, district);
  return categorySlug ? cityCategoryPath(city, categorySlug) : cityPath(city);
}

/**
 * What the listed businesses are called in the page's sentences: "işletme", or the sector's own
 * word ("eğitmen"). The Turkish suffixes added to these words below ("-ler", "-den", "-nden")
 * fit both; a new word with back vowels would need its own forms.
 */
interface Provider {
  tr: string;
  /** After a noun: "matematik eğitmeni", "berber işletmesi". */
  trOf: string;
  en: string;
  enPlural: string;
  /** The sector has a word of its own. */
  own: boolean;
}

function providerOf(sector: Sector | undefined): Provider {
  return sector?.provider ? { ...sector.provider, own: true } : { tr: 'işletme', trOf: 'işletmesi', en: 'business', enPlural: 'businesses', own: false };
}

function countLabel(lang: SeoLang, count: number, who: Provider = providerOf(undefined)): string {
  return pick(lang, `${count} ${who.tr}`, count === 1 ? `1 ${who.en}` : `${count} ${who.enPlural}`);
}

const thereAre = (n: number, who: Provider) => (n === 1 ? `There is 1 ${who.en}` : `There are ${n} ${who.enPlural}`);

/** "Berber (2), Kuaför (1)": what the listed businesses offer, most common first. */
function categoryMix(input: LandingInput, listed: ListingBusiness[]): { slug: string; name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const b of listed) {
    for (const slug of categorySlugsOf(b, input.categories)) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }
  return input.categories
    .filter((c) => counts.has(c.slug))
    .map((c) => ({ slug: c.slug, name: c.name, count: counts.get(c.slug)! }))
    .sort((a, z) => z.count - a.count);
}

function joinList(lang: SeoLang, parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} ${pick(lang, 've', 'and')} ${parts[parts.length - 1]}`;
}

/** The districts of the listed businesses, the ones with the most businesses first: "Buca", "Konak". */
function areasOf(listed: ListingBusiness[]): string[] {
  const counts = new Map<string, number>();
  for (const b of listed) {
    const name = b.district?.replace(/\s+/g, ' ').trim();
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, z) => z[1] - a[1] || a[0].localeCompare(z[0], 'tr')).map(([name]) => name);
}

/** How many district names a sentence carries before it says "and other areas". */
const MAX_AREAS = 5;

/** "Buca, Karabağlar ve Konak’ta" / "in Buca, Karabağlar and Konak". */
function areasPhrase(lang: SeoLang, areas: string[]): string {
  if (areas.length > MAX_AREAS) {
    const first = areas.slice(0, MAX_AREAS - 1).join(', ');
    return pick(lang, `${first} ve diğer semtlerde`, `in ${first} and other areas`);
  }
  if (lang === 'en') return `in ${joinList(lang, areas)}`;
  return joinList(lang, [...areas.slice(0, -1), locativeTr(areas[areas.length - 1])]);
}

interface Copy {
  eyebrow: string;
  h1: string;
  title: string;
  lead: string;
  description: string;
  listTitle: string;
}

function copyFor(input: LandingInput, kind: LandingKind, listed: ListingBusiness[]): Copy {
  const { lang, city, district, category } = input;
  const place = district?.name ?? city.name;
  const placeLoc = locativeTr(place);
  const placeEn = district ? `${district.name}, ${city.name}` : city.name;
  const n = listed.length;
  const min = lowestPrice(listed);
  const minText = min !== null ? formatPrice(min, lang) : '';
  const eyebrow = district ? `${city.name} · ${district.name}` : city.name;

  if (category) {
    const name = category.name;
    const nameLower = lang === 'en' ? name.toLowerCase() : lowerTr(name);
    const who = providerOf(sectorById(categorySector(category)));
    // A city-wide page also says where in the city the listed businesses are.
    const areas = district ? [] : areasOf(listed);
    const whoCap = `${who.tr.charAt(0).toLocaleUpperCase('tr-TR')}${who.tr.slice(1)}`;
    const where = areas.length
      ? pick(lang, ` ${whoCap}${n === 1 ? '' : 'ler'} ${areasPhrase(lang, areas)}.`, ` ${n === 1 ? 'It is' : 'They are'} ${areasPhrase(lang, areas)}.`)
      : '';
    const lead = n
      ? pick(
          lang,
          `${placeLoc} online randevu alabileceğiniz ${n} ${nameLower} ${who.trOf} var.${where}${minText ? ` En düşük hizmet fiyatı ${minText}.` : ''} Hizmeti ve saati seçin, randevunuzu online oluşturun.`,
          `${thereAre(n, who)} ${who.own ? `for ${nameLower}` : `offering ${nameLower} services`} in ${placeEn} that you can book online.${where}${minText ? ` Prices start at ${minText}.` : ''} Pick a service and a time, and book online.`,
        )
      : pick(
          lang,
          `${placeLoc} ${nameLower} için Rango’da henüz online randevu alınabilen bir ${who.tr} yok. Yeni ${who.tr}ler eklendikçe burada listelenir.`,
          `There is no ${who.en} for ${nameLower} in ${placeEn} that can be booked on Rango yet. New ${who.enPlural} appear here as they join.`,
        );
    return {
      eyebrow,
      // The heading is the phrase people search for ("İzmir Kuaför", "Karşıyaka Berber"). A lesson
      // reads better with the place first ("İzmir’de Matematik").
      h1: pick(lang, who.own ? `${placeLoc} ${name}` : `${place} ${name}`, `${name} in ${placeEn}`),
      title: pick(lang, `${place} ${name}: Online Randevu ve Fiyatlar | ${SITE_NAME}`, `${name} in ${placeEn}: Book Online | ${SITE_NAME}`),
      lead,
      description: clip(
        n
          ? pick(
              lang,
              `${placeLoc} ${n} ${nameLower} ${who.trOf}nden online randevu alın.${minText ? ` En düşük hizmet fiyatı ${minText}.` : ''} Hizmetleri ve fiyatları inceleyin, saati seçin.`,
              `Book ${nameLower} services in ${placeEn} online: ${countLabel(lang, n, who)}${minText ? `, prices from ${minText}` : ''}. Compare services and prices and pick a time.`,
            )
          : lead,
      ),
      listTitle: pick(lang, `${placeLoc}ki ${nameLower} ${who.tr}leri`, `${name} ${who.enPlural} in ${placeEn}`),
    };
  }

  const mix = categoryMix(input, listed);
  if (input.sector) {
    const name = input.sector.name[lang];
    const nameLower = lang === 'en' ? name.toLowerCase() : lowerTr(name);
    const offers = joinList(
      lang,
      mix.slice(0, 4).map((m) => (lang === 'en' ? m.name.toLowerCase() : lowerTr(m.name))),
    );
    const who = providerOf(input.sector);
    const lead = n
      ? pick(
          lang,
          `${placeLoc} ${nameLower} alanında online randevu alabileceğiniz ${n} ${who.tr} var${offers ? `: ${offers}` : ''}. Hizmetleri ve fiyatları karşılaştırın, size uyan saati seçin.`,
          `${thereAre(n, who)} for ${nameLower} in ${placeEn} that you can book online${offers ? `: ${offers}` : ''}. Compare services and prices and pick a time that suits you.`,
        )
      : input.sector.status === 'open'
        ? // An open sector whose first businesses have not joined yet: said as it is, with the door open.
          pick(
            lang,
            `${placeLoc} ${nameLower} alanı Rango’da açıldı; henüz online randevu alınabilen bir ${who.tr} yok. Yeni ${who.tr}ler eklendikçe burada listelenir.`,
            `${name} is now open on Rango in ${placeEn}; there is no ${who.en} that can be booked yet. New ${who.enPlural} appear here as they join.`,
          )
        : pick(
            lang,
            `${placeLoc} ${nameLower} alanında Rango’da henüz online randevu alınabilen bir ${who.tr} yok. Yeni ${who.tr}ler eklendikçe burada listelenir.`,
            `There is no ${who.en} for ${nameLower} in ${placeEn} that can be booked on Rango yet. New ${who.enPlural} appear here as they join.`,
          );
    return {
      eyebrow,
      h1: pick(lang, `${placeLoc} ${name}`, `${name} in ${placeEn}`),
      title: pick(lang, `${place} ${name}: Online Randevu | ${SITE_NAME}`, `${name} in ${placeEn}: Book Online | ${SITE_NAME}`),
      lead,
      description: clip(
        n
          ? pick(
              lang,
              `${placeLoc} ${nameLower} alanında ${n} ${who.tr}den online randevu alın${offers ? `: ${offers}` : ''}. Hizmetleri ve fiyatları inceleyin, saati seçin.`,
              `Book ${countLabel(lang, n, who)} for ${nameLower} in ${placeEn} online${offers ? `: ${offers}` : ''}. Compare services and prices and pick a time.`,
            )
          : lead,
      ),
      listTitle: who.own
        ? pick(lang, `${placeLoc}ki ${who.tr}ler`, `${who.enPlural.charAt(0).toUpperCase()}${who.enPlural.slice(1)} in ${placeEn}`)
        : pick(lang, `${placeLoc}ki ${nameLower} işletmeleri`, `${name} businesses in ${placeEn}`),
    };
  }
  // Category names in display order (stable across builds); as many as fit a search result title.
  const mixSlugs = new Set(mix.map((m) => m.slug));
  const mixNames = input.categories.filter((c) => mixSlugs.has(c.slug)).map((c) => c.name);
  let title = pick(lang, `${place} Online Randevu | ${SITE_NAME}`, `Book Online in ${placeEn} | ${SITE_NAME}`);
  for (let k = Math.min(3, mixNames.length); k >= 1; k--) {
    const names = joinList(lang, mixNames.slice(0, k));
    const candidate = pick(lang, `${place} ${names} Randevusu | ${SITE_NAME}`, `${names} Bookings in ${placeEn} | ${SITE_NAME}`);
    if (candidate.length <= 60) {
      title = candidate;
      break;
    }
  }
  const mixText = joinList(
    lang,
    mix.slice(0, 4).map((m) => (lang === 'en' ? m.name.toLowerCase() : lowerTr(m.name))),
  );
  const lead = n
    ? pick(
        lang,
        `${placeLoc} online randevu alabileceğiniz ${n} işletme var${mixText ? `: ${mixText}` : ''}. Hizmetleri ve fiyatları karşılaştırın, size uyan saati seçin.`,
        `${n === 1 ? 'There is 1 business' : `There are ${n} businesses`} in ${placeEn} that you can book online${mixText ? `: ${mixText}` : ''}. Compare services and prices and pick a time that suits you.`,
      )
    : pick(
        lang,
        `${placeLoc} Rango’da henüz online randevu alınabilen bir işletme yok. Yeni işletmeler eklendikçe burada listelenir.`,
        `There is no business in ${placeEn} that can be booked on Rango yet. New businesses appear here as they join.`,
      );
  return {
    eyebrow: kind === 'city' ? pick(lang, 'Şehir', 'City') : city.name,
    h1: pick(lang, `${placeLoc} online randevu`, `Book online in ${placeEn}`),
    title,
    lead,
    description: clip(
      n
        ? pick(
            lang,
            `${placeLoc} ${n} işletmeden online randevu alın${mixText ? `: ${mixText}` : ''}. Hizmetleri ve fiyatları inceleyin, size uyan saati seçin.`,
            `Book ${countLabel(lang, n)} in ${placeEn} online${mixText ? `: ${mixText}` : ''}. Compare services and prices and pick a time that suits you.`,
          )
        : lead,
    ),
    listTitle: pick(lang, `${placeLoc}ki işletmeler`, `Businesses in ${placeEn}`),
  };
}

function breadcrumb(input: LandingInput): { name: string; path: string }[] {
  const { city, district, category } = input;
  const items = [
    { name: SITE_NAME, path: '/' },
    { name: city.name, path: cityPath(city) },
  ];
  if (input.sector) items.push({ name: input.sector.name[input.lang], path: citySectorPath(city, input.sector.slug) });
  if (district) items.push({ name: district.name, path: districtPath(city, district) });
  if (category) items.push({ name: category.name, path: landingPath(city, district, category.slug) });
  return items;
}

/** Links to the other landing pages that have enough businesses to be worth a visit. */
function siblingBlocks(input: LandingInput, facets: Facets): Block[] {
  const { lang, city, district, category, categories } = input;
  const blocks: Block[] = [];
  const place = district?.name ?? city.name;
  const placeLoc = locativeTr(place);

  if (category) {
    // The same service in the districts that list it.
    const districts: BlockLink[] = city.districts
      .filter((d) => d.slug !== district?.slug)
      .map((d) => ({ d, count: facets.byDistrictCategory.get(`${d.slug}/${category.slug}`) ?? 0 }))
      .filter(({ count }) => isLandingIndexable('districtCategory', count))
      .map(({ d, count }) => ({ label: `${d.name} ${category.name}`, path: districtCategoryPath(city, d, category.slug), detail: countLabel(lang, count) }));
    if (district && isLandingIndexable('cityCategory', facets.byCategory.get(category.slug) ?? 0)) {
      districts.unshift({ label: pick(lang, `Tüm ${city.name}`, `All of ${city.name}`), path: cityCategoryPath(city, category.slug), detail: countLabel(lang, facets.byCategory.get(category.slug) ?? 0) });
    }
    if (districts.length) {
      blocks.push({ kind: 'links', title: pick(lang, `Semte göre ${lowerTr(category.name)}`, `${category.name} by area`), items: districts });
    }
  }

  // Other services in the same place.
  const services: BlockLink[] = categories
    .filter((c) => c.slug !== category?.slug)
    .map((c) => ({ c, count: district ? (facets.byDistrictCategory.get(`${district.slug}/${c.slug}`) ?? 0) : (facets.byCategory.get(c.slug) ?? 0) }))
    .filter(({ count }) => isLandingIndexable(district ? 'districtCategory' : 'cityCategory', count))
    .map(({ c, count }) => ({ label: district ? `${district.name} ${c.name}` : `${city.name} ${c.name}`, path: landingPath(city, district, c.slug), detail: countLabel(lang, count) }));
  if (services.length) {
    blocks.push({
      kind: 'links',
      title: category ? pick(lang, `${placeLoc} diğer hizmetler`, `Other services in ${place}`) : pick(lang, `${placeLoc} hizmetler`, `Services in ${place}`),
      items: services,
    });
  }

  if (!category) {
    // Other districts of the city.
    const districts: BlockLink[] = city.districts
      .filter((d) => d.slug !== district?.slug)
      .map((d) => ({ d, count: facets.byDistrict.get(d.slug) ?? 0 }))
      .filter(({ count }) => isLandingIndexable('district', count))
      .map(({ d, count }) => ({ label: d.name, path: districtPath(city, d), detail: countLabel(lang, count) }));
    if (districts.length) {
      blocks.push({ kind: 'links', title: district ? pick(lang, 'Diğer semtler', 'Other areas') : pick(lang, 'Semte göre keşfedin', 'Browse by area'), items: districts });
    }
  }
  return blocks;
}

function priceTable(input: LandingInput, listed: ListingBusiness[]): Block | null {
  const { lang, district, city, category } = input;
  const rows = aggregateServicePrices(listed);
  if (!rows.length) return null;
  const place = district?.name ?? city.name;
  const several = listed.length > 1;
  return {
    kind: 'table',
    title: category ? pick(lang, `${place} ${lowerTr(category.name)} fiyatları`, `${category.name} prices in ${place}`) : pick(lang, `${locativeTr(place)} hizmetler ve fiyatlar`, `Services and prices in ${place}`),
    head: several ? [pick(lang, 'Hizmet', 'Service'), pick(lang, 'Fiyat', 'Price'), pick(lang, 'İşletme', 'Businesses')] : [pick(lang, 'Hizmet', 'Service'), pick(lang, 'Fiyat', 'Price')],
    rows: rows.map((row) => (several ? [row.name, formatPriceRange(row.min, row.max, lang), String(row.businesses)] : [row.name, formatPriceRange(row.min, row.max, lang)])),
    note: pick(
      lang,
      'Fiyatlar, bu sayfada listelenen işletmelerin Rango’daki güncel hizmet listelerinden alınır; kesin fiyat işletmenin sayfasında yazar.',
      'Prices come from the current service lists of the businesses on this page; the exact price is on each business page.',
    ),
  };
}

/** The questions only this page can answer, built from the businesses it lists. */
function ownFaqItems(input: LandingInput, listed: ListingBusiness[]): FaqItem[] {
  const { lang, city, district, category } = input;
  const items: FaqItem[] = [];
  const place = district?.name ?? city.name;
  const placeLoc = locativeTr(place);
  const n = listed.length;
  if (!category || !n) return items;
  // The questions below speak of businesses and their opening hours; they do not fit a tutor.
  if (providerOf(sectorById(categorySector(category))).own) return items;

  const nameLower = lang === 'en' ? category.name.toLowerCase() : lowerTr(category.name);
  const prices = listed.flatMap((b) => b.services.map((s) => Number(s.price))).filter((p) => Number.isFinite(p) && p > 0);
  if (prices.length) {
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range =
      min === max
        ? pick(lang, `hizmet fiyatı ${formatPrice(min, lang)}`, `the service price is ${formatPrice(min, lang)}`)
        : pick(lang, `hizmet fiyatları ${formatPrice(min, lang)} ile ${formatPrice(max, lang)} arasında`, `service prices range from ${formatPrice(min, lang)} to ${formatPrice(max, lang)}`);
    items.push({
      q: pick(lang, `${place} ${nameLower} fiyatları ne kadar?`, `How much do ${nameLower} services cost in ${place}?`),
      a: pick(
        lang,
        `Rango’da listelenen, ${placeLoc}ki ${n} ${nameLower} işletmesinde ${range}. Her hizmetin güncel fiyatı işletmenin sayfasındaki hizmet listesinde yazar.`,
        `At the ${countLabel(lang, n)} listed for ${nameLower} in ${place} on Rango, ${range}. The current price of each service is on the business page.`,
      ),
    });
  }
  // Only when every listed business has published its hours; otherwise "closed" could be wrong.
  if (listed.every((b) => (b.working_hours ?? []).length > 0)) {
    const sunday = openOnWeekday(listed, 7);
    const names = joinList(lang, sunday.slice(0, 5).map((b) => b.name));
    items.push({
      q: pick(lang, `${placeLoc} pazar günü açık ${nameLower} işletmesi var mı?`, `Are there any ${nameLower} businesses open on Sundays in ${place}?`),
      a: sunday.length
        ? pick(
            lang,
            `Evet. Çalışma saatlerine göre ${names} pazar günü de açık. Güncel saatler işletmenin sayfasında yer alır.`,
            `Yes. According to their opening hours, ${names} ${sunday.length === 1 ? 'is' : 'are'} also open on Sundays. Current hours are on the business page.`,
          )
        : pick(
            lang,
            n === 1
              ? `Rango’da listelenen, ${placeLoc}ki ${nameLower} işletmesi çalışma saatlerine göre pazar günü kapalı. Güncel saatler işletmenin sayfasında yer alır.`
              : `Rango’da listelenen, ${placeLoc}ki ${nameLower} işletmeleri çalışma saatlerine göre pazar günü kapalı. Güncel saatler işletmenin sayfasında yer alır.`,
            n === 1
              ? `According to its opening hours, the business listed for ${nameLower} in ${place} is closed on Sundays. Current hours are on the business page.`
              : `According to their opening hours, the businesses listed for ${nameLower} in ${place} are closed on Sundays. Current hours are on the business page.`,
          ),
    });
  }

  // Where in the city (a district page has only its own district to name).
  const areas = district ? [] : areasOf(listed);
  if (areas.length) {
    items.push({
      q: pick(lang, `${placeLoc} hangi semtlerde ${nameLower} var?`, `Which areas of ${place} have ${nameLower} businesses?`),
      a: pick(
        lang,
        n === 1
          ? `Rango’da listelenen ${nameLower} işletmesi ${areasPhrase(lang, areas)}. Yeni işletmeler eklendikçe bu sayfada listelenir.`
          : `Rango’da listelenen ${n} ${nameLower} işletmesi ${areasPhrase(lang, areas)}. Yeni işletmeler eklendikçe bu sayfada listelenir.`,
        n === 1
          ? `The business listed for ${nameLower} on Rango is ${areasPhrase(lang, areas)}. New businesses appear on this page as they join.`
          : `The ${n} businesses listed for ${nameLower} on Rango are ${areasPhrase(lang, areas)}. New businesses appear on this page as they join.`,
      ),
    });
  }

  // Opening and closing times, only when every listed business has published hours that end the same day.
  const open = listed.flatMap((b) => (b.working_hours ?? []).filter((h) => !h.is_closed));
  const clock = (time: string) => time.slice(0, 5);
  if (listed.every((b) => (b.working_hours ?? []).length > 0) && open.length && open.every((h) => /^\d{2}:\d{2}/.test(h.open_time) && /^\d{2}:\d{2}/.test(h.close_time) && clock(h.close_time) > clock(h.open_time))) {
    const earliest = open.map((h) => clock(h.open_time)).sort()[0];
    const latest = open.map((h) => clock(h.close_time)).sort().pop()!;
    items.push({
      q: pick(lang, `${placeLoc} ${nameLower} işletmeleri kaçta açılıyor, kaça kadar açık?`, `What are the opening hours of ${nameLower} businesses in ${place}?`),
      a: pick(
        lang,
        n === 1
          ? `Rango’da listelenen ${nameLower} işletmesinin çalışma saatlerine göre en erken açılış ${earliest}, en geç kapanış ${latest}. Gün gün saatler işletmenin sayfasında yazar; randevu alırken yalnızca boş saatler gösterilir.`
          : `Rango’da listelenen ${n} ${nameLower} işletmesinin çalışma saatlerine göre en erken açılış ${earliest}, en geç kapanış ${latest}. Gün gün saatler her işletmenin sayfasında yazar; randevu alırken yalnızca boş saatler gösterilir.`,
        `According to the opening hours of the ${countLabel(lang, n)} listed for ${nameLower} on Rango, the earliest opening is ${earliest} and the latest closing is ${latest}. Each business page shows its hours day by day; only free times are offered when you book.`,
      ),
    });
  }

  // Deposit: each business sets its own (a value of 0 means none).
  if (listed.every((b) => b.deposit_value !== undefined && b.deposit_value !== null && Number.isFinite(Number(b.deposit_value)))) {
    const asking = listed.filter((b) => Number(b.deposit_value) > 0).length;
    const shown = pick(
      lang,
      'Kapora tutarı, randevuyu onaylamadan önce özet adımında gösterilir ve hizmet bedelinden düşülür.',
      'The deposit is shown in the summary step before you confirm and is deducted from the service price.',
    );
    items.push({
      q: pick(lang, `${placeLoc} ${nameLower} randevusu için kapora ödenir mi?`, `Do ${nameLower} bookings in ${place} need a deposit?`),
      a:
        asking === 0
          ? pick(
              lang,
              n === 1
                ? `Rango’da listelenen ${nameLower} işletmesi online randevuda kapora istemiyor; ücreti işletmede ödersiniz.`
                : `Rango’da listelenen ${n} ${nameLower} işletmesi online randevuda kapora istemiyor; ücreti işletmede ödersiniz.`,
              `The ${countLabel(lang, n)} listed for ${nameLower} on Rango ${n === 1 ? 'does' : 'do'} not ask for a deposit; you pay at the business.`,
            )
          : asking === n
            ? pick(
                lang,
                n === 1
                  ? `Rango’da listelenen ${nameLower} işletmesi online randevuda kapora istiyor. ${shown}`
                  : `Rango’da listelenen ${n} ${nameLower} işletmesi online randevuda kapora istiyor. ${shown}`,
                `The ${countLabel(lang, n)} listed for ${nameLower} on Rango ${n === 1 ? 'asks' : 'ask'} for a deposit when you book online. ${shown}`,
              )
            : pick(
                lang,
                `İşletmeye göre değişir: Rango’da listelenen ${n} ${nameLower} işletmesinden ${asking} işletme kapora istiyor, ${n - asking} işletme istemiyor. ${shown}`,
                `It depends on the business: of the ${n} businesses listed for ${nameLower} on Rango, ${asking} ask for a deposit and ${n - asking} do not. ${shown}`,
              ),
    });
  }

  // What the listed businesses offer. With several businesses only the services that more than one
  // of them lists are named: a single long menu would otherwise speak for the whole category.
  const rows = aggregateServicePrices(listed, 60);
  const offered = (n > 1 ? rows.filter((row) => row.businesses > 1) : rows).slice(0, 6).map((row) => row.name);
  if (offered.length >= 3) {
    items.push({
      q: pick(lang, `${placeLoc} ${nameLower} işletmelerinde hangi hizmetler var?`, `Which services do ${nameLower} businesses in ${place} offer?`),
      a: pick(
        lang,
        n === 1
          ? `Rango’da listelenen ${nameLower} işletmesinin hizmet listesinden bazıları: ${joinList(lang, offered)}. Hizmetlerin tamamı, süreleri ve fiyatları işletmenin sayfasında yer alır.`
          : `Rango’da listelenen ${nameLower} işletmelerinden birden fazlasının sunduğu hizmetlerden bazıları: ${joinList(lang, offered)}. Hizmetlerin tamamı, süreleri ve fiyatları işletme sayfalarında yer alır.`,
        n === 1
          ? `Some of the services of the business listed for ${nameLower} on Rango: ${joinList(lang, offered)}. Every service, with its duration and price, is on the business page.`
          : `Some of the services offered by more than one of the ${nameLower} businesses on Rango: ${joinList(lang, offered)}. Every service, with its duration and price, is on the business pages.`,
      ),
    });
  }
  return items;
}

/**
 * The pills under the opening band. A sector page lists its categories; a city-wide category
 * page lists its sector's categories with its own marked, so one can move sideways.
 */
function categoryChips(input: LandingInput, facets: Facets, sectorOpen: (sector: Sector) => boolean): Block | null {
  const { lang, city, district, category, categories } = input;
  if (district) return null;
  const sector = input.sector ?? (category ? sectorById(categorySector(category)) : undefined);
  if (!sector) return null;
  const inSectorNow = categoriesOfSector(categories, sector.id).map((c) => ({ c, count: facets.byCategory.get(c.slug) ?? 0 }));
  // A sector that has just opened has nothing to count yet: its categories are all shown, so
  // that visitors and the businesses about to join see what it covers.
  const fresh = sector.status === 'open' && inSectorNow.every(({ count }) => count === 0);
  const items = inSectorNow
    .filter(({ c, count }) => fresh || c.slug === category?.slug || isLandingIndexable('cityCategory', count))
    .map(({ c, count }) => ({ label: c.name, path: cityCategoryPath(city, c.slug), detail: count ? String(count) : undefined, current: c.slug === category?.slug }));
  // The pill that leads up: the sector's own page, or the city's while the sector has no page worth visiting.
  const all = input.sector || sectorOpen(sector) ? { label: pick(lang, 'Tümü', 'All'), path: citySectorPath(city, sector.slug), current: !!input.sector } : null;
  if (!items.length || items.length + (all ? 1 : 0) < 2) return null;
  return { kind: 'chips', label: pick(lang, `${sector.name[lang]} kategorileri`, `${sector.name[lang]} categories`), sector: sector.id, items: all ? [all, ...items] : items };
}

export function buildLandingPage(input: LandingInput): LandingModel {
  const { lang, city, district, category } = input;
  // A sector page is city-wide and has no category of its own.
  const sector = district || category ? undefined : input.sector;
  const scope = { district, categorySlug: category?.slug };
  const kind: LandingKind = sector ? 'citySector' : landingKind(scope);
  const path = sector ? citySectorPath(city, sector.slug) : landingPath(city, district, category?.slug);
  const inScope = sector ? inSector(input.businesses, sector.id, input.categories) : filterByScope(city, input.businesses, scope, input.categories);
  const listed = sortForListing(inScope.filter(isBookable));
  const samples = listed.length ? [] : sortForListing(inScope.filter((b) => isSampleBusiness(b) && b.services.length > 0)).slice(0, MAX_SAMPLES);
  const facets = buildFacets(city, input.businesses, input.categories);
  // A sector page that lists exactly what the city page lists only repeats it.
  const indexable = isLandingIndexable(kind, listed.length) && (!sector || listed.length < facets.total);
  const copy = copyFor({ ...input, sector }, kind, listed);
  const labelOf = (b: ListingBusiness) => input.categories.find((c) => c.slug === b.categories?.slug)?.name;
  const summary = (b: ListingBusiness) => toSummary(b, lang, { categoryLabel: labelOf(b), supabaseUrl: input.supabaseUrl });
  const place = district?.name ?? city.name;

  const searchParams = new URLSearchParams();
  if (category) searchParams.set('kategori', category.slug);
  if (district) searchParams.set('q', district.name);
  const query = searchParams.toString();
  const searchPath = `/ara${query ? `?${query}` : ''}`;

  const trail = breadcrumb({ ...input, sector });
  const cards = sectorItems(lang, city, input.businesses, input.categories);
  const sectorOpen = (s: Sector) => !!cards.find((card) => card.id === s.id)?.path;
  // The band takes the colour of the page's sector; a city or district page stays neutral.
  const tone = sector?.id ?? (category ? categorySector(category) : undefined);
  const photo = sector
    ? { src: `/${sectorPhoto(sector.id)}`, alt: sector.photoAlt[lang] }
    : category
      ? { src: categoryLeadPhoto(category), alt: '' }
      : undefined;
  const blocks: Block[] = [
    {
      kind: 'hero',
      title: copy.h1,
      lead: copy.lead,
      band: {
        sector: tone,
        crumbs: trail,
        image: photo,
        search: {
          label: pick(lang, 'Hizmet veya işletme ara', 'Search services or businesses'),
          submit: pick(lang, 'Ara', 'Search'),
          params: category ? { kategori: category.slug } : undefined,
        },
      },
    },
  ];
  const chips = categoryChips({ ...input, sector }, facets, sectorOpen);
  if (chips) blocks.push(chips);
  // The invitation to join speaks the language of the page's sector ("özel ders mi veriyorsunuz?").
  const ownerSector = sector ?? (category ? sectorById(categorySector(category)) : undefined);
  const ownerCta = ownerCtaBlock(lang, place, ownerSector);
  // With nobody listed yet, the invitation is what the page has to offer: it comes first.
  const inviteFirst = !!ownerSector?.provider && !listed.length;
  if (inviteFirst) blocks.push(ownerCta);

  if (listed.length) {
    blocks.push({
      kind: 'businesses',
      title: copy.listTitle,
      text: listed.length > MAX_LISTED ? pick(lang, `En çok tercih edilen ${MAX_LISTED} işletme gösteriliyor.`, `Showing the ${MAX_LISTED} most popular businesses.`) : undefined,
      items: listed.slice(0, MAX_LISTED).map(summary),
      // The sector is not a search filter, so its page does not offer the sorted list.
      action: listed.length > 1 && !sector ? { label: pick(lang, 'Filtrele ve sırala', 'Filter and sort'), path: searchPath } : undefined,
    });
  } else if (samples.length) {
    blocks.push({
      kind: 'businesses',
      title: pick(lang, 'Örnek işletmeler', 'Sample businesses'),
      text: pick(
        lang,
        'Aşağıdakiler, Rango’nun nasıl çalıştığını göstermek için hazırlanmış örnek işletmelerdir; hizmet ve fiyat bilgileri temsilidir, randevu alınamaz.',
        'These are sample businesses created to show how Rango works; their services and prices are illustrative and they cannot be booked.',
      ),
      items: samples.map(summary),
    });
  }

  const table = priceTable(input, listed);
  if (table) blocks.push(table);
  if (sector) {
    blocks.push({ kind: 'sectors', title: pick(lang, 'Diğer sektörler', 'Other sectors'), compact: true, items: cards.filter((card) => card.id !== sector.id) });
  } else {
    // The city page is where the sectors meet.
    if (kind === 'city') blocks.push({ kind: 'sectors', title: pick(lang, 'Sektörler', 'Sectors'), compact: true, items: cards });
    blocks.push(...siblingBlocks(input, facets));
  }
  blocks.push(howItWorksBlock(lang));
  // The page's own questions first, then the ones every listing page answers the same way. Only
  // the page's own questions are marked up as FAQPage; the common ones are marked up once, on /sss.
  const ownQuestions = ownFaqItems(input, listed);
  blocks.push({ kind: 'faq', title: pick(lang, 'Sık sorulan sorular', 'Frequently asked questions'), items: [...ownQuestions, ...bookingFaqItems(lang)] });
  if (!inviteFirst) blocks.push(ownerCta);

  const meta: PageMeta = {
    title: copy.title,
    description: copy.description,
    path,
    noindex: !indexable,
    jsonLd: [
      breadcrumbSchema(trail),
      ...(listed.length ? [itemListSchema(copy.listTitle, listed.slice(0, MAX_LISTED).map((b) => ({ name: b.name, path: `/i/${b.slug}` })))] : []),
      ...(indexable && ownQuestions.length ? [faqSchema(ownQuestions)] : []),
    ],
  };

  return { kind, path, count: listed.length, indexable, meta, blocks };
}
