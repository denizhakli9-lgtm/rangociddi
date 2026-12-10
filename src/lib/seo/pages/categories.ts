/**
 * Kategoriler sayfasının (`/kategoriler`) modeli: her sektör, altında kendi kategorileriyle.
 * Uygulama (`pages/customer/Categories.tsx`) ve statik sayfa (`seo/prerender.ts`) aynı modeli çizer.
 */
import type { SectorItem } from '../blocks';
import type { SeoCategory, SeoLang } from '../meta';
import { fromPriceLabel } from '../format';
import { inCategory, isBookable, lowestPrice, type ListingBusiness } from '../listing';
import { cityCategoryPath, locativeTr, type PlaceCity } from '../places';
import { categoriesOfSector, categorySector, sectorById } from '../../sectors';
import { sectorItems } from './sectorBlocks';

const pick = (lang: SeoLang, tr: string, en: string) => (lang === 'en' ? en : tr);

export interface CategoryEntry {
  slug: string;
  name: string;
  description?: string;
  path: string;
  /** "3 işletme": real businesses that can be booked. Left out while the businesses are not known. */
  count?: string;
  /** "₺450’den", after the count. */
  priceFrom?: string;
  /** Said instead of the count when the category has no bookable business yet. */
  note?: string;
}

export interface CategoryGroup {
  /** The sector's card data: its page when it has one, otherwise "Yakında". */
  sector: SectorItem;
  categories: CategoryEntry[];
}

export interface CategoriesPageModel {
  title: string;
  lead: string;
  groups: CategoryGroup[];
}

export function categoriesPageModel(lang: SeoLang, city: PlaceCity, categories: readonly SeoCategory[], businesses: ListingBusiness[] | null | undefined): CategoriesPageModel {
  const bookable = businesses ? businesses.filter(isBookable) : null;
  const entry = (c: SeoCategory): CategoryEntry => {
    const listed = bookable?.filter((b) => inCategory(b, c.slug, categories));
    const min = listed ? lowestPrice(listed) : null;
    return {
      slug: c.slug,
      name: c.name,
      description: c.description?.trim() || undefined,
      path: cityCategoryPath(city, c.slug),
      count: listed?.length ? pick(lang, `${listed.length} işletme`, listed.length === 1 ? '1 business' : `${listed.length} businesses`) : undefined,
      priceFrom: listed?.length && min ? fromPriceLabel(min, lang) : undefined,
      // No bookable business yet: "Yakında", or what the sector says of itself ("Eğitmen kaydı açık").
      note: listed && !listed.length ? (sectorById(categorySector(c)).emptyNote?.[lang] ?? pick(lang, 'Yakında', 'Coming soon')) : undefined,
    };
  };
  return {
    title: pick(lang, 'Hizmet kategorileri', 'Service categories'),
    lead: pick(lang, `${locativeTr(city.name)}ki işletmeleri sektöre ve kategoriye göre keşfedin.`, `Browse businesses in ${city.name} by sector and category.`),
    groups: sectorItems(lang, city, businesses, categories).map((sector) => ({ sector, categories: categoriesOfSector(categories, sector.id).map(entry) })),
  };
}
