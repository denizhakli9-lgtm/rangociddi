import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Images, Save } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cityOrDefault } from '@/lib/cities';
import { useAsync } from '@/lib/useAsync';
import { fetchCategories } from '@/lib/api';
import { depositFor, formatTRY } from '@/lib/format';
import { friendlyError } from '@/lib/errors';
import { tr } from '@/i18n/tr';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { Input, Toggle } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Brand';
import { PageHeader } from '@/components/layout/PageHeader';
import { useOwnerBusiness } from './OwnerContext';
import { useImageUpload } from './useImageUpload';
import { hasExactPin, isInCity, type Coords } from '@/lib/maps';
import { BasicsFields, districtCoords, validateBasics, type BasicsErrors, type BasicsForm } from './BusinessFields';
import { LocationField } from './LocationField';
import { BusinessMediaEditor } from './BusinessMediaEditor';
import { fetchBusinessMedia, galleryFullMessage, mergeGallery, type BusinessMedia } from './businessMedia';
import { PayoutAccountCard } from './PayoutAccountCard';
import { parseTrNumber } from './number';
import { newTabClick } from '@/lib/platform';
import { fieldAgentUpdateBusiness } from '@/lib/fieldAgent';

/** The profile columns as the form saves them (shared by the owner update and the agent function). */
function toProfile(basics: BasicsForm, pin: Coords | null, media: BusinessMedia) {
  const coords = pin ?? districtCoords(basics.city, basics.district);
  return {
    name: basics.name.trim(),
    category_id: basics.category_id,
    extra_category_ids: basics.extra_category_ids,
    city: basics.city,
    district: basics.district,
    address: basics.address.trim(),
    phone: basics.phone.trim(),
    email: basics.email.trim() || null,
    description: basics.description.trim(),
    gender_focus: basics.gender_focus,
    ...(coords ?? {}),
    logo_url: media.logo_url,
    cover_url: media.cover_url,
    gallery: media.gallery,
  };
}

export default function BusinessProfile() {
  const { business, reload, actor = 'owner' } = useOwnerBusiness();
  // A field agent fills in the shop window for the owner; deposit, cancellation and payout stay with the owner.
  const isAgent = actor === 'field';
  const { toast } = useToast();
  const { upload, uploading } = useImageUpload(business.id);
  const { data: categories } = useAsync(() => fetchCategories(), []);

  const [basics, setBasics] = useState<BasicsForm>({
    name: business.name,
    category_id: business.category_id,
    extra_category_ids: business.extra_category_ids ?? [],
    city: cityOrDefault(business.city).name,
    district: business.district,
    address: business.address,
    phone: business.phone ?? '',
    email: business.email ?? '',
    description: business.description,
    gender_focus: business.gender_focus,
  });
  const [pin, setPin] = useState<Coords | null>(() =>
    hasExactPin(business) ? { latitude: business.latitude, longitude: business.longitude } : null,
  );
  const [errors, setErrors] = useState<BasicsErrors>({});
  const [media, setMedia] = useState<BusinessMedia>({ logo_url: business.logo_url, cover_url: business.cover_url, gallery: business.gallery ?? [] });
  const [policy, setPolicy] = useState({
    deposit_type: business.deposit_type,
    deposit_value: String(business.deposit_value),
    cancellation_hours: String(business.cancellation_hours),
    auto_confirm: business.auto_confirm,
  });
  const [policyErr, setPolicyErr] = useState<{ deposit?: string; hours?: string }>({});
  // What the form showed when it opened (or was last saved): the agent's save diffs against it, and the
  // owner's save leaves out the pictures that did not change.
  const [initialProfile] = useState(() => toProfile(basics, pin, media));
  const loadedProfile = useRef(initialProfile);
  const [saving, setSaving] = useState(false);

  const setBasic = <K extends keyof BasicsForm>(key: K, value: BasicsForm[K]) => {
    setBasics((f) => ({ ...f, [key]: value }));
    // A pin from another city would leave the saved city and coordinates disagreeing.
    if (key === 'city' && pin && !isInCity(pin, value as string)) setPin(null);
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const save = async () => {
    const v = validateBasics(basics);
    const depositValue = parseTrNumber(policy.deposit_value || '0') ?? NaN;
    const hours = Number(policy.cancellation_hours);
    const p: typeof policyErr = {};
    if (!isAgent && (!(depositValue >= 0) || (policy.deposit_type === 'percentage' && depositValue > 100))) p.deposit = policy.deposit_type === 'percentage' ? tr.validation.percentage : 'Geçerli bir tutar girin.';
    if (!isAgent && !(Number.isInteger(hours) && hours >= 0 && hours <= 168)) p.hours = '0 ile 168 saat arasında bir değer girin.';
    setErrors(v);
    setPolicyErr(p);
    if (Object.keys(v).length || Object.keys(p).length) {
      toast('Lütfen işaretli alanları kontrol edin.', 'error');
      return;
    }
    const profile = toProfile(basics, pin, media);
    // A field agent sends only the fields changed in this form, so the owner's newer edits to other
    // fields (made while this screen was open) are not overwritten with the values loaded earlier.
    const changes = Object.fromEntries(
      Object.entries(profile).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(loadedProfile.current[k as keyof typeof profile])),
    );
    if (isAgent && !Object.keys(changes).length) {
      toast('Kaydedilecek bir değişiklik yok.', 'info');
      return;
    }
    setSaving(true);
    let error: unknown = null;
    let left = 0;
    if (isAgent) {
      try {
        await fieldAgentUpdateBusiness(business.id, changes);
        loadedProfile.current = profile;
      } catch (e) {
        error = e;
      }
    } else {
      try {
        // Pictures the owner did not touch on this screen are not resent, so a picture an admin or field
        // agent changed while it was open is kept (the other fields are the owner's own form, saved whole).
        const untouched = (['logo_url', 'cover_url', 'gallery'] as const).filter((k) => !(k in changes));
        const ownerProfile: Partial<typeof profile> = { ...profile };
        for (const k of untouched) delete ownerProfile[k];
        // A gallery edited here is merged like on the Fotoğraflar tab: the pictures added and removed here
        // are applied to the gallery as it is now, so one an admin or field agent added meanwhile stays.
        if (ownerProfile.gallery) {
          const current = await fetchBusinessMedia(business.id);
          ({ gallery: ownerProfile.gallery, left } = mergeGallery(loadedProfile.current.gallery, profile.gallery, current.gallery));
        }
        const { error: updateError } = await supabase
          .from('businesses')
          .update({
            ...ownerProfile,
            deposit_type: policy.deposit_type,
            deposit_value: depositValue,
            cancellation_hours: hours,
            auto_confirm: policy.auto_confirm,
          })
          .eq('id', business.id);
        if (updateError) throw updateError;
        const gallery = ownerProfile.gallery ?? profile.gallery;
        loadedProfile.current = { ...profile, gallery };
        // The editor is inert while saving, so this replaces nothing the owner changed meanwhile.
        if (ownerProfile.gallery) setMedia((m) => ({ ...m, gallery }));
      } catch (e) {
        error = e;
      }
    }
    setSaving(false);
    if (error) return toast(friendlyError(error), 'error');
    if (left) toast(`İşletme profili kaydedildi. ${galleryFullMessage(left)}`, 'info');
    else toast('İşletme profili kaydedildi.', 'success');
    reload();
  };

  const category = categories?.find((c) => c.id === basics.category_id);

  const sample = 1000;
  const parsedDeposit = parseTrNumber(policy.deposit_value);
  const sampleDeposit = depositFor(sample, policy.deposit_type, parsedDeposit ?? 0);
  const depositHint = `${parsedDeposit != null ? `Kaydedilecek: ${policy.deposit_type === 'percentage' ? `%${String(parsedDeposit).replace('.', ',')}` : formatTRY(parsedDeposit)} · ` : ''}Örnek: ${formatTRY(sample)} hizmette kapora ${formatTRY(sampleDeposit)}`;

  return (
    <div className="pb-24">
      <PageHeader
        eyebrow="İşletme profili"
        title={isAgent ? 'İşletme profili' : 'Vitrininiz'}
        text={
          isAgent
            ? 'Müşterilerin gördüğü bilgiler. Kapora, iptal süresi ve ödeme hesabını yalnızca işletme sahibi değiştirebilir.'
            : 'Müşterilerin gördüğü bilgiler, görseller ve randevu politikanız.'
        }
        action={
          business.status === 'approved' ? (
            <Link to={`/i/${business.slug}`} target="_blank" onClick={newTabClick(`/i/${business.slug}`)} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line px-4 text-xs text-mist transition hover:border-white/30 hover:text-white">
              Profili görüntüle <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          ) : undefined
        }
      />

      <div className="space-y-6">
        {isAgent ? (
          // A field agent changes pictures on their own tab (Fotoğraflar), which saves only the pictures.
          <Link to="../fotograflar" relative="path" className="card flex items-center gap-3 p-4 text-sm text-mist transition hover:border-white/30 hover:text-white">
            <Images className="h-4 w-4 shrink-0 text-gold-400" />
            <span>Logo, kapak ve galeri fotoğrafları <span className="font-medium text-white">Fotoğraflar</span> sekmesinde.</span>
          </Link>
        ) : (
          <BusinessMediaEditor businessId={business.id} category={category} media={media} onChange={setMedia} upload={upload} uploading={uploading} disabled={saving} />
        )}

        <section className="card p-6">
          <h2 className="mb-5 text-base font-semibold text-white">Temel bilgiler</h2>
          <BasicsFields form={basics} errors={errors} categories={categories ?? []} onChange={setBasic} />
        </section>

        <section className="card p-6">
          <h2 className="mb-1 text-base font-semibold text-white">Mağaza konumu</h2>
          <p className="mb-5 text-xs text-mist-2">
            {isAgent ? 'Müşteriler işletme sayfasındaki' : 'Müşteriler profilinizdeki'} “Yol tarifi al” butonuyla doğrudan bu noktaya yönlendirilir.
          </p>
          <LocationField value={pin} city={basics.city} district={basics.district} onChange={setPin} />
        </section>

        {!isAgent && (
          <section className="card p-6">
            <h2 className="mb-1 text-base font-semibold text-white">Randevu politikası</h2>
            <p className="mb-5 text-xs text-mist-2">Kapora randevu sırasında online alınır, kalan tutar işletmede ödenir.</p>
            <div className="space-y-5">
              <div>
                <p className="mb-2 text-xs font-medium tracking-wide text-mist">Kapora türü</p>
                <Segmented<'percentage' | 'fixed'>
                  value={policy.deposit_type}
                  onChange={(v) => setPolicy({ ...policy, deposit_type: v })}
                  options={[
                    { value: 'percentage', label: 'Yüzde (%)' },
                    { value: 'fixed', label: 'Sabit tutar (₺)' },
                  ]}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label={policy.deposit_type === 'percentage' ? 'Kapora oranı (%)' : 'Kapora tutarı (₺)'}
                  inputMode="decimal"
                  value={policy.deposit_value}
                  error={policyErr.deposit}
                  hint={depositHint}
                  onChange={(e) => setPolicy({ ...policy, deposit_value: e.target.value })}
                />
                <Input
                  label="Ücretsiz iptal süresi (saat)"
                  inputMode="numeric"
                  value={policy.cancellation_hours}
                  error={policyErr.hours}
                  hint="Bu süreden daha geç yapılan müşteri iptallerinde kapora iade edilmez."
                  onChange={(e) => setPolicy({ ...policy, cancellation_hours: e.target.value.replace(/\D/g, '') })}
                />
              </div>
              <Toggle
                checked={policy.auto_confirm}
                onChange={(v) => setPolicy({ ...policy, auto_confirm: v })}
                label="Randevuları otomatik onayla"
                description="Kapalıyken her yeni randevu sizin onayınızı bekler; reddedilen randevularda kapora iade edilir."
              />
            </div>
          </section>
        )}

        {!isAgent && <PayoutAccountCard businessId={business.id} />}
      </div>

      <div data-save-bar className="fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-30 border-t border-line bg-ink/90 p-4 backdrop-blur lg:bottom-0 lg:left-64 lg:pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-5xl items-center justify-end gap-3">
          <span className="hidden text-xs text-mist-2 sm:block">
            {isAgent ? 'Kaydedilen değişiklikler işletmenin müşteri sayfasına yansır ve işletme sahibine bildirilir.' : 'Değişiklikler kaydedildiğinde müşteri sayfanız güncellenir.'}
          </span>
          <Button loading={saving} onClick={save} icon={<Save className="h-4 w-4" />} disabled={!!uploading}>
            Kaydet
          </Button>
        </div>
      </div>
    </div>
  );
}
