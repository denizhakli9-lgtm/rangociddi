import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarX2, Clock, CreditCard, Info, MapPin, MessageCircle, RefreshCw, Repeat, Star, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchSettings } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { depositPayment, isDemoBusiness, isTestPayment } from '@/lib/demo';
import { isExpiredHold } from '@/lib/homeData';
import { lockBodyScroll } from '@/lib/scroll';
import { useAuth } from '@/contexts/AuthContext';
import { formatDate, formatTime } from '@/lib/format';
import { AppointmentStatusBadge, Badge, PaymentStatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, PageLoader } from '@/components/ui/Feedback';
import { DirectionsButton } from '@/components/DirectionsSheet';
import { PriceSummary } from '@/components/PriceSummary';
import { AppointmentChat } from '@/components/AppointmentChat';
import { canMessage, fetchChatInfo, hasChat, isNotFoundError, useUnreadCounts } from '@/lib/appointmentMessages';
import type { Appointment, AppointmentChatInfo, PlatformSettings } from '@/lib/types';
import { CancelModal, RescheduleModal, ReviewModal } from './AppointmentModals';
import { tx } from '@/i18n/locale';

const ACTIVE = ['pending_payment', 'pending_approval', 'confirmed'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHONE_QUERY = '(max-width: 639px)';

// Only what the customer screens need. The business's phone and e-mail are never selected here.
const APPT_COLUMNS =
  '*, businesses(id, owner_id, name, slug, cover_url, address, district, city, latitude, longitude, cancellation_hours), payments(id, status, amount, card_last4, provider_payment_id, payment_type), reviews(id)';

type Loaded =
  | { notFound: true }
  | { notFound: false; appt: Appointment; settings: PlatformSettings | null; info: AppointmentChatInfo | null };

/**
 * /randevularim/:id: one booking with its price summary, the same actions as the list and the
 * conversation with the business (`?mesaj=1` opens it, which is where message notifications lead).
 */
export default function AppointmentDetail() {
  const { id = '' } = useParams();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [chatOpen, setChatOpen] = useState(params.get('mesaj') === '1');
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  const [rescheduling, setRescheduling] = useState<Appointment | null>(null);
  const [reviewing, setReviewing] = useState<Appointment | null>(null);
  // Below `sm` the chat covers the whole screen (see the wrapper below).
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE_QUERY).matches);
  const chatDialogRef = useRef<HTMLDivElement>(null);

  const { data, loading, error, reload } = useAsync(async (): Promise<Loaded> => {
    if (!UUID.test(id)) return { notFound: true };
    // The server decides who may see this booking: anyone but its participants gets
    // VEYRA_NOT_FOUND, and then nothing else is loaded.
    let info: AppointmentChatInfo | null;
    try {
      info = await fetchChatInfo(id);
    } catch (err) {
      if (isNotFoundError(err)) return { notFound: true };
      throw err;
    }
    if (info && info.role !== 'customer') return { notFound: true };
    const [{ data: row, error: err }, settings] = await Promise.all([
      supabase.from('appointments').select(APPT_COLUMNS).eq('id', id).eq('customer_id', profile!.id).maybeSingle(),
      fetchSettings().catch(() => null),
    ]);
    if (err) throw err;
    if (!row) return { notFound: true };
    return { notFound: false, appt: row as Appointment, settings, info };
  }, [id, profile?.id]);

  // A previous booking's data is not shown while another one loads.
  const loaded = data && !data.notFound && data.appt.id === id ? data : null;
  const { counts: unreadCounts } = useUnreadCounts('customer', !!loaded);
  const unread = unreadCounts.get(id) ?? 0;

  // Older backend without appointment_chat_info: a conversation may exist once the deposit was paid.
  const conversationOpen = !!loaded && (loaded.info ? loaded.info.conversation_open : hasChat(loaded.appt));
  const showChat = chatOpen && conversationOpen;

  useEffect(() => {
    const mq = window.matchMedia(PHONE_QUERY);
    const onChange = () => setPhone(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const fullScreenChat = showChat && phone;

  // On small screens the chat covers the page; keep the page behind it from scrolling.
  useEffect(() => {
    if (!fullScreenChat) return;
    return lockBodyScroll();
  }, [fullScreenChat]);

  const closeChat = useCallback(() => {
    setChatOpen(false);
    if (params.has('mesaj')) {
      const next = new URLSearchParams(params);
      next.delete('mesaj');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  // The full-screen chat is a dialog: Escape closes it, and so does the Android back gesture
  // (src/lib/native.ts turns it into Escape while a [role="dialog"] is open), instead of leaving
  // the booking, or the app when it was opened straight into ?mesaj=1 from a notification.
  useEffect(() => {
    if (!fullScreenChat) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      // A modal opened from the chat (reschedule, report) is rendered later and closes first.
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (dialogs[dialogs.length - 1] !== chatDialogRef.current) return;
      closeChat();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [fullScreenChat, closeChat]);

  if (loading && !loaded) return <PageLoader />;
  if (error && !loaded) return <ErrorState onRetry={reload} />;
  if (!loaded) {
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          icon={<CalendarX2 className="h-6 w-6" />}
          title={tx('Randevu bulunamadı', 'Booking not found')}
          text={tx('Bu randevu yok ya da görüntüleme yetkiniz bulunmuyor.', 'This booking does not exist or you are not allowed to view it.')}
          action={<Button onClick={() => navigate('/randevularim')}>{tx('Randevularım', 'My bookings')}</Button>}
        />
      </div>
    );
  }

  const { appt: a, settings, info } = loaded;
  const now = Date.now();
  // Same rules as the Randevularım list. Zero-deposit bookings also carry a 0 ₺ "paid" row: only real deposits count.
  const payment = depositPayment(a.payments?.filter((p) => Number(p.amount) > 0));
  const testPayment = !!payment && isTestPayment(payment, settings);
  const paid = !!payment && (payment.status === 'paid' || payment.status === 'refund_pending' || payment.status === 'refunded');
  const reviewed = (a.reviews?.length ?? 0) > 0;
  const expiredHold = isExpiredHold(a, settings, now);
  const live = a.status === 'confirmed' || a.status === 'pending_approval';
  const upcoming = ACTIVE.includes(a.status) && new Date(a.ends_at).getTime() > now && !expiredHold;
  // Sample businesses stay visible but cannot be booked: no rescheduling or re-booking there.
  const demo = isDemoBusiness(a.businesses);
  const canChange = live && !!a.service_id && !demo;
  const hoursLeft = (new Date(a.starts_at).getTime() - now) / 3600000;
  const policyHours = a.cancellation_hours ?? a.businesses?.cancellation_hours ?? 24;
  const canReschedule = canChange && hoursLeft >= policyHours && (settings ? a.reschedule_count < settings.max_reschedules : true);
  const canSend = info ? info.can_send : canMessage(a);
  const chatHeader = {
    title: info?.title || a.businesses?.name || tx('İşletme', 'Business'),
    service_name: info?.service_name ?? a.service_name,
    starts_at: info?.starts_at ?? a.starts_at,
    booking_code: info?.booking_code ?? a.booking_code,
  };

  // Labels as on the confirmation page.
  const pendingPayment = a.status === 'pending_payment' && !expiredHold;
  const depositLabel = testPayment
    ? tx('Kapora (test, tahsil edilmedi)', 'Deposit (test, not charged)')
    : paid
      ? tx('Ödenen kapora', 'Deposit paid')
      : pendingPayment
        ? undefined
        : tx('Kapora', 'Deposit');
  const atBusinessLabel = a.status === 'completed' ? tx('İşletmede ödenen', 'Paid at the business') : tx('İşletmede ödenecek', 'To pay at the business');
  // Cancelled or rejected bookings owe nothing at the business, so the split is only shown for live, unpaid or completed ones.
  const showSplit = live || pendingPayment || a.status === 'completed';

  const done = () => {
    setCancelling(null);
    setRescheduling(null);
    setReviewing(null);
    reload();
  };

  return (
    <div className="mx-auto max-w-3xl">
      {/* A 44px tall touch target around the 20px line; the negative top margin and the smaller bottom one keep the layout. */}
      <Link to="/randevularim" className="-mt-3 mb-1 inline-flex items-center gap-1.5 py-3 text-sm text-mist transition-colors hover:text-white">
        <ArrowLeft className="h-4 w-4" /> {tx('Randevularım', 'My bookings')}
      </Link>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight text-white sm:text-[28px]">{tx('Randevu detayı', 'Booking details')}</h1>

      <article className="card animate-fade-up overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          {/* The code never breaks (it is read out and typed); with large text the label wraps instead. */}
          <span className="min-w-0 text-xs uppercase tracking-[0.18em] text-mist-2">{tx('Rezervasyon kodu', 'Booking code')}</span>
          <span className="shrink-0 whitespace-nowrap font-mono text-sm font-semibold tracking-widest text-gold-300">{a.booking_code}</span>
        </div>

        <div className="space-y-5 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              {a.businesses?.slug ? (
                <Link to={`/i/${a.businesses.slug}`} className="text-lg font-semibold tracking-tight text-white hover:text-gold-300">{a.businesses.name}</Link>
              ) : (
                <p className="text-lg font-semibold tracking-tight text-white">{a.businesses?.name}</p>
              )}
              {a.businesses?.address && (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-mist-2"><MapPin className="h-3.5 w-3.5 shrink-0" />{a.businesses.address}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {expiredHold ? <Badge tone="neutral">{tx('Ödeme süresi doldu', 'Payment time ran out')}</Badge> : <AppointmentStatusBadge status={a.status} />}
              {payment && !expiredHold && (
                testPayment && payment.status !== 'pending' && payment.status !== 'cancelled'
                  ? <Badge tone="info">{tx('Test ödemesi · tahsil edilmedi', 'Test payment · not charged')}</Badge>
                  : <PaymentStatusBadge status={payment.status} />
              )}
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div><dt className="text-xs text-mist-2">{tx('Hizmet', 'Service')}</dt><dd className="mt-0.5 text-white">{a.service_name}</dd></div>
            <div><dt className="text-xs text-mist-2">{tx('Uzman', 'Specialist')}</dt><dd className="mt-0.5 text-white">{a.employee_name}</dd></div>
            <div><dt className="text-xs text-mist-2">{tx('Tarih', 'Date')}</dt><dd className="mt-0.5 text-white">{formatDate(a.starts_at, { day: 'numeric', month: 'long', weekday: 'short' })}</dd></div>
            <div><dt className="text-xs text-mist-2">{tx('Saat', 'Time')}</dt><dd className="mt-0.5 flex items-center gap-1 text-white"><Clock className="h-3.5 w-3.5 text-gold-500" />{formatTime(a.starts_at)} – {formatTime(a.ends_at)}</dd></div>
          </dl>

          <PriceSummary
            appt={a}
            testMode={testPayment}
            showSplit={showSplit}
            depositLabel={depositLabel}
            atBusinessLabel={atBusinessLabel}
            className="border-t border-line pt-4"
          />

          {a.cancellation_reason && (a.status === 'cancelled' || a.status === 'rejected') && (
            <p className="text-xs text-mist-2">{tx('Not:', 'Note:')} {a.cancellation_reason}</p>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-line bg-ink/30 px-4 py-3 sm:px-5">
          {pendingPayment && (
            <Button size="sm" icon={<CreditCard className="h-3.5 w-3.5" />} onClick={() => navigate(`/odeme/${a.id}`)}>{tx('Ödemeyi tamamla', 'Complete payment')}</Button>
          )}
          {live && a.businesses && (
            <DirectionsButton target={a.businesses} className="relative inline-flex h-9 items-center gap-1.5 rounded-xl border border-line px-3 text-xs text-white transition before:absolute before:inset-x-0 before:-inset-y-[5px] hover:border-white/30">
              <MapPin className="h-3.5 w-3.5 text-gold-400" /> {tx('Yol tarifi', 'Directions')}
            </DirectionsButton>
          )}
          {canReschedule && (
            <Button size="sm" variant="dark" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => setRescheduling(a)}>{tx('Ertele', 'Reschedule')}</Button>
          )}
          {upcoming && (
            <Button size="sm" variant="ghost" icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => setCancelling(a)}>{tx('İptal et', 'Cancel')}</Button>
          )}
          {a.status === 'completed' && !reviewed && (
            <Button size="sm" variant="outline" icon={<Star className="h-3.5 w-3.5" />} onClick={() => setReviewing(a)}>{tx('Değerlendir', 'Review')}</Button>
          )}
          {!upcoming && a.businesses?.slug && !demo && (
            <Button size="sm" variant="ghost" icon={<Repeat className="h-3.5 w-3.5" />} onClick={() => navigate(`/i/${a.businesses!.slug}/randevu${a.service_id ? `?hizmet=${a.service_id}` : ''}`)}>{tx('Tekrar randevu al', 'Book again')}</Button>
          )}
        </div>
      </article>

      <section className="mt-6" aria-label={tx('Mesajlaşma', 'Messaging')}>
        {!conversationOpen ? (
          <p className="flex items-start gap-2 rounded-xl border border-line bg-ink/40 px-4 py-3 text-sm text-mist">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" />
            <span>
              {Number(a.deposit_amount) > 0
                ? tx('Mesajlaşma, kapora ödemeniz onaylandıktan sonra açılır.', 'Messaging opens once your deposit payment is confirmed.')
                : tx('Mesajlaşma, kaporası online ödenen randevularda açılır.', 'Messaging is available for bookings with a deposit paid online.')}
            </span>
          </p>
        ) : !showChat ? (
          <Button variant="dark" icon={<MessageCircle className="h-4 w-4" />} onClick={() => setChatOpen(true)}>
            {canSend ? tx('İşletmeye mesaj gönder', 'Message the business') : tx('Mesajları görüntüle', 'View messages')}
            {unread > 0 && (
              <span className="ml-1 rounded-full bg-gold-500 px-1.5 text-[10px] font-bold text-ink" aria-label={tx(`${unread} okunmamış mesaj`, `${unread} unread messages`)}>{unread}</span>
            )}
          </Button>
        ) : (
          // Full screen on phones (above the tab bar), an inline panel on larger screens. Full screen, it
          // covers only the part above the iOS keyboard while that is up (data-vv-fit, src/index.css), so
          // its header stays on screen; the home indicator is under the keyboard then.
          <div
            ref={chatDialogRef}
            {...(fullScreenChat ? { role: 'dialog', 'aria-modal': true, 'aria-label': tx('İşletmeyle mesajlaşma', 'Messaging with the business'), 'data-vv-fit': '' } : {})}
            className="fixed inset-0 z-[90] flex flex-col bg-ink pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] sm:static sm:z-auto sm:block sm:bg-transparent sm:p-0 [.kb-fit_&]:pb-0"
          >
            <AppointmentChat
              appointmentId={a.id}
              role="customer"
              canSend={canSend}
              otherName={chatHeader.title}
              info={chatHeader}
              onReschedule={canReschedule ? () => setRescheduling(a) : undefined}
              onClose={closeChat}
              fill
              className="flex-1 sm:h-[32rem] sm:flex-none"
            />
          </div>
        )}
      </section>

      <CancelModal appt={cancelling} settings={settings} onClose={() => setCancelling(null)} onDone={done} />
      <RescheduleModal appt={rescheduling} onClose={() => setRescheduling(null)} onDone={done} />
      <ReviewModal appt={reviewing} onClose={() => setReviewing(null)} onDone={done} />
    </div>
  );
}
