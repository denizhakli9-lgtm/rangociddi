import { useRef, useState } from 'react';
import { Save } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { fetchCategories } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { fieldAgentUpdateBusiness } from '@/lib/fieldAgent';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/layout/PageHeader';
import { useOwnerBusiness } from './OwnerContext';
import { useImageUpload } from './useImageUpload';
import { BusinessMediaEditor, MAX_GALLERY, type BusinessMedia } from './BusinessMediaEditor';
import { NOT_SAVED } from './notSaved';

/** The business's pictures as they are in the database right now. */
async function fetchMedia(businessId: string): Promise<BusinessMedia> {
  const { data, error } = await supabase.from('businesses').select('logo_url, cover_url, gallery').eq('id', businessId).maybeSingle();
  if (error) throw error;
  // Not readable any more (e.g. the referral moved to another agent while the screen was open).
  if (!data) throw NOT_SAVED;
  return { logo_url: data.logo_url ?? null, cover_url: data.cover_url ?? null, gallery: data.gallery ?? [] };
}

/**
 * The Fotoğraflar tab of the field and admin panels: logo, cover and gallery of the business being
 * edited, saved on their own. Field agents save through field_agent_update_business (businesses they
 * brought in), admins through admin_update_business_media (any business,
 * 20261203170000_admin_business_photos.sql). The owner edits pictures on their profile screen.
 *
 * Someone else may change the pictures while this screen is open (the owner, another admin). So the save
 * sends only the pictures changed here, and the gallery is merged: the pictures added and removed on this
 * screen are applied to the gallery as it is at the moment of saving, so a picture the owner added in the
 * meantime is kept.
 */
export default function BusinessPhotos() {
  const { business, reload, actor = 'owner' } = useOwnerBusiness();
  const { toast } = useToast();
  const { upload, uploading } = useImageUpload(business.id);
  const { data: categories } = useAsync(() => fetchCategories(true), []);
  const category = categories?.find((c) => c.id === business.category_id);

  const [media, setMedia] = useState<BusinessMedia>(() => ({
    logo_url: business.logo_url,
    cover_url: business.cover_url,
    gallery: business.gallery ?? [],
  }));
  // What the screen showed when it opened, or after the last save: the changes are measured against it.
  const loaded = useRef(media);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const before = loaded.current;
    const logoChanged = media.logo_url !== before.logo_url;
    const coverChanged = media.cover_url !== before.cover_url;
    const removed = before.gallery.filter((url) => !media.gallery.includes(url));
    const added = media.gallery.filter((url) => !before.gallery.includes(url));
    if (!logoChanged && !coverChanged && !removed.length && !added.length) {
      toast('Kaydedilecek bir değişiklik yok.', 'info');
      return;
    }
    setSaving(true);
    try {
      const current = await fetchMedia(business.id);
      const patch: Partial<BusinessMedia> = {};
      if (logoChanged) patch.logo_url = media.logo_url;
      if (coverChanged) patch.cover_url = media.cover_url;
      let left = 0;
      if (removed.length || added.length) {
        const kept = current.gallery.filter((url) => !removed.includes(url));
        const merged = [...kept, ...added.filter((url) => !kept.includes(url))];
        left = Math.max(0, merged.length - MAX_GALLERY);
        patch.gallery = merged.slice(0, MAX_GALLERY);
      }

      if (actor === 'admin') {
        const { error } = await supabase.rpc('admin_update_business_media', { p_business: business.id, p_patch: patch });
        if (error) throw error;
      } else if (actor === 'field') {
        await fieldAgentUpdateBusiness(business.id, patch);
      } else {
        const { error } = await supabase.from('businesses').update(patch).eq('id', business.id);
        if (error) throw error;
      }

      // Show what is saved now, including pictures someone else changed meanwhile.
      const saved: BusinessMedia = { ...current, ...patch };
      loaded.current = saved;
      setMedia(saved);
      if (left) {
        toast(`Fotoğraflar kaydedildi. Galeri en fazla ${MAX_GALLERY} fotoğraf alabildiği için ${left} yeni fotoğraf eklenemedi (bu sırada galeriye başka fotoğraflar eklenmiş).`, 'info');
      } else {
        toast('Fotoğraflar kaydedildi.', 'success');
      }
      void reload();
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pb-24">
      <PageHeader
        eyebrow="İşletme profili"
        title="Fotoğraflar"
        text={`Müşterilerin işletme sayfasında gördüğü logo, kapak ve galeri fotoğrafları (galeride en fazla ${MAX_GALLERY}).`}
      />

      <BusinessMediaEditor businessId={business.id} category={category} media={media} onChange={setMedia} upload={upload} uploading={uploading} onBehalf={actor !== 'owner'} />

      <div data-save-bar className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-30 border-t border-line bg-ink/90 p-4 backdrop-blur lg:bottom-0 lg:left-64 lg:pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-5xl items-center justify-end gap-3">
          <span className="hidden text-xs text-mist-2 sm:block">
            Yüklenen fotoğraflar “Kaydet”e bastığınızda işletmenin müşteri sayfasına yansır.
          </span>
          <Button loading={saving} onClick={save} icon={<Save className="h-4 w-4" />} disabled={!!uploading}>
            Kaydet
          </Button>
        </div>
      </div>
    </div>
  );
}
