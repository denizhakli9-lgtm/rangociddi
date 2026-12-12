/**
 * Ana sayfanın açılış bölümünden sonra gelen içerik: sektör kartları, işletme listesi, nasıl
 * çalışır, hizmete ve semte göre bağlantılar, sık sorulan sorular ve işletme sahiplerine çağrı.
 * Uygulamada `pages/customer/Home.tsx`, statik ana sayfada `seo/prerender.ts` aynı listeyi
 * gösterir; uygulama yalnızca işletme listesinin yerine canlı (boş saatleri gösteren) listeyi koyar.
 */
import type { Block, BlockLink, FaqItem } from '../blocks';
import { businessPath, faqSchema, itemListSchema, type SeoCategory, type SeoLang } from '../meta';
import { cityCategoryPath, cityPath, districtPath, locativeTr, type PlaceCity } from '../places';
import { buildFacets, isBookable, isLandingIndexable, sortForListing, toSummary, type ListingBusiness } from '../listing';
import { FAQ_PATH, bookingFaqItems, howItWorksBlock, ownerCtaBlock } from './common';
import { bookableSectorCounts, sectorItems } from './sectorBlocks';
import { SECTORS, sectorStatuses } from '../../sectors';

const pick = (lang: SeoLang, tr: string, en: string) => (lang === 'en' ? en : tr);

export interface HomeExtrasInput {
  lang: SeoLang;
  city: PlaceCity;
  /** Active categories in display order, in the page's language. */
  categories: SeoCategory[];
  /** The city's approved businesses; null while they are not known (the business and link sections are left out). */
  businesses: ListingBusiness[] | null;
  /** The project's Supabase URL, needed to show a business's own photo (see sectorCovers.ts). */
  supabaseUrl?: string;
}

/** How many businesses the home page lists (rows of three); all of them are on the city page. */
const MAX_HOME_BUSINESSES = 9;

/** The anchor of the sector cards: the header's "Sektörler" leads here. */
export const HOME_SECTORS_ID = 'sektorler';

/**
 * The searches offered under the home page's search box: the categories with the most bookable
 * businesses, so each one leads to a list that is not empty.
 */
export function popularCategories(input: Pick<HomeExtrasInput, 'city' | 'categories' | 'businesses'>, limit = 5): BlockLink[] {
  if (!input.businesses) return [];
  const facets = buildFacets(input.city, input.businesses, input.categories);
  return input.categories
    .map((c, order) => ({ c, order, n: facets.byCategory.get(c.slug) ?? 0 }))
    .filter(({ n }) => isLandingIndexable('cityCategory', n))
    .sort((a, z) => z.n - a.n || a.order - z.order)
    .slice(0, limit)
    .map(({ c }) => ({ label: c.name, path: cityCategoryPath(input.city, c.slug) }));
}

/** The real, bookable businesses shown on the home page, most popular first. */
function homeBusinesses(input: HomeExtrasInput): ListingBusiness[] {
  return input.businesses ? sortForListing(input.businesses.filter(isBookable)).slice(0, MAX_HOME_BUSINESSES) : [];
}

/** The same words as the live list in Home.tsx, so the heading does not change when the app takes over the static page. */
const businessesTitle = (lang: SeoLang, cityName: string) => pick(lang, `${locativeTr(cityName)} randevu alabileceğiniz işletmeler`, `Businesses you can book in ${cityName}`);

/**
 * The sentence under the home page's heading. What can be booked today is said plainly; the
 * sectors that have no bookable business yet are announced as coming, and drop out of the
 * sentence on their own once they have one.
 */
export function homeLead(lang: SeoLang, cityName: string, businesses: ListingBusiness[] | null | undefined, categories: readonly SeoCategory[]): string {
  const base = pick(
    lang,
    `Kuaför, berber ve güzellik randevunuzu online alın: ${locativeTr(cityName)}ki işletmeleri keşfedin, size uyan saati seçin.`,
    `Book hair, barber and beauty appointments online: discover businesses in ${cityName} and pick the time that suits you.`,
  );
  const statuses = sectorStatuses(bookableSectorCounts(businesses, categories));
  // Güzellik ve Bakım is what the first sentence is about.
  const soon = SECTORS.filter((s) => s.id !== 'guzellik' && statuses[s.id] === 'soon').map((s) => s.short[lang].toLocaleLowerCase(lang === 'en' ? 'en-US' : 'tr-TR'));
  if (!soon.length) return base;
  const list = soon.length > 1 ? `${soon.slice(0, -1).join(', ')} ${pick(lang, 've', 'and')} ${soon[soon.length - 1]}` : soon[0];
  const sentence = pick(lang, `${list} hizmetleri yakında.`, `${list} services are coming soon.`);
  return `${base} ${sentence.charAt(0).toLocaleUpperCase(lang === 'en' ? 'en-US' : 'tr-TR')}${sentence.slice(1)}`;
}

export function homeFaqItems(lang: SeoLang): FaqItem[] {
  return [
    {
      q: pick(lang, 'Rango nedir?', 'What is Rango?'),
      a: pick(
        lang,
        'Rango; kuaför, berber, güzellik merkezi, spa ve benzeri kişisel bakım işletmelerinden online randevu almanızı sağlayan bir platformdur. Rango İzmir’de başladı; Türkiye’nin 81 ilindeki işletmeler katılabiliyor ve şehrinizi seçtiğinizde o şehrin işletmelerini görürsünüz.',
        'Rango is a platform for booking hair salons, barbers, beauty salons, spas and similar personal-care businesses online. Rango started in İzmir; businesses in all 81 provinces of Türkiye can join, and choosing your city shows its businesses.',
      ),
    },
    {
      q: pick(lang, 'Rango’yu kullanmak ücretli mi?', 'Does it cost anything to use Rango?'),
      a: pick(
        lang,
        'Hayır. Hesap oluşturmak ve randevu almak müşteriler için ücretsizdir; ödeyeceğiniz tutar, işletmenin belirlediği hizmet fiyatıdır.',
        'No. Creating an account and booking is free for customers; what you pay is the service price set by the business.',
      ),
    },
    ...bookingFaqItems(lang),
  ];
}

export function homeExtraBlocks(input: HomeExtrasInput): Block[] {
  const { lang, city, categories, businesses } = input;
  const count = (n: number) => pick(lang, `${n} işletme`, n === 1 ? '1 business' : `${n} businesses`);
  const blocks: Block[] = [
    {
      kind: 'sectors',
      id: HOME_SECTORS_ID,
      title: pick(lang, 'Hangi sektörde randevu arıyorsunuz?', 'Which kind of appointment are you looking for?'),
      // The sectors that are not open yet are only named on one line under the open ones.
      soonLabel: pick(lang, 'Yakında', 'Coming soon'),
      items: sectorItems(lang, city, businesses, categories),
    },
  ];

  const listed = homeBusinesses(input);
  if (listed.length) {
    const labelOf = (b: ListingBusiness) => categories.find((c) => c.slug === b.categories?.slug)?.name;
    blocks.push({
      kind: 'businesses',
      tone: 'soft',
      title: businessesTitle(lang, city.name),
      items: listed.map((b) => toSummary(b, lang, { categoryLabel: labelOf(b), supabaseUrl: input.supabaseUrl })),
      action: { label: pick(lang, 'Tümünü gör', 'See all'), path: cityPath(city) },
    });
  }
  blocks.push(howItWorksBlock(lang));

  if (businesses) {
    const facets = buildFacets(city, businesses, categories);
    const services: BlockLink[] = categories
      .map((c) => ({ c, n: facets.byCategory.get(c.slug) ?? 0 }))
      .filter(({ n }) => isLandingIndexable('cityCategory', n))
      .map(({ c, n }) => ({ label: `${city.name} ${c.name}`, path: cityCategoryPath(city, c.slug), detail: count(n) }));
    if (isLandingIndexable('city', facets.total)) {
      services.unshift({ label: pick(lang, `${locativeTr(city.name)}ki tüm işletmeler`, `All businesses in ${city.name}`), path: cityPath(city), detail: count(facets.total) });
    }
    if (services.length) blocks.push({ kind: 'links', title: pick(lang, 'Hizmete göre keşfedin', 'Browse by service'), items: services });

    const districts: BlockLink[] = city.districts
      .map((d) => ({ d, n: facets.byDistrict.get(d.slug) ?? 0 }))
      .filter(({ n }) => isLandingIndexable('district', n))
      .map(({ d, n }) => ({ label: d.name, path: districtPath(city, d), detail: count(n) }));
    if (districts.length) blocks.push({ kind: 'links', title: pick(lang, 'Semte göre keşfedin', 'Browse by area'), items: districts });
  }

  blocks.push({ kind: 'faq', title: pick(lang, 'Sık sorulan sorular', 'Frequently asked questions'), items: homeFaqItems(lang) });
  blocks.push({
    kind: 'notice',
    text: pick(lang, 'Kapora, iptal, iade ve işletme üyeliği hakkında daha fazlası:', 'More about deposits, cancellations, refunds and joining as a business:'),
    link: { label: pick(lang, 'Tüm sorular ve yanıtlar', 'All questions and answers'), path: FAQ_PATH },
  });
  blocks.push(ownerCtaBlock(lang));
  return blocks;
}

/**
 * Structured data for the home page: the businesses it lists and the two questions about Rango
 * itself. The booking questions are shown here too, but they are marked up once, on /sss.
 */
export function homeSchemas(input: HomeExtrasInput): Record<string, unknown>[] {
  const listed = homeBusinesses(input);
  return [
    ...(listed.length ? [itemListSchema(businessesTitle(input.lang, input.city.name), listed.map((b) => ({ name: b.name, path: businessPath(b.slug) })))] : []),
    faqSchema(homeFaqItems(input.lang).slice(0, 2)),
  ];
}
