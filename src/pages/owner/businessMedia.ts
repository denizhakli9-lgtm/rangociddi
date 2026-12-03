import { supabase } from '@/lib/supabase';
import { NOT_SAVED } from './notSaved';

/** Most pictures a business's gallery holds (the admin function enforces the same limit). */
export const MAX_GALLERY = 8;

/** The business's pictures as `businesses` stores them. */
export interface BusinessMedia {
  logo_url: string | null;
  cover_url: string | null;
  gallery: string[];
}

/** The business's pictures as they are in the database right now. */
export async function fetchBusinessMedia(businessId: string): Promise<BusinessMedia> {
  const { data, error } = await supabase.from('businesses').select('logo_url, cover_url, gallery').eq('id', businessId).maybeSingle();
  if (error) throw error;
  // Not readable any more (e.g. the referral moved to another agent while the screen was open).
  if (!data) throw NOT_SAVED;
  return { logo_url: data.logo_url ?? null, cover_url: data.cover_url ?? null, gallery: data.gallery ?? [] };
}

/**
 * Applies the pictures added and removed on a screen (`edited` compared with `loaded`, what the screen
 * showed when it opened) to the gallery as it is now (`current`), so pictures someone else added or
 * removed meanwhile are kept. `left`: new pictures that did not fit under MAX_GALLERY.
 */
export function mergeGallery(loaded: string[], edited: string[], current: string[]): { gallery: string[]; left: number } {
  const removed = loaded.filter((url) => !edited.includes(url));
  const added = edited.filter((url) => !loaded.includes(url));
  const kept = current.filter((url) => !removed.includes(url));
  const merged = [...kept, ...added.filter((url) => !kept.includes(url))];
  return { gallery: merged.slice(0, MAX_GALLERY), left: Math.max(0, merged.length - MAX_GALLERY) };
}

/** Toast text when some new gallery pictures did not fit. */
export function galleryFullMessage(left: number): string {
  return `Galeri en fazla ${MAX_GALLERY} fotoğraf alabildiği için ${left} yeni fotoğraf eklenemedi (bu sırada galeriye başka fotoğraflar eklenmiş).`;
}
