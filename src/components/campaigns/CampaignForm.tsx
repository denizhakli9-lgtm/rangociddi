import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, Building2, Globe2, Info, Layers, ListChecks, Store, Tags } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { dateKey, formatTRY } from '@/lib/format';
import { discountLabel } from '@/lib/pricing';
import {
  checkDraft,
  draftFromCampaign,
  emptyDraft,
  fetchCatalog,
  formatCampaignDate,
  istanbulToIso,
  campaignError,
  previewPrice,
  saveAdminCampaign,
  saveOwnerCampaign,
  servicesInScope,
  NAME_MAX,
  type BusinessOption,
  type CampaignDraft,
  type CampaignRow,
  type DraftErrors,
} from '@/lib/campaigns';
import { parseTrNumber } from '@/pages/owner/number';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Segmented } from '@/components/ui/Brand';
import { Badge } from '@/components/ui/Badge';
import { ErrorState, SkeletonList } from '@/components/ui/Feedback';
import type { CampaignScope, CampaignServiceScope, DiscountType } from '@/lib/types';
import { BusinessPicker, ServicePicker } from './CampaignPickers';

interface Props {
  mode: 'owner' | 'admin';
  /** Owner: the business the campaign belongs to. */
  businessId?: string;
  /** Admin: approved businesses for the pickers. */
  businesses?: BusinessOption[];
  /** Admin: names of businesses that are not in `businesses` (linked earlier, no longer approved). */
  businessNames?: Map<string, string>;
  initial: CampaignRow | null;
  onClose: () => void;
  onSaved: () => void;
}

const AUDIENCES: { value: CampaignScope; label: string; text: string; icon: ReactNode }[] = [
  { value: 'business', label: 'Tek işletme', text: 'Kategori veya hizmet seçilebilir', icon: <Store className="h-4 w-4" /> },
  { value: 'selected', label: 'Seçili işletmeler', text: 'Listeden işletmeleri seçin', icon: <Building2 className="h-4 w-4" /> },
  { value: 'platform', label: 'Tüm platform', text: 'Rango’daki her işletme', icon: <Globe2 className="h-4 w-4" /> },
];

const SERVICE_SCOPES: { value: CampaignServiceScope; label: string; text: string; icon: ReactNode }[] = [
  { value: 'all', label: 'Tüm hizmetler', text: 'Menüdeki her hizmet', icon: <Layers className="h-4 w-4" /> },
  { value: 'category', label: 'Bir kategori', text: 'Kategorideki hizmetler', icon: <Tags className="h-4 w-4" /> },
  { value: 'services', label: 'Seçili hizmetler', text: 'Listeden tek tek seçin', icon: <ListChecks className="h-4 w-4" /> },
];

function ChoiceCard({ active, onClick, label, text, icon, disabled }: { active: boolean; onClick: () => void; label: string; text: string; icon: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-2xl border p-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${active ? 'border-gold-500/70 bg-gold-500/10' : 'border-line bg-ink/40 hover:border-white/30'}`}
    >
      <span className="flex items-center gap-2 text-sm font-semibold text-white">
        <span className={active ? 'text-gold-300' : 'text-mist-3'}>{icon}</span>
        {label}
      </span>
      <span className="mt-0.5 block text-xs text-mist-2">{text}</span>
    </button>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-[13px] font-medium text-mist">{children}</p>;
}

/** Create / edit a campaign (owner or Rango admin), with a price preview before saving. */
export function CampaignForm({ mode, businessId, businesses = [], businessNames, initial, onClose, onSaved }: Props) {
  const admin = mode === 'admin';
  const { toast } = useToast();
  const [draft, setDraft] = useState<CampaignDraft>(() => (initial ? draftFromCampaign(initial) : emptyDraft('business', businessId ? [businessId] : [])));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [step, setStep] = useState<'form' | 'preview'>('form');
  const [saving, setSaving] = useState(false);
  const [sampleId, setSampleId] = useState('');
  const [samplePrice, setSamplePrice] = useState('1000');

  const catalogBusiness = admin ? (draft.scope === 'business' ? (draft.businessIds[0] ?? null) : null) : (businessId ?? null);
  const catalog = useAsync(async () => (catalogBusiness ? fetchCatalog(catalogBusiness) : null), [catalogBusiness]);
  const services = useMemo(() => catalog.data?.services ?? [], [catalog.data]);
  const categories = useMemo(() => catalog.data?.categories ?? [], [catalog.data]);
  const singleBusiness = !admin || draft.scope === 'business';

  const set = (patch: Partial<CampaignDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(patch)) {
        if (k === 'name') delete next.name;
        if (k.startsWith('start')) delete next.start;
        if (k.startsWith('end')) delete next.end;
        if (k === 'amount' || k === 'discountType') delete next.amount;
        if (k === 'categoryId' || k === 'serviceScope') delete next.category;
        if (k === 'serviceIds' || k === 'serviceScope') delete next.services;
        if (k === 'businessIds' || k === 'scope') delete next.businesses;
      }
      return next;
    });
  };

  const inScope = useMemo(() => servicesInScope(draft, services), [draft, services]);
  const sample = inScope.find((s) => s.id === sampleId) ?? inScope[0] ?? null;
  const usesSampleService = singleBusiness && !!catalogBusiness && services.length > 0;
  const listPrice = usesSampleService ? (sample?.price ?? 0) : (parseTrNumber(samplePrice) ?? 0);
  const amount = parseTrNumber(draft.amount) ?? 0;
  const price = previewPrice(draft.discountType, amount, listPrice);

  const review = (e: FormEvent) => {
    e.preventDefault();
    const { errors: v } = checkDraft(draft, { admin });
    setErrors(v);
    if (Object.keys(v).length) {
      toast('Lütfen işaretli alanları kontrol edin.', 'error');
      return;
    }
    setSampleId('');
    setStep('preview');
  };

  const save = async () => {
    // Checked again: "Hemen başlasın" means the moment of saving, and the clock moved on.
    const { errors: v, values } = checkDraft(draft, { admin });
    if (!values) {
      setErrors(v);
      setStep('form');
      return;
    }
    setSaving(true);
    try {
      if (admin) await saveAdminCampaign(draft, values);
      else await saveOwnerCampaign(businessId as string, draft, values);
    } catch (err) {
      setSaving(false);
      toast(campaignError(err), 'error');
      return;
    }
    setSaving(false);
    const scheduled = draft.startMode === 'later';
    toast(draft.id ? 'Kampanya güncellendi.' : scheduled ? 'Kampanya planlandı.' : 'Kampanya başladı.', 'success');
    onSaved();
  };

  const startText =
    draft.startMode === 'now'
      ? 'Kaydettiğiniz anda'
      : draft.startMode === 'started'
        ? formatCampaignDate(draft.startedAt as string)
        : (() => {
            const iso = istanbulToIso(draft.startDate, draft.startTime);
            return iso ? formatCampaignDate(iso) : '—';
          })();
  const endIso = istanbulToIso(draft.endDate, draft.endTime);
  const scopeText = !singleBusiness
    ? 'Tüm hizmetler'
    : draft.serviceScope === 'all'
      ? 'Tüm hizmetler'
      : draft.serviceScope === 'category'
        ? `Kategori: ${categories.find((c) => c.id === draft.categoryId)?.name ?? '—'}`
        : `${draft.serviceIds.length} seçili hizmet`;
  const audienceText = !admin
    ? null
    : draft.scope === 'platform'
      ? 'Tüm Rango işletmeleri'
      : draft.scope === 'selected'
        ? `${draft.businessIds.length} seçili işletme`
        : (businesses.find((b) => b.id === draft.businessIds[0])?.name ?? businessNames?.get(draft.businessIds[0] ?? '') ?? '—');

  const title = step === 'preview' ? 'Kaydetmeden önce kontrol edin' : draft.id ? 'Kampanyayı düzenle' : admin ? 'Yeni Rango kampanyası' : 'Yeni kampanya';

  return (
    <Modal
      open
      wide
      onClose={() => !saving && onClose()}
      title={title}
      subtitle={step === 'preview' ? draft.name.trim() : admin ? 'İndirim tutarını Rango karşılar.' : 'İndirim tutarını işletmeniz karşılar.'}
      footer={
        step === 'form' ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="campaign-form">
              Önizle
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" icon={<ArrowLeft className="h-4 w-4" />} disabled={saving} onClick={() => setStep('form')}>
              Düzenlemeye dön
            </Button>
            <Button loading={saving} onClick={save}>
              {draft.id ? 'Değişiklikleri kaydet' : draft.startMode === 'later' ? 'Kampanyayı planla' : 'Kampanyayı başlat'}
            </Button>
          </div>
        )
      }
    >
      {step === 'form' ? (
        <form id="campaign-form" onSubmit={review} className="space-y-6" noValidate>
          {admin && (
            <section>
              <Label>Hangi işletmelerde geçerli?</Label>
              <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Kampanya kapsamı">
                {AUDIENCES.map((a) => (
                  <ChoiceCard
                    key={a.value}
                    active={draft.scope === a.value}
                    onClick={() => {
                      if (draft.scope === a.value) return;
                      set({
                        scope: a.value,
                        businessIds: a.value === 'platform' ? [] : a.value === 'business' ? draft.businessIds.slice(0, 1) : draft.businessIds,
                        serviceScope: 'all',
                        categoryId: '',
                        serviceIds: [],
                      });
                    }}
                    label={a.label}
                    text={a.text}
                    icon={a.icon}
                  />
                ))}
              </div>
              {draft.scope !== 'platform' && (
                <div className="mt-3">
                  <BusinessPicker
                    businesses={businesses}
                    value={draft.businessIds}
                    multiple={draft.scope === 'selected'}
                    fallbackNames={businessNames}
                    error={errors.businesses}
                    onChange={(ids) => {
                      if (draft.scope === 'business' && ids[0] !== draft.businessIds[0]) set({ businessIds: ids, categoryId: '', serviceIds: [] });
                      else set({ businessIds: ids });
                    }}
                  />
                </div>
              )}
              {draft.scope === 'platform' && (
                <p className="mt-3 flex gap-2 rounded-xl border border-line bg-coal-2 p-3 text-xs leading-relaxed text-mist-2">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Kampanya, sonradan katılan işletmeler dahil Rango’daki tüm işletmelerin tüm hizmetlerine uygulanır.
                </p>
              )}
            </section>
          )}

          <Input
            label="Kampanya adı"
            value={draft.name}
            error={errors.name}
            maxLength={NAME_MAX}
            hint={`${draft.name.length}/${NAME_MAX} · Müşteriler bu adı görür.`}
            onChange={(e) => set({ name: e.target.value })}
            placeholder="ör. Yılbaşı indirimi"
          />

          <section>
            <Label>Başlangıç</Label>
            {draft.startMode === 'started' ? (
              <p className="rounded-xl border border-line bg-coal-2 px-4 py-3 text-sm text-mist">
                {formatCampaignDate(draft.startedAt as string)} tarihinde başladı. Başlamış bir kampanyanın başlangıcı değiştirilemez.
              </p>
            ) : (
              <>
                <Segmented<'now' | 'later'>
                  value={draft.startMode}
                  onChange={(v) => set({ startMode: v })}
                  options={[
                    { value: 'now', label: 'Hemen başlasın' },
                    { value: 'later', label: 'İleri bir tarihte' },
                  ]}
                />
                {draft.startMode === 'later' && (
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <Input label="Başlangıç tarihi" type="date" min={dateKey()} value={draft.startDate} onChange={(e) => set({ startDate: e.target.value })} aria-invalid={!!errors.start} />
                    <Input label="Saat" type="time" step={900} value={draft.startTime} onChange={(e) => set({ startTime: e.target.value })} aria-invalid={!!errors.start} />
                  </div>
                )}
                {errors.start && <p className="mt-2 text-xs text-error-300" role="alert">{errors.start}</p>}
              </>
            )}
          </section>

          <section>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Bitiş tarihi" type="date" min={dateKey()} value={draft.endDate} onChange={(e) => set({ endDate: e.target.value })} aria-invalid={!!errors.end} />
              <Input label="Saat" type="time" step={900} value={draft.endTime} onChange={(e) => set({ endTime: e.target.value })} aria-invalid={!!errors.end} />
            </div>
            {errors.end ? (
              <p className="mt-2 text-xs text-error-300" role="alert">{errors.end}</p>
            ) : (
              <p className="mt-2 text-xs text-mist-2">Saatler Türkiye saatidir. Kampanya en fazla 366 gün sürebilir.</p>
            )}
          </section>

          <section>
            <Label>İndirim türü</Label>
            <Segmented<DiscountType>
              value={draft.discountType}
              onChange={(v) => set({ discountType: v })}
              options={[
                { value: 'percentage', label: 'Yüzde (%)' },
                { value: 'fixed', label: 'Sabit tutar (₺)' },
              ]}
            />
            <div className="mt-3 sm:max-w-xs">
              <Input
                label={draft.discountType === 'percentage' ? 'İndirim oranı (%)' : 'İndirim tutarı (₺)'}
                inputMode="decimal"
                value={draft.amount}
                error={errors.amount}
                hint={
                  parseTrNumber(draft.amount) != null
                    ? `Müşteriye gösterilecek: ${discountLabel(draft.discountType, parseTrNumber(draft.amount))} indirim`
                    : draft.discountType === 'percentage'
                      ? '1 ile 100 arasında, ör. 20'
                      : 'ör. 150 veya 99,90'
                }
                onChange={(e) => set({ amount: e.target.value })}
                placeholder={draft.discountType === 'percentage' ? '20' : '150'}
              />
            </div>
          </section>

          <section>
            <Label>Geçerli hizmetler</Label>
            {!singleBusiness ? (
              <p className="flex gap-2 rounded-xl border border-line bg-coal-2 p-3 text-xs leading-relaxed text-mist-2">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Birden fazla işletmeyi kapsayan kampanyalar tüm hizmetlere uygulanır. Kategori veya hizmet seçmek için “Tek işletme”yi seçin.
              </p>
            ) : admin && !catalogBusiness ? (
              <p className="rounded-xl border border-line bg-coal-2 p-3 text-xs text-mist-2">Hizmet seçenekleri için önce işletmeyi seçin.</p>
            ) : catalog.loading && !catalog.data ? (
              <SkeletonList count={1} className="h-24" />
            ) : catalog.error ? (
              <ErrorState onRetry={catalog.reload} />
            ) : (
              <>
                <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Geçerli hizmetler">
                  {SERVICE_SCOPES.map((s) => (
                    <ChoiceCard
                      key={s.value}
                      active={draft.serviceScope === s.value}
                      disabled={s.value === 'category' && !categories.length && draft.serviceScope !== 'category'}
                      onClick={() => set({ serviceScope: s.value })}
                      label={s.label}
                      text={s.value === 'category' && !categories.length ? 'Henüz kategori yok' : s.text}
                      icon={s.icon}
                    />
                  ))}
                </div>
                {draft.serviceScope === 'category' && (
                  <div className="mt-3 sm:max-w-sm">
                    <Select aria-label="Kategori" value={draft.categoryId} error={errors.category} onChange={(e) => set({ categoryId: e.target.value })}>
                      <option value="">Kategori seçin</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({services.filter((s) => s.category_id === c.id).length})
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                {draft.serviceScope === 'services' && (
                  <div className="mt-3">
                    <ServicePicker services={services} categories={categories} value={draft.serviceIds} onChange={(ids) => set({ serviceIds: ids })} error={errors.services} />
                  </div>
                )}
              </>
            )}
          </section>
        </form>
      ) : (
        <div className="space-y-5">
          <dl className="divide-y divide-line-soft rounded-2xl border border-line">
            {admin && <Row label="İşletmeler" value={audienceText} />}
            <Row label="İndirim" value={<span className="font-semibold text-gold-300">{discountLabel(draft.discountType, amount)}</span>} />
            <Row label="Hizmetler" value={scopeText} />
            <Row label="Başlangıç" value={startText} />
            <Row label="Bitiş" value={endIso ? formatCampaignDate(endIso) : '—'} />
            <Row label="Maliyet" value={admin ? <Badge tone="gold">Rango karşılar</Badge> : <Badge>İşletmeniz karşılar</Badge>} />
          </dl>

          <section className="rounded-2xl border border-line bg-gold-500/[0.04] p-4 sm:p-5">
            <p className="eyebrow mb-3">Fiyat önizlemesi</p>
            {usesSampleService ? (
              inScope.length ? (
                <Select aria-label="Örnek hizmet" value={sample?.id ?? ''} onChange={(e) => setSampleId(e.target.value)}>
                  {inScope.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.is_active ? '' : ' (pasif)'} · {formatTRY(s.price)}
                    </option>
                  ))}
                </Select>
              ) : (
                <p className="text-sm text-warning-300">Seçilen kapsamda hizmet yok; bu kampanya şu an hiçbir hizmete uygulanmaz.</p>
              )
            ) : (
              <div className="sm:max-w-xs">
                <Input
                  label="Örnek hizmet fiyatı (₺)"
                  inputMode="decimal"
                  value={samplePrice}
                  onChange={(e) => setSamplePrice(e.target.value)}
                  hint="Kampanya birden fazla işletmeyi kapsadığı için örnek bir fiyatla gösterilir."
                />
              </div>
            )}
            {(!usesSampleService || inScope.length > 0) && (
              <div className="mt-4 grid grid-cols-3 gap-2 text-center sm:gap-3">
                <PriceBox label="Normal fiyat" value={<span className="text-mist line-through decoration-mist-3">{formatTRY(listPrice)}</span>} />
                <PriceBox label="İndirim" value={<span className="text-success-300">−{formatTRY(price.discount)}</span>} />
                <PriceBox label="Kampanyalı fiyat" value={<span className="text-gold-300">{formatTRY(price.final)}</span>} strong />
              </div>
            )}
            {draft.discountType === 'fixed' && listPrice > 0 && amount >= listPrice && (
              <p className="mt-3 text-xs text-warning-300">İndirim fiyattan büyük olduğu için bu hizmet ücretsiz görünür; fiyat hiçbir zaman 0 ₺’nin altına düşmez.</p>
            )}
            <p className="mt-4 flex gap-2 text-xs leading-relaxed text-mist-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Aynı hizmete birden fazla kampanya denk gelirse kampanyalar birleşmez; yalnızca müşteriye en yüksek indirimi sağlayan tek kampanya uygulanır.
                {admin
                  ? ' Rango kampanyalarında komisyon normal fiyat üzerinden hesaplanır; indirim tutarı işletmeye Rango katkısı olarak ödenir, hakedişinden düşülmez.'
                  : ' İşletme kampanyalarında komisyon indirimli fiyat üzerinden hesaplanır.'}
              </span>
            </p>
          </section>
        </div>
      )}
    </Modal>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
      <dt className="shrink-0 text-mist-2">{label}</dt>
      <dd className="min-w-0 text-right text-white">{value}</dd>
    </div>
  );
}

function PriceBox({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className={`rounded-xl border px-2 py-3 ${strong ? 'border-gold-500/40 bg-gold-500/10' : 'border-line bg-coal-2'}`}>
      <p className="text-[11px] text-mist-2">{label}</p>
      <p className={`mt-1 font-semibold tabular-nums ${strong ? 'text-lg' : 'text-sm sm:text-base'}`}>{value}</p>
    </div>
  );
}
