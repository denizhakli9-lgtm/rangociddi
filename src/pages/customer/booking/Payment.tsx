import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { AlertTriangle, ArrowUp, CalendarClock, CreditCard, Loader2, Lock, MapPin, Phone, Timer, User, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchSettings } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { friendlyError } from '@/lib/errors';
import { dateKey, formatDateTime, formatDuration, formatTRY, toKurus } from '@/lib/format';
import { isPriceChanged, preparePayment, priceBreakdown } from '@/lib/pricing';
import { formatTrPhone } from '@/lib/validation';
import { isTrMobile } from '@/lib/phoneLogin';
import { fullAddress } from '@/lib/maps';
import { businessCover } from '@/lib/placeholderImages';
import { PlaceholderTag } from '@/components/ui/PlaceholderTag';
import {
  COMPANY,
  LEGAL_VERSIONS,
  PAYMENT_PROVIDER,
  SALE_CONSENT_TEXT,
  SALE_CONSENT_TEXT_EN,
  SALE_CONSENT_TEXT_TEST,
  SALE_CONSENT_TEXT_TEST_EN,
} from '@/lib/legal';
import { useToast } from '@/contexts/ToastContext';
import { useAuth } from '@/contexts/AuthContext';
import { useT } from '@/i18n/I18nProvider';
import { Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { PriceSummary } from '@/components/PriceSummary';
import { LegalTabLink } from '@/components/legal/LegalFooter';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, PageLoader } from '@/components/ui/Feedback';
import type { Appointment, PaymentQuote } from '@/lib/types';
import { locale, tx } from '@/i18n/locale';
import { isIOS, isNative, newTabClick } from '@/lib/platform';
import { closeInAppBrowser } from '@/lib/native';
import { invokeEdge } from '@/lib/functions';

/**
 * Test card shown read-only in the platform's test mode (no payment institution involved). No real
 * card data is ever typed into this page: real payments happen only on PayTR's own page.
 */
const TEST_CARD = { name: 'TEST KULLANICI', number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123' };

/** How often the page re-checks the booking while the customer is on PayTR's payment page. */
const PAYMENT_POLL_MS = 3000;
/** Every this many polls the server also asks PayTR directly (paytr-status), in case PayTR's notification is late. */
const RECONCILE_EVERY = 7;
/** After the payment page closes, how long "checking your payment" is shown before the result is shown. */
const CHECK_WINDOW_MS = 30000;

/**
 * PayTR checkout on this page: `open` while PayTR's page is shown (iframe / in-app browser), `checking` for a
 * short while after it closes or PayTR sends the customer back, `unpaid` when no confirmation came.
 * The booking is followed (polled) in every state but `idle`, so a late confirmation still moves the page on.
 */
type CheckoutPhase = 'idle' | 'open' | 'checking' | 'unpaid';

/** Heights PayTR's own embed script gives its iframe for these step messages (3-D Secure, saved cards...). */
const PAYTR_FRAME_HEIGHTS: Record<string, number> = { shrink: 1000, fastpay: 1100, bex: 650, 'bex-cancel': 850, shrink_eft: 500 };

/**
 * Asks the paytr-token Edge Function for PayTR's hosted payment page. The deposit is confirmed only on the
 * server: by PayTR's notification (paytr-callback) or PayTR's status service (paytr-status), never by this
 * page or by PayTR's return URL.
 */
async function startPaytrCheckout(appointmentId: string, expectedKurus: number, expectedTotal: number): Promise<{ url: string; test: boolean }> {
  const data = await invokeEdge<{ url?: unknown; test?: unknown }>('paytr-token', {
    appointment: appointmentId,
    platform: isNative ? 'app' : 'web',
    lang: locale(),
    // The deposit the customer saw; the server refuses (409 VEYRA_INVALID_STATE_PRICE_CHANGED) if it moved.
    expected_kurus: expectedKurus,
    // The total it showed: a changed total with an unchanged deposit is refused the same way.
    expected_total: expectedTotal,
  });
  if (!data || typeof data.url !== 'string' || !data.url.startsWith('https://www.paytr.com/')) throw new Error('VEYRA_PAYMENT_PROVIDER');
  return { url: data.url, test: data.test === true };
}

/** Lets the server ask PayTR about this booking's unfinished payments; errors are ignored (polling continues). */
async function reconcilePaytr(appointmentId: string): Promise<void> {
  try {
    await invokeEdge('paytr-status', { appointment: appointmentId });
  } catch {
    /* PayTR's notification and the status polling still apply */
  }
}

/** Message of a thrown Error or of a Supabase error object (PostgrestError is not an Error instance). */
function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
}

const linkCls = 'text-gold-400 underline-offset-2 hover:underline';
/** Links inside running text are always underlined, so they can be told apart without hover (touch screens). */
const inlineLinkCls = 'text-gold-400 underline underline-offset-2 hover:text-gold-300';

/**
 * Satış onayı (PAYTR Çerçeve Ödeme Hizmeti Sözleşmesi md. 7.2): the customer confirms the purchase
 * before paying, and the confirmation is recorded server-side (record_sale_consent) with the terms
 * version, the language and the booking's amounts. Without that record the server starts no payment
 * (pay_deposit and PayTR orders refuse it). In the platform's test mode nothing is charged, so the
 * customer confirms the test wording instead of authorising a card charge.
 */
function SaleConsent({ checked, onChange, testMode, disabled = false, docsId = 'satis-onayi-belgeler' }: { checked: boolean; onChange: (v: boolean) => void; testMode: boolean; disabled?: boolean; docsId?: string }) {
  return (
    <div className="rounded-xl border border-line bg-coal px-4 py-3">
      <label className={`flex items-start gap-3 text-base leading-relaxed text-mist ${disabled ? 'cursor-default' : 'cursor-pointer'}`}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={`on-bilgilendirme ${docsId}`}
          className="mt-1 h-5 w-5 shrink-0 accent-[#D4AF37]"
        />
        <span>
          <span className="font-semibold text-white">{tx('Satış onayı: ', 'Purchase confirmation: ')}</span>
          {testMode ? tx(SALE_CONSENT_TEXT_TEST, SALE_CONSENT_TEXT_TEST_EN) : tx(SALE_CONSENT_TEXT, SALE_CONSENT_TEXT_EN)}
        </span>
      </label>
      <p id={docsId} className="mt-2 pl-8 text-sm text-mist-2">
        <LegalTabLink slug="satis-sozlesmesi" className={inlineLinkCls}>{tx('Mesafeli Hizmet Satış Sözleşmesi', 'Distance Service Sales Agreement')}</LegalTabLink> ·{' '}
        <LegalTabLink slug="iptal-iade" className={inlineLinkCls}>{tx('İptal ve İade Koşulları', 'Cancellation & Refund Policy')}</LegalTabLink> ·{' '}
        <LegalTabLink slug="aydinlatma-metni" className={inlineLinkCls}>{tx('KVKK Aydınlatma Metni', 'Privacy Notice')}</LegalTabLink>
      </p>
    </div>
  );
}

/** PAYTR sözleşmesi md. 10.3: the provider sentence (always the binding Turkish wording) and a link to its website. */
function ProviderNotice() {
  return (
    <p lang="tr" className="text-center text-xs leading-relaxed text-mist-2">
      {PAYMENT_PROVIDER.disclosure}{' '}
      <a href={PAYMENT_PROVIDER.website} target="_blank" rel="noopener noreferrer" onClick={newTabClick(PAYMENT_PROVIDER.website)} className={inlineLinkCls}>
        {PAYMENT_PROVIDER.website.replace('https://', '')}
      </a>
    </p>
  );
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-0.5 sm:grid-cols-[170px_minmax(0,1fr)] sm:gap-4">
      <dt className="text-sm text-mist-2">{label}</dt>
      <dd className="break-words text-white">{children}</dd>
    </div>
  );
}

/**
 * Pre-contract information (ön bilgilendirme, Mesafeli Sözleşmeler Yönetmeliği md. 5) shown before the
 * deposit step: who provides the service and who acts for it, what is booked, the price with taxes, the
 * deposit, approval, cancellation and withdrawal (cayma) rules, and where to send requests and complaints.
 * It is part of the sales agreement the customer confirms, so it is set at a readable size (16px).
 */
function PreContractInfo({ appt, address, testMode, policyHours, needsApproval }: { appt: Appointment; address: string; testMode: boolean; policyHours: number; needsApproval: boolean }) {
  const b = appt.businesses;
  const price = priceBreakdown(appt);
  return (
    <section aria-labelledby="on-bilgilendirme" className="mt-6 rounded-2xl border border-line bg-coal p-5 text-base">
      <h2 id="on-bilgilendirme" className="text-base font-semibold text-white">{tx('Ön bilgilendirme', 'Pre-contract information')}</h2>
      <p className="mt-1 text-sm leading-relaxed text-mist-2">{tx('Ödeme adımına geçmeden önce randevunuza ilişkin temel bilgileri inceleyin.', 'Review the key details of your booking before the payment step.')}</p>
      <dl className="mt-4 space-y-3">
        <InfoRow label={tx('Hizmet sağlayıcı', 'Service provider')}>
          {b?.name ?? '—'}
          {address && <span className="block text-sm text-mist">{address}</span>}
        </InfoRow>
        <InfoRow label={tx('Aracı hizmet sağlayıcı', 'Intermediary platform')}>
          {COMPANY.legalName}
          <span className="block text-sm text-mist">{COMPANY.address} · {COMPANY.email}</span>
          <span className="block text-sm"><LegalTabLink slug="kunye" className={linkCls}>{tx('İletişim bilgileri', 'Contact details')}</LegalTabLink></span>
        </InfoRow>
        <InfoRow label={tx('Ödeme kuruluşu', 'Payment institution')}>
          {testMode ? tx('Test modu: ödeme kuruluşuna işlem gönderilmez.', 'Test mode: nothing is sent to the payment institution.') : PAYMENT_PROVIDER.name}
        </InfoRow>
        <InfoRow label={tx('Hizmet', 'Service')}>{appt.service_name} · {formatDuration(appt.duration_minutes)} · {appt.employee_name}</InfoRow>
        <InfoRow label={tx('Tarih ve saat', 'Date and time')}>{formatDateTime(appt.starts_at)}</InfoRow>
        {price.discount > 0 && (
          <InfoRow label={tx('Kampanya indirimi', 'Campaign discount')}>
            {tx(`Hizmet bedeli ${formatTRY(price.listPrice)}, indirim −${formatTRY(price.discount)}`, `Service price ${formatTRY(price.listPrice)}, discount −${formatTRY(price.discount)}`)}
            {price.campaignName ? ` (${price.campaignName})` : ''}
          </InfoRow>
        )}
        <InfoRow label={tx('Rango hizmet bedeli', 'Rango service fee')}>{price.serviceFee > 0 ? formatTRY(price.serviceFee) : tx('Ücretsiz (0,00 ₺)', 'Free (₺0.00)')}</InfoRow>
        <InfoRow label={tx('Toplam hizmet bedeli (tüm vergiler dahil)', 'Total service price (all taxes included)')}>{formatTRY(appt.total_price)}</InfoRow>
        <InfoRow label={tx('Kapora', 'Deposit')}>{testMode ? `${formatTRY(appt.deposit_amount)} ${tx('(test modu, tahsil edilmez)', '(test mode, not charged)')}` : formatTRY(appt.deposit_amount)}</InfoRow>
        <InfoRow label={tx('İşletmede ödenecek', 'To pay at the business')}>{formatTRY(testMode ? appt.total_price : appt.remaining_amount)}</InfoRow>
        {needsApproval && (
          <InfoRow label={tx('İşletme onayı', 'Business approval')}>
            {tx('Bu randevu işletmenin onayıyla kesinleşir. İşletme talebi reddederse veya randevu saatine kadar onaylamazsa randevu iptal olur', 'This booking becomes final once the business approves it. If the business declines or does not approve it before the start time, the booking is cancelled')}
            {testMode ? '.' : tx(' ve kapora tamamen iade edilir.', ' and the deposit is refunded in full.')}
          </InfoRow>
        )}
        <InfoRow label={tx('Ücretsiz iptal', 'Free cancellation')}>
          {tx(`Randevudan ${policyHours} saat öncesine kadar ücretsiz iptal edebilirsiniz.`, `You can cancel free of charge up to ${policyHours} hours before the appointment.`)}
          {!testMode && tx(' Cayma süresi sona erdikten sonra, bu süreden geç yapılan iptallerde ve randevuya gelinmediğinde kapora iade edilmez.', ' Once the withdrawal period has ended, the deposit is not refunded for later cancellations or if you do not attend.')}
        </InfoRow>
        <InfoRow label={tx('Cayma hakkı', 'Right of withdrawal')}>
          {tx('Randevuyu aldığınız günden itibaren 14 gün içinde ve hizmete başlanmadan önce, gerekçe göstermeden ve cezai şart ödemeden cayabilirsiniz.', 'You can withdraw within 14 days of booking and before the service starts, without giving a reason and without a penalty.')}
          {!testMode && tx(' Ödediğiniz kapora, cayma bildiriminizin ulaştığı tarihten itibaren en geç 14 gün içinde kartınıza iade edilir.', ' The deposit you paid is refunded to your card within 14 days of receiving your notice.')}
          {tx(` Cayma bildirimini Randevularım sayfasındaki “İptal et” seçeneğiyle veya ${COMPANY.email} adresine e-posta göndererek yapabilirsiniz. Hizmete başlandığında cayma hakkı sona erer.`, ` You can give notice with “Cancel” on the My bookings page or by e-mail to ${COMPANY.email}. The right ends once the service has started.`)}
        </InfoRow>
        <InfoRow label={tx('Talep ve şikâyet', 'Requests and complaints')}>
          {tx(`Hizmet Sağlayıcı’ya veya ${COMPANY.brand} destek merkezine (Destek sayfası) ve ${COMPANY.email} adresine iletebilirsiniz.`, `Contact the service provider, or ${COMPANY.brand} through the Support page or at ${COMPANY.email}.`)}
        </InfoRow>
      </dl>
      <p className="mt-4 text-sm text-mist">
        {tx('Ayrıntılı bilgi:', 'Details:')} <LegalTabLink slug="satis-sozlesmesi" className={linkCls}>{tx('Mesafeli Hizmet Satış Sözleşmesi', 'Distance Service Sales Agreement')}</LegalTabLink> ·{' '}
        <LegalTabLink slug="iptal-iade" className={linkCls}>{tx('İptal ve İade Koşulları', 'Cancellation & Refund Policy')}</LegalTabLink> ·{' '}
        <LegalTabLink slug="kullanim-kosullari" className={linkCls}>{tx('Kullanım Koşulları', 'Terms of Use')}</LegalTabLink>
      </p>
    </section>
  );
}

export default function Payment() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const t = useT();
  const { profile, refreshProfile } = useAuth();
  const [saleAccepted, setSaleAccepted] = useState(false);
  /** The server repriced the booking (campaign started, ended or changed): show the notice; consent was dropped. */
  const [priceUpdated, setPriceUpdated] = useState(false);
  /** Approval dialog for new amounts, and which payment it continues. */
  const [approval, setApproval] = useState<'test' | 'paytr' | null>(null);
  /** The sale consent inside the approval dialog, for the footer hint that leads to it. */
  const approvalConsentRef = useRef<HTMLDivElement>(null);
  const { data, loading, error, reload } = useAsync(async () => {
    // Re-checks the campaign first, so the summary shows the amounts the server will charge. An error here is
    // not fatal: paying re-validates on the server anyway.
    let quote: PaymentQuote | null = null;
    try {
      quote = await preparePayment(id);
    } catch (prepareErr) {
      console.error(prepareErr);
    }
    if (quote?.changed) {
      // The server dropped the sale consent: the customer has to confirm the new amounts again.
      setSaleAccepted(false);
      setPriceUpdated(true);
    }
    // gallery: the summary card's cover follows the card rule (own cover, then the first gallery photo).
    const [{ data: appt, error: err }, settings] = await Promise.all([
      supabase.from('appointments').select('*, businesses(id, name, slug, cover_url, gallery, address, district, city, latitude, longitude, cancellation_hours, auto_confirm, categories(name, slug, sector))').eq('id', id).maybeSingle(),
      fetchSettings(),
    ]);
    if (err) throw err;
    return { appt: appt as Appointment | null, settings };
  }, [id]);

  const [paying, setPaying] = useState(false);
  const [releasing, setReleasing] = useState(false);
  /** OAuth accounts may lack a name or phone, which PayTR needs: filled in inline on this page. */
  const [contactNeeded, setContactNeeded] = useState(false);
  const [contact, setContact] = useState(() => ({ full_name: profile?.full_name ?? '', phone: profile?.phone ? formatTrPhone(profile.phone) : '' }));
  const [contactErrors, setContactErrors] = useState<{ full_name?: string; phone?: string }>({});
  const [savingContact, setSavingContact] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const paytrReturn = searchParams.get('paytr');
  const [startingCheckout, setStartingCheckout] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [phase, setPhase] = useState<CheckoutPhase>('idle');
  const [checkingSince, setCheckingSince] = useState(0);
  const [unpaidReason, setUnpaidReason] = useState<string | null>(null);
  const failureShown = useRef(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [frameHeight, setFrameHeight] = useState<number | null>(null);
  const tracking = phase !== 'idle';

  const startChecking = useCallback(() => {
    setCheckoutUrl(null);
    setCheckingSince(Date.now());
    setPhase('checking');
  }, []);

  // While a PayTR attempt is under way, follow the booking: PayTR's notification moves it out of pending_payment.
  const checkPaid = useCallback(async (): Promise<boolean> => {
    const { data: row } = await supabase.from('appointments').select('status').eq('id', id).maybeSingle();
    if (row && row.status !== 'pending_payment') {
      if (isNative) void closeInAppBrowser();
      navigate(`/onay/${id}`, { replace: true });
      return true;
    }
    return false;
  }, [id, navigate]);

  // Coming back from PayTR: "ok" checks for the confirmation; "hata" tells the customer and lets them retry.
  useEffect(() => {
    if (paytrReturn === 'ok') {
      startChecking();
      void reconcilePaytr(id).then(checkPaid);
    }
    if (paytrReturn === 'hata' && !failureShown.current) {
      failureShown.current = true;
      setCheckoutUrl(null);
      setUnpaidReason(null);
      setPhase('unpaid');
      // PayTR's fail return is not a final result (only its notification is): neutral wording, keep following the booking.
      toast(tx('Ödeme tamamlanamamış görünüyor. Kesin sonuç birkaç dakika içinde burada görünür; kartınızdan çekim yapıldıysa tekrar ödemeyin.', 'The payment seems not to have completed. The final result appears here within a few minutes; if your card was charged, do not pay again.'), 'error');
      setSearchParams({}, { replace: true });
    }
  }, [paytrReturn, setSearchParams, toast, id, startChecking, checkPaid]);

  useEffect(() => {
    if (!tracking) return;
    let ticks = 0;
    void checkPaid();
    const timer = setInterval(() => {
      ticks += 1;
      if (ticks % RECONCILE_EVERY === 0) void reconcilePaytr(id).then(checkPaid);
      else void checkPaid();
    }, PAYMENT_POLL_MS);
    return () => clearInterval(timer);
  }, [tracking, checkPaid, id]);

  // "Checking" is shown for a bounded time; then the latest attempt's result (failed / not finished) is shown.
  useEffect(() => {
    if (phase !== 'checking') return;
    const timer = setTimeout(async () => {
      await reconcilePaytr(id);
      if (await checkPaid()) return;
      const { data: attempt } = await supabase.rpc('paytr_attempt_status', { p_appointment: id });
      const last = attempt as { status?: string; reason?: string | null } | null;
      setUnpaidReason(last?.status === 'failed' && last.reason ? last.reason.replace(/^\d+\s*-\s*/, '') : null);
      setPhase('unpaid');
    }, Math.max(0, checkingSince + CHECK_WINDOW_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [phase, checkingSince, checkPaid, id]);

  // In the app PayTR opens in an in-app browser sheet; check right away when the customer closes it.
  useEffect(() => {
    if (!isNative || phase !== 'open') return;
    const listener = Browser.addListener('browserFinished', () => {
      startChecking();
      void reconcilePaytr(id).then(checkPaid);
    });
    return () => void listener.then((l) => l.remove());
  }, [phase, startChecking, checkPaid, id]);

  // Back in the app after a while away (bank app for 3-D Secure, home screen): the page's timers may have
  // been paused meanwhile, so ask PayTR right away instead of waiting for the next poll.
  useEffect(() => {
    if (!isNative || !tracking) return;
    const listener = CapacitorApp.addListener('resume', () => void reconcilePaytr(id).then(checkPaid));
    return () => void listener.then((l) => l.remove());
  }, [tracking, checkPaid, id]);

  // PayTR's page talks to its host page: it expired, or a step needs another height. Only PayTR's origin counts.
  useEffect(() => {
    if (!checkoutUrl) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== 'https://www.paytr.com' || typeof event.data !== 'string') return;
      if (event.data === 'expired') {
        setCheckoutUrl(null);
        setUnpaidReason(tx('Ödeme sayfasının süresi doldu.', 'The payment page expired.'));
        setPhase('unpaid');
        return;
      }
      const height = PAYTR_FRAME_HEIGHTS[event.data];
      if (height) setFrameHeight(height);
      if (height || event.data === 'focus_popup') frameRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [checkoutUrl]);

  useEffect(() => {
    if (!data?.appt) return;
    const deadline = new Date(data.appt.created_at).getTime() + data.settings.pending_payment_minutes * 60000;
    const tick = () => setRemaining(Math.max(0, Math.floor((deadline - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [data]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState onRetry={reload} />;
  if (!data?.appt) return <EmptyState icon={<CalendarClock className="h-6 w-6" />} title={tx('Randevu bulunamadı', 'Booking not found')} />;
  const { appt, settings } = data;
  if (appt.status !== 'pending_payment') return <Navigate to={`/onay/${appt.id}`} replace />;

  const testMode = settings.payment_mode === 'test';
  const paytrReady = settings.payment_provider === 'paytr';
  const paytrTest = paytrReady && settings.paytr_test_mode !== false;
  const showContact = !testMode && paytrReady && (contactNeeded || !profile?.full_name?.trim() || !profile?.phone?.trim());
  const expired = remaining === 0;
  const b = appt.businesses;
  const cover = b ? businessCover(b) : null;
  const address = b ? fullAddress(b) : '';
  // The window snapshotted on the booking (after the hardening migration) is what the server applies.
  const policyHours = appt.cancellation_hours ?? b?.cancellation_hours ?? 24;
  // Same rule as the server: only next-day-or-later bookings at auto-confirm businesses skip the approval step.
  const needsApproval = b?.auto_confirm !== true || dateKey(new Date(appt.starts_at)) <= dateKey();
  const consentMissing = () =>
    toast(tx('Ödemeye geçmeden önce satış onayını işaretleyin.', 'Please tick the purchase confirmation before paying.'), 'error');

  /** Records the satış onayı on the server (PayTR md. 7.2). Throws the server error so callers show it. */
  const recordSaleConsent = async () => {
    const { error: consentErr } = await supabase.rpc('record_sale_consent', {
      p_appointment: appt.id,
      p_version: LEGAL_VERSIONS.sale,
      // Language of the confirmation sentence shown (tx() follows locale()).
      p_locale: locale(),
    });
    if (consentErr) throw consentErr;
  };

  /** New amounts after a campaign change: reload the booking and ask the customer to approve them. */
  const askApproval = async (kind: 'test' | 'paytr') => {
    setSaleAccepted(false);
    setPriceUpdated(true);
    await reload();
    setApproval(kind);
  };

  const runTestPayment = async () => {
    setPaying(true);
    try {
      await recordSaleConsent();
    } catch (consentErr) {
      setPaying(false);
      toast(friendlyError(consentErr), 'error');
      if (/VEYRA_(INVALID_STATE|NOT_FOUND)/.test(errorMessage(consentErr))) reload();
      return;
    }
    const { data: result, error: err } = await supabase.rpc('pay_deposit', {
      p_appointment: appt.id,
      p_card_last4: TEST_CARD.number.replace(/\D/g, '').slice(-4),
      p_card_brand: 'Test',
      // The deposit shown; the server answers 'price_changed' (and records nothing) if it moved.
      p_expected_deposit: Number(appt.deposit_amount),
      p_expected_total: Number(appt.total_price),
    });
    setPaying(false);
    if (err) {
      toast(friendlyError(err), 'error');
      if (/VEYRA_(PAYMENT_EXPIRED|INVALID_STATE|PROVIDER_REQUIRED)/.test(err.message ?? '')) reload();
      return;
    }
    if (result === 'price_changed') {
      await askApproval('test');
      return;
    }
    navigate(`/onay/${appt.id}`, { replace: true });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!testMode || paying) return;
    if (!saleAccepted) {
      consentMissing();
      return;
    }
    await runTestPayment();
  };

  // Releases an unpaid hold only; if PayTR confirmed it meanwhile, the confirmation page is shown instead.
  const releaseUnpaidHold = async (): Promise<boolean> => {
    const { error: err } = await supabase.rpc('release_pending_hold', { p_appointment: appt.id });
    if (!err) return true;
    if (/VEYRA_ALREADY_PAID/.test(err.message ?? '')) {
      toast(tx('Ödemeniz alınmış, randevunuz kesinleşti.', 'Your payment went through and your booking is confirmed.'), 'success');
      void checkPaid();
    } else {
      toast(friendlyError(err), 'error');
    }
    return false;
  };

  const runPaytr = async () => {
    if (startingCheckout) return;
    failureShown.current = false;
    setStartingCheckout(true);
    try {
      // The satış onayı is recorded first; the server refuses to start a PayTR order without it.
      await recordSaleConsent();
      const { url } = await startPaytrCheckout(appt.id, toKurus(appt.deposit_amount), Number(appt.total_price));
      setUnpaidReason(null);
      setFrameHeight(null);
      if (isNative) {
        await Browser.open({ url, presentationStyle: 'fullscreen' });
      } else {
        setCheckoutUrl(url);
      }
      setPhase('open');
    } catch (err) {
      const code = errorMessage(err);
      if (isPriceChanged(err)) {
        // The booking was repriced on the server and its consent dropped: show the new amounts for approval.
        await askApproval('paytr');
      } else if (/VEYRA_PROFILE_INCOMPLETE/.test(code)) {
        setContactNeeded(true);
        toast(tx('Ödeme için ad soyad ve cep telefonu bilgileriniz gerekli. Lütfen aşağıdan ekleyin.', 'Your full name and mobile number are needed for the payment. Please add them below.'), 'info');
      } else if (/VEYRA_ALREADY_PAID/.test(code)) {
        void checkPaid();
      } else if (/VEYRA_PAYMENT_TOO_LATE/.test(code)) {
        // Too little time left to pay: free the slot right away and let the customer pick a time again.
        if (await releaseUnpaidHold()) {
          toast(tx('Ödeme için ayrılan süre bitmek üzereydi; saat serbest bırakıldı. Lütfen yeniden saat seçin.', 'The time held for payment was almost up, so it was released. Please choose a time again.'), 'info');
          navigate(`/i/${b?.slug ?? ''}/randevu`, { replace: true });
        }
      } else {
        toast(friendlyError(err), 'error');
        if (/VEYRA_(PAYMENT_EXPIRED|INVALID_STATE|NOT_FOUND)/.test(code)) reload();
      }
    } finally {
      setStartingCheckout(false);
    }
  };

  const payWithPaytr = () => {
    if (!saleAccepted) {
      consentMissing();
      return;
    }
    if (showContact) {
      toast(tx('Önce ad soyad ve cep telefonu bilgilerinizi kaydedin.', 'Please save your full name and mobile number first.'), 'error');
      return;
    }
    void runPaytr();
  };

  const approveNewPrice = () => {
    if (!saleAccepted) {
      consentMissing();
      return;
    }
    const kind = approval;
    setApproval(null);
    if (kind === 'test') void runTestPayment();
    else if (kind === 'paytr') void runPaytr();
  };

  const cancelApproval = () => setApproval(null);

  /** Footer hint in the approval dialog: scrolls the consent into view and puts the focus on its box. */
  const showApprovalConsent = () => {
    const box = approvalConsentRef.current;
    if (!box) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    box.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
    box.querySelector('input')?.focus({ preventScroll: true });
  };

  /** Saves the name and phone PayTR needs (own profile row), then continues to the payment if it was confirmed. */
  const saveContact = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || savingContact) return;
    const next: typeof contactErrors = {};
    if (contact.full_name.trim().length < 3) next.full_name = t.validation.name;
    if (!isTrMobile(contact.phone)) next.phone = t.validation.mobile;
    setContactErrors(next);
    if (Object.keys(next).length) return;
    setSavingContact(true);
    const { error: err } = await supabase
      .from('profiles')
      .update({ full_name: contact.full_name.trim(), phone: formatTrPhone(contact.phone) })
      .eq('id', profile.id);
    if (err) {
      setSavingContact(false);
      toast(friendlyError(err), 'error');
      return;
    }
    await refreshProfile();
    setSavingContact(false);
    setContactNeeded(false);
    toast(tx('Bilgileriniz kaydedildi.', 'Your details have been saved.'), 'success');
    // The held time is untouched; continue straight to PayTR when the purchase was already confirmed.
    if (saleAccepted) void runPaytr();
  };

  const contactForm = showContact && (
    <form onSubmit={saveContact} className="space-y-4 rounded-2xl border border-info-500/30 bg-info-500/5 p-5" noValidate>
      <div>
        <p className="font-semibold text-white">{tx('Ödeme için iletişim bilgileriniz', 'Your contact details for the payment')}</p>
        <p className="mt-1 text-sm leading-relaxed text-mist-2">{tx('Ödeme kuruluşu kart sahibinin ad soyad ve cep telefonu bilgisini ister. Bilgileriniz profilinize kaydedilir; ayrılan saatiniz korunur.', 'The payment institution needs the payer’s full name and mobile number. They are saved to your profile; your held time is kept.')}</p>
      </div>
      <Input label={tx('Ad Soyad', 'Full name')} name="full_name" autoComplete="name" value={contact.full_name} onChange={(e) => setContact({ ...contact, full_name: e.target.value })} error={contactErrors.full_name} icon={<User className="h-4 w-4" />} />
      <Input label={tx('Cep telefonu', 'Mobile phone')} name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="05XX XXX XX XX" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: formatTrPhone(e.target.value) })} error={contactErrors.phone} icon={<Phone className="h-4 w-4" />} />
      <Button type="submit" full loading={savingContact}>
        {saleAccepted ? tx('Kaydet ve ödemeye geç', 'Save and continue to payment') : tx('Kaydet', 'Save')}
      </Button>
    </form>
  );

  const closeCheckout = () => {
    startChecking();
    void reconcilePaytr(appt.id).then(checkPaid);
  };

  // Lets the customer release the held slot instead of dead-ending (never cancels a booking paid meanwhile).
  const releaseHold = async () => {
    setReleasing(true);
    const released = await releaseUnpaidHold();
    setReleasing(false);
    if (!released) return;
    toast(tx('Ayrılan saat serbest bırakıldı.', 'The held time has been released.'), 'success');
    navigate('/randevularim', { replace: true });
  };

  const mm = remaining != null ? String(Math.floor(remaining / 60)).padStart(2, '0') : '--';
  const ss = remaining != null ? String(remaining % 60).padStart(2, '0') : '--';

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="animate-fade-up">
        {testMode && <p className="eyebrow mb-2">{tx('Test ödemesi', 'Test payment')}</p>}
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px] text-white">{tx('Kapora ödemesi', 'Deposit payment')}</h1>
        <p className="mt-2 text-sm text-mist">
          {testMode
            ? tx('Randevunuzu kesinleştirmek için test ödemesini tamamlayın. Hizmet bedelinin tamamını işletmede ödersiniz.', 'Complete the test payment to confirm your booking. You pay the full price at the business.')
            : tx('Randevunuzu kesinleştirmek için kaporayı ödeyin. Kalan tutarı işletmede ödersiniz.', 'Pay the deposit to confirm your booking. You pay the rest at the business.')}
        </p>

        {testMode && (
          <div role="alert" className="mt-6 rounded-2xl border-2 border-warning-500/70 bg-warning-500/10 p-5 text-warning-300">
            <p className="flex items-center gap-2 text-xl font-bold uppercase tracking-[0.18em]">
              <AlertTriangle className="h-6 w-6 shrink-0" /> {tx('TEST MODU', 'TEST MODE')}
            </p>
            <p className="mt-3 text-sm font-semibold leading-relaxed">
              {tx('Bu bir test ödemesidir. Kartınızdan hiçbir tutar çekilmez. Gerçek kart bilgilerinizi girmeyin.', 'This is a test payment. Nothing is charged to your card. Do not enter real card details.')}
            </p>
            <p className="mt-2 text-sm leading-relaxed">
              {tx('Test modunda kapora tahsil edilmediği için hizmet bedelinin tamamı işletmede ödenir.', 'No deposit is collected in test mode, so the full price is paid at the business.')}
            </p>
          </div>
        )}

        <div className={`mt-6 flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm ${expired ? 'border-error-500/40 bg-error-500/10 text-error-300' : 'border-line bg-coal-2 text-white'}`}>
          <Timer className="h-4 w-4 shrink-0" />
          {expired ? tx('Ödeme süresi doldu. Saat başka müşterilere açıldı.', 'The payment time ran out. The slot is open to other customers again.') : <>{tx('Saatiniz ', 'Your time is held for you for ')}<span className="font-semibold">{mm}:{ss}</span>{tx(' boyunca sizin için ayrıldı.', '.')}</>}
        </div>

        {priceUpdated && !expired && (
          <div role="alert" className="mt-6 rounded-2xl border border-warning-500/40 bg-warning-500/10 px-4 py-3 text-sm leading-relaxed text-warning-300">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {tx('Kampanya değiştiği için tutar güncellendi', 'The amount was updated because a campaign changed')}
            </p>
            <p className="mt-1">
              {tx('Yeni toplam: ', 'New total: ')}<span className="font-semibold text-white">{formatTRY(appt.total_price)}</span>
              {Number(appt.deposit_amount) > 0 && <>{' · '}{testMode ? tx('Kapora (test, tahsil edilmez): ', 'Deposit (test, not charged): ') : tx('Şimdi ödenecek kapora: ', 'Deposit to pay now: ')}<span className="font-semibold text-white">{formatTRY(appt.deposit_amount)}</span></>}
              {'. '}{tx('Devam etmek için satış onayını yeniden işaretleyin.', 'Tick the purchase confirmation again to continue.')}
            </p>
          </div>
        )}

        {!expired && <PreContractInfo appt={appt} address={address} testMode={testMode} policyHours={policyHours} needsApproval={needsApproval} />}

        {expired ? (
          <Button full size="lg" variant="outline" className="mt-8" onClick={() => navigate(`/i/${b?.slug ?? ''}/randevu`)}>{tx('Yeni saat seç', 'Choose a new time')}</Button>
        ) : testMode ? (
          <form onSubmit={submit} className="mt-8 space-y-4" noValidate autoComplete="off">
            <p className="text-xs text-mist-2">{tx('Test kartı bilgileri otomatik olarak doldurulmuştur ve değiştirilemez.', 'The test card details are filled in automatically and cannot be changed.')}</p>
            <Input label={tx('Kart üzerindeki isim (test)', 'Name on card (test)')} id="test-odeme-isim" autoComplete="off" readOnly value={TEST_CARD.name} />
            <Input label={tx('Kart numarası (test)', 'Card number (test)')} id="test-odeme-kart" autoComplete="off" inputMode="numeric" readOnly value={TEST_CARD.number} icon={<CreditCard className="h-4 w-4" />} />
            <div className="grid grid-cols-2 gap-4">
              <Input label={tx('Son kullanma (test)', 'Expiry (test)')} id="test-odeme-tarih" autoComplete="off" readOnly value={TEST_CARD.expiry} />
              <Input label="CVC (test)" id="test-odeme-kod" autoComplete="off" readOnly value={TEST_CARD.cvc} />
            </div>
            <SaleConsent checked={saleAccepted} onChange={setSaleAccepted} testMode disabled={paying} />
            <Button type="submit" full size="lg" loading={paying} disabled={!saleAccepted} icon={<Lock className="h-4 w-4" />}>
              {tx('Test ödemesini tamamla', 'Complete test payment')}
            </Button>
            <p className="text-center text-xs text-mist-2">{tx('Kartınızdan ücret çekilmez ve hiçbir ödeme kuruluşuna kart bilgisi gönderilmez.', 'Nothing is charged and no card details are sent to any payment provider.')}</p>
            <Button type="button" full size="lg" variant="outline" loading={releasing} disabled={paying} onClick={releaseHold}>{tx('Ayrılan saati serbest bırak', 'Release the held time')}</Button>
          </form>
        ) : checkoutUrl ? (
          <div className="mt-8 space-y-3">
            <p className="flex items-center gap-2 text-xs text-mist-2">
              <Lock className="h-3.5 w-3.5 shrink-0 text-gold-500" />
              {tx('Kart bilgileriniz PayTR güvenli ödeme sayfasında işlenir, Rango kart bilgilerinizi görmez ve saklamaz.', 'Your card is processed on PayTR’s secure page; Rango never sees or stores your card details.')}
            </p>
            <div className="overflow-hidden rounded-2xl border border-line bg-[#fff]">
              <iframe
                ref={frameRef}
                src={checkoutUrl}
                title={tx('PayTR güvenli ödeme', 'PayTR secure payment')}
                className="block h-[max(560px,80vh)] w-full sm:h-[680px]"
                style={frameHeight ? { height: frameHeight } : undefined}
              />
            </div>
            <p className="flex items-center gap-2 text-xs text-mist">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              {tx('Ödeme onaylandığında otomatik olarak onay sayfasına geçeceksiniz.', 'Once the payment is confirmed you will be taken to the confirmation page automatically.')}
            </p>
            <Button full variant="outline" icon={<X className="h-4 w-4" />} onClick={closeCheckout}>{tx('Ödeme sayfasını kapat', 'Close the payment page')}</Button>
          </div>
        ) : phase === 'open' || phase === 'checking' ? (
          <div className="mt-8 space-y-4">
            <p className="flex items-center gap-3 rounded-xl border border-line bg-coal-2 px-4 py-3 text-sm text-white">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              {phase === 'open'
                ? isIOS
                  ? tx('PayTR ödeme sayfası açık. Ödemeyi tamamlayınca sol üstteki “Bitti”ye dokunun; onay otomatik gelir.', 'The PayTR payment page is open. When you have paid, tap “Done” at the top left; the confirmation appears automatically.')
                  : tx('PayTR ödeme sayfası açık. Ödemeyi tamamlayınca bu ekrana dönün; onay otomatik gelir.', 'The PayTR payment page is open. Come back here when you have paid; the confirmation appears automatically.')
                : tx('Ödemeniz kontrol ediliyor. Bu birkaç saniye sürebilir, lütfen sayfayı kapatmayın.', 'Checking your payment. This can take a few seconds, please keep this page open.')}
            </p>
            {phase === 'open' && isNative && (
              <Button full variant="ghost" onClick={startChecking}>{tx('Ödeme sayfasını kapattım', 'I have closed the payment page')}</Button>
            )}
          </div>
        ) : phase === 'unpaid' ? (
          <div className="mt-8 space-y-4">
            <div role="status" className="rounded-xl border border-warning-500/40 bg-warning-500/10 px-4 py-3 text-sm leading-relaxed text-warning-300">
              <p className="font-semibold">{tx('Ödeme tamamlanmadı', 'The payment was not completed')}</p>
              <p className="mt-1">{unpaidReason ?? tx('Ödeme onayı gelmedi. Kartınızdan çekim yapıldıysa randevunuz birkaç dakika içinde otomatik olarak onaylanır; bu sayfayı açık tutabilirsiniz.', 'No confirmation arrived. If your card was charged, the booking is confirmed automatically within a few minutes; you can keep this page open.')}</p>
            </div>
            {contactForm}
            {!saleAccepted && <SaleConsent checked={saleAccepted} onChange={setSaleAccepted} testMode={false} disabled={startingCheckout} />}
            <Button type="button" full size="lg" disabled={!saleAccepted || showContact} loading={startingCheckout} icon={<Lock className="h-4 w-4" />} onClick={payWithPaytr}>
              {tx('Tekrar dene', 'Try again')}
            </Button>
            <Button full size="lg" variant="outline" loading={releasing} onClick={releaseHold}>{tx('Ayrılan saati serbest bırak', 'Release the held time')}</Button>
          </div>
        ) : (
          <div className="mt-8 space-y-4">
            {!paytrReady ? (
              <p className="rounded-xl border border-info-500/30 bg-info-500/10 px-4 py-3 text-sm leading-relaxed text-info-300">
                {tx('Online kapora ödemesi henüz aktif değil. Ödeme altyapısı devreye alındığında bu adımda lisanslı ödeme kuruluşunun güvenli ödeme sayfasına yönlendirileceksiniz. Şimdilik ayrılan saati serbest bırakıp daha sonra yeniden randevu oluşturabilirsiniz.', 'Online deposit payment is not active yet. Once it is, this step will take you to the secure page of a licensed payment provider. For now you can release the held time and book again later.')}
              </p>
            ) : paytrTest ? (
              <p className="rounded-xl border border-warning-500/40 bg-warning-500/10 px-4 py-3 text-sm leading-relaxed text-warning-300">
                {tx('PayTR test modu: test kartı PayTR ödeme sayfasında hazır gelir. "Ödeme Yap"a, ardından 3D Secure test sayfasında "Gönder"e basın. Kartınızdan gerçek tahsilat yapılmaz.', 'PayTR test mode: the test card is prefilled on PayTR’s page. Press “Ödeme Yap”, then “Gönder” on the 3D Secure test page. Nothing is actually charged.')}
              </p>
            ) : (
              <p className="flex items-center gap-2 text-xs text-mist-2">
                <Lock className="h-3.5 w-3.5 shrink-0 text-gold-500" />
                {tx('Ödemeniz PayTR güvenli ödeme sayfasında, 3D Secure ile alınır.', 'You pay on PayTR’s secure page with 3D Secure.')}
              </p>
            )}
            {contactForm}
            <SaleConsent checked={saleAccepted} onChange={setSaleAccepted} testMode={false} disabled={startingCheckout} />
            <Button type="button" full size="lg" disabled={!saleAccepted || !paytrReady || showContact} loading={startingCheckout} icon={<Lock className="h-4 w-4" />} onClick={payWithPaytr}>
              {tx('Kaporayı öde', 'Pay deposit')}
            </Button>
            <ProviderNotice />
            <Button full size="lg" variant="outline" loading={releasing} onClick={releaseHold}>{tx('Ayrılan saati serbest bırak', 'Release the held time')}</Button>
          </div>
        )}
      </div>

      <aside className="card-gold h-fit overflow-hidden lg:sticky lg:top-24">
        {cover && (
          <div className="relative">
            <img src={cover.src} alt="" className="h-36 w-full object-cover" />
            {cover.placeholder && <PlaceholderTag className="bottom-2.5 left-2.5" />}
          </div>
        )}
        <div className="space-y-4 p-6">
          <div>
            <p className="text-lg font-semibold tracking-tight text-white">{b?.name}</p>
            {address && (
              <p className="mt-1 flex items-start gap-1.5 text-xs text-mist-2">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {address}
              </p>
            )}
          </div>
          <div className="space-y-2 border-t border-line pt-4 text-sm">
            <div className="flex justify-between gap-4 text-mist"><span>{tx('Hizmet', 'Service')}</span><span className="text-right text-white">{appt.service_name} · {formatDuration(appt.duration_minutes)}</span></div>
            <div className="flex justify-between gap-4 text-mist"><span>{tx('Uzman', 'Specialist')}</span><span className="text-right text-white">{appt.employee_name}</span></div>
            <div className="flex justify-between gap-4 text-mist"><span>{tx('Tarih', 'Date')}</span><span className="text-right text-white">{formatDateTime(appt.starts_at)}</span></div>
          </div>
          <PriceSummary appt={appt} testMode={testMode} className="border-t border-line pt-4" />
          {b && (
            <p className="flex items-start gap-2 border-t border-line pt-4 text-xs leading-relaxed text-mist">
              <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-500" />
              <span>
                {tx(`Randevudan ${policyHours} saat öncesine kadar ücretsiz iptal.`, `Free cancellation up to ${policyHours} hours before.`)}
                {!testMode && tx(' Cayma süresi sona erdikten sonra, bu süreden geç yapılan iptallerde kapora iade edilmez.', ' Once the withdrawal period has ended, the deposit is not refunded for later cancellations.')}{' '}
                <LegalTabLink slug="iptal-iade" className={linkCls}>{tx('İptal ve İade Koşulları', 'Cancellation & Refund Policy')}</LegalTabLink>
              </span>
            </p>
          )}
        </div>
      </aside>

      <Modal
        open={approval !== null}
        onClose={cancelApproval}
        title={tx('Tutar güncellendi', 'The amount has changed')}
        subtitle={tx('Kampanya değiştiği için tutar güncellendi', 'The amount was updated because a campaign changed')}
        footer={
          <div className="space-y-3">
            {/* On a small phone with large text the consent sits below the fold: say why the button is grey, and lead to it. */}
            {!saleAccepted && (
              <button
                type="button"
                id="fiyat-onayi-ipucu"
                onClick={showApprovalConsent}
                className="block w-full text-center text-xs leading-relaxed text-mist-2 transition-colors hover:text-white"
              >
                <ArrowUp className="mr-1 inline h-3.5 w-3.5 align-[-0.2em]" />
                {tx('Önce yukarıdaki satış onayı kutusunu işaretleyin.', 'First tick the purchase confirmation box above.')}
              </button>
            )}
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <Button full variant="outline" onClick={cancelApproval}>{tx('Vazgeç', 'Cancel')}</Button>
              <Button full disabled={!saleAccepted} aria-describedby={saleAccepted ? undefined : 'fiyat-onayi-ipucu'} onClick={approveNewPrice} icon={<Lock className="h-4 w-4" />}>{tx('Onayla', 'Approve')}</Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4 text-left">
          <p className="text-sm leading-relaxed text-mist">
            {tx('Randevunuzun tutarı değişti; ödeme alınmadı. Yeni tutarları kontrol edip onaylarsanız ödemeye devam edilir.', 'The amount of your booking changed; nothing was charged. If you approve the new amounts, the payment continues.')}
          </p>
          <div className="rounded-xl border border-line bg-coal-2 p-4">
            <PriceSummary appt={appt} testMode={testMode} />
          </div>
          <div ref={approvalConsentRef} className="scroll-my-4">
            <SaleConsent checked={saleAccepted} onChange={setSaleAccepted} testMode={testMode} docsId="satis-onayi-belgeler-guncel" />
          </div>
        </div>
      </Modal>
    </div>
  );
}
