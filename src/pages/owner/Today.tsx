import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Banknote, CalendarCheck, Circle, Hourglass, Plus, RotateCcw, Star } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { addDays, dateKey, formatTime, formatTRY, keyLabel, toKurus } from '@/lib/format';
import { fetchUnreadMessageCounts } from '@/lib/appointmentMessages';
import { Button } from '@/components/ui/Button';
import { StatCard } from '@/components/ui/Brand';
import { BusinessStatusBadge } from '@/components/ui/Badge';
import { useToast } from '@/contexts/ToastContext';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import type { Appointment, AppointmentStatus } from '@/lib/types';
import { useOwnerBusiness } from './OwnerContext';
import { awaitsOwnerDecision, fetchOwnerAppointment, fetchOwnerAppointments, istanbulDayStart } from './ownerApi';
import { fetchLedger } from './ledgerApi';
import { OwnerApptRow } from './OwnerApptRow';
import { AppointmentDetailModal } from './AppointmentDetailModal';
import { NewAppointmentModal } from './NewAppointmentModal';
import { ExpenseModal } from './ExpenseModal';

const STATUS_NOTE: Record<string, { tone: string; text: string }> = {
  pending: {
    tone: 'border-warning-500/30 bg-warning-500/10 text-warning-300',
    text: 'İşletmeniz yönetim onayı bekliyor. Bu sürede hizmetlerinizi, ekibinizi ve çalışma saatlerinizi hazırlayın; onaylandığında müşteriler sizi keşfedebilir.',
  },
  rejected: {
    tone: 'border-error-500/30 bg-error-500/10 text-error-300',
    text: 'Başvurunuz onaylanmadı. Bilgilerinizi güncelleyip destek ekibimizle iletişime geçebilirsiniz.',
  },
  suspended: {
    tone: 'border-error-500/30 bg-error-500/10 text-error-300',
    text: 'İşletmeniz geçici olarak askıya alındı ve yeni randevu alamıyor. Detaylar için destek ekibimizle iletişime geçin.',
  },
};

/** Statuses that are not part of today's schedule (cancelled, declined, unpaid online holds). */
const NOT_ON_SCHEDULE: AppointmentStatus[] = ['cancelled', 'rejected', 'pending_payment'];
/** How far ahead "Yaklaşan" looks. */
const UPCOMING_DAYS = 15;

const byStart = (a: Appointment, b: Appointment) => Date.parse(a.starts_at) - Date.parse(b.starts_at);
const sumTRY = (...values: (number | null | undefined)[]) => values.reduce<number>((s, v) => s + toKurus(v), 0) / 100;

/**
 * "Bugün" (/isletme): the owner's start page. Today's schedule, requests waiting for an answer,
 * what was collected today and what is still owed, plus the two everyday actions "+ Randevu" and "+ Gider".
 */
export default function Today() {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const [today, setToday] = useState(() => dateKey());
  const [open, setOpen] = useState<Appointment | null>(null);
  // Id of an appointment just entered as completed: its sheet opens straight in the payment form.
  const [payFirstId, setPayFirstId] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);

  const main = useAsync(async () => {
    const [appts, services, employees, hours] = await Promise.all([
      fetchOwnerAppointments(business.id, { from: istanbulDayStart(today), to: istanbulDayStart(addDays(today, UPCOMING_DAYS)) }, { includeAllPending: true }),
      supabase.from('services').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
      supabase.from('employees').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
      supabase.from('working_hours').select('id', { count: 'exact', head: true }).eq('business_id', business.id).eq('is_closed', false),
    ]);
    if (services.error) throw services.error;
    if (employees.error) throw employees.error;
    if (hours.error) throw hours.error;
    return { appts, services: services.count ?? 0, employees: employees.count ?? 0, openDays: hours.count ?? 0 };
  }, [business.id, today]);
  // Money and chat badges load separately: if one of them fails, the schedule still shows.
  const money = useAsync(() => fetchLedger(business.id, today, today, { summaryOnly: true }), [business.id, today]);
  const unread = useAsync(() => fetchUnreadMessageCounts('business'), [business.id]);

  const reloadMain = main.reload;
  const reloadMoney = money.reload;
  const reloadUnread = unread.reload;
  const reloadAll = useCallback(() => {
    void reloadMain();
    void reloadMoney();
    void reloadUnread();
  }, [reloadMain, reloadMoney, reloadUnread]);

  // Stay current: a new Istanbul day (app left open overnight) switches the page to that day; coming back to
  // the app (tab or Capacitor resume) reloads, since new Rango bookings are not pushed to this page.
  const todayRef = useRef(today);
  const reloadRef = useRef(reloadAll);
  useEffect(() => {
    todayRef.current = today;
    reloadRef.current = reloadAll;
  }, [today, reloadAll]);
  useEffect(() => {
    const check = (reloadIfSameDay: boolean) => {
      const key = dateKey();
      if (key !== todayRef.current) setToday(key);
      else if (reloadIfSameDay) reloadRef.current();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') check(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(() => check(false), 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, []);

  // Keep the open sheet on the freshest copy of its appointment after a reload.
  useEffect(() => {
    const list = main.data?.appts;
    if (!list) return;
    setOpen((cur) => (cur ? (list.find((a) => a.id === cur.id) ?? cur) : cur));
  }, [main.data]);

  const lists = useMemo(() => {
    const all = main.data?.appts ?? [];
    const now = Date.now();
    const todayList = all.filter((a) => dateKey(new Date(a.starts_at)) === today && !NOT_ON_SCHEDULE.includes(a.status)).sort(byStart);
    const pending = all.filter((a) => a.status === 'pending_approval' || awaitsOwnerDecision(a, now)).sort(byStart);
    const pendingIds = new Set(pending.map((a) => a.id));
    const upcoming = all
      .filter((a) => a.status === 'confirmed' && !pendingIds.has(a.id) && Date.parse(a.starts_at) > now && dateKey(new Date(a.starts_at)) !== today)
      .sort(byStart)
      .slice(0, 5);
    const next = todayList.find((a) => (a.status === 'confirmed' || a.status === 'pending_approval') && Date.parse(a.starts_at) > now);
    const done = todayList.filter((a) => a.status === 'completed').length;
    return { todayList, pending, upcoming, next, done };
  }, [main.data, today]);

  const checklist = main.data
    ? [
        { done: main.data.services > 0, label: 'Hizmetlerinizi ekleyin', to: '/isletme/hizmetler' },
        { done: main.data.employees > 0, label: 'Ekibinizi ve uzmanlıklarını tanımlayın', to: '/isletme/calisanlar' },
        { done: main.data.openDays > 0, label: 'Çalışma saatlerinizi belirleyin', to: '/isletme/saatler' },
        { done: !!business.cover_url, label: 'Kapak görseli ve galeri yükleyin', to: '/isletme/profil' },
        { done: business.address.trim().length >= 5, label: 'Açık adresinizi ekleyin', to: '/isletme/profil' },
        { done: !!business.description.trim(), label: 'İşletmenizi anlatan bir açıklama yazın', to: '/isletme/profil' },
      ]
    : [];
  const setupLeft = checklist.filter((c) => !c.done).length;
  const note = STATUS_NOTE[business.status];
  const unreadMap = unread.data;

  // Stat strip.
  const s = money.data?.summary;
  const moneyValue = (text: string) => (s ? text : '—');
  const moneySub = (text: string) => (s ? text : money.loading ? 'Yükleniyor…' : 'Yüklenemedi');
  const collected = s ? sumTRY(s.business_collected, s.rango_in_salon, s.unknown_collected) : 0;
  const unknown = s ? Number(s.unknown_collected) : 0;
  // Salon collections only; Rango transfers are in Gelir & Gider ("Rango randevularından tahsil edilen").
  const collectedSub = s
    ? `İşletme ${formatTRY(s.business_collected)} · Rango salonda ${formatTRY(s.rango_in_salon)}${toKurus(unknown) !== 0 ? ` · Belirtilmemiş ${formatTRY(unknown)}` : ''}`
    : '';
  const awaitingCount = s ? Number(s.awaiting_count) + Number(s.awaiting_older_count) : 0;
  const awaitingAmount = s ? sumTRY(s.awaiting_amount, s.awaiting_older_amount) : 0;
  const olderCount = s ? Number(s.awaiting_older_count) : 0;
  const awaitingSub = s
    ? awaitingCount
      ? `${formatTRY(awaitingAmount)}${olderCount ? ` · ${olderCount} önceki günlerden` : ''}`
      : 'Bekleyen ödeme yok'
    : '';

  const openSheet = (a: Appointment) => {
    setPayFirstId(null);
    setOpen(a);
  };

  const closeSheet = () => {
    setPayFirstId(null);
    setOpen(null);
  };

  // A past visit saved as "Tamamlandı": open it in the payment form so the money just taken is recorded now.
  const afterCreate = async (id: string, info?: { completed: boolean }) => {
    setNewOpen(false);
    reloadAll();
    if (!info?.completed) return;
    try {
      const a = await fetchOwnerAppointment(business.id, id);
      if (a && a.status === 'completed' && a.extra && Number(a.extra.due_at_business) > 0) {
        setPayFirstId(a.id);
        setOpen(a);
      }
    } catch (e) {
      console.error(e);
      toast('Randevu kaydedildi; ödemeyi randevuya dokunarak kaydedebilirsiniz.', 'info');
    }
  };

  const addAppointment = (
    <Button icon={<Plus className="h-4 w-4" />} onClick={() => setNewOpen(true)}>
      Randevu
    </Button>
  );

  return (
    <div>
      <PageHeader
        title="Bugün"
        text={keyLabel(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        action={
          <>
            {addAppointment}
            <Button variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setExpenseOpen(true)}>
              Gider
            </Button>
          </>
        }
      />
      <div className="-mt-3 mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-mist-2 sm:-mt-5">
        <BusinessStatusBadge status={business.status} />
        {Number(business.review_count) > 0 && (
          <Link to="/isletme/yorumlar" className="inline-flex min-h-10 items-center gap-1 transition hover:text-white">
            <Star className="h-3.5 w-3.5 fill-gold-500 text-gold-500" aria-hidden />
            <span className="tabular-nums">
              Puan {Number(business.rating_avg).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ({business.review_count})
            </span>
          </Link>
        )}
      </div>

      {note && (
        <div className={`mb-6 flex gap-3 rounded-2xl border p-4 text-sm leading-relaxed ${note.tone}`}>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {note.text}
        </div>
      )}

      {main.loading && !main.data ? (
        <SkeletonList count={4} className="h-24" />
      ) : !main.data ? (
        <ErrorState onRetry={reloadAll} error={main.error} />
      ) : (
        <div className="space-y-8">
          {!!main.error && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-error-500/30 bg-error-500/5 px-4 py-3 text-sm text-error-300">
              <span>Liste güncellenemedi; gösterilen bilgiler eski olabilir.</span>
              <Button variant="dark" size="sm" className="min-h-10" icon={<RotateCcw className="h-4 w-4" />} onClick={reloadAll}>
                Tekrar dene
              </Button>
            </div>
          )}

          {setupLeft > 0 && (
            <section className="card-gold p-4 sm:p-5" aria-labelledby="setup-h">
              <div className="flex items-center justify-between gap-3">
                <h2 id="setup-h" className="text-sm font-semibold text-white">
                  Kurulum: {setupLeft} adım kaldı
                </h2>
                <span className="text-xs tabular-nums text-mist-2">
                  {checklist.length - setupLeft}/{checklist.length}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-coal-3" aria-hidden>
                <div className="h-full rounded-full bg-gold-500" style={{ width: `${((checklist.length - setupLeft) / checklist.length) * 100}%` }} />
              </div>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {checklist
                  .filter((c) => !c.done)
                  .map((c) => (
                    <li key={c.label}>
                      <Link
                        to={c.to}
                        className="flex min-h-11 items-center gap-3 rounded-xl border border-line bg-ink/40 px-3.5 py-2 text-sm text-white transition hover:border-white/30"
                      >
                        <Circle className="h-4 w-4 shrink-0 text-mist-3" />
                        <span className="min-w-0 flex-1">{c.label}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-mist-3" />
                      </Link>
                    </li>
                  ))}
              </ul>
            </section>
          )}

          {lists.pending.length > 0 && (
            <Section title="Onayınızı bekleyenler" count={lists.pending.length} to="/isletme/randevular" linkLabel="Randevular">
              {lists.pending.map((a) => (
                <OwnerApptRow key={a.id} appt={a} onOpen={openSheet} showDate unread={unreadMap?.get(a.id) ?? 0} />
              ))}
            </Section>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StatCard
              label="Bugünkü randevular"
              value={String(lists.todayList.length)}
              sub={lists.next ? `Sıradaki ${formatTime(lists.next.starts_at)}` : lists.done ? `${lists.done} tamamlandı` : undefined}
              icon={<CalendarCheck className="h-4 w-4" />}
            />
            <Link
              to="/isletme/gelir-gider"
              className="order-first col-span-2 block rounded-2xl transition hover:-translate-y-0.5 sm:order-none sm:col-span-1"
            >
              <StatCard label="Bugün tahsil" value={moneyValue(formatTRY(collected))} sub={moneySub(collectedSub)} icon={<Banknote className="h-4 w-4" />} />
            </Link>
            <Link to="/isletme/gelir-gider" className="block rounded-2xl transition hover:-translate-y-0.5">
              <StatCard label="Ödeme bekleyen (tüm günler)" value={moneyValue(String(awaitingCount))} sub={moneySub(awaitingSub)} icon={<Hourglass className="h-4 w-4" />} />
            </Link>
          </div>

          <Section title="Bugünün randevuları" count={lists.todayList.length || undefined} to="/isletme/takvim" linkLabel="Takvim">
            {lists.todayList.length ? (
              lists.todayList.map((a) => <OwnerApptRow key={a.id} appt={a} onOpen={openSheet} unread={unreadMap?.get(a.id) ?? 0} />)
            ) : (
              <EmptyState
                icon={<CalendarCheck className="h-6 w-6" />}
                title="Bugün için randevu yok"
                text="Telefonla, WhatsApp'tan ya da kapıdan gelen müşterileri de buraya kaydedebilirsiniz."
                action={addAppointment}
              />
            )}
          </Section>

          <Section title="Yaklaşan" to="/isletme/randevular" linkLabel="Tüm randevular">
            {lists.upcoming.length ? (
              lists.upcoming.map((a) => <OwnerApptRow key={a.id} appt={a} onOpen={openSheet} showDate unread={unreadMap?.get(a.id) ?? 0} />)
            ) : (
              <p className="rounded-2xl border border-dashed border-line px-4 py-5 text-center text-sm text-mist-2">
                Önümüzdeki {UPCOMING_DAYS} gün için onaylı başka randevu yok.
              </p>
            )}
          </Section>
        </div>
      )}

      <AppointmentDetailModal
        appt={open}
        initialMode={open && open.id === payFirstId ? 'pay' : undefined}
        onClose={closeSheet}
        onDone={() => {
          closeSheet();
          reloadAll();
        }}
        onChanged={reloadAll}
        onMessagesRead={() => void reloadUnread()}
      />
      <NewAppointmentModal
        open={newOpen}
        onClose={() => {
          setNewOpen(false);
          // After a request that got no answer the appointment may exist: show what the server has.
          void reloadMain();
        }}
        onSaved={(id, info) => void afterCreate(id, info)}
      />
      <ExpenseModal
        open={expenseOpen}
        onClose={(maybeSaved) => {
          setExpenseOpen(false);
          // The last attempt got no answer: the expense may have been saved.
          if (maybeSaved) void reloadMoney();
        }}
        onSaved={() => void reloadMoney()}
      />
    </div>
  );
}

function Section({ title, count, to, linkLabel, children }: { title: string; count?: number; to: string; linkLabel: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold text-white">
          <span className="truncate">{title}</span>
          {count != null && <span className="rounded-md bg-coal-3 px-1.5 text-xs font-medium tabular-nums text-mist">{count}</span>}
        </h2>
        <Link to={to} className="inline-flex min-h-10 shrink-0 items-center gap-1 text-xs font-medium text-gold-400 transition hover:text-gold-300">
          {linkLabel} <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
      <div className="space-y-2">{children}</div>
    </section>
  );
}
