import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Check, Clock, Hourglass, LogIn, Shuffle, Store, Tag, UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchBusinessDetail, fetchSettings, fetchSlots } from '@/lib/api';
import { fetchServicePrices, isPriceChanged } from '@/lib/pricing';
import { cartBlock, cartParam, cartTotals, CART_MAX, commonStaff, packageOffer, parseCart, priceOf } from '@/lib/cart';
import { useAsync } from '@/lib/useAsync';
import { friendlyError } from '@/lib/errors';
import { dateKey, depositFor, formatDate, formatDuration, formatTime, formatTRY, toKurus } from '@/lib/format';
import { fullAddress } from '@/lib/maps';
import { isDemoBusiness } from '@/lib/demo';
import { safeImageUrl } from '@/lib/safeUrl';
import { useT } from '@/i18n/I18nProvider';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { SlotPicker } from '@/components/SlotPicker';
import { PackageOfferBanner } from '@/components/PackageOffer';
import { PriceSummary } from '@/components/PriceSummary';
import { LegalTabLink } from '@/components/legal/LegalFooter';
import { Avatar } from '@/components/ui/Brand';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Field';
import { EmptyState, ErrorState, PageLoader, Spinner } from '@/components/ui/Feedback';
import type { PlatformSettings, ServicePrice, Slot } from '@/lib/types';
import { tx } from '@/i18n/locale';
import { customerStickyBar } from '@/components/layout/tabBar';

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
 * ?hizmet=<service>[,<service>…]&personel=<employee | farketmez>&saat=<slot ISO>&adim=<0..3>. Several
 * services are a cart: one appointment, one specialist, back to back. `hizmet` alone is the deep link
 * from the business page (opens the specialist step).
 */
const ANY_EMPLOYEE = 'farketmez';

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

  const hizmet = params.get('hizmet');
  const cartIds = useMemo(() => parseCart(hizmet), [hizmet]);
  const employeeParam = params.get('personel');
  const saat = params.get('saat');
  const adim = Number(params.get('adim'));
  const step = params.has('adim') && Number.isInteger(adim) && adim >= 0 && adim <= 3 ? adim : cartIds.length ? 1 : 0;
  const employeeId: string | null | undefined = employeeParam === ANY_EMPLOYEE ? null : employeeParam || undefined;

  const [slot, setSlot] = useState<Slot | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [slotGone, setSlotGone] = useState(false);
  /** Set when the server said the price changed while booking: the customer must confirm the new price. */
  const [priceChange, setPriceChange] = useState<{ before: number; after: number } | null>(null);
  /** Packages whose offer the customer closed on the service step. */
  const [dismissedOffers, setDismissedOffers] = useState<ReadonlySet<string>>(() => new Set());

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

  // The chosen services that are still offered, in the order they were chosen.
  const chosen = useMemo(() => (data ? cartIds.flatMap((id) => data.services.find((s) => s.id === id) ?? []) : []), [data, cartIds]);
  const chosenKey = chosen.map((s) => s.id).join(',');
  const chosenIds = useMemo(() => (chosenKey ? chosenKey.split(',') : []), [chosenKey]);
  // Specialists who offer every chosen service.
  const staff = useMemo(() => (data ? commonStaff(data.employees, chosenIds) : []), [data, chosenIds]);
  const employeeValid = employeeId === null || (employeeId !== undefined && staff.some((e) => e.id === employeeId));
  /** Several services that no single specialist offers together: the customer has to change the selection. */
  const noCommonStaff = chosen.length > 1 && !staff.length;

  // A preselected service that is no longer active is dropped from the selection: back to the service step. Same
  // for a specialist who no longer offers the services, and for a summary step without a time.
  const activeStep = !chosen.length || chosen.length !== cartIds.length || noCommonStaff ? 0 : step >= 2 && !employeeValid ? 1 : step >= 3 && !saat ? 2 : step;
  const saatTime = saat ? new Date(saat).getTime() : NaN;
  const slotMatches = !!slot && new Date(slot.slot_start).getTime() === saatTime;
  // Back from the sign-in page (or after a reload) on the summary step: the time in the URL must still be free.
  const restoring = activeStep === 3 && !!saat && !slotMatches;

  useEffect(() => {
    if (!restoring || !chosenKey || employeeId === undefined) return;
    let active = true;
    const gone = () => {
      setSlotGone(true);
      update({ saat: null, adim: '2' });
    };
    if (!Number.isFinite(saatTime)) {
      gone();
      return;
    }
    fetchSlots(chosenKey.split(','), employeeId, dateKey(new Date(saatTime)))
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
  }, [restoring, chosenKey, employeeId, saatTime, update, toast]);

  // Steps only change the query string, so ScrollToTop does not move the page: each new step opens at the top
  // instead of at the previous step's scroll position. Before paint, and not when the wizard first shows.
  const shownStep = data ? activeStep : null;
  const previousStep = useRef(shownStep);
  useLayoutEffect(() => {
    const before = previousStep.current;
    previousStep.current = shownStep;
    if (before !== null && shownStep !== null && before !== shownStep) window.scrollTo({ top: 0 });
  }, [shownStep]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState onRetry={reload} />;
  if (!data) return <EmptyState icon={<Store className="h-6 w-6" />} title={tx('İşletme bulunamadı', 'Business not found')} action={<Button onClick={() => navigate('/ara')}>{tx('Keşfet', 'Discover')}</Button>} />;

  const { business: b, services, employees, hours, settings, prices } = data;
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
  const totals = cartTotals(chosen, prices);
  const finalPrice = totals.final;
  // Same deposit rule as the server (create_appointment / create_cart_appointment), on the discounted total.
  const deposit = chosen.length ? depositFor(finalPrice, b.deposit_type, Number(b.deposit_value)) : 0;
  const cartLabel = tx(`${totals.count} hizmet · ${formatDuration(totals.duration)}`, `${totals.count} ${totals.count === 1 ? 'service' : 'services'} · ${formatDuration(totals.duration)}`);
  const testMode = settings.payment_mode === 'test';
  const sameDay = !!slot && dateKey(new Date(slot.slot_start)) === dateKey();
  // A cart runs for the total duration, so its time is shown as a range.
  const slotTime = !slot ? '' : chosen.length > 1 ? `${formatTime(slot.slot_start)} – ${formatTime(new Date(new Date(slot.slot_start).getTime() + totals.duration * 60000).toISOString())}` : formatTime(slot.slot_start);
  const returnTo = encodeURIComponent(location.pathname + location.search);

  const goBack = () => (activeStep === 0 ? navigate(`/i/${b.slug}`) : update({ adim: String(activeStep - 1) }));

  /** Service step: a new selection; the specialist and time are chosen again for it. */
  const setChosen = (next: string[]) => {
    setSlot(null);
    setSlotGone(false);
    setPriceChange(null);
    update({ hizmet: next.length ? cartParam(next) : null, personel: null, saat: null, adim: '0' });
  };
  /** Service step: puts the service in the cart, or takes it out again. */
  const toggleService = (id: string) => setChosen(chosenIds.includes(id) ? chosenIds.filter((x) => x !== id) : [...chosenIds, id]);
  // Only on the service step, where the cart is edited: a swap later would undo the chosen time.
  const offer = activeStep === 0 ? packageOffer(chosenIds, services, prices, employees, dismissedOffers) : null;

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
    if (!chosen.length || !slot || submitting) return;
    setSubmitting(true);
    const common = {
      p_employee: slot.slot_employee_id,
      p_starts_at: slot.slot_start,
      p_note: note.trim(),
      // The server refuses (and creates nothing) unless this is still the price: the customer then approves the new one.
      p_expected_total: finalPrice,
    };
    // One service is the call every app version knows; a cart is one appointment for all of its services.
    const { data: id, error: err } = chosen.length > 1
      ? await supabase.rpc('create_cart_appointment', { p_services: chosenIds, ...common })
      : await supabase.rpc('create_appointment', { p_service: chosen[0].id, ...common });
    if (err || !id) {
      if (isPriceChanged(err)) {
        const next = await refreshPrices();
        setSubmitting(false);
        setPriceChange({ before: finalPrice, after: cartTotals(chosen, next).final });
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
    list_price: totals.list,
    discount_amount: totals.discount,
    campaign_name: totals.campaignName,
    service_fee: 0,
  };

  return (
    <div className="mx-auto max-w-3xl">
      {/* A 44px tall touch target around the 20px line; the negative top margin and the smaller bottom one keep the layout. */}
      <button onClick={goBack} className="-mt-3 mb-3 flex items-center gap-2 py-3 text-sm text-mist transition hover:text-white">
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

      {(activeStep === 1 || activeStep === 2) && chosen.length > 1 && (
        <p data-cart-line className="mb-5 rounded-xl border border-line bg-coal px-4 py-3 text-sm text-white">
          {/* The dot stays with the names, so a wrapped meta line never starts with a stray "·". */}
          {chosen.map((s) => s.name).join(' + ')}<span className="whitespace-nowrap text-xs text-mist-2">{' ·'}</span> <span className="whitespace-nowrap text-xs text-mist-2">{cartLabel} · {formatTRY(finalPrice)}</span>
        </p>
      )}

      <div key={activeStep} className="animate-fade-up">
        {activeStep === 0 && (
          <>
            <p className="mb-4 text-sm text-mist-2">
              {tx('Bir veya birden fazla hizmet seçin. Seçtikleriniz tek randevuda, aynı uzmanda art arda yapılır.', 'Choose one or more services. They are done in one appointment, back to back, by the same specialist.')}
            </p>
            {noCommonStaff && (
              <p role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-warning-500/30 bg-warning-500/10 px-4 py-3 text-sm leading-relaxed text-warning-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {tx('Seçtiğiniz hizmetlerin hepsini yapan tek bir uzman yok. Bir hizmeti çıkarın ya da ayrı randevu alın.', 'No single specialist offers all the services you chose. Remove one, or book it separately.')}
              </p>
            )}
            <div className="space-y-2">
              {services.map((s) => {
                const active = chosenIds.includes(s.id);
                const block = active ? null : cartBlock(s.id, chosenIds, employees);
                const sp = priceOf(s, prices);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={active}
                    disabled={!!block}
                    onClick={() => toggleService(s.id)}
                    className={`flex w-full items-center gap-4 rounded-2xl border px-5 py-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${active ? 'border-gold-500/70 bg-gold-500/10' : 'border-line bg-coal hover:border-white/30'}`}
                  >
                    <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border transition-colors ${active ? 'border-primary bg-primary text-primary-fg' : 'border-line'}`}>
                      {active && <Check className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-white">{s.name}</p>
                      <p className="mt-1 flex items-center gap-1 text-xs text-mist-2"><Clock className="h-3 w-3" />{formatDuration(s.duration_minutes)}</p>
                      {sp.campaignName && (
                        <p className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-success-500/40 bg-success-500/10 px-2 py-0.5 text-[11px] text-success-300">
                          <Tag className="h-3 w-3 shrink-0" />{sp.campaignName}
                        </p>
                      )}
                      {block && (
                        <p className="mt-1.5 text-[11px] leading-snug text-mist-2">
                          {block === 'full'
                            ? tx(`Bir randevuda en fazla ${CART_MAX} hizmet seçebilirsiniz.`, `One booking can hold up to ${CART_MAX} services.`)
                            : tx('Seçtiğiniz hizmetlerle aynı uzmanda yapılamıyor; ayrı randevu alabilirsiniz.', 'No specialist offers this together with your selection; you can book it separately.')}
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
            <div data-booking-bar className={`sticky z-20 -mx-4 mt-6 border-t border-line bg-ink/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 md:pb-[calc(0.75rem+env(safe-area-inset-bottom))] ${customerStickyBar}`}>
              {offer && (
                <PackageOfferBanner
                  compact
                  offer={offer}
                  onAccept={() => setChosen(offer.nextIds)}
                  onDismiss={() => setDismissedOffers((d) => new Set(d).add(offer.pkg.id))}
                  className="mb-3"
                />
              )}
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0" aria-live="polite">
                  {chosen.length ? (
                    <>
                      <p className="truncate text-xs text-mist-2">{cartLabel}</p>
                      <p className="font-semibold text-white">{formatTRY(finalPrice)}</p>
                    </>
                  ) : (
                    <p className="text-sm text-mist-2">{tx('Devam etmek için hizmet seçin', 'Choose a service to continue')}</p>
                  )}
                </div>
                <Button size="lg" className="shrink-0 whitespace-nowrap" disabled={!chosen.length || noCommonStaff} onClick={() => update({ hizmet: cartParam(chosenIds), adim: '1' })}>{t.common.next}</Button>
              </div>
            </div>
          </>
        )}

        {activeStep === 1 && chosen.length > 0 && (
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

        {activeStep === 2 && chosen.length > 0 && employeeId !== undefined && (
          <>
            {slotGone && (
              <p role="alert" className="mb-5 flex items-start gap-2 rounded-xl border border-warning-500/30 bg-warning-500/10 px-4 py-3 text-sm leading-relaxed text-warning-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {tx('Seçtiğiniz saat artık müsait değil. Lütfen yeni bir saat seçin.', 'The time you chose is no longer available. Please choose another time.')}
              </p>
            )}
            <SlotPicker serviceId={chosenIds} employeeId={employeeId} hours={hours} days={settings.max_booking_days} value={slot} onChange={onSlotChange} />
            {/* Same bar as the service step: after a time is tapped, the next step is in view without hunting for it below the list. */}
            <div data-booking-bar className={`sticky z-20 -mx-4 mt-6 border-t border-line bg-ink/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 md:pb-[calc(0.75rem+env(safe-area-inset-bottom))] ${customerStickyBar}`}>
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0" aria-live="polite">
                  {slot ? (
                    <>
                      <p className="truncate text-xs text-mist-2">{formatDate(slot.slot_start, { day: 'numeric', month: 'long', weekday: 'long' })}</p>
                      <p className="font-semibold text-white">{slotTime}</p>
                    </>
                  ) : (
                    <p className="text-sm text-mist-2">{tx('Devam etmek için saat seçin', 'Choose a time to continue')}</p>
                  )}
                </div>
                <Button size="lg" className="shrink-0 whitespace-nowrap" disabled={!slot} onClick={() => update({ adim: '3' })}>{t.common.next}</Button>
              </div>
            </div>
          </>
        )}

        {activeStep === 3 && chosen.length > 0 && restoring && (
          <div className="flex flex-col items-center gap-3 py-16 text-sm text-mist">
            <Spinner />
            {tx('Seçtiğiniz saat kontrol ediliyor…', 'Checking the time you chose…')}
          </div>
        )}

        {activeStep === 3 && chosen.length > 0 && slot && !restoring && (
          <div className="space-y-5">
            <div className="card-gold divide-y divide-line">
              <SummaryRow label={tx('İşletme', 'Business')} value={b.name} sub={fullAddress(b)} />
              {chosen.length === 1 ? (
                <SummaryRow label={tx('Hizmet', 'Service')} value={chosen[0].name} sub={formatDuration(chosen[0].duration_minutes)} />
              ) : (
                <div className="flex items-start justify-between gap-4 px-5 py-4">
                  <span className="text-xs uppercase tracking-[0.18em] text-mist-2">{tx('Hizmetler', 'Services')}</span>
                  <span className="min-w-0 text-right">
                    {chosen.map((s) => (
                      <span key={s.id} className="block text-sm text-white">
                        {s.name}<span className="whitespace-nowrap text-xs text-mist-2">{' ·'}</span> <span className="whitespace-nowrap text-xs text-mist-2">{formatDuration(s.duration_minutes)} · {formatTRY(priceOf(s, prices).final)}</span>
                      </span>
                    ))}
                    <span className="mt-1 block text-xs text-mist-2">{tx(`Toplam süre ${formatDuration(totals.duration)}, aynı uzmanda art arda`, `${formatDuration(totals.duration)} in total, back to back with one specialist`)}</span>
                  </span>
                </div>
              )}
              <SummaryRow label={tx('Uzman', 'Specialist')} value={chosenEmployee?.full_name ?? tx('Atanacak', 'To be assigned')} sub={chosenEmployee?.title} />
              <SummaryRow label={tx('Tarih', 'Date')} value={formatDate(slot.slot_start, { day: 'numeric', month: 'long', weekday: 'long' })} sub={slotTime} />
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
                    <LegalTabLink slug="aydinlatma-metni" className="text-gold-400 underline-offset-2 hover:underline">{tx('Aydınlatma Metni', 'Privacy Notice')}</LegalTabLink>
                  </p>
                </div>
                <p className="flex items-start gap-2 text-xs text-mist-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-500" />
                  <span>
                    {tx(`Randevuya ${b.cancellation_hours} saat kalaya kadar ücretsiz iptal edebilir veya erteleyebilirsiniz.`, `You can cancel or reschedule free of charge up to ${b.cancellation_hours} hours before the appointment.`)}
                    {deposit > 0 && !testMode && tx(' Cayma süresi sona erdikten sonra, bu süreden geç yapılan iptallerde kapora iade edilmez.', ' Once the withdrawal period has ended, the deposit is not refunded for later cancellations.')}{' '}
                    <LegalTabLink slug="iptal-iade" className="text-gold-400 underline-offset-2 hover:underline">{tx('İptal ve İade Koşulları', 'Cancellation & Refund Policy')}</LegalTabLink>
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
