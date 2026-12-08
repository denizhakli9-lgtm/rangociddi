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
 * - `open`: sektörde kategoriler ve işletmeler var; müşterilere gösterilir.
 * - `soon`: tasarımı ve rengi hazır, kategorileri henüz veritabanında değil.
 */
export type SectorStatus = 'open' | 'soon';

interface Text {
  tr: string;
  en: string;
}

export interface Sector {
  id: SectorId;
  name: Text;
  /** One word, for filter pills and tags. */
  short: Text;
  /** The line under the sector's name on its card. */
  examples: Text;
  status: SectorStatus;
}

/** In display order. */
export const SECTORS: readonly Sector[] = [
  {
    id: 'guzellik',
    name: { tr: 'Güzellik ve Bakım', en: 'Beauty & Care' },
    short: { tr: 'Güzellik', en: 'Beauty' },
    examples: { tr: 'Kuaför, berber, tırnak, cilt bakımı, masaj', en: 'Hair, barber, nails, skin care, massage' },
    status: 'open',
  },
  {
    id: 'saglik',
    name: { tr: 'Sağlık', en: 'Health' },
    short: { tr: 'Sağlık', en: 'Health' },
    examples: { tr: 'Diyetisyen, psikolog, fizyoterapist, diş hekimi', en: 'Dietitian, psychologist, physiotherapist, dentist' },
    status: 'soon',
  },
  {
    id: 'spor',
    name: { tr: 'Spor ve Hareket', en: 'Sports & Movement' },
    short: { tr: 'Spor', en: 'Sports' },
    examples: { tr: 'Pilates, yoga, kişisel antrenör, yüzme dersi', en: 'Pilates, yoga, personal training, swimming lessons' },
    status: 'soon',
  },
  {
    id: 'egitim',
    name: { tr: 'Eğitim ve Dersler', en: 'Education & Lessons' },
    short: { tr: 'Eğitim', en: 'Education' },
    examples: { tr: 'Özel ders, yabancı dil, müzik, sürücü kursu', en: 'Tutoring, languages, music, driving school' },
    status: 'soon',
  },
  {
    id: 'evcil',
    name: { tr: 'Evcil Hayvan', en: 'Pets' },
    short: { tr: 'Evcil hayvan', en: 'Pets' },
    examples: { tr: 'Veteriner, pet kuaför, eğitim, pet oteli', en: 'Vet, grooming, training, boarding' },
    status: 'soon',
  },
];

export function sectorById(id: SectorId): Sector {
  return SECTORS.find((s) => s.id === id) ?? SECTORS[0];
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

const BY_SLUG = new Map(PLANNED_CATEGORIES.map((c) => [c.slug, c.sector]));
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
