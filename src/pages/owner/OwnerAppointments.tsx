import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Info, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { addDays, dateKey, formatDate } from '@/lib/format';
import { Input, Select } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Brand';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import type { Appointment } from '@/lib/types';
import { useOwnerBusiness } from './OwnerContext';
import { awaitsOwnerDecision, customerName, fetchOwnerAppointments, istanbulDayStart } from './ownerApi';
import { phoneKey } from './ledgerApi';
import { fetchUnreadMessageCounts } from '@/lib/appointmentMessages';
import { OwnerApptRow } from './OwnerApptRow';
import { AppointmentDetailModal } from './AppointmentDetailModal';

type Tab = 'pending' | 'upcoming' | 'past' | 'cancelled';
const CLOSED = ['cancelled', 'rejected', 'no_show'];

/** Days before and after today the list covers. */
const WINDOW_DAYS = 120;
/**
 * Rows per part of the list. PostgREST returns at most 1000 rows per request (the oldest first, as the list is
 * sorted by time), so the list is loaded as two parts that each stay well below that cap: from today on (the
 * nearest first) and before today (the latest first). Anything left out is announced, never dropped silently.
 */
const UPCOMING_MAX = 800;
const PAST_MAX = 600;

interface ApptList {
  rows: Appointment[];
  /** Upcoming rows after the first UPCOMING_MAX were left out. */
  upcomingCut: boolean;
  /** Rows before today older than the latest PAST_MAX were left out. */
  pastCut: boolean;
}

/** starts_at of the n-th row (1-based) of a business's appointments in [from, to), in the given order; null when there are fewer. */
async function nthStart(businessId: string, from: string, to: string, n: number, ascending: boolean): Promise<string | null> {
  const { data, error } = await supabase
    .from('appointments')
    .select('starts_at')
    .eq('business_id', businessId)
    .gte('starts_at', from)
    .lt('starts_at', to)
    .order('starts_at', { ascending })
    .range(n - 1, n - 1);
  if (error) throw error;
  return ((data ?? []) as { starts_at: string }[])[0]?.starts_at ?? null;
}

async function loadAppointments(businessId: string): Promise<ApptList> {
  const today = dateKey();
  const split = istanbulDayStart(today);
  const from = istanbulDayStart(addDays(today, -WINDOW_DAYS));
  const to = istanbulDayStart(addDays(today, WINDOW_DAYS));
  // Where each part has to stop to stay below the cap: the UPCOMING_MAX-th next and the PAST_MAX-th latest row.
  const [upcomingStop, pastStop] = await Promise.all([nthStart(businessId, split, to, UPCOMING_MAX, true), nthStart(businessId, from, split, PAST_MAX, false)]);
  const [upcoming, past] = await Promise.all([
    // Every request waiting for approval is included as well, whatever its date.
    fetchOwnerAppointments(businessId, { from: split, to: upcomingStop ?? to }, { includeAllPending: true }),
    fetchOwnerAppointments(businessId, { from: pastStop ?? from, to: split }),
  ]);
  const byId = new Map<string, Appointment>();
  for (const a of [...past, ...upcoming]) byId.set(a.id, a);
  const rows = Array.from(byId.values()).sort((a, b) => (a.starts_at < b.starts_at ? -1 : a.starts_at > b.starts_at ? 1 : 0));
  return { rows, upcomingCut: !!upcomingStop, pastCut: !!pastStop };
}

/**
 * Phone search: "0532 111", "+90 532 111 22 33" and "5321112233" all find 0532 111 22 33. The query's
 * digits are compared with the normalised phone (see phoneKey), also without a leading 0 or 90.
 */
function phoneMatches(phone: string | null | undefined, qDigits: string): boolean {
  if (!phone || qDigits.length < 3) return false;
  const target = phoneKey(phone) ?? phone.replace(/\D/g, '');
  const candidates = [qDigits, qDigits.replace(/^0+/, ''), qDigits.startsWith('90') ? qDigits.slice(2) : qDigits];
  return candidates.some((c) => c.length >= 3 && target.includes(c));
}

export default function OwnerAppointments() {
  const { business } = useOwnerBusiness();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [query, setQuery] = useState('');
  const [employee, setEmployee] = useState('');
  const [open, setOpen] = useState<Appointment | null>(null);

  const { data: loaded, loading, error, reload } = useAsync(() => loadAppointments(business.id), [business.id]);
  const data = loaded?.rows ?? null;
  const unread = useAsync(() => fetchUnreadMessageCounts('business'), [business.id]);

  const groups = useMemo(() => {
    const now = Date.now();
    const list = (data ?? []).filter((a) => a.status !== 'pending_payment');
    return {
      // Requests waiting for approval, plus paid bookings confirmed automatically that the business can still decline.
      pending: list.filter((a) => a.status === 'pending_approval' || awaitsOwnerDecision(a, now)),
      upcoming: list.filter((a) => a.status === 'confirmed' && new Date(a.ends_at).getTime() > now - 6 * 3600_000),
      past: list.filter((a) => a.status === 'completed' || (a.status === 'confirmed' && new Date(a.ends_at).getTime() <= now - 6 * 3600_000)).reverse(),
      cancelled: list.filter((a) => CLOSED.includes(a.status)).reverse(),
    };
  }, [data]);

  const employees = useMemo(() => Array.from(new Set((data ?? []).map((a) => a.employee_name))).sort((a, b) => a.localeCompare(b, 'tr')), [data]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    const qDigits = q.replace(/\D/g, '');
    return groups[tab].filter(
      (a) =>
        (!employee || a.employee_name === employee) &&
        (!q ||
          customerName(a).toLocaleLowerCase('tr-TR').includes(q) ||
          a.booking_code.toLowerCase().includes(q) ||
          a.service_name.toLocaleLowerCase('tr-TR').includes(q) ||
          phoneMatches(a.extra?.customer_phone ?? a.profiles?.phone, qDigits)),
    );
  }, [groups, tab, query, employee]);

  const cutNotice =
    tab === 'upcoming' && loaded?.upcomingCut
      ? `En yakın ${UPCOMING_MAX} randevu listeleniyor; daha ileri tarihler Takvim'de.`
      : (tab === 'past' || tab === 'cancelled') && loaded?.pastCut
        ? `Bugünden önceki son ${PAST_MAX} randevu listeleniyor; daha eskiler Takvim'de ve müşteri kartlarında.`
        : null;

  const byDay = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    filtered.forEach((a) => {
      const k = dateKey(new Date(a.starts_at));
      map.set(k, [...(map.get(k) ?? []), a]);
    });
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div>
      <PageHeader eyebrow="Randevular" title="Randevu yönetimi" text="Talepleri onaylayın ya da onaylamayın, müşterilerle mesajlaşın, gelen müşterileri tamamlandı olarak işaretleyin, gerektiğinde iptal edin." />

      <div className="mb-4 overflow-x-auto no-scrollbar">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'pending', label: 'Onay bekleyen', count: groups.pending.length },
            { value: 'upcoming', label: 'Yaklaşan', count: groups.upcoming.length },
            { value: 'past', label: 'Geçmiş', count: groups.past.length },
            { value: 'cancelled', label: 'İptal / Gelmedi', count: groups.cancelled.length },
          ]}
        />
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_220px]">
        <Input
          aria-label="Randevu ara"
          placeholder="Müşteri, telefon, hizmet veya kod"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          icon={<Search className="h-4 w-4" />}
        />
        <Select value={employee} onChange={(e) => setEmployee(e.target.value)} aria-label="Uzmana göre filtrele">
          <option value="">Tüm uzmanlar</option>
          {employees.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </Select>
      </div>

      {loading && !data ? (
        <SkeletonList count={5} className="h-20" />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : byDay.length === 0 ? (
        <EmptyState icon={<CalendarDays className="h-6 w-6" />} title="Bu listede randevu yok" text={query || employee ? 'Filtreleri değiştirerek tekrar deneyin.' : 'Yeni randevular geldiğinde burada görünecek.'} />
      ) : (
        <div className="space-y-6">
          {byDay.map(([day, list]) => (
            <section key={day} className="animate-fade-up">
              <h3 className="mb-2 text-xs font-medium uppercase tracking-[0.18em] text-mist-2">
                {formatDate(list[0].starts_at, { weekday: 'long', day: 'numeric', month: 'long' })}
              </h3>
              <div className="space-y-2">
                {list.map((a) => (
                  <OwnerApptRow key={a.id} appt={a} onOpen={setOpen} unread={unread.data?.get(a.id) ?? 0} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {cutNotice && data && (
        <p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-mist-2">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mist-3" aria-hidden />
          <span>
            {cutNotice}{' '}
            <Link to="/isletme/takvim" className="font-medium text-gold-400 hover:text-gold-300">
              Takvime git
            </Link>
          </span>
        </p>
      )}

      <AppointmentDetailModal
        appt={open}
        onClose={() => setOpen(null)}
        onMessagesRead={unread.reload}
        onChanged={reload}
        onDone={() => {
          setOpen(null);
          reload();
        }}
      />
    </div>
  );
}
