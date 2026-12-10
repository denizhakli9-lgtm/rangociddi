import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Check, Clock, Hourglass, LogIn, Shuffle, Store, Tag, UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchBusinessDetail, fetchSettings, fetchSlots } from '@/lib/api';
import { fetchServicePrices, isPriceChanged } from '@/lib/pricing';
import { useAsync } from '@/lib/useAsync';
import { friendlyError } from '@/lib/errors';
import { dateKey, depositFor, formatDate, formatDuration, formatTime, formatTRY, toKurus } from '@/lib/format';
import { fullAddress } from '@/lib/maps';
import { isDemoBusiness } from '@/lib/demo';
import { safeImageUrl } from '@/lib/safeUrl';
import { legalPath } from '@/lib/legal';
import { useT } from '@/i18n/I18nProvider';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { SlotPicker } from '@/components/SlotPicker';
import { PriceSummary } from '@/components/PriceSummary';
import { Avatar } from '@/components/ui/Brand';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Field';
import { EmptyState, ErrorState, PageLoader, Spinner } from '@/components/ui/Feedback';
import type { PlatformSettings, Service, ServicePrice, Slot } from '@/lib/types';
import { tx } from '@/i18n/locale';

const STEPS: [string, string][] = [['Hizmet', 'Service'], ['Uzman', 'Specialist'], ['Tarih & Saat', 'Date & time'], ['Özet', 'Summary']];

/** The settings the wizard needs; public_booking_settings returns exactly these (guests cannot read platform_settings). */
type BookingSettings = Pick<PlatformSettings, 'payment_mode' | 'payment_provider' | 'max_booking_days' | 'min_lead_minutes' | 'slot_interval_minutes' | 'pending_payment_minutes'>;

async function fetchBookingSettings(): Promise<BookingSettings> {
  const { data, error } = await supabase.rpc('public_booking_settings');
  if (!error && data && typeof data === 'object') return data as BookingSettings;
  // Older backend without the RPC: signed-in users can still read platform_settings.
  return fetchSettings();
}

/**
 * Wizard state lives in the URL so it survives a sign-in (the login page returns to `?sonra=`):
 * ?hizmet=<service>&personel=<employee | farketmez>&saat=<slot ISO>&adim=<0..3>. `hizmet` alone is the
 * old deep link from the business page (opens the specialist step).
 */
const ANY_EMPLOYEE = 'farketmez';

/** What the customer sees and approves for a service: the server's campaign price, or the list price if none. */
function priceOf(service: Service, prices: Map<string, ServicePrice>) {
  const p = prices.get(service.id);
  const list = p ? p.list_price : Number(service.price);
  const final = p ? p.final_price : Number(service.price);
  const discount = p ? p.discount_amount : 0;
  return { list, final, discount, campaignName: discount > 0 ? p?.campaign_name ?? null : null };
}

export default function BookingWizard() {
  const t = useT();
  const { slug = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { session, profile } = useAuth();
  const { data, loading, error, reload, setData } = useAsync(async () => {
    const [detail, settings] = await Promise.all([fetchBusinessDetail(slug), fetchBookingSettings()]);
    if (!detail) return null;
    const prices = await fetchServicePrices(detail.business.id);
    return { ...detail, settings, prices };
  }, [slug]);

  const serviceId = params.get('hizmet');
  const employeeParam = params.get('personel');
  const saat = params.get('saat');
  const adim = Number(params.get('adim'));
  const step = params.has('adim') && Number.isInteger(adim) && adim >= 0 && adim <= 3 ? adim : serviceId ? 1 : 0;
  const employeeId: string | null | undefined = employeeParam === ANY_EMPLOYEE ? null : employeeParam || undefined;

  const [slot, setSlot] = useState<Slot | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [slotGone, setSlotGone] = useState(false);
  /** Set when create_appointment said the price changed: the customer must confirm the new price. */
  const [priceChange, setPriceChange] = useState<{ before: number; after: number } | null>(null);

  /** Merges wizard state into the URL without adding history entries. */
  const update = useCallback(
    (changes: Record<string, string | null>) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value == null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      }, { replace: true });
    },
    [setParams],
  );

  const service = data?.services.find((s) => s.id === serviceId) ?? null;
  const staff = useMemo(
    () => (data && serviceId ? data.employees.filter((e) => e.employee_services?.some((es) => es.service_id === serviceId)) : []),
    [data, serviceId],
  );
  const employeeValid = employeeId === null || (employeeId !== undefined && staff.some((e) => e.id === employeeId));

  // A preselected service that is no longer active leaves service null: fall back to the service step; same for a
  // specialist who no longer offers it, and for a summary step without a time.
  const activeStep = !service ? 0 : step >= 2 && !employeeValid ? 1 : step >= 3 && !saat ? 2 : step;
  const saatTime = saat ? new Date(saat).getTime() : NaN;
  const slotMatches = !!slot && new Date(slot.slot_start).getTime() === saatTime;
  // Back from the sign-in page (or after a reload) on the summary step: the time in the URL must still be free.
  const restoring = activeStep === 3 && !!saat && !slotMatches;

  useEffect(() => {
    if (!restoring || !service || employeeId === undefined) return;
    let active = true;
    const gone = () => {
      setSlotGone(true);
      update({ saat: null, adim: '2' });
    };
    if (!Number.isFinite(saatTime)) {
      gone();
      return;
    }
    fetchSlots(service.id, employeeId, dateKey(new Date(saatTime)))
      .then((rows) => {
        if (!active) return;
        const match = rows.find((r) => new Date(r.slot_start).getTime() === saatTime && (employeeId === null || r.slot_employee_id === employeeId));
        if (match) setSlot(match);
        else gone();
      })
      .catch((err) => {
        if (!active) return;
        toast(friendlyError(err), 'error');
        gone();
      });
    return () => {
      active = false;
    };
  }, [restoring, service, employeeId, saatTime, update, toast]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState onRetry={reload} />;
  if (!data) return <EmptyState icon={<Store className="h-6 w-6" />} title={tx('İşletme bulunamadı', 'Business not found')} action={<Button onClick={() => navigate('/ara')}>{tx('Keşfet', 'Discover')}</Button>} />;

  const { business: b, services, hours, settings, prices } = data;
  if (isDemoBusiness(b)) {
    return (
      <EmptyState
        icon={<Store className="h-6 w-6" />}
        title={t.demo.notBookable}
        text={t.demo.explanation}
        action={<Button onClick={() => navigate(`/i/${b.slug}`, { replace: true })}>{tx('İşletme sayfasına dön', 'Back to the business page')}</Button>}
      />
    );
  }

  const guest = !session;
  const notCustomer = !!profile && profile.role !== 'customer';
  const chosenEmployee = staff.find((e) => e.id === (employeeId ?? slot?.slot_employee_id));
  const price = service ? priceOf(service, prices) : null;
  const finalPrice = price?.final ?? 0;
  // Same deposit rule as the server (create_appointment), on the discounted price.
  const deposit = service ? depositFor(finalPrice, b.deposit_type, Number(b.deposit_value)) : 0;
  const testMode = settings.payment_mode === 'test';
  const sameDay = !!slot && dateKey(new Date(slot.slot_start)) === dateKey();
  const returnTo = encodeURIComponent(location.pathname + location.search);

  const goBack = () => (activeStep === 0 ? navigate(`/i/${b.slug}`) : update({ adim: String(activeStep - 1) }));

  const onSlotChange = (s: Slot | null) => {
    setSlot(s);
    if (s) setSlotGone(false);
    if (s || params.has('saat')) update({ saat: s?.slot_start ?? null });
  };

  const refreshPrices = async (): Promise<Map<string, ServicePrice>> => {
    const next = await fetchServicePrices(b.id);
    setData((d) => (d ? { ...d, prices: next } : d));
    return next;
  };

  const submit = async () => {
    if (!service || !slot || submitting) return;
    setSubmitting(true);
    const { data: id, error: err } = await supabase.rpc('create_appointment', {
      p_service: service.id,
      p_employee: slot.slot_employee_id,
      p_starts_at: slot.slot_start,
      p_note: note.trim(),
      // The server refuses (and creates nothing) unless this is still the price: the customer then approves the new one.
      p_expected_total: finalPrice,
    });
    if (err || !id) {
      if (isPriceChanged(err)) {
        const next = await refreshPrices();
        setSubmitting(false);
        setPriceChange({ before: finalPrice, after: priceOf(service, next).final });
        toast(friendlyError(err), 'info');
        return;
      }
      setSubmitting(false);
      toast(friendlyError(err), 'error');
      if (err?.message?.includes('VEYRA_SLOT_TAKEN')) {
        setSlot(null);
        update({ saat: null, adim: '2' });
      }
      return;
    }
    setSubmitting(false);
    navigate(deposit > 0 ? `/odeme/${id}` : `/onay/${id}`, { replace: true });
  };

  // The selection in the shape of a booking, so the summary shows the same lines as the payment page.
  const preview = {
    total_price: finalPrice,
    deposit_amount: deposit,
    remaining_amount: (toKurus(finalPrice) - toKurus(deposit)) / 100,
    list_price: price?.list ?? finalPrice,
    discount_amount: price?.discount ?? 0,
    campaign_name: price?.campaignName ?? null,
    service_fee: 0,
  };

  return (
    <div className="mx-auto max-w-3xl">
      <button onClick={goBack} className="mb-6 flex items-center gap-2 text-sm text-mist transition hover:text-white">
        <ArrowLeft className="h-4 w-4" /> {activeStep === 0 ? b.name : t.common.back}
      </button>

      <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px] text-white">{tx('Randevu oluştur', 'Make a booking')}</h1>

      <ol className="mb-8 mt-6 grid grid-cols-4 gap-2">
        {STEPS.map(([trLabel, enLabel], i) => (
          <li key={trLabel}>
            <div className={`h-1 rounded-full transition-all duration-500 ${i <= activeStep ? 'bg-gold-500' : 'bg-line'}`} />
            <p className={`mt-2 hidden text-xs sm:block ${i === activeStep ? 'text-gold-400' : i < activeStep ? 'text-white' : 'text-mist-3'}`}>{tx(trLabel, enLabel)}</p>
          </li>
        ))}
      </ol>

      <div key={activeStep} className="animate-fade-up">
        {activeStep === 0 && (
          <div className="space-y-2">
            {services.map((s) => {
              const active = s.id === serviceId;
              const sp = priceOf(s, prices);
              return (
                <button
                  key={s.id}
                  onClick={() => {
                    setSlot(null);
                    setSlotGone(false);
                    setPriceChange(null);
                    update({ hizmet: s.id, personel: null, saat: null, adim: '1' });
                  }}
                  className={`flex w-full items-center gap-4 rounded-2xl border px-5 py-4 text-left transition ${active ? 'border-gold-500/70 bg-gold-500/10' : 'border-line bg-coal hover:border-white/30'}`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-white">{s.name}</p>
                    <p className="mt-1 flex items-center gap-1 text-xs text-mist-2"><Clock className="h-3 w-3" />{formatDuration(s.duration_minutes)}</p>
                    {sp.campaignName && (
                      <p className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-success-500/40 bg-success-500/10 px-2 py-0.5 text-[11px] text-success-300">
                        <Tag className="h-3 w-3 shrink-0" />{sp.campaignName}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    {sp.discount > 0 && <p className="text-xs text-mist-2 line-through">{formatTRY(sp.list)}</p>}
                    <p className="font-semibold text-white">{formatTRY(sp.final)}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {activeStep === 1 && service && (
          <div className="grid gap-3 sm:grid-cols-2">
            <StaffOption
              active={employeeId === null}
              onClick={() => { setSlot(null); update({ personel: ANY_EMPLOYEE, saat: null, adim: '2' }); }}
              avatar={<span className="flex h-12 w-12 items-center justify-center rounded-full border border-gold-500/40 bg-gold-500/10 text-gold-400"><Shuffle className="h-5 w-5" /></span>}
              title={tx('Fark etmez', 'No preference')}
              text={tx('En erken uygun uzman', 'First available specialist')}
            />
            {staff.map((e) => (
              <StaffOption
                key={e.id}
                active={employeeId === e.id}
                onClick={() => { setSlot(null); update({ personel: e.id, saat: null, adim: '2' }); }}
                avatar={<Avatar name={e.full_name} src={safeImageUrl(e.avatar_url)} size="h-12 w-12 text-sm" />}
                title={e.full_name}
                text={e.title}
              />
            ))}
          </div>
        )}

        {activeStep === 2 && service && employeeId !== undefined && (
          <>
            {slotGone && (
              <p role="alert" className="mb-5 flex items-start gap-2 rounded-xl border border-warning-500/30 bg-warning-500/10 px-4 py-3 text-sm leading-relaxed text-warning-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {tx('Seçtiğiniz saat artık müsait değil. Lütfen yeni bir saat seçin.', 'The time you chose is no longer available. Please choose another time.')}
              </p>
            )}
            <SlotPicker serviceId={service.id} employeeId={employeeId} hours={hours} days={settings.max_booking_days} value={slot} onChange={onSlotChange} />
            <div className="mt-8 flex justify-end">
              <Button size="lg" disabled={!slot} onClick={() => update({ adim: '3' })}>{t.common.next}</Button>
            </div>
          </>
        )}

        {activeStep === 3 && service && restoring && (
          <div className="flex flex-col items-center gap-3 py-16 text-sm text-mist">
            <Spinner />
            {tx('Seçtiğiniz saat kontrol ediliyor…', 'Checking the time you chose…')}
          </div>
        )}

        {activeStep === 3 && service && slot && !restoring && (
          <div className="space-y-5">
            <div className="card-gold divide-y divide-line">
              <SummaryRow label={tx('İşletme', 'Business')} value={b.name} sub={fullAddress(b)} />
              <SummaryRow label={tx('Hizmet', 'Service')} value={service.name} sub={formatDuration(service.duration_minutes)} />
              <SummaryRow label={tx('Uzman', 'Specialist')} value={chosenEmployee?.full_name ?? tx('Atanacak', 'To be assigned')} sub={chosenEmployee?.title} />
              <SummaryRow label={tx('Tarih', 'Date')} value={formatDate(slot.slot_start, { day: 'numeric', month: 'long', weekday: 'long' })} sub={formatTime(slot.slot_start)} />
            </div>
            {sameDay && (
              <p role="status" className="flex items-start gap-2 rounded-xl border border-warning-500/30 bg-warning-500/10 px-4 py-3 text-xs leading-relaxed text-warning-300">
                <Hourglass className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {tx('Aynı gün randevuları işletme onayına tabidir.', 'Same-day bookings need the business’s approval.')}
              </p>
            )}
            {priceChange && (
              <div role="alert" className="rounded-xl border border-warning-500/40 bg-warning-500/10 px-4 py-3 text-sm leading-relaxed text-warning-300">
                <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4 shrink-0" />{tx('Fiyat güncellendi', 'The price has changed')}</p>
                <p className="mt-1">
                  {tx('Kampanya değiştiği için hizmet bedeli', 'Because a campaign changed, the price went from')}{' '}
                  <span className="line-through">{formatTRY(priceChange.before)}</span>{' → '}
                  <span className="font-semibold text-white">{formatTRY(priceChange.after)}</span>
                  {tx(' oldu. Randevunuz henüz oluşturulmadı; yeni tutarı kontrol edip tekrar onaylayın.', '. Your booking has not been made yet; check the new amount and confirm again.')}
                </p>
              </div>
            )}
            <div className="card p-5">
              <PriceSummary
                appt={preview}
                testMode={testMode}
                depositLabel={testMode ? tx('Kapora (test modu, tahsil edilmez)', 'Deposit (test mode, not charged)') : undefined}
              />
            </div>

            {guest ? (
              <div className="card space-y-4 p-5 text-center">
                <div>
                  <p className="text-base font-semibold text-white">{tx('Devam etmek için giriş yapın', 'Sign in to continue')}</p>
                  <p className="mt-1 text-sm text-mist-2">{tx('Seçimleriniz saklanır; giriş yaptıktan sonra bu adıma geri dönersiniz.', 'Your choices are kept; you come back to this step after signing in.')}</p>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Link to={`/giris?sonra=${returnTo}`} className="flex-1">
                    <Button full size="lg" icon={<LogIn className="h-4 w-4" />}>{tx('Giriş yap', 'Sign in')}</Button>
                  </Link>
                  <Link to={`/kayit?sonra=${returnTo}`} className="flex-1">
                    <Button full size="lg" variant="outline" icon={<UserPlus className="h-4 w-4" />}>{tx('Üye ol', 'Sign up')}</Button>
                  </Link>
                </div>
              </div>
            ) : notCustomer ? (
              <p role="status" className="rounded-xl border border-info-500/30 bg-info-500/10 px-4 py-3 text-sm leading-relaxed text-info-300">
                {tx('Randevu almak için müşteri hesabı gereklidir. İşletme ve yönetici hesaplarıyla randevu oluşturulamaz; randevu almak için müşteri hesabınızla giriş yapın.', 'Booking needs a customer account. Business and admin accounts cannot make bookings; sign in with your customer account to book.')}
              </p>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Textarea id="booking-note" label={tx('İşletmeye not', 'Note to the business')} hint={`${note.length}/300 · ${t.common.optional}`} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx('Örn. saç uzunluğum omuz hizasında', 'E.g. my hair is shoulder length')} />
                  <p className="text-xs leading-relaxed text-mist-2">
                    {tx(`Ad soyad, telefon ve e-posta bilgileriniz ile notunuz, randevunun yürütülmesi için ${b.name} ile paylaşılır. Sağlık durumunuz gibi özel nitelikli bilgileri bu alana yazmayın.`, `Your name, phone, email and note are shared with ${b.name} to run the booking. Do not write sensitive information such as health details here.`)}{' '}
                    <Link to={legalPath('aydinlatma-metni')} className="text-gold-400 underline-offset-2 hover:underline">{tx('Aydınlatma Metni', 'Privacy Notice')}</Link>
                  </p>
                </div>
                <p className="flex items-start gap-2 text-xs text-mist-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-500" />
                  <span>
                    {tx(`Randevuya ${b.cancellation_hours} saat kalaya kadar ücretsiz iptal edebilir veya erteleyebilirsiniz.`, `You can cancel or reschedule free of charge up to ${b.cancellation_hours} hours before the appointment.`)}
                    {deposit > 0 && !testMode && tx(' Cayma süresi sona erdikten sonra, bu süreden geç yapılan iptallerde kapora iade edilmez.', ' Once the withdrawal period has ended, the deposit is not refunded for later cancellations.')}{' '}
                    <Link to={legalPath('iptal-iade')} className="text-gold-400 underline-offset-2 hover:underline">{tx('İptal ve İade Koşulları', 'Cancellation & Refund Policy')}</Link>
                  </span>
                </p>
                <Button full size="lg" loading={submitting} onClick={submit}>
                  {priceChange
                    ? tx(`Yeni fiyatı onayla · ${formatTRY(finalPrice)}`, `Confirm the new price · ${formatTRY(finalPrice)}`)
                    : deposit > 0
                      ? (testMode ? tx('Test ödemesine geç', 'Continue to test payment') : tx(`Kaporayı Öde · ${formatTRY(deposit)}`, `Pay deposit · ${formatTRY(deposit)}`))
                      : tx('Randevuyu onayla', 'Confirm booking')}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StaffOption({ active, onClick, avatar, title, text }: { active: boolean; onClick: () => void; avatar: ReactNode; title: string; text: string }) {
  return (
    <button onClick={onClick} className={`flex items-center gap-4 rounded-2xl border p-4 text-left transition ${active ? 'border-gold-500/70 bg-gold-500/10' : 'border-line bg-coal hover:border-white/30'}`}>
      {avatar}
      <div>
        <p className="font-medium text-white">{title}</p>
        <p className="text-xs text-mist-2">{text}</p>
      </div>
    </button>
  );
}

function SummaryRow({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 py-4">
      <span className="text-xs uppercase tracking-[0.18em] text-mist-2">{label}</span>
      <span className="text-right">
        <span className="block text-sm text-white">{value}</span>
        {sub && <span className="text-xs text-mist-2">{sub}</span>}
      </span>
    </div>
  );
}
