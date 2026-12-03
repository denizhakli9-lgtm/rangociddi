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
import { BusinessMediaEditor, type BusinessMedia } from './BusinessMediaEditor';

/**
 * The Fotoğraflar tab of the field and admin panels: logo, cover and gallery of the business being
 * edited, saved on their own. Field agents save through field_agent_update_business (businesses they
 * brought in), admins through admin_update_business_media (any business,
 * 20261203170000_admin_business_photos.sql). Only the pictures changed on this screen are sent, so the
 * owner's own newer changes to the others are kept. The owner edits pictures on their profile screen.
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
  // What the screen showed when it opened, or was last saved: the save sends only the differences.
  const loaded = useRef(media);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const changes = Object.fromEntries(
      (Object.keys(media) as (keyof BusinessMedia)[])
        .filter((k) => JSON.stringify(media[k]) !== JSON.stringify(loaded.current[k]))
        .map((k) => [k, media[k]]),
    ) as Partial<BusinessMedia>;
    if (!Object.keys(changes).length) {
      toast('Kaydedilecek bir değişiklik yok.', 'info');
      return;
    }
    setSaving(true);
    try {
      if (actor === 'admin') {
        const { error } = await supabase.rpc('admin_update_business_media', { p_business: business.id, p_patch: changes });
        if (error) throw error;
      } else if (actor === 'field') {
        await fieldAgentUpdateBusiness(business.id, changes);
      } else {
        const { error } = await supabase.from('businesses').update(changes).eq('id', business.id);
        if (error) throw error;
      }
      loaded.current = media;
      toast('Fotoğraflar kaydedildi.', 'success');
      void reload();
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  const tellsOwner = actor !== 'owner' && !!business.owner_id;

  return (
    <div className="pb-24">
      <PageHeader
        eyebrow="İşletme profili"
        title="Fotoğraflar"
        text={`Müşterilerin işletme sayfasında gördüğü logo, kapak ve galeri fotoğrafları (en fazla 8).${tellsOwner ? ' Kaydettiğinizde işletme sahibine bildirim gider.' : ''}`}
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
