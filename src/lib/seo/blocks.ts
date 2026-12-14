/**
 * İçerik sayfalarının veri modeli.
 *
 * Semt/kategori sayfaları, SSS ve "İşletmeler için" gibi içerik sayfaları burada tanımlanan
 * bloklardan oluşur. Aynı blok listesi iki yerde işlenir:
 *  - uygulamada React ile: `src/components/seo/Blocks.tsx`
 *  - derleme sırasında statik HTML olarak: `seo/renderBlocks.ts`
 * Böylece arama motorunun gördüğü statik sayfa ile ziyaretçinin gördüğü sayfa aynı metni taşır.
 *
 * Kurallar: metinler düz yazıdır (HTML yok); bağlantılar `path` ile verilir. `/` ile başlayan
 * yollar site içidir, `https://`, `mailto:` ve `tel:` ile başlayanlar dışarı açılır.
 * Bu dosya saf veridir: tarayıcıya ya da `@/` takma adına bağlı hiçbir şey içermez.
 */
import type { PageMeta } from './meta';
import type { SectorId } from '../sectors';

export interface BlockLink {
  label: string;
  path: string;
  /** Small secondary text next to the label, e.g. "3 işletme". */
  detail?: string;
}

export interface BlockAction extends BlockLink {
  primary?: boolean;
}

/** What a listing card needs; everything is already formatted for display. */
export interface BusinessSummary {
  slug: string;
  name: string;
  path: string;
  category?: string;
  /** The sector of the business's category: the colour of the dot next to it. */
  sector?: SectorId;
  district?: string;
  /** e.g. "₺250" */
  priceFrom?: string;
  /** How many services the business lists, e.g. "12 hizmet". */
  serviceCount?: string;
  /** e.g. "4.8" (only when the business has reviews) */
  rating?: string;
  reviewCount?: number;
  description?: string;
  /** Cover photo. `note` labels a ready-made sector photo ("Temsili görsel"). */
  image?: { src: string; alt: string; note?: string };
  /** Short label over the photo, e.g. "Örnek işletme" for a sample listing. */
  badge?: string;
}

export interface FaqItem {
  q: string;
  a: string;
  link?: BlockLink;
}

/** A sector on a card: its page when it can be visited, otherwise a short note such as "Yakında". */
export interface SectorItem {
  id: SectorId;
  name: string;
  /** One word, shown instead of the name where the card shrinks to a thumbnail (phones). */
  short?: string;
  /** The line under the name, e.g. "Kuaför, berber, tırnak…". */
  text?: string;
  image: { src: string; alt: string };
  /** The sector's page and the words that lead to it ("Keşfet"). */
  path?: string;
  more?: string;
  /** Shown instead of the link, e.g. "Yakında". */
  note?: string;
}

/**
 * The band a landing page opens with, drawn across the page in the sector's tint (a neutral one
 * without `sector`): the trail, the heading, a search box and a photograph.
 */
export interface HeroBand {
  sector?: SectorId;
  crumbs?: { name: string; path?: string }[];
  image?: { src: string; alt: string };
  /** A search box that opens /ara; `params` are sent along (e.g. the page's category). */
  search?: { label: string; submit: string; params?: Record<string, string> };
}

export type Block =
  | { kind: 'breadcrumb'; items: { name: string; path?: string }[] }
  | { kind: 'hero'; eyebrow?: string; title: string; lead?: string; actions?: BlockAction[]; band?: HeroBand }
  /** `tone: 'soft'` draws the list on a calm band across the page; `action` is the link next to the title. */
  | { kind: 'businesses'; title?: string; text?: string; items: BusinessSummary[]; tone?: 'soft'; action?: BlockLink }
  /** Pills that lead to sibling pages; the page's own pill is marked `current`. `sector` colours the current one. */
  | { kind: 'chips'; label: string; sector?: SectorId; items: (BlockLink & { current?: boolean })[] }
  /**
   * Sector cards. `compact` draws them as one-line rows (the "other sectors" list). When `soonLabel`
   * is set and the block has both open sectors (with a `path`) and not-yet-open ones, the open ones
   * are drawn as slim cards and the others are only named on one line after this label (see `splitSectors`).
   */
  | { kind: 'sectors'; title: string; text?: string; id?: string; compact?: boolean; soonLabel?: string; items: SectorItem[] }
  | { kind: 'table'; title: string; text?: string; head: string[]; rows: string[][]; note?: string }
  | { kind: 'links'; title: string; text?: string; items: BlockLink[] }
  | { kind: 'steps'; title: string; text?: string; items: { title: string; text: string }[] }
  | { kind: 'features'; title: string; text?: string; items: { title: string; text: string }[] }
  | { kind: 'faq'; title: string; text?: string; items: FaqItem[] }
  | { kind: 'prose'; title?: string; paragraphs: string[] }
  /** The call to business owners, on the inverse band. `facts` are ticked lines; `art` adds the sample calendar. */
  | { kind: 'cta'; title: string; text?: string; actions: BlockAction[]; facts?: string[]; art?: 'calendar'; lang?: 'tr' | 'en' }
  | { kind: 'notice'; text: string; link?: BlockLink };

export interface PageModel {
  meta: PageMeta;
  blocks: Block[];
}

export function isExternalPath(path: string): boolean {
  return !path.startsWith('/');
}

/** Every question on the page, in order (several FAQ blocks are merged). */
export function faqItems(blocks: Block[]): FaqItem[] {
  return blocks.flatMap((b) => (b.kind === 'faq' ? b.items : []));
}

/** The breadcrumb trail shown on the page, if it has one (on its own or inside the opening band). */
export function breadcrumbItems(blocks: Block[]): { name: string; path?: string }[] {
  for (const b of blocks) {
    if (b.kind === 'breadcrumb') return b.items;
    if (b.kind === 'hero' && b.band?.crumbs) return b.band.crumbs;
  }
  return [];
}

/**
 * A sectors block with a `soonLabel`, split for the slim view: the open sectors (cards) and the
 * ones still to come (named on one line). Null when the block is drawn as full cards, i.e. without
 * a label, as rows, or when every sector is open or none is.
 */
export function splitSectors(block: Extract<Block, { kind: 'sectors' }>): { open: SectorItem[]; soon: SectorItem[] } | null {
  if (!block.soonLabel || block.compact) return null;
  const open = block.items.filter((item) => item.path);
  const soon = block.items.filter((item) => !item.path);
  return open.length && soon.length ? { open, soon } : null;
}

/** The rating as it is written on a card: "4.8 (12)". Empty for a business without reviews. */
export function businessRatingText(item: BusinessSummary): string {
  return item.rating ? `${item.rating}${item.reviewCount ? ` (${item.reviewCount})` : ''}` : '';
}
