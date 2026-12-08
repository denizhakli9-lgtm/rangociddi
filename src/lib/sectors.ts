/**
 * Rango'nun sektörleri: Güzellik ve Bakım, Sağlık, Spor ve Hareket, Eğitim ve Dersler, Evcil Hayvan.
 *
 * Sektör, platform kategorilerinin (veritabanındaki `categories`: Kuaför, Berber...) bir üst
 * başlığıdır ve arayüzde kendi rengiyle görünür: bir öğeye `data-sector="<kimlik>"` verildiğinde
 * içindeki `text-sector`, `bg-sector-tint`, `text-sector-sub` sınıfları o sektörün rengini alır
 * (değerler src/index.css). Veritabanında sektör sütunu yoktur; bir kategorinin sektörü
 * slug'ından bulunur, böylece yeni kategori satırı eklemek yeterlidir.
 *
 * Kapak görsellerindeki "sector" (src/lib/sectorCovers.ts: hair, barber, nails...) bununla aynı
 * şey değildir: o, hazır kapak fotoğraflarının dosya grubudur.
 *
 * Tarayıcıya ve `import.meta.env`'e bağlı değildir; derleme sırasında da kullanılabilir.
 */
export type SectorId = 'guzellik' | 'saglik' | 'spor' | 'egitim' | 'evcil';

/**
 * - `open`: sektörde randevu alınabilen işletme var; kartı sektörün sayfasına götürür.
 * - `soon`: tasarımı ve rengi hazır, henüz randevu alınabilen işletmesi yok; kartı "Yakında" der.
 *
 * Buradaki değer yalnızca işletme listesi bilinmeden önceki varsayımdır; liste geldiğinde durum
 * `sectorStatuses` ile gerçek veriden hesaplanır.
 */
export type SectorStatus = 'open' | 'soon';

interface Text {
  tr: string;
  en: string;
}

export interface Sector {
  id: SectorId;
  /** Address of the sector's page under a city: `/izmir/<slug>`. */
  slug: string;
  name: Text;
  /** One word, for filter pills and tags. */
  short: Text;
  /** The line under the sector's name on its card. */
  examples: Text;
  /** What the sector's photograph shows (its alternative text). */
  photoAlt: Text;
  status: SectorStatus;
}

/** In display order. */
export const SECTORS: readonly Sector[] = [
  {
    id: 'guzellik',
    slug: 'guzellik-ve-bakim',
    name: { tr: 'Güzellik ve Bakım', en: 'Beauty & Care' },
    short: { tr: 'Güzellik', en: 'Beauty' },
    examples: { tr: 'Kuaför, berber, tırnak, cilt bakımı, masaj', en: 'Hair, barber, nails, skin care, massage' },
    photoAlt: { tr: 'Mermer üzerinde cilt bakım ürünleri', en: 'Skin-care products on marble' },
    status: 'open',
  },
  {
    id: 'saglik',
    slug: 'saglik',
    name: { tr: 'Sağlık', en: 'Health' },
    short: { tr: 'Sağlık', en: 'Health' },
    examples: { tr: 'Diyetisyen, psikolog, fizyoterapist, diş hekimi', en: 'Dietitian, psychologist, physiotherapist, dentist' },
    photoAlt: { tr: 'Aydınlık bir diş kliniği', en: 'A bright dental clinic' },
    status: 'soon',
  },
  {
    id: 'spor',
    slug: 'spor-ve-hareket',
    name: { tr: 'Spor ve Hareket', en: 'Sports & Movement' },
    short: { tr: 'Spor', en: 'Sports' },
    examples: { tr: 'Pilates, yoga, kişisel antrenör, yüzme dersi', en: 'Pilates, yoga, personal training, swimming lessons' },
    photoAlt: { tr: 'Gün batımında yoga yapan bir kişinin silüeti', en: 'Silhouette of a person doing yoga at sunset' },
    status: 'soon',
  },
  {
    id: 'egitim',
    slug: 'egitim-ve-dersler',
    name: { tr: 'Eğitim ve Dersler', en: 'Education & Lessons' },
    short: { tr: 'Eğitim', en: 'Education' },
    examples: { tr: 'Özel ders, yabancı dil, müzik, sürücü kursu', en: 'Tutoring, languages, music, driving school' },
    photoAlt: { tr: 'Defterine not alan bir el', en: 'A hand taking notes in a notebook' },
    status: 'soon',
  },
  {
    id: 'evcil',
    slug: 'evcil-hayvan',
    name: { tr: 'Evcil Hayvan', en: 'Pets' },
    short: { tr: 'Evcil hayvan', en: 'Pets' },
    examples: { tr: 'Veteriner, pet kuaför, eğitim, pet oteli', en: 'Vet, grooming, training, boarding' },
    photoAlt: { tr: 'Toprak yolda koşan iki köpek', en: 'Two dogs running on a dirt road' },
    status: 'soon',
  },
];

export function sectorById(id: SectorId): Sector {
  return SECTORS.find((s) => s.id === id) ?? SECTORS[0];
}

export function sectorBySlug(slug: string | undefined): Sector | undefined {
  return SECTORS.find((s) => s.slug === slug);
}

/**
 * The sector's photograph in /public, relative to the site root: `sektor-saglik.webp` (1200 px wide)
 * or, with `small`, `sektor-saglik-k.webp` (640 px, for cards and thumbnails). Sources: GORSEL-KAYNAKLARI.md.
 */
export function sectorPhoto(id: SectorId, small = false): string {
  return `sektor-${id}${small ? '-k' : ''}.webp`;
}

export interface PlannedCategory extends Text {
  slug: string;
  sector: SectorId;
}

/**
 * Categories of the sectors that are not open yet (a draft). Opening a sector means adding these
 * rows to `categories` with the same slugs, their English names to src/i18n/categories.ts and
 * cover photographs to src/lib/sectorCovers.ts. Every category that is not listed here belongs
 * to Güzellik ve Bakım, which covers all categories the platform has today.
 */
export const PLANNED_CATEGORIES: readonly PlannedCategory[] = [
  { sector: 'saglik', slug: 'diyetisyen', tr: 'Diyetisyen', en: 'Dietitian' },
  { sector: 'saglik', slug: 'psikolog', tr: 'Psikolog', en: 'Psychologist' },
  { sector: 'saglik', slug: 'fizyoterapist', tr: 'Fizyoterapist', en: 'Physiotherapist' },
  { sector: 'saglik', slug: 'dis-hekimi', tr: 'Diş Hekimi', en: 'Dentist' },
  { sector: 'spor', slug: 'pilates', tr: 'Pilates', en: 'Pilates' },
  { sector: 'spor', slug: 'yoga', tr: 'Yoga', en: 'Yoga' },
  { sector: 'spor', slug: 'kisisel-antrenor', tr: 'Kişisel Antrenör', en: 'Personal trainer' },
  { sector: 'spor', slug: 'yuzme-dersi', tr: 'Yüzme Dersi', en: 'Swimming lessons' },
  { sector: 'egitim', slug: 'ozel-ders', tr: 'Özel Ders', en: 'Private tutoring' },
  { sector: 'egitim', slug: 'yabanci-dil', tr: 'Yabancı Dil', en: 'Language lessons' },
  { sector: 'egitim', slug: 'muzik-dersi', tr: 'Müzik Dersi', en: 'Music lessons' },
  { sector: 'egitim', slug: 'surucu-kursu', tr: 'Sürücü Kursu', en: 'Driving school' },
  { sector: 'evcil', slug: 'veteriner', tr: 'Veteriner', en: 'Veterinarian' },
  { sector: 'evcil', slug: 'pet-kuafor', tr: 'Pet Kuaför', en: 'Pet grooming' },
  { sector: 'evcil', slug: 'kopek-egitimi', tr: 'Köpek Eğitimi', en: 'Dog training' },
  { sector: 'evcil', slug: 'pet-oteli', tr: 'Pet Oteli', en: 'Pet boarding' },
];

/**
 * Categories that are already in the database under a slug of their own. A category added from
 * the admin panel is placed here when it belongs to a sector other than Güzellik ve Bakım.
 */
const LIVE_CATEGORIES: Record<string, SectorId> = {
  // "Pet Kuaför"
  gromming: 'evcil',
};

const BY_SLUG = new Map<string, SectorId>([...PLANNED_CATEGORIES.map((c): [string, SectorId] => [c.slug, c.sector]), ...Object.entries(LIVE_CATEGORIES)]);
// Some queries select only the category's name.
const BY_TR_NAME = new Map(PLANNED_CATEGORIES.map((c) => [c.tr, c.sector]));

export type SectorCategoryRef = { slug?: string | null; name?: string | null } | null | undefined;

/** The sector a platform category belongs to. */
export function categorySector(category: SectorCategoryRef): SectorId {
  return (category?.slug && BY_SLUG.get(category.slug)) || (category?.name && BY_TR_NAME.get(category.name)) || 'guzellik';
}

/** The categories of one sector, in the order given. */
export function categoriesOfSector<C extends { slug?: string | null; name?: string | null }>(categories: readonly C[], sector: SectorId): C[] {
  return categories.filter((c) => categorySector(c) === sector);
}

/** What the status of a sector is worked out from: a business's categories and whether it can be booked. */
export interface SectorBusiness {
  categories?: SectorCategoryRef;
  extra_category_ids?: string[] | null;
}

/** Every sector a business belongs to: that of its primary category and of its extra ones. */
export function sectorsOfBusiness(b: SectorBusiness, categories: readonly { id?: string; slug?: string | null; name?: string | null }[] = []): SectorId[] {
  const ids = new Set<SectorId>([categorySector(b.categories)]);
  for (const id of b.extra_category_ids ?? []) {
    const category = categories.find((c) => c.id === id);
    if (category) ids.add(categorySector(category));
  }
  return [...ids];
}

/**
 * How many of the given businesses each sector has. Pass only the businesses that can be booked:
 * a sector with none of them is shown as "Yakında".
 */
export function sectorCounts(bookable: readonly SectorBusiness[], categories: readonly { id?: string; slug?: string | null; name?: string | null }[] = []): Record<SectorId, number> {
  const counts: Record<SectorId, number> = { guzellik: 0, saglik: 0, spor: 0, egitim: 0, evcil: 0 };
  for (const b of bookable) for (const id of sectorsOfBusiness(b, categories)) counts[id] += 1;
  return counts;
}

/**
 * The status of each sector: from the bookable businesses when they are known, otherwise the
 * default written in `SECTORS` (so the first paint does not announce a sector as open or closed
 * and then change its mind).
 */
export function sectorStatuses(counts: Record<SectorId, number> | null | undefined): Record<SectorId, SectorStatus> {
  const out = {} as Record<SectorId, SectorStatus>;
  for (const s of SECTORS) out[s.id] = counts ? (counts[s.id] > 0 ? 'open' : 'soon') : s.status;
  return out;
}
