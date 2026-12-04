import { useState, type FormEvent } from 'react';
import { Clock, Pencil, Plus, Scissors, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { depositDependsOnPrice, depositFor, formatDuration, formatTRY, servicePrice } from '@/lib/format';
import { friendlyError } from '@/lib/errors';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { Input, Textarea, Toggle } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { Segmented } from '@/components/ui/Brand';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import type { Service } from '@/lib/types';
import { editsOnBehalf, useOwnerBusiness } from './OwnerContext';
import { parseTrNumber } from './number';
import { NOT_SAVED } from './notSaved';

interface Draft {
  id?: string;
  name: string;
  description: string;
  /** The fixed price, or the lower bound when `ranged`. */
  price: string;
  /** Upper bound; only read when `ranged`, so switching modes keeps what was typed. */
  price_max: string;
  ranged: boolean;
  duration_minutes: string;
  is_active: boolean;
}

const EMPTY: Draft = { name: '', description: '', price: '', price_max: '', ranged: false, duration_minutes: '45', is_active: true };
const MAX_PRICE = 1000000;
/** Set on the upper bound only; a new lower bound can also fix it. */
const ORDER_ERROR = 'En yüksek fiyat en düşük fiyattan büyük olmalı.';

export default function Services() {
  const { business, reload: reloadBusiness, actor } = useOwnerBusiness();
  const { toast } = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<Service | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const { data: rows, error: err } = await supabase.from('services').select('*').eq('business_id', business.id).order('sort_order').order('created_at');
    if (err) throw err;
    return (rows ?? []) as Service[];
  }, [business.id]);

  const afterChange = () => {
    reload();
    reloadBusiness();
  };

  const toggleActive = async (s: Service) => {
    const { data: rows, error: err } = await supabase.from('services').update({ is_active: !s.is_active }).eq('id', s.id).select('id');
    if (err || !rows?.length) return toast(friendlyError(err ?? NOT_SAVED), 'error');
    toast(s.is_active ? 'Hizmet randevuya kapatıldı.' : 'Hizmet tekrar yayında.', 'success');
    afterChange();
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    const { data: rows, error: err } = await supabase.from('services').delete().eq('id', removing.id).select('id');
    setBusy(false);
    if (err || !rows?.length) return toast(friendlyError(err ?? NOT_SAVED), 'error');
    toast('Hizmet silindi.', 'success');
    setRemoving(null);
    afterChange();
  };

  return (
    <div>
      <PageHeader
        eyebrow="Hizmetler"
        title={editsOnBehalf(actor) ? 'Hizmetler ve fiyatlar' : 'Hizmet menünüz'}
        text={
          editsOnBehalf(actor)
            ? 'Fiyat ve süreler müşteri uygulamasında anında güncellenir. Kapora, işletme sahibinin belirlediği ayara göre hesaplanır.'
            : 'Fiyat ve süreler müşteri uygulamasında anında güncellenir. Kapora, işletme profilinizdeki ayara göre hesaplanır.'
        }
        action={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setDraft({ ...EMPTY })}>
            Hizmet ekle
          </Button>
        }
      />

      {loading && !data ? (
        <SkeletonList count={4} className="h-20" />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : !data?.length ? (
        <EmptyState
          icon={<Scissors className="h-6 w-6" />}
          title="Henüz hizmet eklemediniz"
          text="Müşterilerin randevu alabilmesi için en az bir hizmet tanımlayın."
          action={<Button onClick={() => setDraft({ ...EMPTY })}>İlk hizmeti ekle</Button>}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.map((s) => (
            <div key={s.id} className={`card flex flex-col gap-4 p-5 transition hover:border-white/30 ${s.is_active ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-white">{s.name}</p>
                  {s.description && <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-mist-2">{s.description}</p>}
                </div>
                {/* max-w lets a long range wrap at the dash instead of overflowing a 320px card. */}
                <p className="max-w-[50%] shrink-0 text-right text-base font-semibold text-gold-300">{servicePrice(s)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-mist-2">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" /> {formatDuration(s.duration_minutes)}
                </span>
                {/* s.price is the lower bound for a range, which is what the DB takes the deposit from. */}
                <span>
                  · Kapora {formatTRY(depositFor(Number(s.price), business.deposit_type, Number(business.deposit_value)))}
                  {s.price_max != null && depositDependsOnPrice(Number(s.price), business.deposit_type, Number(business.deposit_value)) && ' (en düşük fiyattan)'}
                </span>
                {!s.is_active && <Badge>Pasif</Badge>}
              </div>
              <div className="flex gap-2 border-t border-line-soft pt-3">
                <Button
                  size="sm"
                  variant="dark"
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() =>
                    // Without price_max here, saving an untouched range service would turn it into a fixed price.
                    setDraft({
                      id: s.id,
                      name: s.name,
                      description: s.description,
                      price: String(s.price),
                      price_max: s.price_max != null ? String(s.price_max) : '',
                      ranged: s.price_max != null,
                      duration_minutes: String(s.duration_minutes),
                      is_active: s.is_active,
                    })
                  }
                >
                  Düzenle
                </Button>
                <Button size="sm" variant="ghost" onClick={() => toggleActive(s)}>
                  {s.is_active ? 'Pasif yap' : 'Aktif yap'}
                </Button>
                <Button size="sm" variant="ghost" className="ml-auto text-error-300" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setRemoving(s)} aria-label="Sil" />
              </div>
            </div>
          ))}
        </div>
      )}

      {draft && <ServiceModal key={draft.id ?? 'new'} draft={draft} businessId={business.id} sortOrder={data?.length ?? 0} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); afterChange(); }} />}

      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Hizmet silinsin mi?"
        subtitle={removing?.name}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              Vazgeç
            </Button>
            <Button variant="danger" loading={busy} onClick={remove}>
              Sil
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-mist">Geçmiş randevu kayıtları korunur. Hizmeti yalnızca geçici olarak kapatmak istiyorsanız “Pasif yap” seçeneğini kullanın.</p>
      </Modal>
    </div>
  );
}

function ServiceModal({ draft, businessId, sortOrder, onClose, onSaved }: { draft: Draft; businessId: string; sortOrder: number; onClose: () => void; onSaved: () => void }) {
  const { actor } = useOwnerBusiness();
  const { toast } = useToast();
  const [form, setForm] = useState<Draft>(draft);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [saving, setSaving] = useState(false);
  const parsedPrice = parseTrNumber(form.price);
  const parsedMax = parseTrNumber(form.price_max);
  const onBehalf = editsOnBehalf(actor);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const price = parseTrNumber(form.price) ?? NaN;
    const max = form.ranged ? (parseTrNumber(form.price_max) ?? NaN) : null;
    const duration = Number(form.duration_minutes);
    const v: typeof errors = {};
    if (form.name.trim().length < 2) v.name = 'Hizmet adı en az 2 karakter olmalıdır.';
    if (!(price > 0 && price <= MAX_PRICE)) v.price = form.ranged ? 'Geçerli bir en düşük fiyat girin.' : 'Geçerli bir fiyat girin.';
    // Mirrors the DB check: the upper bound is above the lower bound and at most 1.000.000.
    if (max !== null) {
      if (!(max > 0)) v.price_max = 'Geçerli bir en yüksek fiyat girin.';
      else if (max > MAX_PRICE) v.price_max = `En yüksek fiyat en fazla ${formatTRY(MAX_PRICE)} olabilir.`;
      else if (max < price) v.price_max = ORDER_ERROR;
    }
    if (!(Number.isInteger(duration) && duration >= 5 && duration <= 600)) v.duration_minutes = '5 ile 600 dakika arasında bir süre girin.';
    setErrors(v);
    if (Object.keys(v).length) return;
    // Equal bounds are a fixed price (the DB trigger stores them that way too).
    const priceMax = max !== null && max !== price ? max : null;
    const payload = { name: form.name.trim(), description: form.description.trim(), price, price_max: priceMax, duration_minutes: duration, is_active: form.is_active };
    // A field agent or admin sends only what they changed, so the owner's newer edits (e.g. switching the
    // service off) are not overwritten by values loaded when the form opened.
    const original = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      price: parseTrNumber(draft.price),
      price_max: draft.ranged ? parseTrNumber(draft.price_max) : null,
      duration_minutes: Number(draft.duration_minutes),
      is_active: draft.is_active,
    };
    const changes: Partial<typeof payload> =
      onBehalf && form.id ? Object.fromEntries(Object.entries(payload).filter(([k, v]) => v !== original[k as keyof typeof original])) : payload;
    // The DB trigger checks a lone price against the stored upper bound (a new price equal to it would
    // silently make the service fixed, one above it would fail), so both bounds always travel together.
    if ('price' in changes || 'price_max' in changes) Object.assign(changes, { price: payload.price, price_max: payload.price_max });
    if (form.id && !Object.keys(changes).length) {
      onClose();
      return;
    }
    setSaving(true);
    const { data: rows, error } = form.id
      ? await supabase.from('services').update(changes).eq('id', form.id).select('id')
      : await supabase.from('services').insert({ ...payload, business_id: businessId, sort_order: sortOrder }).select('id');
    setSaving(false);
    if (error || !rows?.length) return toast(friendlyError(error ?? NOT_SAVED), 'error');
    toast(form.id ? 'Hizmet güncellendi.' : 'Hizmet eklendi.', 'success');
    onSaved();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={form.id ? 'Hizmeti düzenle' : 'Yeni hizmet'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="service-form" loading={saving}>
            Kaydet
          </Button>
        </>
      }
    >
      <form id="service-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2">
          <Input label="Hizmet adı" value={form.name} error={errors.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ör. Fön & Şekillendirme" />
        </div>
        <div className="sm:col-span-2" role="group" aria-label="Fiyat türü">
          <p className="mb-1.5 text-[13px] font-medium text-mist">Fiyat türü</p>
          <Segmented<'fixed' | 'range'>
            value={form.ranged ? 'range' : 'fixed'}
            onChange={(m) => {
              // The typed amounts are kept: the fixed price becomes the lower bound and back.
              setForm({ ...form, ranged: m === 'range' });
              setErrors({ ...errors, price: undefined, price_max: undefined });
            }}
            options={[
              { value: 'fixed', label: 'Sabit fiyat' },
              { value: 'range', label: 'Fiyat aralığı' },
            ]}
          />
        </div>
        {form.ranged ? (
          <>
            <Input
              label="En düşük fiyat (₺)"
              inputMode="decimal"
              value={form.price}
              error={errors.price}
              hint={parsedPrice != null ? `Kaydedilecek: ${formatTRY(parsedPrice)}` : 'ör. 500'}
              // A new value hides this field's error (the live hint takes over), and the "max below min" error on the
              // upper bound, which a new lower bound can also fix. Other errors stay until the next Kaydet.
              onChange={(e) => {
                setForm({ ...form, price: e.target.value });
                setErrors({ ...errors, price: undefined, price_max: errors.price_max === ORDER_ERROR ? undefined : errors.price_max });
              }}
              placeholder="500"
            />
            <Input
              label="En yüksek fiyat (₺)"
              inputMode="decimal"
              value={form.price_max}
              error={errors.price_max}
              hint={
                parsedMax == null
                  ? 'ör. 1.000 veya 1.250,50'
                  : parsedPrice != null && parsedMax < parsedPrice
                    ? ORDER_ERROR
                    : parsedMax > MAX_PRICE
                      ? `En yüksek fiyat en fazla ${formatTRY(MAX_PRICE)} olabilir.`
                      : parsedMax === parsedPrice
                        ? 'Alt ve üst sınır aynı: sabit fiyat olarak kaydedilir.'
                        : `Kaydedilecek: ${formatTRY(parsedMax)}`
              }
              onChange={(e) => {
                setForm({ ...form, price_max: e.target.value });
                setErrors({ ...errors, price_max: undefined });
              }}
              placeholder="1.000"
            />
            <p className="text-xs leading-relaxed text-mist-2 sm:col-span-2">
              {onBehalf
                ? 'Fiyatlar KDV dahildir. Kapora en düşük fiyattan alınır. Kesin bedeli işletme randevuyu tamamlarken girer; üst sınırı aşarsa müşteriye gösterilecek bir açıklama yazması gerekir.'
                : 'Fiyatlar KDV dahildir. Kapora en düşük fiyattan alınır. Kesin bedeli randevuyu tamamlarken girersiniz; üst sınırı aşarsanız müşteriye gösterilecek bir açıklama yazmanız gerekir.'}
            </p>
          </>
        ) : (
          <Input
            label="Fiyat (₺, KDV dahil)"
            inputMode="decimal"
            value={form.price}
            error={errors.price}
            hint={parsedPrice != null ? `Kaydedilecek: ${formatTRY(parsedPrice)}` : 'ör. 750 veya 1.250,50'}
            onChange={(e) => {
              setForm({ ...form, price: e.target.value });
              setErrors({ ...errors, price: undefined });
            }}
            placeholder="750"
          />
        )}
        <Input label="Süre (dakika)" inputMode="numeric" value={form.duration_minutes} error={errors.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: e.target.value.replace(/\D/g, '') })} />
        <div className="sm:col-span-2">
          <Textarea label="Açıklama" value={form.description} maxLength={1000} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Hizmetin içeriği, kullanılan ürünler vb." />
        </div>
        <div className="sm:col-span-2">
          <Toggle checked={form.is_active} onChange={(v) => setForm({ ...form, is_active: v })} label="Randevuya açık" description="Kapalı hizmetler müşterilere gösterilmez." />
        </div>
      </form>
    </Modal>
  );
}
