import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CalendarPlus, CalendarX2, Check, RotateCcw, UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea, Toggle } from '@/components/ui/Field';
import { Avatar } from '@/components/ui/Brand';
import { Badge } from '@/components/ui/Badge';
import { ErrorState, Spinner } from '@/components/ui/Feedback';
import { useToast } from '@/contexts/ToastContext';
import { friendlyError } from '@/lib/errors';
import { addDays, dateKey, formatDateTime, formatDuration, formatTime, formatTRY, isoWeekday, keyLabel } from '@/lib/format';
import { formatTrPhone } from '@/lib/validation';
import type { Appointment, CustomerCard, Employee, Service, WorkingHours } from '@/lib/types';
import { useOwnerBusiness } from './OwnerContext';
import { customerName } from './ownerApi';
import {
  NOTE_PRIVACY_HINT,
  createBusinessAppointment,
  fetchCustomerDetail,
  fetchCustomerList,
  fetchFreeSlots,
  istanbulInstant,
  newRequestKey,
  phoneKey,
  rescheduleBusinessAppointment,
  type CreateAppointmentInput,
  type FreeSlot,
} from './ledgerApi';

/** Prefill for "+ Randevu" (from a calendar slot, a customer card or "Saati değiştir"). Times are Istanbul 'HH:mm'. */
export interface NewAppointmentPrefill {
  customerId?: string;
  employeeId?: string;
  serviceId?: string;
  date?: string;
  time?: string;
}

export interface NewAppointmentModalProps {
  open: boolean;
  onClose: () => void;
  /**
   * Called with the appointment id after a successful save (create or reschedule). The parent closes the sheet.
   * `completed`: a past visit was saved directly as completed (the parent may offer the payment step next).
   */
  onSaved: (appointmentId: string, info?: { completed: boolean }) => void;
  prefill?: NewAppointmentPrefill;
  /** Move this business-entered appointment instead of creating a new one (service and customer stay). */
  reschedule?: Appointment | null;
}

const FORM_ID = 'new-appointment-form';
const STEP = 15;
const PAST_DAYS = 30;
/** Used when platform_settings.max_booking_days cannot be read (same default as the server). */
const DEFAULT_FUTURE_DAYS = 60;
const TOO_EARLY_TEXT = 'Bitiş saati henüz gelmedi; cihaz saatinizi kontrol edin. “Tamamlandı olarak kaydet” kapatıldı; randevuyu onaylı olarak kaydedebilirsiniz.';
const MOVE_INACTIVE_TEXT = 'Bu randevunun hizmeti artık aktif değil; saati buradan değiştirilemiyor. Randevuyu iptal edip yeni bir randevu kaydedin.';
/** Answers that mean the chosen time is no longer possible: the time grid is reloaded. */
const SLOT_CODES = ['VEYRA_SLOT_TAKEN', 'VEYRA_SLOT_BLOCKED', 'VEYRA_OUTSIDE_HOURS', 'VEYRA_PAST_TIME', 'VEYRA_TOO_FAR'];

/**
 * "+ Randevu": the business enters an appointment itself (phone, WhatsApp, walk-in), or moves one of
 * its own entries to another time ("Saati değiştir", `reschedule`).
 */
export function NewAppointmentModal(props: NewAppointmentModalProps) {
  // Mounted only while open, so every opening starts from the prefill with a fresh request key.
  if (!props.open) return null;
  return <NewAppointmentSheet {...props} />;
}

// -------------------------------------------------------------------------------------------------

interface BaseData {
  services: Service[];
  employees: Employee[];
  hours: WorkingHours[];
  /** How many days ahead an appointment may be (the server's VEYRA_TOO_FAR limit). */
  maxBookingDays: number;
}

async function loadMaxBookingDays(): Promise<number> {
  try {
    const { data, error } = await supabase.from('platform_settings').select('max_booking_days').eq('id', 1).maybeSingle();
    if (error) throw error;
    const n = Number((data as { max_booking_days?: unknown } | null)?.max_booking_days);
    return Number.isInteger(n) && n >= 1 ? n : DEFAULT_FUTURE_DAYS;
  } catch (e) {
    console.error(e);
    return DEFAULT_FUTURE_DAYS;
  }
}

async function loadBase(businessId: string): Promise<BaseData> {
  const [services, employees, hours, maxBookingDays] = await Promise.all([
    supabase.from('services').select('*').eq('business_id', businessId).eq('is_active', true).order('sort_order').order('created_at'),
    supabase.from('employees').select('*, employee_services(service_id)').eq('business_id', businessId).eq('is_active', true).order('sort_order').order('created_at'),
    supabase.from('working_hours').select('*').eq('business_id', businessId),
    loadMaxBookingDays(),
  ]);
  if (services.error) throw services.error;
  if (employees.error) throw employees.error;
  if (hours.error) throw hours.error;
  return {
    services: (services.data ?? []) as Service[],
    employees: (employees.data ?? []) as Employee[],
    hours: (hours.data ?? []) as WorkingHours[],
    maxBookingDays,
  };
}

type Payload =
  | { kind: 'create'; input: Omit<CreateAppointmentInput, 'requestKey'> }
  | { kind: 'move'; appointmentId: string; employeeId: string; startsAt: string };

type Errors = Partial<Record<'customer' | 'name' | 'phone' | 'service' | 'date' | 'slot' | 'completed', string>>;

/** The VEYRA_* code of a server error, or null when the request may not have reached the server. */
function serverCode(err: unknown): string | null {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  return message.match(/VEYRA_[A-Z0-9_]+/)?.[0] ?? null;
}

/** friendlyError, with wording for the business where the shared text speaks to a customer. */
function ownerError(err: unknown, code: string | null): string {
  const text = friendlyError(err);
  if (code?.startsWith('VEYRA_LIMIT')) return 'Bugün için kayıt sınırına ulaşıldı. Yarın tekrar deneyin ya da destek ekibimize yazın.';
  if (code === 'VEYRA_BOOKING_CLOSED') return 'İşletmeniz şu anda randevu kaydedemiyor. Ayrıntı için destek ekibimize yazın.';
  if (code === 'VEYRA_SLOT_TAKEN') return 'Bu saat az önce doldu. Saatler yenilendi; başka bir saat seçin.';
  if (code === 'VEYRA_TOO_EARLY') return 'Bitiş saati henüz gelmedi; cihaz saatinizi kontrol edin.';
  return text;
}

const trLower = (s: string) => s.toLocaleLowerCase('tr-TR');
const isDateKey = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s: string | null | undefined): s is string => !!s && /^\d{2}:\d{2}$/.test(s);

function groupSlots(list: FreeSlot[]): [string, FreeSlot[]][] {
  const morning: FreeSlot[] = [];
  const afternoon: FreeSlot[] = [];
  const evening: FreeSlot[] = [];
  for (const s of list) {
    const hour = Number(formatTime(s.slot_start).slice(0, 2));
    (hour < 12 ? morning : hour < 17 ? afternoon : evening).push(s);
  }
  return (
    [
      ['Sabah', morning],
      ['Öğleden sonra', afternoon],
      ['Akşam', evening],
    ] as [string, FreeSlot[]][]
  ).filter(([, l]) => l.length);
}

function NewAppointmentSheet({ onClose, onSaved, prefill, reschedule }: NewAppointmentModalProps) {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const move = reschedule ?? null;
  const isMove = !!move;
  const today = useMemo(() => dateKey(), []);
  const tomorrow = addDays(today, 1);
  const minDate = addDays(today, -PAST_DAYS);

  const base = useAsync(() => loadBase(business.id), [business.id]);
  const customers = useAsync(async () => (isMove ? [] : fetchCustomerList(business.id)), [business.id, isMove]);
  // Nothing date-related is shown before base has loaded, so the platform limit is known when it matters.
  const maxDate = addDays(today, base.data?.maxBookingDays ?? DEFAULT_FUTURE_DAYS);
  const inRange = (d: string | null | undefined): d is string => isDateKey(d) && d >= minDate && d <= maxDate;

  // ---- form state -------------------------------------------------------------------------------
  // The prefilled day is checked against the range once the limit is known (see `date` below).
  const [initial] = useState((): { date: string; time: string | null } => {
    if (move) return { date: dateKey(new Date(move.starts_at)), time: null };
    const prefillDate = prefill?.date;
    if (prefillDate && !isDateKey(prefillDate)) return { date: today, time: null };
    return { date: prefillDate ?? today, time: isTime(prefill?.time) ? prefill.time : null };
  });
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [chosenId, setChosenId] = useState<string | null>(move ? null : (prefill?.customerId ?? null));
  // Phone key for which the owner answered "Farklı kişi, yeni kart" (the answer is tied to that number).
  const [confirmNewKey, setConfirmNewKey] = useState<string | null>(null);
  // Phone key the server reported as already on a card although the loaded list did not show it.
  const [serverMatchKey, setServerMatchKey] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState(prefill?.serviceId ?? '');
  const [employeeId, setEmployeeId] = useState(move?.employee_id ?? prefill?.employeeId ?? '');
  // null until the owner picks a day: the prefilled day when it is in range, otherwise today.
  const [pickedDate, setDate] = useState<string | null>(null);
  const date = pickedDate ?? (inRange(initial.date) ? initial.date : today);
  const [showPast, setShowPast] = useState(
    () => !!initial.time && initial.date === today && Date.parse(istanbulInstant(today, initial.time)) < Date.now() - 15 * 60_000,
  );
  const [slot, setSlot] = useState<string | null>(null);
  const wantTimeRef = useRef<string | null>(initial.time);
  const [prefillMiss, setPrefillMiss] = useState<string | null>(null);
  const [markCompleted, setMarkCompleted] = useState(true);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [errorTick, setErrorTick] = useState(0);
  const [busy, setBusy] = useState(false);
  // The last attempt got no answer: it may have been saved. Inputs stay locked and "Tekrar dene" resends the
  // same request with the same key, so the appointment is created at most once.
  const [uncertain, setUncertain] = useState(false);
  const [saved, setSaved] = useState(false);
  const [slotsNonce, setSlotsNonce] = useState(0);
  // `fatal`: retrying cannot help (the moved appointment's service is no longer active).
  const [slotState, setSlotState] = useState<{ loading: boolean; error: string; fatal?: boolean; list: FreeSlot[]; key: string }>({
    loading: false,
    error: '',
    list: [],
    key: '',
  });
  const keyRef = useRef(newRequestKey());
  const payloadRef = useRef<Payload | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const clearError = (k: keyof Errors) => setErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));

  // ---- service, employee, day -------------------------------------------------------------------
  const services = base.data?.services ?? [];
  const employees = base.data?.employees ?? [];
  const hours = base.data?.hours ?? [];
  const svcId = move ? (move.service_id ?? '') : services.some((s) => s.id === serviceId) ? serviceId : services.length === 1 ? services[0].id : '';
  const service = services.find((s) => s.id === svcId) ?? null;
  const duration = move ? Number(move.duration_minutes) : service ? Number(service.duration_minutes) : 0;
  const linked = svcId ? employees.filter((e) => (e.employee_services ?? []).some((l) => l.service_id === svcId)) : [];
  // '' = "Fark etmez". With a single employee for the service, that employee is chosen.
  const empId = linked.some((e) => e.id === employeeId) ? employeeId : linked.length === 1 ? linked[0].id : '';
  const dateValid = inRange(date);
  const dayHours = hours.find((h) => h.weekday === isoWeekday(date));
  const dayClosed = !!base.data && dateValid && (!dayHours || dayHours.is_closed);
  const includePast = showPast || date < today;
  const canFetch = !!base.data && !!svcId && linked.length > 0 && dateValid && !dayClosed;
  const fetchKey = canFetch ? [svcId, empId, date, includePast ? 1 : 0, slotsNonce].join('|') : '';

  useEffect(() => {
    if (!fetchKey) return;
    let active = true;
    setSlotState((s) => ({ ...s, loading: true, error: '', fatal: false }));
    fetchFreeSlots(business.id, svcId, empId || null, date, { step: STEP, includePast, exclude: reschedule?.id ?? null })
      .then((rows) => {
        if (!active) return;
        // "Fark etmez": one button per time, keeping the first employee the server listed for it.
        const seen = new Set<string>();
        const list = rows
          .filter((r) => (seen.has(r.slot_start) ? false : (seen.add(r.slot_start), true)))
          .sort((a, b) => Date.parse(a.slot_start) - Date.parse(b.slot_start));
        setSlotState({ loading: false, error: '', list, key: fetchKey });
        const want = wantTimeRef.current;
        if (want) {
          wantTimeRef.current = null;
          // The prefilled time belongs to the prefilled day only (that day may have been out of range).
          if (date === initial.date) {
            const hit = list.find((s) => formatTime(s.slot_start) === want);
            if (hit) setSlot(hit.slot_start);
            else setPrefillMiss(want);
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        // Moving an appointment whose service was deactivated: the server cannot list times for it.
        const inactive = isMove && serverCode(err) === 'VEYRA_NOT_FOUND';
        setSlotState({ loading: false, error: inactive ? MOVE_INACTIVE_TEXT : friendlyError(err), fatal: inactive, list: [], key: fetchKey });
      });
    return () => {
      active = false;
    };
    // fetchKey covers every input of the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey, business.id]);

  const slotList = slotState.key === fetchKey ? slotState.list : [];
  const slotsLoading = !!fetchKey && (slotState.loading || slotState.key !== fetchKey);
  const selected = slot ? (slotList.find((s) => s.slot_start === slot) ?? null) : null;
  const submitEmployeeId = empId || selected?.employee_id || '';
  const submitEmployee = employees.find((e) => e.id === submitEmployeeId) ?? null;
  const startMs = selected ? Date.parse(selected.slot_start) : NaN;
  const endMs = startMs + duration * 60_000;
  const pastEnd = !!selected && endMs <= Date.now();

  // ---- customer ---------------------------------------------------------------------------------
  const cards = (customers.data ?? []).filter((c) => !c.erased);
  // A preselected card (from a customer card) that the capped list does not contain, or a list that failed:
  // load that one card. Never fall back to the new-customer form without the owner choosing it.
  const listSettled = !!customers.data || !!customers.error;
  const inList = !!chosenId && cards.some((c) => c.id === chosenId);
  const detailId = !move && chosenId && listSettled && !inList ? chosenId : null;
  const detail = useAsync(async () => (detailId ? (await fetchCustomerDetail(detailId)).customer : null), [detailId]);
  const detailCard = detailId && detail.data && detail.data.id === detailId && !detail.data.erased ? detail.data : null;
  const chosen = chosenId ? (cards.find((c) => c.id === chosenId) ?? detailCard) : null;
  const detailPending = !!detailId && (detail.loading || (!detail.error && detail.data?.id !== detailId));
  const chosenLoading = !!chosenId && !chosen && (!listSettled || detailPending);
  const chosenFailed = !!chosenId && !chosen && !chosenLoading;
  const digits = phone.replace(/\D/g, '');
  const fullKey = digits.length === 11 ? phoneKey(phone) : null;
  const prefix = digits.replace(/^0/, '');
  const matched = !move && !chosen && fullKey ? cards.filter((c) => c.phone_key === fullKey) : [];
  const matchShown = !move && !chosen && !chosenLoading && !chosenFailed && !!fullKey && (matched.length > 0 || serverMatchKey === fullKey);
  const confirmedNew = matchShown && confirmNewKey === fullKey;
  const choicePending = matchShown && !confirmedNew;
  const query = trLower(name.trim());
  const suggestions =
    move || chosen || chosenLoading || chosenFailed || matched.length > 0
      ? []
      : cards
          .map((c) => ({ c, byPhone: prefix.length >= 3 && !!c.phone_key?.startsWith(prefix) }))
          .filter(({ c, byPhone }) => byPhone || (query.length >= 2 && trLower(c.name).includes(query)))
          .sort((a, b) => Number(b.byPhone) - Number(a.byPhone))
          .slice(0, 5)
          .map(({ c }) => c);

  const pickCard = (c: CustomerCard) => {
    setChosenId(c.id);
    setConfirmNewKey(null);
    setServerMatchKey(null);
    setErrors((e) => ({ ...e, customer: undefined, name: undefined, phone: undefined }));
  };

  // Bring the first problem into view (the sheet scrolls; the error may be far from the button).
  useEffect(() => {
    if (!errorTick) return;
    bodyRef.current?.querySelector('[aria-invalid="true"], [data-field-error]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [errorTick]);

  // ---- submit -----------------------------------------------------------------------------------
  const validate = (): Errors => {
    const e: Errors = {};
    if (move) {
      if (!move.service_id) e.service = 'Bu randevunun hizmeti silinmiş; saati değiştirilemez.';
    } else {
      if (chosenLoading) e.customer = 'Müşteri bilgisi yükleniyor, birazdan tekrar deneyin.';
      else if (chosenFailed) e.customer = 'Müşteri bilgisi yüklenemedi. Tekrar deneyin ya da başka müşteri seçin.';
      else if (!chosen) {
        if (name.trim().length < 2) e.name = 'Müşterinin adını yazın (en az 2 harf).';
        if (digits.length > 0 && digits.length !== 11) e.phone = 'Telefon numarasını eksiksiz yazın: 0532 123 45 67';
        if (choicePending) e.customer = 'Bu numara kayıtlı. “Bu müşteri” ya da “Farklı kişi, yeni kart” seçin.';
      }
      if (!svcId) e.service = 'Hizmet seçin.';
      else if (base.data && linked.length === 0) e.service = 'Bu hizmeti veren çalışan yok; başka bir hizmet seçin.';
    }
    if (!svcId || linked.length === 0) return e;
    if (!dateValid) e.date = `Tarih ${keyLabel(minDate, { day: 'numeric', month: 'long' })} ile ${keyLabel(maxDate, { day: 'numeric', month: 'long' })} arasında olmalı.`;
    else if (dayClosed) e.slot = 'Bu gün kapalı; başka bir gün seçin.';
    else if (!selected) e.slot = 'Saat seçin.';
    return e;
  };

  const buildPayload = (): Payload | null => {
    if (!selected || !submitEmployeeId) return null;
    if (move) return { kind: 'move', appointmentId: move.id, employeeId: submitEmployeeId, startsAt: selected.slot_start };
    return {
      kind: 'create',
      input: {
        businessId: business.id,
        serviceId: svcId,
        employeeId: submitEmployeeId,
        startsAt: selected.slot_start,
        customerId: chosen?.id ?? null,
        customerName: chosen ? undefined : name.trim(),
        customerPhone: chosen || !digits ? undefined : phone.trim(),
        note: note.trim(),
        confirmNew: !chosen && confirmedNew,
        completed: pastEnd && markCompleted,
      },
    };
  };

  const afterServerError = (code: string) => {
    if (SLOT_CODES.includes(code)) {
      setSlot(null);
      setSlotsNonce((n) => n + 1);
      setErrors((e) => ({ ...e, slot: 'Bu saat artık uygun değil. Listeden başka bir saat seçin.' }));
      setErrorTick((t) => t + 1);
    } else if (code === 'VEYRA_CUSTOMER_MATCH') {
      // Our customer list was out of date: reload it and ask the same question as for a known number.
      setServerMatchKey(fullKey);
      setConfirmNewKey(null);
      void customers.reload();
      setErrors((e) => ({ ...e, customer: 'Bu numara kayıtlı bir müşteriye ait. Kayıtlı müşteriyi seçin ya da “Farklı kişi, yeni kart” deyin.' }));
      setErrorTick((t) => t + 1);
    } else if (code === 'VEYRA_NOT_FOUND') {
      // A service, employee or customer card changed meanwhile.
      void base.reload();
      if (!move) void customers.reload();
      setSlot(null);
      setSlotsNonce((n) => n + 1);
    } else if (code === 'VEYRA_TOO_EARLY') {
      // The device clock is ahead of the server: the visit has not ended yet, so it cannot be saved as completed.
      setMarkCompleted(false);
      setErrors((e) => ({ ...e, completed: TOO_EARLY_TEXT }));
      setErrorTick((t) => t + 1);
    }
  };

  const submit = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (busy || saved) return;
    let payload = uncertain ? payloadRef.current : null;
    if (!payload) {
      const errs = validate();
      setErrors(errs);
      if (Object.keys(errs).length) {
        setErrorTick((t) => t + 1);
        return;
      }
      payload = buildPayload();
      if (!payload) return;
      payloadRef.current = payload;
    }
    setBusy(true);
    let id: string;
    try {
      if (payload.kind === 'move') {
        await rescheduleBusinessAppointment(payload.appointmentId, payload.employeeId, payload.startsAt, keyRef.current);
        id = payload.appointmentId;
      } else {
        id = await createBusinessAppointment({ ...payload.input, requestKey: keyRef.current });
      }
    } catch (err) {
      setBusy(false);
      const code = serverCode(err);
      toast(ownerError(err, code), 'error');
      if (!code) {
        setUncertain(true);
        return;
      }
      // A definite answer: nothing was saved. Unlock and use a new key for the next attempt.
      keyRef.current = newRequestKey();
      payloadRef.current = null;
      setUncertain(false);
      afterServerError(code);
      return;
    }
    keyRef.current = newRequestKey();
    payloadRef.current = null;
    setUncertain(false);
    setBusy(false);
    setSaved(true);
    toast(move ? 'Randevu saati değiştirildi' : 'Randevu kaydedildi', 'success');
    onSaved(id, { completed: payload.kind === 'create' && !!payload.input.completed });
  };

  // ---- render -----------------------------------------------------------------------------------
  const locked = busy || uncertain || saved;
  // Not while the request runs (its answer would be lost with the sheet); parents reload on close.
  const close = () => {
    if (!busy) onClose();
  };
  // A move needs the original service and an employee who still offers it.
  const moveBlocked = !!move && !!base.data && (!move.service_id || linked.length === 0);
  const formReady = !!base.data && (isMove || services.length > 0) && !moveBlocked;
  const primaryLabel = uncertain ? 'Tekrar dene' : move ? 'Saati değiştir' : confirmedNew ? 'Yeni kartla kaydet' : 'Randevuyu kaydet';
  const goTo = (to: string, label: string) => (
    <Link to={to} onClick={onClose} className="inline-flex min-h-10 items-center text-sm font-medium text-gold-400 underline-offset-2 hover:text-gold-300 hover:underline">
      {label} →
    </Link>
  );

  let body: ReactNode;
  if (!base.data && base.loading) {
    body = (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  } else if (!base.data) {
    body = <ErrorState onRetry={base.reload} error={base.error} />;
  } else if (!isMove && services.length === 0) {
    body = (
      <Notice icon={<CalendarX2 className="h-5 w-5" />} title="Önce hizmet ekleyin" action={goTo('/isletme/hizmetler', 'Hizmetlere git')}>
        Randevu kaydetmek için en az bir aktif hizmetiniz olmalı.
      </Notice>
    );
  } else {
    body = (
      <form id={FORM_ID} noValidate onSubmit={submit}>
        <fieldset disabled={locked} className="min-w-0 space-y-6">
          {move ? (
            <dl className="grid gap-3 rounded-xl border border-line bg-ink/40 p-4 text-sm">
              <SummaryRow label="Müşteri" value={customerName(move)} />
              <SummaryRow label="Hizmet" value={`${move.service_name} · ${formatDuration(Number(move.duration_minutes))}`} />
              <SummaryRow label="Şu anki saat" value={`${formatDateTime(move.starts_at)} · ${move.employee_name}`} />
            </dl>
          ) : (
            <section className="space-y-3" aria-labelledby="appt-customer-h">
              <h3 id="appt-customer-h" className="text-[13px] font-medium text-mist">
                Müşteri
              </h3>
              {chosen ? (
                <CardChip
                  card={chosen}
                  onChange={() => {
                    setChosenId(null);
                    clearError('customer');
                  }}
                />
              ) : chosenLoading ? (
                <div className="skeleton h-16" />
              ) : chosenFailed ? (
                <div className="space-y-3 rounded-xl border border-error-500/30 bg-error-500/5 p-3.5 text-sm text-error-300">
                  <p>Müşteri bilgisi yüklenemedi.</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="dark"
                      onClick={() => {
                        if (!customers.data) void customers.reload();
                        if (detailId) void detail.reload();
                      }}
                    >
                      Tekrar dene
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setChosenId(null)}>
                      Başka müşteri
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      label="Telefon (isteğe bağlı)"
                      name="appt-customer-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="off"
                      placeholder="0532 123 45 67"
                      value={phone}
                      onChange={(e) => {
                        setPhone(formatTrPhone(e.target.value));
                        clearError('phone');
                        clearError('customer');
                      }}
                      error={errors.phone}
                    />
                    <Input
                      label="Ad soyad"
                      name="appt-customer-name"
                      autoComplete="off"
                      maxLength={120}
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        clearError('name');
                      }}
                      error={errors.name}
                    />
                  </div>

                  {matchShown && (
                    <div role="group" aria-labelledby="appt-match-h" className="rounded-xl border border-warning-500/30 bg-warning-500/10 p-3.5">
                      <p id="appt-match-h" className="text-sm font-medium text-warning-300">
                        {matched.length ? `Bu numara kayıtlı: ${matched.map((c) => c.name).join(', ')}` : 'Bu numara kayıtlı bir müşteriye ait.'}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-mist-2">
                        Aynı kişiyse kayıtlı müşteriyi seçin. Farklı biriyse yeni bir müşteri kartı açılır; kartlar birleştirilmez.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {matched.slice(0, 3).map((c) => (
                          <Button key={c.id} type="button" icon={<Check className="h-4 w-4" />} onClick={() => pickCard(c)}>
                            {matched.length > 1 ? c.name : 'Bu müşteri'}
                          </Button>
                        ))}
                        <Button
                          type="button"
                          variant={confirmedNew ? 'dark' : 'outline'}
                          aria-pressed={confirmedNew}
                          icon={confirmedNew ? <Check className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
                          onClick={() => {
                            setConfirmNewKey(fullKey);
                            clearError('customer');
                          }}
                        >
                          Farklı kişi, yeni kart
                        </Button>
                      </div>
                      {confirmedNew && (
                        <p className="mt-2 text-xs text-mist">
                          Yeni müşteri kartı açılacak.{' '}
                          <button type="button" onClick={() => setConfirmNewKey(null)} className="min-h-10 font-medium text-white underline underline-offset-2">
                            Geri al
                          </button>
                        </p>
                      )}
                      {!matched.length && <p className="mt-2 text-xs text-mist-2">Kayıtlı müşteriyi seçmek için adını yazıp aşağıdaki listeden seçin.</p>}
                    </div>
                  )}

                  {suggestions.length > 0 && (
                    <div className="overflow-hidden rounded-xl border border-line">
                      <p className="border-b border-line-soft bg-coal-2 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-mist-2">
                        Kayıtlı müşteriler
                      </p>
                      <ul className="divide-y divide-line-soft">
                        {suggestions.map((c) => (
                          <li key={c.id}>
                            <button
                              type="button"
                              onClick={() => pickCard(c)}
                              className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.03] disabled:opacity-60"
                            >
                              <Avatar name={c.name} size="h-8 w-8 text-xs" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm text-white">{c.name}</span>
                                <span className="block truncate text-xs text-mist-2">
                                  {c.phone || 'Telefon yok'}
                                  {c.visits > 0 ? ` · ${c.visits} ziyaret` : ''}
                                </span>
                              </span>
                              {c.is_rango && <Badge tone="gold">Rango</Badge>}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {!!customers.error && !customers.data && (
                    <p className="text-xs text-mist-2">
                      Kayıtlı müşteriler yüklenemedi; yeni müşteri yine de kaydedilebilir.{' '}
                      <button type="button" onClick={() => void customers.reload()} className="min-h-10 font-medium text-white underline underline-offset-2">
                        Tekrar dene
                      </button>
                    </p>
                  )}
                </>
              )}
              {errors.customer && <FieldError>{errors.customer}</FieldError>}
            </section>
          )}

          {!move && (
            <Select
              label="Hizmet"
              name="appt-service"
              value={svcId}
              onChange={(e) => {
                setServiceId(e.target.value);
                setSlot(null);
                setPrefillMiss(null);
                clearError('service');
                clearError('slot');
              }}
              error={errors.service}
            >
              {!svcId && (
                <option value="" disabled>
                  Hizmet seçin
                </option>
              )}
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {formatDuration(Number(s.duration_minutes))} · {formatTRY(s.price)}
                </option>
              ))}
            </Select>
          )}

          {move && !move.service_id ? (
            <Notice icon={<CalendarX2 className="h-5 w-5" />} title="Saat değiştirilemiyor">
              Bu randevunun hizmeti silinmiş. Randevuyu iptal edip yeni bir randevu kaydedin.
            </Notice>
          ) : (
            svcId && (
              <>
                {linked.length === 0 ? (
                  <Notice icon={<CalendarX2 className="h-5 w-5" />} title="Bu hizmeti veren çalışan yok" action={goTo('/isletme/calisanlar', 'Çalışanlara git')}>
                    Çalışanlar sayfasında bu hizmeti en az bir çalışana atayın.
                  </Notice>
                ) : (
                  <Select
                    label="Çalışan"
                    name="appt-employee"
                    value={empId}
                    onChange={(e) => {
                      setEmployeeId(e.target.value);
                      setSlot(null);
                      setPrefillMiss(null);
                      clearError('slot');
                    }}
                  >
                    <option value="">Fark etmez</option>
                    {linked.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.full_name}
                      </option>
                    ))}
                  </Select>
                )}

                {linked.length > 0 && (
                  <section className="space-y-1.5" aria-labelledby="appt-date-h">
                    <h3 id="appt-date-h" className="text-[13px] font-medium text-mist">
                      Tarih
                    </h3>
                    <div className="flex gap-2">
                      {[
                        { key: today, label: 'Bugün' },
                        { key: tomorrow, label: 'Yarın' },
                      ].map((d) => (
                        <button
                          key={d.key}
                          type="button"
                          aria-pressed={date === d.key}
                          onClick={() => {
                            setDate(d.key);
                            setSlot(null);
                            setPrefillMiss(null);
                            clearError('date');
                            clearError('slot');
                          }}
                          className={`h-12 shrink-0 rounded-xl border px-3.5 text-sm font-medium transition-colors disabled:opacity-60 ${
                            date === d.key ? 'border-gold-500 bg-primary text-primary-fg' : 'border-line bg-coal text-white hover:border-white/30'
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                      <div className="min-w-0 flex-1">
                        <Input
                          type="date"
                          name="appt-date"
                          aria-label="Tarih seç"
                          aria-invalid={errors.date ? true : undefined}
                          min={minDate}
                          max={maxDate}
                          value={date}
                          onChange={(e) => {
                            if (!e.target.value) return;
                            setDate(e.target.value);
                            setSlot(null);
                            setPrefillMiss(null);
                            clearError('date');
                            clearError('slot');
                          }}
                        />
                      </div>
                    </div>
                    {errors.date ? (
                      <FieldError>{errors.date}</FieldError>
                    ) : (
                      dateValid && <p className="text-xs text-mist-2">{keyLabel(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
                    )}
                  </section>
                )}

                {linked.length > 0 && dateValid && (
                  <section className="space-y-3" aria-labelledby="appt-time-h">
                    <h3 id="appt-time-h" className="text-[13px] font-medium text-mist">
                      Saat
                    </h3>
                    {date === today && !dayClosed && (
                      <Toggle
                        checked={showPast}
                        onChange={(v) => {
                          setShowPast(v);
                          clearError('slot');
                        }}
                        label="Geçmiş saatleri göster"
                        description="Gelmiş ama henüz kaydedilmemiş randevular için"
                      />
                    )}
                    {dayClosed ? (
                      <Notice
                        icon={<CalendarX2 className="h-5 w-5" />}
                        title={hours.length ? 'Bu gün kapalı' : 'Çalışma saatleri tanımlanmamış'}
                        action={goTo('/isletme/saatler', 'Çalışma saatleri')}
                      >
                        Başka bir gün seçin ya da çalışma saatlerinizi düzenleyin.
                      </Notice>
                    ) : slotsLoading ? (
                      <div className="flex justify-center py-8">
                        <Spinner />
                      </div>
                    ) : slotState.error ? (
                      <div className="space-y-3 rounded-xl border border-error-500/30 bg-error-500/5 p-3.5">
                        <p className="text-sm text-error-300">{slotState.error}</p>
                        {!slotState.fatal && (
                          <Button type="button" variant="dark" onClick={() => setSlotsNonce((n) => n + 1)}>
                            Tekrar dene
                          </Button>
                        )}
                      </div>
                    ) : !slotList.length ? (
                      <Notice icon={<CalendarClock className="h-5 w-5" />} title="Bu gün için boş saat yok">
                        {date === today && !showPast
                          ? 'Başka bir gün ya da çalışan seçin. Geçmiş bir saati kaydetmek için “Geçmiş saatleri göster”i açın.'
                          : 'Başka bir gün ya da çalışan seçin.'}
                      </Notice>
                    ) : (
                      <div className="space-y-4">
                        {groupSlots(slotList).map(([label, list]) => (
                          <div key={label}>
                            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-mist-2">{label}</p>
                            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                              {list.map((s) => {
                                const on = s.slot_start === slot;
                                return (
                                  <button
                                    key={s.slot_start}
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => {
                                      setSlot(s.slot_start);
                                      setPrefillMiss(null);
                                      clearError('slot');
                                    }}
                                    className={`h-11 rounded-xl border text-sm font-medium tabular-nums transition-colors disabled:opacity-60 ${
                                      on ? 'border-gold-500 bg-primary text-primary-fg' : 'border-line bg-coal text-white hover:border-white/30'
                                    }`}
                                  >
                                    {formatTime(s.slot_start)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {prefillMiss && !selected && !slotsLoading && (
                      <p className="text-xs text-mist-2">{prefillMiss} bu seçim için uygun değil; listeden başka bir saat seçin.</p>
                    )}
                    {selected && (
                      <p className="text-xs text-mist-2">
                        Seçilen:{' '}
                        <span className="font-medium tabular-nums text-white">
                          {formatTime(selected.slot_start)}–{formatTime(new Date(endMs).toISOString())}
                        </span>
                        {submitEmployee && ` · ${submitEmployee.full_name}`}
                        {!empId && submitEmployee && ' (müsait olan çalışan)'}
                      </p>
                    )}
                    {errors.slot && <FieldError>{errors.slot}</FieldError>}
                  </section>
                )}
              </>
            )
          )}

          {!move && pastEnd && (
            <div className="space-y-1.5">
              <Toggle
                checked={markCompleted}
                onChange={(v) => {
                  setMarkCompleted(v);
                  clearError('completed');
                }}
                label="Tamamlandı olarak kaydet"
                description={
                  markCompleted
                    ? 'Saati geçmiş bir randevu: tamamlanmış olarak kaydedilir.'
                    : 'Onaylı olarak kaydedilir; daha sonra “Tamamlandı” ile kapatabilirsiniz.'
                }
              />
              {errors.completed && <FieldError>{errors.completed}</FieldError>}
            </div>
          )}

          {!move && (
            <Textarea
              label="Not (isteğe bağlı)"
              name="appt-note"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              hint={NOTE_PRIVACY_HINT}
            />
          )}

          {uncertain && (
            <p role="status" className="rounded-xl border border-warning-500/30 bg-warning-500/10 px-4 py-3 text-xs leading-relaxed text-warning-300">
              Sunucudan yanıt alınamadı; randevunun kaydedilip kaydedilmediği belli değil. &quot;Tekrar dene&quot; aynı randevuyu ikinci kez
              oluşturmaz, bu yüzden bilgiler kilitli.
            </p>
          )}
        </fieldset>
      </form>
    );
  }

  return (
    <Modal
      open
      onClose={close}
      title={move ? 'Saati değiştir' : 'Yeni randevu'}
      subtitle={move ? `${customerName(move)} · ${move.service_name}` : 'Telefon, WhatsApp veya kapıdan gelen müşteri'}
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={close}>
            {formReady && !saved ? 'Vazgeç' : 'Kapat'}
          </Button>
          {formReady && !saved && (
            <Button
              type="submit"
              form={FORM_ID}
              loading={busy}
              icon={uncertain ? <RotateCcw className="h-4 w-4" /> : move ? <CalendarClock className="h-4 w-4" /> : <CalendarPlus className="h-4 w-4" />}
            >
              {primaryLabel}
            </Button>
          )}
        </div>
      }
    >
      <div ref={bodyRef}>{body}</div>
    </Modal>
  );
}

// -------------------------------------------------------------------------------------------------

function FieldError({ children }: { children: ReactNode }) {
  return (
    <p data-field-error className="text-xs text-error-300" role="alert">
      {children}
    </p>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-mist-2">{label}</dt>
      <dd className="min-w-0 break-words text-white">{value}</dd>
    </div>
  );
}

function Notice({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-xl border border-dashed border-line bg-ink/40 p-4">
      <span className="mt-0.5 shrink-0 text-mist-2">{icon}</span>
      <div className="min-w-0">
        <p className="text-sm font-medium text-white">{title}</p>
        <p className="mt-1 text-xs leading-relaxed text-mist-2">{children}</p>
        {action && <div className="mt-1">{action}</div>}
      </div>
    </div>
  );
}

function CardChip({ card, onChange }: { card: CustomerCard; onChange: () => void }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-ink/40 p-3">
      <Avatar name={card.name} />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-white">{card.name}</span>
          {card.is_rango && <Badge tone="gold">Rango</Badge>}
        </p>
        <p className="truncate text-xs text-mist-2">
          {card.phone || 'Telefon kayıtlı değil'}
          {card.visits > 0 ? ` · ${card.visits} ziyaret` : ''}
        </p>
      </div>
      <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={onChange}>
        Değiştir
      </Button>
    </div>
  );
}
