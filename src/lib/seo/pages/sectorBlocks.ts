/**
 * Sektör kartları ve sayfa başı şeritlerinin ortak parçaları: ana sayfa, şehir sayfası ve sektör
 * sayfası aynı kartları gösterir. Saf işlevlerdir; uygulama ve derleme aynı sonucu üretir.
 */
import type { SectorItem } from '../blocks';
import type { SeoLang } from '../meta';
import { citySectorPath, type PlaceCity } from '../places';
import { isBookable, type CategoryRef, type ListingBusiness } from '../listing';
import { sectorOf } from '../../sectorCovers';
import { SECTORS, categorySector, sectorCounts, sectorPhoto, sectorStatuses, type SectorId } from '../../sectors';
import { sectorAnchorPath } from './common';

const pick = (lang: SeoLang, tr: string, en: string) => (lang === 'en' ? en : tr);

/** How many bookable businesses each sector has; null while the businesses are not known. */
export function bookableSectorCounts(businesses: ListingBusiness[] | null | undefined, categories: readonly CategoryRef[]): Record<SectorId, number> | null {
  return businesses ? sectorCounts(businesses.filter(isBookable), categories) : null;
}

/**
 * The sector cards. A sector with a business that can be booked links to its page; the others
 * say "Yakında". While the businesses are not known the defaults in `SECTORS` apply.
 */
export function sectorItems(
  lang: SeoLang,
  city: PlaceCity,
  businesses: ListingBusiness[] | null | undefined,
  categories: readonly CategoryRef[],
  except?: SectorId,
): SectorItem[] {
  const statuses = sectorStatuses(bookableSectorCounts(businesses, categories));
  return SECTORS.filter((s) => s.id !== except).map((s) => {
    const open = statuses[s.id] === 'open';
    return {
      id: s.id,
      name: s.name[lang],
      short: s.short[lang],
      text: s.examples[lang],
      image: { src: `/${sectorPhoto(s.id, true)}`, alt: s.photoAlt[lang] },
      path: open ? citySectorPath(city, s.slug) : undefined,
      more: open ? pick(lang, 'Keşfet', 'Explore') : undefined,
      note: open ? undefined : pick(lang, 'Yakında', 'Coming soon'),
    };
  });
}

/**
 * Where the home page's photographs lead: an open sector's page, otherwise the sector's part of
 * the category list (the header's "Sektörler" menu does the same).
 */
export function collageLinks(items: SectorItem[]): Partial<Record<SectorId, string>> {
  return Object.fromEntries(items.map((item) => [item.id, item.path ?? sectorAnchorPath(item.id)]));
}

/** The photograph at the head of a category's page: one of the ready-made covers of its group. */
const CATEGORY_LEAD: Record<string, string> = {
  hair: 'sector-hair-5.webp',
  barber: 'sector-barber-3.webp',
  beauty: 'sector-beauty-3.webp',
  spa: 'sector-spa-5.webp',
  nails: 'sector-nails-7.webp',
  tattoo: 'sector-tattoo-3.webp',
};

/**
 * The lead photograph of a category page. The ready-made covers only exist for Güzellik ve Bakım;
 * a category of another sector shows its sector's photograph.
 */
export function categoryLeadPhoto(category: { slug: string; name: string }): string {
  const sector = categorySector(category);
  if (sector !== 'guzellik') return `/${sectorPhoto(sector)}`;
  return `/${CATEGORY_LEAD[sectorOf(category)] ?? CATEGORY_LEAD.beauty}`;
}
