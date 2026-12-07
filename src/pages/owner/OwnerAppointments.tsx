import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { friendlyError } from '@/lib/errors';
import { useToast } from '@/contexts/ToastContext';
import { addDays, dateKey, formatDate } from '@/lib/format';
import { Input, Select } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Brand';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import type { Appointment } from '@/lib/types';
import { useOwnerBusiness } from './OwnerContext';
import { awaitsOwnerDecision, fetchOwnerAppointments, istanbulDayStart } from './ownerApi';
import { useUnreadCounts } from '@/lib/appointmentMessages';
import { OwnerApptRow } from './OwnerApptRow';
import { AppointmentDetailModal } from './AppointmentDetailModal';

type Tab = 'pending' | 'upcoming' | 'past' | 'cancelled';
const CLOSED = ['cancelled', 'rejected', 'no_show'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One appointment of the business by id, with the customer contact the business may see (same
 * shape as fetchOwnerAppointments). Used for notification links, which may point outside the
 * list's date range or filters. Row level security limits it to the owner's own business.
 */
async function fetchOwnerAppointmentById(businessId: string, id: string): Promise<Appointment | null> {
  const { data, error } = await supabase
    .from('appointments')
    .select('*, payments(id, status, amount, provider_payment_id, payment_type)')
    .eq('id', id)
    .eq('business_id', businessId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const appt = data as Appointment;
  const { data: contacts, error: contactError } = await supabase.rpc('business_customer_contacts', { p_business: businessId });
  if (contactError) console.error(contactError);
  const c = ((contacts ?? []) as { customer_id: string; full_name: string | null; phone: string | null; email: string | null }[]).find(
    (row) => row.customer_id === appt.customer_id,
  );
  return { ...appt, profiles: c ? { full_name: c.full_name, phone: c.phone, email: c.email } : null } as Appointment;
}

export default function OwnerAppointments() {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [query, setQuery] = useState('');
  const [employee, setEmployee] = useState('');
  const [open, setOpen] = useState<Appointment | null>(null);

  // /isletme/randevular?randevu=<id> (message notifications) opens that appointment directly.
  const target = params.get('randevu');
  const clearTarget = useCallback(() => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('randevu');
        return next;
      },
      { replace: true },
    );
  }, [setParams]);
  useEffect(() => {
    if (!target) return;
    if (!UUID.test(target)) {
      clearTarget();
      return;
    }
    let alive = true;
    fetchOwnerAppointmentById(business.id, target).then(
      (appt) => {
        if (!alive) return;
        if (appt) setOpen(appt);
        else {
          toast('Randevu bulunamadı.', 'error');
          clearTarget();
        }
      },
      (err) => {
        if (!alive) return;
        toast(friendlyError(err), 'error');
        clearTarget();
      },
    );
    return () => {
      alive = false;
    };
  }, [target, business.id, clearTarget, toast]);

  const closeModal = () => {
    setOpen(null);
    if (target) clearTarget();
  };

  const { data, loading, error, reload } = useAsync(
    () =>
      fetchOwnerAppointments(
        business.id,
        { from: istanbulDayStart(addDays(dateKey(), -120)), to: istanbulDayStart(addDays(dateKey(), 120)) },
        { includeAllPending: true },
      ),
    [business.id],
  );
  const { counts: unread, reload: reloadUnread } = useUnreadCounts('business');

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
    return groups[tab].filter(
      (a) =>
        (!employee || a.employee_name === employee) &&
        (!q || (a.profiles?.full_name ?? '').toLocaleLowerCase('tr-TR').includes(q) || a.booking_code.toLowerCase().includes(q) || a.service_name.toLocaleLowerCase('tr-TR').includes(q)),
    );
  }, [groups, tab, query, employee]);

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
          placeholder="Müşteri, hizmet veya rezervasyon kodu"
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
                  <OwnerApptRow key={a.id} appt={a} onOpen={setOpen} unread={unread.get(a.id) ?? 0} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <AppointmentDetailModal
        appt={open}
        onClose={closeModal}
        onMessagesRead={reloadUnread}
        onDone={() => {
          closeModal();
          reload();
        }}
      />
    </div>
  );
}
