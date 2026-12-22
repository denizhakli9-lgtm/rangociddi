import { useMemo, useState } from 'react';
import { Check, Megaphone, Search, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { friendlyError } from '@/lib/errors';
import { formatRelative } from '@/lib/format';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, BusinessStatusBadge } from '@/components/ui/Badge';
import { Segmented } from '@/components/ui/Brand';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import { isReservedEmail } from '@/lib/phoneLogin';
import { formatTrPhone } from '@/lib/validation';
import type { BusinessStatus, Profile } from '@/lib/types';

/** Who the announcement is for: business owners or customers. */
type Group = 'business' | 'customer';
type Audience = 'all' | 'approved' | 'pending' | 'selected' | 'customers' | 'customers_selected';

interface Target {
  id: string;
  name: string;
  district: string;
  status: BusinessStatus;
  owner_id: string | null;
}

type Customer = Pick<Profile, 'id' | 'full_name' | 'email' | 'phone'>;

interface Broadcast {
  id: string;
  audience: Audience;
  title: string;
  body: string;
  link: string | null;
  recipient_count: number;
  created_at: string;
}

const AUDIENCES: Record<Group, { value: Audience; label: string; text: string }[]> = {
  business: [
    { value: 'all', label: 'Tüm işletmeler', text: 'Hesabı olan her işletme sahibi' },
    { value: 'approved', label: 'Onaylı işletmeler', text: 'Yayında olan işletmeler' },
    { value: 'pending', label: 'Onay bekleyenler', text: 'Başvurusu incelenen işletmeler' },
    { value: 'selected', label: 'Seçtiklerim', text: 'Listeden tek tek seçin' },
  ],
  customer: [
    { value: 'customers', label: 'Tüm müşteriler', text: 'Askıya alınmamış her müşteri hesabı' },
    { value: 'customers_selected', label: 'Seçtiklerim', text: 'Listeden tek tek seçin' },
  ],
};

const AUDIENCE_LABEL: Record<Audience, string> = {
  all: 'Tüm işletmeler',
  approved: 'Onaylı işletmeler',
  pending: 'Onay bekleyenler',
  selected: 'Seçilen işletmeler',
  customers: 'Tüm müşteriler',
  customers_selected: 'Seçilen müşteriler',
};

// Where the notification takes the person when they tap it. Must match the server-side checks.
const LINKS: Record<Group, { value: string; label: string }[]> = {
  business: [
    { value: '/isletme', label: 'Panel (ana sayfa)' },
    { value: '/isletme/randevular', label: 'Randevular' },
    { value: '/isletme/takvim', label: 'Takvim' },
    { value: '/isletme/hizmetler', label: 'Hizmetler' },
    { value: '/isletme/calisanlar', label: 'Çalışanlar' },
    { value: '/isletme/saatler', label: 'Çalışma saatleri' },
    { value: '/isletme/kazanc', label: 'Kazanç & Komisyon' },
    { value: '/isletme/profil', label: 'İşletme profili' },
    { value: '/destek', label: 'Yardım ve Destek' },
  ],
  customer: [
    { value: '/kesfet', label: 'Keşfet (ana sayfa)' },
    { value: '/ara', label: 'Arama' },
    { value: '/randevularim', label: 'Randevularım' },
    { value: '/favoriler', label: 'Favorilerim' },
    { value: '/profil', label: 'Profil' },
    { value: '/destek', label: 'Yardım ve Destek' },
  ],
};

const TITLE_MAX = 80;
const BODY_MAX = 500;

export default function AdminBroadcasts() {
  const { toast } = useToast();
  const [group, setGroup] = useState<Group>('business');
  const [audience, setAudience] = useState<Audience>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [link, setLink] = useState('/isletme');
  const [errors, setErrors] = useState<{ title?: string; audience?: string }>({});
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);

  const businesses = useAsync(async () => {
    const { data, error } = await supabase.from('businesses').select('id, name, district, status, owner_id').order('name');
    if (error) throw error;
    // Sample listings have no owner account, so there is nobody to notify.
    return ((data ?? []) as Target[]).filter((b) => b.owner_id);
  }, []);

  const customers = useAsync(async () => {
    // The exact count, because one answer holds at most 1000 rows.
    const { data, error, count } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone', { count: 'exact' })
      .eq('role', 'customer')
      .is('deleted_at', null)
      .eq('is_suspended', false)
      .order('full_name');
    if (error) throw error;
    const list = (data ?? []) as Customer[];
    return { list, total: count ?? list.length };
  }, []);

  const history = useAsync(async () => {
    const { data, error } = await supabase.from('admin_broadcasts').select('id, audience, title, body, link, recipient_count, created_at').order('created_at', { ascending: false }).limit(20);
    if (error) throw error;
    return (data ?? []) as Broadcast[];
  }, []);

  const targets = group === 'business' ? businesses : customers;
  const noun = group === 'business' ? 'işletme' : 'müşteri';
  const picking = audience === 'selected' || audience === 'customers_selected';

  const all = useMemo(() => businesses.data ?? [], [businesses.data]);
  const countFor = (a: Audience) => {
    if (a === 'selected' || a === 'customers_selected') return selected.size;
    if (a === 'customers') return customers.data?.total ?? 0;
    return a === 'all' ? all.length : all.filter((b) => b.status === a).length;
  };
  const recipients = countFor(audience);

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    const list =
      group === 'business'
        ? all.map((b) => ({ id: b.id, name: b.name, sub: b.district, status: b.status as BusinessStatus | null }))
        : (customers.data?.list ?? []).map((c) => ({
            id: c.id,
            name: c.full_name || 'İsimsiz müşteri',
            sub: [c.email && !isReservedEmail(c.email) ? c.email : '', c.phone ? formatTrPhone(c.phone) : ''].filter(Boolean).join(' · '),
            status: null,
          }));
    return list.filter((r) => !q || r.name.toLocaleLowerCase('tr-TR').includes(q) || r.sub.toLocaleLowerCase('tr-TR').includes(q));
  }, [group, all, customers.data, query]);

  // The two groups have their own recipients and pages; the text typed so far is kept.
  const switchGroup = (g: Group) => {
    setGroup(g);
    setAudience(AUDIENCES[g][0].value);
    setLink(LINKS[g][0].value);
    setSelected(new Set());
    setQuery('');
    setErrors((e) => ({ ...e, audience: undefined }));
  };

  const toggle = (id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setErrors((e) => ({ ...e, audience: undefined }));
  };

  const review = () => {
    const e: typeof errors = {};
    if (title.trim().length < 3) e.title = 'Başlık en az 3 karakter olmalı.';
    if (!recipients) e.audience = picking ? `En az bir ${noun} seçin.` : `Bu grupta bildirim gönderilecek ${noun} yok.`;
    setErrors(e);
    if (!Object.keys(e).length) setConfirming(true);
  };

  const send = async () => {
    setSending(true);
    const text = { p_title: title.trim(), p_body: body.trim(), p_link: link };
    const { data, error } =
      group === 'business'
        ? await supabase.rpc('admin_notify_businesses', { p_audience: audience, p_business_ids: picking ? [...selected] : [], ...text })
        : await supabase.rpc('admin_notify_customers', { p_customer_ids: picking ? [...selected] : null, ...text });
    setSending(false);
    if (error) return toast(friendlyError(error), 'error');
    setConfirming(false);
    toast(`Bildirim ${Number(data)} ${group === 'business' ? 'işletme sahibine' : 'müşteriye'} gönderildi.`, 'success');
    setTitle('');
    setBody('');
    setSelected(new Set());
    history.reload();
  };

  return (
    <div>
      <PageHeader eyebrow="Bildirimler" title="Bildirim gönder" text="Duyuru, hatırlatma veya bilgilendirme yazın; alıcılar zil simgesinde, Rango uygulaması yüklü ve bildirimleri açıksa telefonlarında da görür." />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.2fr_1fr]">
        <section className="card space-y-6 p-6">
          <div>
            <p className="mb-3 text-sm font-medium text-white">1. Kime gönderilsin?</p>
            <div className="mb-3">
              <Segmented<Group>
                value={group}
                onChange={switchGroup}
                options={[
                  { value: 'business', label: 'İşletmeler' },
                  { value: 'customer', label: 'Müşteriler' },
                ]}
              />
            </div>
            {targets.loading && !targets.data ? (
              <SkeletonList count={2} className="h-16" />
            ) : targets.error ? (
              <ErrorState onRetry={targets.reload} />
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Alıcılar">
                  {AUDIENCES[group].map((a) => {
                    const active = audience === a.value;
                    return (
                      <button
                        key={a.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setAudience(a.value);
                          setErrors((e) => ({ ...e, audience: undefined }));
                        }}
                        className={`rounded-2xl border p-4 text-left transition ${active ? 'border-gold-500/70 bg-gold-500/10' : 'border-line bg-ink/40 hover:border-white/30'}`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white">{a.label}</span>
                          <Badge tone={active ? 'gold' : 'neutral'}>{countFor(a.value)}</Badge>
                        </span>
                        <span className="mt-0.5 block text-xs text-mist-2">{a.text}</span>
                      </button>
                    );
                  })}
                </div>

                {picking && (
                  <div className="mt-4">
                    <Input aria-label={group === 'business' ? 'İşletme ara' : 'Müşteri ara'} placeholder={group === 'business' ? 'İşletme adı veya ilçe' : 'İsim, e-posta veya telefon'} value={query} onChange={(e) => setQuery(e.target.value)} icon={<Search className="h-4 w-4" />} />
                    <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-2xl border border-line p-2">
                      {rows.map((b) => {
                        const on = selected.has(b.id);
                        return (
                          <li key={b.id}>
                            <button type="button" role="checkbox" aria-checked={on} onClick={() => toggle(b.id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${on ? 'bg-gold-500/10' : 'hover:bg-white/5'}`}>
                              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${on ? 'border-gold-500 bg-primary text-primary-fg' : 'border-line'}`}>{on && <Check className="h-3 w-3" strokeWidth={3} />}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm text-white">{b.name}</span>
                                <span className="block truncate text-xs text-mist-2">{b.sub}</span>
                              </span>
                              {b.status && <BusinessStatusBadge status={b.status} />}
                            </button>
                          </li>
                        );
                      })}
                      {!rows.length && <li className="px-3 py-4 text-center text-xs text-mist-2">Eşleşen {noun} yok.</li>}
                    </ul>
                  </div>
                )}
                {errors.audience && <p className="mt-2 text-xs text-error-300" role="alert">{errors.audience}</p>}
              </>
            )}
          </div>

          <div className="space-y-4 border-t border-line pt-6">
            <p className="text-sm font-medium text-white">2. Ne yazsın?</p>
            <Input
              label="Başlık"
              name="title"
              value={title}
              error={errors.title}
              hint={`${title.length}/${TITLE_MAX} · Kısa ve net olsun.`}
              maxLength={TITLE_MAX}
              onChange={(e) => {
                setTitle(e.target.value);
                setErrors((x) => ({ ...x, title: undefined }));
              }}
              placeholder="ör. Bayram haftası çalışma saatlerinizi güncelleyin"
            />
            <Textarea label="Mesaj (isteğe bağlı)" name="body" value={body} hint={`${body.length}/${BODY_MAX}`} maxLength={BODY_MAX} onChange={(e) => setBody(e.target.value)} placeholder="Ayrıntıları bir iki cümleyle yazın." />
            <Select label="Dokununca açılacak sayfa" name="link" value={link} onChange={(e) => setLink(e.target.value)}>
              {LINKS[group].map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </Select>
            {group === 'customer' && (
              <p className="text-xs leading-relaxed text-mist-2">
                İndirim ve kampanya duyurusu göndermeyin: reklam içerikli bildirim için müşterinin önceden onayı gerekir (İYS, KVKK ve App Store kuralı). Bilgilendirme ve hizmet duyuruları için kullanın.
              </p>
            )}
          </div>

          <Button size="lg" full onClick={review} icon={<Send className="h-4 w-4" />} disabled={targets.loading || !!targets.error}>
            {recipients ? `${recipients} ${group === 'business' ? 'işletmeye' : 'müşteriye'} gönder` : 'Gönder'}
          </Button>
        </section>

        <div className="space-y-6">
          <section>
            <p className="eyebrow mb-3">Önizleme</p>
            <Preview title={title} body={body} />
          </section>

          <section>
            <p className="eyebrow mb-3">Son gönderilenler</p>
            {history.loading && !history.data ? (
              <SkeletonList count={2} className="h-20" />
            ) : history.error ? (
              <ErrorState onRetry={history.reload} />
            ) : !history.data?.length ? (
              <EmptyState icon={<Megaphone className="h-6 w-6" />} title="Henüz bildirim gönderilmedi" text="Gönderdiğiniz bildirimler burada listelenir." />
            ) : (
              <ul className="space-y-2">
                {history.data.map((b) => (
                  <li key={b.id} className="card p-4">
                    <p className="text-sm font-semibold text-white">{b.title}</p>
                    {b.body && <p className="mt-0.5 line-clamp-2 text-sm text-mist">{b.body}</p>}
                    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-mist-3">
                      <Badge>{AUDIENCE_LABEL[b.audience] ?? b.audience}</Badge>
                      {b.recipient_count} alıcı · {formatRelative(b.created_at)}
                      {/* The usual reason: sending the same text to the other group as well. */}
                      <button
                        type="button"
                        className="relative ml-auto font-medium text-mist underline-offset-2 before:absolute before:-inset-3 hover:text-white hover:underline"
                        onClick={() => {
                          setTitle(b.title);
                          setBody(b.body);
                          setErrors((e) => ({ ...e, title: undefined }));
                        }}
                      >
                        Metni kullan
                      </button>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <Modal
        open={confirming}
        onClose={() => !sending && setConfirming(false)}
        title="Bildirim gönderilsin mi?"
        subtitle={`${AUDIENCE_LABEL[audience]} · ${recipients} ${noun}. Gönderilen bildirim geri alınamaz.`}
        footer={
          <>
            <Button variant="ghost" disabled={sending} onClick={() => setConfirming(false)}>
              Vazgeç
            </Button>
            <Button loading={sending} onClick={send} icon={<Send className="h-4 w-4" />}>
              Gönder
            </Button>
          </>
        }
      >
        <Preview title={title} body={body} />
      </Modal>
    </div>
  );
}

function Preview({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex items-start gap-4 rounded-2xl border border-line bg-gold-500/[0.04] p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold-500/40 text-gold-400">
        <Megaphone className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-semibold text-white">{title.trim() || 'Bildirim başlığı'}</span>
        <span className="mt-0.5 block whitespace-pre-line break-words text-sm text-mist">{body.trim() || 'Mesajınız burada görünecek.'}</span>
        <span className="mt-1 block text-xs text-mist-3">şimdi</span>
      </span>
    </div>
  );
}
