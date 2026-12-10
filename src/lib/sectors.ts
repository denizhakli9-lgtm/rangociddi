/**
 * Rango'nun sektörleri: Güzellik ve Bakım, Sağlık, Spor ve Hareket, Eğitim ve Dersler, Evcil Hayvan.
 *
 * Sektör, platform kategorilerinin (veritabanındaki `categories`: Kuaför, Berber...) bir üst
 * başlığıdır ve arayüzde kendi rengiyle görünür: bir öğeye `data-sector="<kimlik>"` verildiğinde
 * içindeki `text-sector`, `bg-sector-tint`, `text-sector-sub` sınıfları o sektörün rengini alır
 * (değerler src/index.css). Kategorinin sektörü veritabanında yazar (`categories.sector`,
 * yönetim panelinden seçilir); sorgu bu sütunu getirmediyse sektör kategorinin slug'ından bulunur.
 *
 * Kapak görsellerindeki "sector" (src/lib/sectorCovers.ts: hair, barber, nails...) bununla aynı
 * şey değildir: o, hazır kapak fotoğraflarının dosya grubudur.
 *
 * Tarayıcıya ve `import.meta.env`'e bağlı değildir; derleme sırasında da kullanılabilir.
 */
export type SectorId = 'guzellik' | 'saglik' | 'spor' | 'egitim' | 'evcil';

/**
 * - `open`: sektör açık; kartı sektörün sayfasına götürür.
 * - `soon`: tasarımı ve rengi hazır, henüz açılmadı; kartı "Yakında" der.
 *
 * Burada `open` yazan sektör, ilk işletmesi gelmeden de açıktır (işletmeler ve eğitmenler kayıt
 * olabilsin diye). `soon` yazan sektör, randevu alınabilen ilk işletmesiyle kendiliğinden açılır
 * (`sectorStatuses`).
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
  /**
   * What the sector's businesses are called in sentences, when "işletme" does not fit (a tutor is
   * not one). `trOf` is the form after a noun: "matematik eğitmeni".
   */
  provider?: { tr: string; trOf: string; en: string; enPlural: string };
  /** Said next to a category of the sector that has no bookable business yet, instead of "Yakında". */
  emptyNote?: Text;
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
    examples: { tr: 'Özel ders, matematik, İngilizce, sınav hazırlık, müzik', en: 'Tutoring, maths, English, exam prep, music' },
    photoAlt: { tr: 'Defterine not alan bir el', en: 'A hand taking notes in a notebook' },
    status: 'open',
    provider: { tr: 'eğitmen', trOf: 'eğitmeni', en: 'tutor', enPlural: 'tutors' },
    emptyNote: { tr: 'Eğitmen kaydı açık', en: 'Open for tutors' },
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
 * rows to `categories` with their `sector`, and their English names to src/i18n/categories.ts
 * (see supabase/migrations/20261211100000_education_sector.sql for Eğitim ve Dersler).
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
  { sector: 'evcil', slug: 'veteriner', tr: 'Veteriner', en: 'Veterinarian' },
  { sector: 'evcil', slug: 'pet-kuafor', tr: 'Pet Kuaför', en: 'Pet grooming' },
  { sector: 'evcil', slug: 'kopek-egitimi', tr: 'Köpek Eğitimi', en: 'Dog training' },
  { sector: 'evcil', slug: 'pet-oteli', tr: 'Pet Oteli', en: 'Pet boarding' },
];

/**
 * Categories outside Güzellik ve Bakım that are in the database, as `categories.sector` has them.
 * Only a fallback for where that column is not at hand (a query that selects the category's name
 * alone, a row read before the column existed); a category added from the admin panel does not
 * need an entry here. Every category found neither here nor in the draft is Güzellik ve Bakım.
 */
const LIVE_CATEGORIES: readonly { slug: string; tr: string; sector: SectorId }[] = [
  { sector: 'evcil', slug: 'gromming', tr: 'Pet Kuaför' },
  { sector: 'egitim', slug: 'ozel-ders', tr: 'Özel Ders' },
  { sector: 'egitim', slug: 'matematik', tr: 'Matematik' },
  { sector: 'egitim', slug: 'fen-bilimleri', tr: 'Fen Bilimleri' },
  { sector: 'egitim', slug: 'turkce-edebiyat', tr: 'Türkçe ve Edebiyat' },
  { sector: 'egitim', slug: 'sosyal-bilimler', tr: 'Sosyal Bilimler' },
  { sector: 'egitim', slug: 'ingilizce', tr: 'İngilizce' },
  { sector: 'egitim', slug: 'yabanci-dil', tr: 'Yabancı Dil' },
  { sector: 'egitim', slug: 'sinav-hazirlik', tr: 'Sınav Hazırlık' },
  { sector: 'egitim', slug: 'ilkokul-dersleri', tr: 'İlkokul Dersleri' },
  { sector: 'egitim', slug: 'muzik-dersi', tr: 'Müzik Dersi' },
  { sector: 'egitim', slug: 'yazilim-kodlama', tr: 'Yazılım ve Kodlama' },
  { sector: 'egitim', slug: 'resim-sanat', tr: 'Resim ve Sanat' },
];

const KNOWN_CATEGORIES = [...PLANNED_CATEGORIES, ...LIVE_CATEGORIES];
const BY_SLUG = new Map<string, SectorId>(KNOWN_CATEGORIES.map((c) => [c.slug, c.sector]));
// Some queries select only the category's name.
const BY_TR_NAME = new Map<string, SectorId>(KNOWN_CATEGORIES.map((c) => [c.tr, c.sector]));

export type SectorCategoryRef = { slug?: string | null; name?: string | null; sector?: string | null } | null | undefined;

export function isSectorId(value: unknown): value is SectorId {
  return typeof value === 'string' && SECTORS.some((s) => s.id === value);
}

/** The sector a platform category belongs to: the one stored with it, otherwise the one its slug or name is known by. */
export function categorySector(category: SectorCategoryRef): SectorId {
  if (isSectorId(category?.sector)) return category.sector;
  return (category?.slug && BY_SLUG.get(category.slug)) || (category?.name && BY_TR_NAME.get(category.name)) || 'guzellik';
}

/** The categories of one sector, in the order given. */
export function categoriesOfSector<C extends { slug?: string | null; name?: string | null; sector?: string | null }>(categories: readonly C[], sector: SectorId): C[] {
  return categories.filter((c) => categorySector(c) === sector);
}

/** What the status of a sector is worked out from: a business's categories and whether it can be booked. */
export interface SectorBusiness {
  categories?: SectorCategoryRef;
  extra_category_ids?: string[] | null;
}

/** Every sector a business belongs to: that of its primary category and of its extra ones. */
export function sectorsOfBusiness(b: SectorBusiness, categories: readonly { id?: string; slug?: string | null; name?: string | null; sector?: string | null }[] = []): SectorId[] {
  const ids = new Set<SectorId>([categorySector(b.categories)]);
  for (const id of b.extra_category_ids ?? []) {
    const category = categories.find((c) => c.id === id);
    if (category) ids.add(categorySector(category));
  }
  return [...ids];
}

/**
 * How many of the given businesses each sector has. Pass only the businesses that can be booked:
 * a sector that is not open yet is shown as "Yakında" until it has one.
 */
export function sectorCounts(bookable: readonly SectorBusiness[], categories: readonly { id?: string; slug?: string | null; name?: string | null; sector?: string | null }[] = []): Record<SectorId, number> {
  const counts: Record<SectorId, number> = { guzellik: 0, saglik: 0, spor: 0, egitim: 0, evcil: 0 };
  for (const b of bookable) for (const id of sectorsOfBusiness(b, categories)) counts[id] += 1;
  return counts;
}

/**
 * The status of each sector. A sector written as open in `SECTORS` is open; one written as coming
 * soon opens with its first bookable business. While the businesses are not known the written
 * status applies (so the first paint does not announce a sector as closed and then change its mind).
 */
export function sectorStatuses(counts: Record<SectorId, number> | null | undefined): Record<SectorId, SectorStatus> {
  const out = {} as Record<SectorId, SectorStatus>;
  for (const s of SECTORS) out[s.id] = s.status === 'open' || (counts?.[s.id] ?? 0) > 0 ? 'open' : 'soon';
  return out;
}
