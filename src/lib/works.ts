import { supabase, MEDIA_BUCKET } from '@/lib/supabase';

/** A photo of a job the business did, shown on its page under "Çalışmalar". */
export interface BusinessWork {
  id: string;
  business_id: string;
  image_url: string;
  caption: string;
  created_at: string;
}

/** Same limits as the database (table business_works). */
export const MAX_WORKS = 30;
export const MAX_WORK_CAPTION = 80;

const COLUMNS = 'id, business_id, image_url, caption, created_at';

/** Newest first. Anyone can read an approved business's photos; the owner also sees them before approval. */
export async function fetchBusinessWorks(businessId: string): Promise<BusinessWork[]> {
  const { data, error } = await supabase
    .from('business_works')
    .select(COLUMNS)
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .order('id');
  if (error) throw error;
  return (data ?? []) as BusinessWork[];
}

/** `imageUrl` must be a file uploaded with `uploadBusinessImage(businessId, file, 'work')`; the database rejects anything else. */
export async function addBusinessWork(businessId: string, imageUrl: string, caption = ''): Promise<BusinessWork> {
  const { data, error } = await supabase
    .from('business_works')
    .insert({ business_id: businessId, image_url: imageUrl, caption: caption.trim() })
    .select(COLUMNS)
    .single();
  if (error) throw error;
  return data as BusinessWork;
}

export async function updateBusinessWorkCaption(id: string, caption: string): Promise<void> {
  const { error } = await supabase.from('business_works').update({ caption: caption.trim() }).eq('id', id);
  if (error) throw error;
}

/** Removes the photo from the business page, then its file. */
export async function deleteBusinessWork(work: BusinessWork): Promise<void> {
  const { error } = await supabase.from('business_works').delete().eq('id', work.id);
  if (error) throw error;
  discardWorkFile(work.image_url);
}

/**
 * Deletes an uploaded file that is not (or no longer) linked to a photo. Best effort: a file that
 * cannot be removed (e.g. an admin removing an owner's photo) stays in storage, unlinked.
 */
export function discardWorkFile(imageUrl: string): void {
  const marker = `/storage/v1/object/public/${MEDIA_BUCKET}/`;
  const at = imageUrl.indexOf(marker);
  if (at < 0) return;
  void supabase.storage
    .from(MEDIA_BUCKET)
    .remove([decodeURIComponent(imageUrl.slice(at + marker.length))])
    .then(undefined, () => undefined);
}
