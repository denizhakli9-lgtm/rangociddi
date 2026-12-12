/**
 * Sektör kapak görsellerinin saf çekirdeği (`/public/sector-<ad><varyant>.webp`).
 * Buradaki "sektör" hazır kapak fotoğraflarının dosya grubudur (hair, barber, nails...); beş
 * sektörlü üst başlık modeli `sectors.ts` dosyasındadır.
 *
 * Tarayıcıya ve `import.meta.env`'e bağlı değildir; hem uygulama (`placeholderImages.ts`) hem de
 * derleme eklentisi (statik sayfalar) aynı işletme için aynı görseli seçsin diye ayrı tutulur.
 */
import { categorySector, sectorPhoto } from './sectors';

const SECTORS: Record<string, string> = {
  kuafor: 'hair',
  berber: 'barber',
  'guzellik-merkezi': 'beauty',
  'cilt-bakimi': 'beauty',
  masaj: 'spa',
  spa: 'spa',
  manikur: 'nails',
  pedikur: 'nails',
  'lazer-epilasyon': 'beauty',
  'sac-bakimi': 'hair',
  dovme: 'tattoo',
  'dovme-studyosu': 'tattoo',
  tattoo: 'tattoo',
};

const BY_TR_NAME: Record<string, string> = {
  'Kuaför': 'kuafor',
  'Berber': 'berber',
  'Güzellik Merkezi': 'guzellik-merkezi',
  'Cilt Bakımı': 'cilt-bakimi',
  'Masaj': 'masaj',
  'Spa': 'spa',
  'Manikür': 'manikur',
  'Pedikür': 'pedikur',
  'Lazer Epilasyon': 'lazer-epilasyon',
  'Saç Bakımı': 'sac-bakimi',
  'Dövme': 'dovme',
  'Dövme Stüdyosu': 'dovme-studyosu',
};

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export type CategoryRef = { slug?: string | null; name?: string | null; sector?: string | null } | null | undefined;

/**
 * Ready-made cover photographs shipped in /public per sector (`sector-<name><suffix>.webp`): what
 * the cover picker offers and what a business without a photo gets automatically.
 */
export const SECTOR_VARIANTS = ['-3', '-4', '-5', '-6', '-7', '-8'] as const;
/** Earlier ready-made covers: no longer offered, but a business that picked one keeps it. */
const RETIRED_VARIANTS = ['', '-2'] as const;
/** `cover_url` value for a ready-made cover the owner picked, e.g. `sector:hair-2`. */
export const SECTOR_CHOICE_PREFIX = 'sector:';

export function sectorOf(category: CategoryRef): string {
  return (category?.slug && SECTORS[category.slug])
    || (category?.name && SECTORS[BY_TR_NAME[category.name]])
    || 'beauty';
}

/** File name of a sector cover, relative to the site root: `sector-hair-2.webp`. */
export function sectorFileName(key: string): string {
  return `sector-${key}.webp`;
}

/** The key (`hair-2`) of a stored `sector:<key>` choice, or null when it is not a known one. */
export function sectorChoiceKey(coverUrl?: string | null): string | null {
  if (!coverUrl?.startsWith(SECTOR_CHOICE_PREFIX)) return null;
  const key = coverUrl.slice(SECTOR_CHOICE_PREFIX.length);
  const known = new Set(Object.values(SECTORS).flatMap((s) => [...SECTOR_VARIANTS, ...RETIRED_VARIANTS].map((v) => `${s}${v}`)));
  return known.has(key) ? key : null;
}

/** The automatic cover for a business without a photo: stable per business, by category. */
export function placeholderKey(key: string, category: CategoryRef): string {
  const variant = SECTOR_VARIANTS[hash(key || 'rango') % SECTOR_VARIANTS.length];
  return `${sectorOf(category)}${variant}`;
}

/**
 * File name of the automatic cover, relative to the site root. The ready-made covers are all
 * beauty photographs, so a business of another sector (a pet groomer, a dietitian...) gets its
 * sector's own photograph instead of a make-up brush.
 */
export function placeholderFile(key: string, category: CategoryRef): string {
  const sector = categorySector(category);
  return sector === 'guzellik' ? sectorFileName(placeholderKey(key, category)) : sectorPhoto(sector);
}

/**
 * Image URLs stored in the database (covers, galleries, staff avatars) can be written through
 * the REST API, so they are only rendered when they point at public objects in our own
 * `business-media` storage bucket, i.e. files the business uploaded itself. Anything else (the
 * Pexels stock photos of the seed data, tracking pixels, other hosts, other Supabase endpoints such
 * as /rest or /functions, non-https) returns null and the caller shows its placeholder instead, a
 * sector cover labelled "Temsili görsel". So a rendered DB image is always the business's own photo.
 */
function parseUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export function safeImageUrlFor(url: string | null | undefined, supabaseUrl: string | undefined, allowHttp = false): string | null {
  const u = parseUrl(url?.trim());
  if (!u || u.username || u.password) return null;
  const supabase = parseUrl(supabaseUrl);
  // WHATWG URL parsing normalises '..' and '%2e%2e' segments, so an href prefix check cannot be
  // escaped into another API path.
  const mediaPrefix = supabase ? `${supabase.origin}/storage/v1/object/public/business-media/` : null;
  // Local development (supabase start) serves storage over plain http on the API origin.
  if (mediaPrefix && u.href.startsWith(mediaPrefix) && (u.protocol === 'https:' || allowHttp)) return u.href;
  return null;
}

export interface CoverChoice {
  /** Absolute URL of the business's own photo, or a site-root-relative sector cover (`sector-hair.webp`). */
  src: string;
  /** True for ready-made sector covers (picked or automatic), i.e. not the business's own photo. */
  placeholder: boolean;
}

/** The business's own photos (files in our storage bucket), cover first then gallery, without duplicates. */
export function ownPhotos(
  b: { cover_url?: string | null; gallery?: (string | null)[] | null },
  supabaseUrl: string | undefined,
  allowHttp = false,
): string[] {
  const out: string[] = [];
  for (const url of [b.cover_url, ...(b.gallery ?? [])]) {
    const own = safeImageUrlFor(url, supabaseUrl, allowHttp);
    if (own && !out.includes(own)) out.push(own);
  }
  return out;
}

/**
 * The cover a business shows: its own cover photo or, failing that, its first own gallery photo; a
 * sector cover (picked or automatic) when it has no photo of its own. Cards, static listing pages and
 * the business page all follow this one rule, so a real photo always beats a ready-made one.
 */
export function coverChoice(
  b: { id?: string; slug?: string; cover_url?: string | null; gallery?: (string | null)[] | null; categories?: CategoryRef },
  supabaseUrl: string | undefined,
  allowHttp = false,
): CoverChoice {
  const [own] = ownPhotos(b, supabaseUrl, allowHttp);
  if (own) return { src: own, placeholder: false };
  const picked = sectorChoiceKey(b.cover_url);
  return { src: picked ? sectorFileName(picked) : placeholderFile(b.id ?? b.slug ?? '', b.categories), placeholder: true };
}

/** The first photo on a business's own page; the same rule as coverChoice. */
export const leadPhoto = coverChoice;
