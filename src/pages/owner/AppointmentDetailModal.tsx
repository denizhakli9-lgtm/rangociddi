import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Ban, Banknote, CalendarClock, Check, CheckCircle2, Mail, Phone, RotateCcw, Trash2, Undo2, UserX, X } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Textarea, Toggle } from '@/components/ui/Field';
import { AppointmentStatusBadge, Badge, CollectionBadge, PaymentStatusBadge, SourceBadge, TestBadge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Brand';
import { addDays, dateKey, formatDate, formatDuration, formatTime, formatTRY, keyLabel, toKurus } from '@/lib/format';
import { friendlyError } from '@/lib/errors';
import { useToast } from '@/contexts/ToastContext';
import type { Appointment, ApptExtra, CollectionEntry } from '@/lib/types';
import { awaitsOwnerDecision, customerName, fetchOwnerAppointment, isTestPayment, ownerCancel, runOwnerAction, type OwnerAction } from './ownerApi';
import { DEPOSIT_LABEL, newRequestKey, recordCollection, recordRefund, voidLedgerEntry } from './ledgerApi';
import { useOwnerBusiness } from './OwnerContext';
import { NewAppointmentModal } from './NewAppointmentModal';
import { CollectionText, MoneyFields, MoneyNotice, VoidConfirm, type MoneyDraft, type MoneyErrors } from './PaymentForms';
import { parseTrNumber } from './number';
import { AppointmentChat } from '@/components/AppointmentChat';
import { canMessage, hasChat } from '@/lib/appointmentMessages';
import { depositPayment } from '@/lib/demo';

const ACTION_DONE: Record<OwnerAction, string> = {
  approve: 'Randevu onaylandı.',
  reject: 'Randevu onaylanmadı, kapora iadesi başlatıldı.',
  complete: 'Randevu tamamlandı olarak işaretlendi.',
  no_show: 'Müşteri gelmedi olarak işaretlendi.',
};

/** Statuses for which the server accepts a salon collection (business_record_collection). */
const MONEY_STATUSES = ['confirmed', 'completed', 'no_show'];
const MAX_AMOUNT = 1_000_000;
const MONEY_FORM_ID = 'appt-money-form';

/**
 * What the sheet shows besides the appointment itself. Every mode is in place: the footer swaps, no
 * second modal is ever opened on top of this one.
 */
type Mode =
  | { kind: 'none' }
  | { kind: 'decline' }
  | { kind: 'cancel' }
  | { kind: 'pay'; afterComplete: boolean; allowOver: boolean }
  | { kind: 'refund'; collection: CollectionEntry }
  | { kind: 'void'; collection: CollectionEntry };

const NONE: Mode = { kind: 'none' };

/** The VEYRA_* code of a server error, or null when the request may not have reached the server. */
function serverCode(err: unknown): string | null {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  return message.match(/VEYRA_[A-Z0-9_]+/)?.[0] ?? null;
}

/** Amount as the owner would type it ("1250", "1250,50"), for prefilled inputs. */
function amountText(n: number): string {
  const k = Math.max(0, toKurus(n));
  return k % 100 === 0 ? String(k / 100) : `${Math.floor(k / 100)},${String(k % 100).padStart(2, '0')}`;
}

function refundableOf(c: Pick<CollectionEntry, 'amount' | 'refunded'>): number {
  return Math.max(0, toKurus(c.amount) - toKurus(c.refunded)) / 100;
}

function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

function longDate(key: string): string {
  return keyLabel(key, { day: 'numeric', month: 'long', year: 'numeric' });
}

function validateDraft(d: MoneyDraft, o: { kind: 'pay' | 'refund'; min?: string; max: string; maxAmount?: number }): { errors: MoneyErrors; amount: number | null } {
  const errors: MoneyErrors = {};
  const amount = parseTrNumber(d.amount);
  if (amount == null || amount <= 0) errors.amount = 'Geçerli bir tutar girin.';
  else if (amount > MAX_AMOUNT) errors.amount = `Tutar en fazla ${formatTRY(MAX_AMOUNT)} olabilir.`;
  else if (o.maxAmount != null && toKurus(amount) > toKurus(o.maxAmount)) errors.amount = `En fazla ${formatTRY(o.maxAmount)} iade edilebilir.`;
  if (!d.method) errors.method = o.kind === 'pay' ? 'Ödeme yöntemini seçin.' : 'İade yöntemini seçin.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) errors.date = 'Tarih seçin.';
  else if (d.date > o.max) errors.date = 'Tarih bugünden ileri olamaz.';
  else if (o.min && d.date < o.min) errors.date = `Tarih ${longDate(o.min)} tarihinden önce olamaz.`;
  return { errors, amount };
}

export function AppointmentDetailModal({
  appt,
  onClose,
  onDone,
  onMessagesRead,
  onChanged,
}: {
  appt: Appointment | null;
  onClose: () => void;
  /** Close and reload the list (after a status change). */
  onDone: () => void;
  /** Called when the customer's messages were marked read, so unread badges can refresh. */
  onMessagesRead?: () => void;
  /** Data changed (a payment, refund or deletion) but the sheet stays open: parents reload their list. */
  onChanged?: () => void;
}) {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(NONE);
  const [reason, setReason] = useState('');
  const [refundOnCancel, setRefundOnCancel] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  // A fresher copy of the open appointment, loaded here after a money action. Used only while the
  // parent still passes the same object it had when we loaded it; a new object from the parent wins.
  const [override, setOverride] = useState<{ base: Appointment | null; value: Appointment } | null>(null);
  // In-place payment / refund / delete forms.
  const [draft, setDraft] = useState<MoneyDraft>({ amount: '', method: null, date: '' });
  const [errors, setErrors] = useState<MoneyErrors>({});
  const [uncertain, setUncertain] = useState(false);
  const [overConfirm, setOverConfirm] = useState(false);
  const [overAccepted, setOverAccepted] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const keyRef = useRef(newRequestKey());
  const cancelRefundKeys = useRef(new Map<string, string>());
  const idRef = useRef<string | null>(appt?.id ?? null);
  const propRef = useRef<Appointment | null>(appt);
  const dirtyRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    propRef.current = appt;
  }, [appt]);

  useEffect(() => {
    idRef.current = appt?.id ?? null;
    setMode(NONE);
    setReason('');
    setRefundOnCancel(false);
    setRescheduling(false);
    setOverride(null);
    setErrors({});
    setUncertain(false);
    setOverConfirm(false);
    setOverAccepted(false);
    setVoidReason('');
    dirtyRef.current = false;
    cancelRefundKeys.current = new Map();
  }, [appt?.id]);

  // The cancel/decline reason box sits below the details: bring it into view when it opens.
  useEffect(() => {
    if (mode.kind === 'cancel' || mode.kind === 'decline') panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [mode.kind]);

  useEffect(() => {
    if (overConfirm || uncertain) noticeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [overConfirm, uncertain]);

  if (!appt) return null;
  const a: Appointment = override && override.value.id === appt.id && override.base === appt ? override.value : appt;

  if (rescheduling) {
    return (
      <NewAppointmentModal
        open
        reschedule={a}
        onClose={() => setRescheduling(false)}
        onSaved={() => {
          setRescheduling(false);
          onDone();
        }}
      />
    );
  }

  const x: ApptExtra | undefined = a.extra;
  const source = a.source ?? x?.source ?? 'rango';
  const isBusiness = source === 'business';
  const today = dateKey();
  const started = new Date(a.starts_at).getTime() <= Date.now();
  const payment = depositPayment(a.payments);
  const testPayment = x ? x.deposit_state === 'test' : isTestPayment(payment);
  // Paid and confirmed automatically: the business has not said yes or no yet.
  const autoConfirmed = awaitsOwnerDecision(a);
  const canDecline = a.status === 'pending_approval' || autoConfirmed;
  // Rango bookings: once the start time has passed, a confirmed visit is closed with "Tamamlandı"/"Gelmedi"
  // and a pending request with "Onaylamıyorum" (which refunds); where the business can still decline,
  // that takes the place of a plain cancel. The business's own entries can be cancelled while confirmed,
  // also after the start (a walk-in entered by mistake must not keep blocking the employee).
  const canCancel = isBusiness
    ? a.status === 'confirmed'
    : ['pending_payment', 'pending_approval', 'confirmed'].includes(a.status) && !started && !canDecline;
  const canReschedule = isBusiness && a.status === 'confirmed';
  const moneyStatus = MONEY_STATUSES.includes(a.status);
  const due = x ? Number(x.due_at_business) : 0;
  const canPay = !!x && moneyStatus && due > 0;
  const canPayExtra = !!x && moneyStatus && due <= 0;
  const payInFooter = canPay && (a.status === 'completed' || a.status === 'no_show');
  const collections = x?.collections ?? [];
  const netCollected = x ? Number(x.collected_net) : 0;
  const name = customerName(a);
  const phone = x?.customer_phone ?? a.profiles?.phone ?? null;
  const email = x?.customer_email ?? a.profiles?.email ?? null;
  const locked = !!busy || uncertain;
  const formCollection = mode.kind === 'refund' || mode.kind === 'void' ? (collections.find((c) => c.id === mode.collection.id) ?? mode.collection) : null;

  // ---------------------------------------------------------------------------------------------
  // Data refresh after a change that keeps the sheet open.

  const refresh = async (id: string): Promise<Appointment | null> => {
    try {
      const fresh = await fetchOwnerAppointment(business.id, id);
      if (fresh && idRef.current === id) setOverride({ base: propRef.current, value: fresh });
      return fresh;
    } catch (e) {
      console.error(e);
      return null;
    }
  };

  const resetForm = () => {
    setErrors({});
    setUncertain(false);
    setOverConfirm(false);
    setOverAccepted(false);
  };

  const finishMoney = async (id: string) => {
    dirtyRef.current = true;
    await refresh(id);
    onChanged?.();
    if (idRef.current === id) {
      setMode(NONE);
      resetForm();
    }
  };

  // Without onChanged the parent list is only reloaded by onDone: use it when something changed here.
  const handleClose = () => (dirtyRef.current && !onChanged ? onDone() : onClose());

  // ---------------------------------------------------------------------------------------------
  // Status actions (existing behaviour).

  const openPay = (base: Appointment, opts: { afterComplete?: boolean; allowOver?: boolean } = {}) => {
    const d = base.extra ? Number(base.extra.due_at_business) : 0;
    keyRef.current = newRequestKey();
    setDraft({ amount: d > 0 && !opts.allowOver ? amountText(d) : '', method: null, date: dateKey() });
    resetForm();
    setMode({ kind: 'pay', afterComplete: !!opts.afterComplete, allowOver: !!opts.allowOver });
  };

  const act = async (action: OwnerAction, note = '') => {
    const id = a.id;
    setBusy(action);
    try {
      await runOwnerAction(id, action, note);
    } catch (e) {
      toast(friendlyError(e), 'error');
      setBusy(null);
      return;
    }
    toast(
      action === 'reject' && testPayment
        ? 'Randevu onaylanmadı. Kapora test ödemesi olduğu için müşterinin kartından tahsilat yapılmamıştı.'
        : action === 'approve' && autoConfirmed
          ? 'Onayınız kaydedildi.'
          : ACTION_DONE[action],
      'success',
    );
    if (action === 'complete') {
      // Something is still to be collected at the salon: stay open and ask for it right away.
      const fresh = await refresh(id);
      const freshDue = fresh?.extra ? Number(fresh.extra.due_at_business) : 0;
      if (fresh && idRef.current === id && fresh.status === 'completed' && freshDue > 0) {
        dirtyRef.current = true;
        onChanged?.();
        setBusy(null);
        openPay(fresh, { afterComplete: true });
        return;
      }
    }
    setBusy(null);
    onDone();
  };

  const enterCancel = () => {
    setReason('');
    setRefundOnCancel(false);
    setMode({ kind: 'cancel' });
  };

  const cancel = async () => {
    const r = reason.trim();
    if (!isBusiness && r.length < 3) {
      toast('Müşteriye iletilecek bir iptal nedeni yazın.', 'error');
      return;
    }
    const id = a.id;
    const toRefund = refundOnCancel && netCollected > 0 ? collections.filter((c) => refundableOf(c) > 0) : [];
    setBusy('cancel');
    let cancelled = false;
    try {
      await ownerCancel(id, r);
      cancelled = true;
    } catch (e) {
      // The answer may have been lost on the way back: check before reporting a failure.
      if (!serverCode(e)) cancelled = (await refresh(id))?.status === 'cancelled';
      if (!cancelled) {
        toast(friendlyError(e), 'error');
        setBusy(null);
        return;
      }
    }
    let failed = 0;
    for (const c of toRefund) {
      let key = cancelRefundKeys.current.get(c.id);
      if (!key) {
        key = newRequestKey();
        cancelRefundKeys.current.set(c.id, key);
      }
      try {
        await recordRefund({ collectionId: c.id, amount: refundableOf(c), method: c.method, requestKey: key, date: dateKey() });
        cancelRefundKeys.current.delete(c.id);
      } catch (e) {
        console.error(e);
        failed += 1;
      }
    }
    setBusy(null);
    if (failed) {
      toast('Randevu iptal edildi, ancak iade kaydedilemedi. Tahsilat satırındaki "İade kaydet" ile tekrar deneyin.', 'error');
      dirtyRef.current = true;
      await refresh(id);
      onChanged?.();
      if (idRef.current === id) {
        setMode(NONE);
        setReason('');
        setRefundOnCancel(false);
      }
      return;
    }
    const refundNote = toRefund.length ? ' İade kaydedildi.' : '';
    toast(isBusiness ? `Randevu iptal edildi.${refundNote}` : `Randevu iptal edildi. Müşteriye bildirim gönderildi.${refundNote}`, 'success');
    onDone();
  };

  // ---------------------------------------------------------------------------------------------
  // Money forms. One request key per opened form; a lost answer keeps the key and the inputs so
  // "Tekrar dene" cannot record twice; a definite server answer unlocks the form with a new key.

  const runKeyed = async (label: string, call: (key: string) => Promise<unknown>, success: string, onCode?: (code: string) => boolean) => {
    const id = a.id;
    setBusy(label);
    try {
      await call(keyRef.current);
    } catch (e) {
      const code = serverCode(e);
      if (idRef.current === id) {
        if (code) {
          keyRef.current = newRequestKey();
          setUncertain(false);
          setOverAccepted(false);
          if (!onCode?.(code)) toast(friendlyError(e), 'error');
        } else {
          setUncertain(true);
          toast(friendlyError(e), 'error');
        }
      }
      setBusy(null);
      return;
    }
    keyRef.current = newRequestKey();
    toast(success, 'success');
    await finishMoney(id);
    setBusy(null);
  };

  const openRefund = (c: CollectionEntry) => {
    keyRef.current = newRequestKey();
    setDraft({ amount: amountText(refundableOf(c)), method: c.method, date: today });
    resetForm();
    setMode({ kind: 'refund', collection: c });
  };

  const openVoid = (c: CollectionEntry) => {
    setVoidReason('');
    resetForm();
    setMode({ kind: 'void', collection: c });
  };

  const payMinDate = (() => {
    const earliest = [dateKey(new Date(a.created_at)), dateKey(new Date(a.starts_at))].sort()[0];
    const floor = addDays(today, -370);
    return earliest > floor ? earliest : floor;
  })();

  const submitPay = (confirmedOver = false) => {
    if (mode.kind !== 'pay' || !x) return;
    const { errors: errs, amount } = validateDraft(draft, { kind: 'pay', min: payMinDate, max: today });
    setErrors(errs);
    if (Object.keys(errs).length || amount == null || !draft.method) return;
    const allowOver = mode.allowOver || overAccepted || confirmedOver;
    if (confirmedOver) {
      setOverAccepted(true);
      setOverConfirm(false);
    }
    if (!allowOver && toKurus(amount) > toKurus(due)) {
      keyRef.current = newRequestKey();
      setOverConfirm(true);
      return;
    }
    const method = draft.method;
    void runKeyed(
      'pay',
      (key) => recordCollection({ appointmentId: a.id, amount, method, requestKey: key, date: draft.date, allowOver }),
      'Ödeme kaydedildi.',
      (code) => {
        if (code === 'VEYRA_AMOUNT_ABOVE_DUE') {
          setOverConfirm(true);
          void refresh(a.id);
          return true;
        }
        if (code === 'VEYRA_INVALID_STATE' || code === 'VEYRA_NOT_FOUND') void refresh(a.id);
        return false;
      },
    );
  };

  const submitRefund = () => {
    if (mode.kind !== 'refund' || !formCollection) return;
    const c = formCollection;
    const { errors: errs, amount } = validateDraft(draft, { kind: 'refund', min: c.entry_date, max: today, maxAmount: refundableOf(c) });
    setErrors(errs);
    if (Object.keys(errs).length || amount == null || !draft.method) return;
    const method = draft.method;
    void runKeyed(
      'refund',
      (key) => recordRefund({ collectionId: c.id, amount, method, requestKey: key, date: draft.date }),
      'İade kaydedildi.',
      (code) => {
        if (code === 'VEYRA_REFUND_TOO_MUCH' || code === 'VEYRA_NOT_FOUND' || code === 'VEYRA_INVALID_STATE') void refresh(a.id);
        return false;
      },
    );
  };

  const submitVoid = async () => {
    if (mode.kind !== 'void' || !formCollection) return;
    const id = a.id;
    setBusy('void');
    try {
      // Deleting twice is harmless (the server ignores an entry that is already deleted).
      await voidLedgerEntry(formCollection.id, voidReason.trim());
    } catch (e) {
      toast(friendlyError(e), 'error');
      if (serverCode(e)) void refresh(id);
      setBusy(null);
      return;
    }
    toast('Tahsilat kaydı silindi.', 'success');
    await finishMoney(id);
    setBusy(null);
  };

  const submitForm = () => {
    if (mode.kind === 'pay') submitPay();
    else if (mode.kind === 'refund') submitRefund();
  };

  const exitForm = () => {
    if (mode.kind === 'pay' && mode.afterComplete) {
      onDone();
      return;
    }
    const wasUncertain = uncertain;
    setMode(NONE);
    resetForm();
    if (wasUncertain) {
      // We do not know whether the last attempt was saved: show what the server has.
      dirtyRef.current = true;
      void refresh(a.id).then(() => onChanged?.());
    }
  };

  // ---------------------------------------------------------------------------------------------
  // Footer.

  const moneyMode = mode.kind === 'pay' || mode.kind === 'refund' || mode.kind === 'void';
  let footer: ReactNode;
  if (mode.kind === 'decline') {
    footer = (
      <FooterBar>
        <Button variant="ghost" onClick={() => setMode(NONE)}>
          Vazgeç
        </Button>
        <Button variant="danger" loading={busy === 'reject'} onClick={() => act('reject', reason.trim())} icon={<X className="h-4 w-4" />}>
          Onaylamıyorum
        </Button>
      </FooterBar>
    );
  } else if (mode.kind === 'cancel') {
    footer = (
      <FooterBar>
        <Button variant="ghost" disabled={!!busy} onClick={() => setMode(NONE)}>
          Vazgeç
        </Button>
        <Button variant="danger" loading={busy === 'cancel'} onClick={cancel} icon={<Ban className="h-4 w-4" />}>
          İptal et
        </Button>
      </FooterBar>
    );
  } else if (mode.kind === 'pay' && overConfirm) {
    footer = (
      <FooterBar>
        <Button variant="ghost" disabled={!!busy} onClick={() => setOverConfirm(false)}>
          Vazgeç
        </Button>
        <Button loading={busy === 'pay'} onClick={() => submitPay(true)} icon={<Banknote className="h-4 w-4" />}>
          Yine de kaydet
        </Button>
      </FooterBar>
    );
  } else if (mode.kind === 'pay' || mode.kind === 'refund') {
    footer = (
      <FooterBar>
        <Button variant="ghost" disabled={!!busy} onClick={exitForm}>
          {mode.kind === 'pay' && mode.afterComplete ? 'Sonra' : 'Vazgeç'}
        </Button>
        <Button
          type="submit"
          form={MONEY_FORM_ID}
          loading={busy === mode.kind}
          icon={uncertain ? <RotateCcw className="h-4 w-4" /> : mode.kind === 'pay' ? <Banknote className="h-4 w-4" /> : <Undo2 className="h-4 w-4" />}
        >
          {uncertain ? 'Tekrar dene' : mode.kind === 'pay' ? 'Ödemeyi kaydet' : 'İadeyi kaydet'}
        </Button>
      </FooterBar>
    );
  } else if (mode.kind === 'void') {
    footer = (
      <FooterBar>
        <Button variant="ghost" disabled={!!busy} onClick={exitForm}>
          Vazgeç
        </Button>
        <Button variant="danger" loading={busy === 'void'} onClick={submitVoid} icon={<Trash2 className="h-4 w-4" />}>
          Sil
        </Button>
      </FooterBar>
    );
  } else {
    const buttons: ReactNode[] = [];
    if (canCancel) {
      buttons.push(
        <Button key="cancel" variant="ghost" disabled={!!busy} onClick={enterCancel} icon={<Ban className="h-4 w-4" />}>
          İptal
        </Button>,
      );
    }
    if (canDecline) {
      buttons.push(
        <Button key="decline" variant="danger" disabled={!!busy} onClick={() => setMode({ kind: 'decline' })} icon={<X className="h-4 w-4" />}>
          Onaylamıyorum
        </Button>,
      );
      if (!started) {
        buttons.push(
          <Button key="approve" loading={busy === 'approve'} disabled={!!busy} onClick={() => act('approve')} icon={<Check className="h-4 w-4" />}>
            Onayla
          </Button>,
        );
      }
    }
    if (a.status === 'confirmed' && started) {
      buttons.push(
        <Button key="no_show" variant="danger" loading={busy === 'no_show'} disabled={!!busy} onClick={() => act('no_show')} icon={<UserX className="h-4 w-4" />}>
          Gelmedi
        </Button>,
        <Button key="complete" loading={busy === 'complete'} disabled={!!busy} onClick={() => act('complete')} icon={<CheckCircle2 className="h-4 w-4" />}>
          Tamamlandı
        </Button>,
      );
    }
    if (payInFooter) {
      buttons.push(
        <Button key="pay" disabled={!!busy} onClick={() => openPay(a)} icon={<Banknote className="h-4 w-4" />}>
          Ödeme kaydet
        </Button>,
      );
    }
    footer = buttons.length ? <FooterBar>{buttons}</FooterBar> : undefined;
  }

  // ---------------------------------------------------------------------------------------------
  // Body.

  const title = mode.kind === 'pay' ? (mode.allowOver ? 'Ek ödeme kaydet' : 'Ödeme kaydet') : mode.kind === 'refund' ? 'İade kaydet' : mode.kind === 'void' ? 'Tahsilatı sil' : a.service_name;
  const subtitle = moneyMode ? `${name} · ${a.service_name}` : `Rezervasyon kodu ${a.booking_code}`;

  if (moneyMode) {
    return (
      <Modal open onClose={handleClose} title={title} subtitle={subtitle} footer={footer}>
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-ink/40 p-3">
            <p className="text-xs text-mist-2">
              {formatDate(a.starts_at, { day: 'numeric', month: 'long', weekday: 'long' })} · {formatTime(a.starts_at)} · {a.employee_name}
            </p>
            <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <MiniStat label="Hizmet bedeli" value={formatTRY(a.total_price)} />
              {x && Number(x.deposit_amount_real) > 0 && <MiniStat label="Online kapora" value={formatTRY(x.deposit_amount_real)} />}
              {x && Number(x.collected_net) > 0 && <MiniStat label="Salonda alınan" value={formatTRY(x.collected_net)} />}
              {mode.kind === 'pay' && <MiniStat label="Kalan" value={formatTRY(due)} strong />}
            </dl>
          </div>

          <div ref={noticeRef} className="space-y-2 empty:hidden">
            {mode.kind === 'pay' && mode.afterComplete && (
              <MoneyNotice tone="success">Randevu tamamlandı. Müşteriden aldığınız ödemeyi şimdi kaydedin ya da &quot;Sonra&quot;ya dokunun.</MoneyNotice>
            )}
            {mode.kind === 'pay' && mode.allowOver && (
              <MoneyNotice tone="info">
                Bu randevu için kalan tutar yok. Yalnızca salonda gerçekten alınan ek ödemeyi kaydedin; online kapora ödendiyse o tutarı Rango aktaracak.
              </MoneyNotice>
            )}
            {mode.kind === 'pay' && overConfirm && (
              <MoneyNotice>Tutar kalan tutardan fazla. Online kapora ödendiyse bu tutarı Rango aktaracak. Yine de kaydet?</MoneyNotice>
            )}
            {uncertain && (
              <MoneyNotice>
                Sunucudan yanıt alınamadı; kaydın alınıp alınmadığı belli değil. &quot;Tekrar dene&quot; aynı kaydı ikinci kez oluşturmaz, bu yüzden bilgiler kilitli.
              </MoneyNotice>
            )}
          </div>

          {mode.kind === 'refund' && formCollection && (
            <p className="text-xs leading-relaxed text-mist-2">
              Tahsilat: <CollectionText c={formCollection} /> · İade edilebilir <span className="font-medium text-white">{formatTRY(refundableOf(formCollection))}</span>
            </p>
          )}

          {(mode.kind === 'pay' || mode.kind === 'refund') && (
            <form
              id={MONEY_FORM_ID}
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!busy) submitForm();
              }}
            >
              <MoneyFields
                kind={mode.kind}
                draft={draft}
                onChange={(next) => {
                  setDraft(next);
                  if (overConfirm) setOverConfirm(false);
                }}
                errors={errors}
                disabled={locked || (mode.kind === 'pay' && overConfirm)}
                minDate={mode.kind === 'refund' ? formCollection?.entry_date : payMinDate}
                maxDate={today}
                amountHint={
                  mode.kind === 'refund' && formCollection
                    ? `En fazla ${formatTRY(refundableOf(formCollection))}`
                    : due > 0
                      ? `Kalan ${formatTRY(due)}`
                      : undefined
                }
              />
            </form>
          )}

          {mode.kind === 'void' && formCollection && <VoidConfirm collection={formCollection} reason={voidReason} onReason={setVoidReason} disabled={!!busy} />}
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={handleClose} title={title} subtitle={subtitle} footer={footer}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-1.5">
            <AppointmentStatusBadge status={a.status} owner />
            <SourceBadge source={source} />
          </span>
          {x ? (
            testPayment && <TestBadge />
          ) : (
            payment && (
              <span className="flex items-center gap-1.5">
                {testPayment && <TestBadge />}
                <PaymentStatusBadge status={payment.status} />
              </span>
            )
          )}
        </div>
        {a.status === 'pending_approval' && started && (
          <p className="text-xs text-warning-300">
            Başlangıç saati geçtiği için bu talep onaylanamaz;{' '}
            {!testPayment && Number(a.deposit_amount) > 0 ? 'onaylamayarak kaporayı iade edebilirsiniz.' : 'talebi onaylamayabilirsiniz.'}
          </p>
        )}
        {autoConfirmed && (
          <p className="rounded-xl border border-info-500/30 bg-info-500/10 p-3 text-xs leading-relaxed text-info-300">
            Müşteri ödemeyi yaptı ve randevu otomatik onaylandı. Randevu saatine kadar onaylamayabilirsiniz; bu durumda
            {!testPayment && Number(a.deposit_amount) > 0 ? ' ödenen kapora müşteriye tam olarak iade edilir.' : ' randevu iptal edilir ve müşteriye bildirilir.'}
          </p>
        )}

        <div className="card flex items-center gap-4 p-4">
          <Avatar name={name} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <p className="min-w-0 truncate font-medium text-white">{name}</p>
              {isBusiness && (
                <span className="shrink-0">
                  <Badge>İşletme kaydı</Badge>
                </span>
              )}
            </div>
            {(phone || email) && (
              <div className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-mist-2">
                {phone && (
                  <a href={telHref(phone)} className="inline-flex min-h-10 items-center gap-1 hover:text-gold-300">
                    <Phone className="h-3 w-3" aria-hidden /> {phone}
                  </a>
                )}
                {email && (
                  <a href={`mailto:${email}`} className="inline-flex min-h-10 min-w-0 items-center gap-1 hover:text-gold-300">
                    <Mail className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">{email}</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <Item label="Tarih" value={formatDate(a.starts_at, { day: 'numeric', month: 'long', weekday: 'long' })} />
            <Item label="Saat" value={`${formatTime(a.starts_at)} – ${formatTime(a.ends_at)}`} />
            <Item label="Uzman" value={a.employee_name} />
            <Item label="Süre" value={formatDuration(a.duration_minutes)} />
            {a.reschedule_count > 0 && <Item label="Erteleme" value={`${a.reschedule_count} kez`} />}
          </dl>
          {canReschedule && mode.kind === 'none' && (
            <Button variant="outline" disabled={!!busy} onClick={() => setRescheduling(true)} icon={<CalendarClock className="h-4 w-4" />}>
              Saati değiştir
            </Button>
          )}
        </div>

        <MoneyBlock
          a={a}
          x={x}
          isBusiness={isBusiness}
          canPay={canPay && !payInFooter && mode.kind === 'none'}
          canPayExtra={canPayExtra && mode.kind === 'none'}
          actionsDisabled={!!busy || mode.kind !== 'none'}
          onPay={() => openPay(a)}
          onPayExtra={() => openPay(a, { allowOver: true })}
          onRefund={openRefund}
          onVoid={openVoid}
        />

        {testPayment && (
          <p className="rounded-xl border border-warning-500/30 bg-warning-500/10 p-3 text-xs leading-relaxed text-warning-300">
            Bu kapora test modunda kaydedildi; müşterinin kartından gerçek bir tahsilat yapılmadı ve tutar hesabınıza aktarılmaz.
          </p>
        )}

        {a.customer_note && (
          <div className="rounded-xl border border-line bg-ink/40 p-4">
            <p className="mb-1 text-xs text-mist-2">{isBusiness ? 'Not' : 'Müşteri notu'}</p>
            <p className="whitespace-pre-line break-words text-sm leading-relaxed text-mist">{a.customer_note}</p>
          </div>
        )}
        {a.cancellation_reason && (
          <div className="break-words rounded-xl border border-error-500/20 bg-error-500/10 p-4 text-sm text-error-300">İptal nedeni: {a.cancellation_reason}</div>
        )}
        {a.status === 'confirmed' && !started && (
          <p className="flex items-center gap-2 text-xs text-mist-2">
            <CalendarClock className="h-3.5 w-3.5 shrink-0 text-gold-400" aria-hidden /> Randevu saati geldiğinde tamamlandı veya gelmedi olarak işaretleyebilirsiniz.
          </p>
        )}
        {mode.kind === 'decline' && (
          <div ref={panelRef} className="animate-fade-in space-y-2">
            <Textarea
              label="Onaylamama nedeni (isteğe bağlı)"
              value={reason}
              maxLength={500}
              disabled={!!busy}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Müşteriye iletilecek kısa açıklama"
            />
            <p className="text-xs text-mist-2">
              {testPayment
                ? 'Kapora test ödemesi olduğu için karta iade yapılmaz; iade yalnızca kayıtta tamamlanır.'
                : 'Randevuyu onaylamazsanız ödenen kapora müşteriye tam olarak iade edilir.'}
            </p>
          </div>
        )}
        {mode.kind === 'cancel' && (
          <div ref={panelRef} className="animate-fade-in space-y-3">
            <Textarea
              label="İptal nedeni"
              value={reason}
              maxLength={500}
              disabled={!!busy}
              onChange={(e) => setReason(e.target.value)}
              placeholder={isBusiness ? 'İsteğe bağlı' : 'Müşteriye iletilecek kısa açıklama'}
            />
            {!isBusiness && (
              <p className="text-xs text-mist-2">
                {testPayment
                  ? 'Kapora test ödemesi olduğu için karta iade yapılmaz; iade yalnızca kayıtta tamamlanır.'
                  : 'İşletme kaynaklı iptallerde ödenen kapora müşteriye tam olarak iade edilir.'}
              </p>
            )}
            {netCollected > 0 && (
              <Toggle
                checked={refundOnCancel}
                onChange={(v) => !busy && setRefundOnCancel(v)}
                label="Ücreti müşteriye iade ettim"
                description={`Salonda alınan ${formatTRY(netCollected)}, iptalden sonra bugünün tarihiyle iade olarak kaydedilir. Geri ödeme yapmadıysanız işaretlemeyin.`}
              />
            )}
          </div>
        )}
        {!isBusiness && !!a.customer_id && hasChat(a) && mode.kind === 'none' && (
          <AppointmentChat appointmentId={a.id} role="business" canSend={canMessage(a)} otherName={name} onRead={onMessagesRead} />
        )}
      </div>
    </Modal>
  );
}

/**
 * Footer row. At 390px two buttons share the row; a third wraps onto its own full-width row
 * (the primary action is always last, so it ends up at the bottom, nearest the thumb).
 */
function FooterBar({ children }: { children: ReactNode }) {
  return <div className="flex w-full flex-wrap justify-end gap-2 [&>button]:min-w-[6.5rem] [&>button]:flex-1 sm:[&>button]:flex-none">{children}</div>;
}

function Item({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-mist-2">{label}</dt>
      <dd className={`mt-0.5 break-words ${strong ? 'font-semibold text-gold-300' : 'text-white'}`}>{value}</dd>
    </div>
  );
}

function MiniStat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex gap-1">
      <dt className="text-mist-2">{label}</dt>
      <dd className={`tabular-nums ${strong ? 'font-semibold text-gold-300' : 'text-white'}`}>{value}</dd>
    </div>
  );
}

function MoneyRow({ label, value, sub, strong, muted }: { label: string; value: string; sub?: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="min-w-0 text-mist-2">
        {label}
        {sub && <span className="block text-[11px] leading-snug text-mist-3">{sub}</span>}
      </dt>
      <dd className={`shrink-0 text-right tabular-nums ${strong ? 'font-semibold text-gold-300' : muted ? 'text-mist-2' : 'text-white'}`}>{value}</dd>
    </div>
  );
}

/** Online deposit line of a Rango booking: real amount and transfer state, or the test notice. */
function depositRow(a: Appointment, x: ApptExtra): { value: string; sub?: string; muted: boolean } | null {
  if (x.source === 'business' || x.deposit_state === 'none') return null;
  if (x.deposit_state === 'test') return { value: DEPOSIT_LABEL.test, muted: true };
  const real = Number(x.deposit_amount_real);
  const transferred = x.deposit_state === 'transferred' && x.deposit_transferred_on ? ` · ${keyLabel(x.deposit_transferred_on, { day: 'numeric', month: 'short' })}` : '';
  return { value: formatTRY(real > 0 ? real : a.deposit_amount), sub: `${DEPOSIT_LABEL[x.deposit_state]}${transferred}`, muted: real <= 0 };
}

function MoneyBlock({
  a,
  x,
  isBusiness,
  canPay,
  canPayExtra,
  actionsDisabled,
  onPay,
  onPayExtra,
  onRefund,
  onVoid,
}: {
  a: Appointment;
  x: ApptExtra | undefined;
  isBusiness: boolean;
  canPay: boolean;
  canPayExtra: boolean;
  actionsDisabled: boolean;
  onPay: () => void;
  onPayExtra: () => void;
  onRefund: (c: CollectionEntry) => void;
  onVoid: (c: CollectionEntry) => void;
}) {
  const closed = a.status === 'cancelled' || a.status === 'rejected';
  if (!x) {
    // Money state could not be loaded: show what the appointment row itself knows, without actions.
    const payment = depositPayment(a.payments);
    return (
      <section className="rounded-2xl border border-line bg-ink/40 p-4">
        <h3 className="mb-3 text-sm font-semibold text-white">Ödeme</h3>
        <dl className="space-y-2 text-sm">
          <MoneyRow label="Hizmet bedeli" value={formatTRY(a.total_price)} />
          {!isBusiness && Number(a.deposit_amount) > 0 && (
            <MoneyRow label={isTestPayment(payment) ? 'Kapora (test ödemesi)' : 'Ödenen kapora'} value={formatTRY(payment?.status === 'paid' ? a.deposit_amount : 0)} />
          )}
          {!closed && <MoneyRow label="İşletmede tahsil edilecek" value={formatTRY(a.remaining_amount)} strong />}
        </dl>
      </section>
    );
  }

  const dep = depositRow(a, x);
  const moneyStatus = MONEY_STATUSES.includes(a.status);
  // Before the visit is confirmed nothing is due yet; show what will be due at the salon.
  const toCollect = moneyStatus ? Number(x.due_at_business) : Number(x.price_due);
  const collections = x.collections ?? [];
  return (
    <section className="rounded-2xl border border-line bg-ink/40 p-4" aria-label="Ödeme">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-white">Ödeme</h3>
        <CollectionBadge status={x.collection_status} />
      </div>
      <dl className="space-y-2 text-sm">
        <MoneyRow label="Hizmet bedeli" value={formatTRY(a.total_price)} />
        {dep && <MoneyRow label="Online kapora" value={dep.value} sub={dep.sub} muted={dep.muted} />}
        {Number(x.collected_gross) > 0 && (
          <MoneyRow label="Salonda tahsil edilen" value={formatTRY(x.collected_net)} sub={Number(x.refunded) > 0 ? `${formatTRY(x.refunded)} iade edildi` : undefined} />
        )}
        {!closed && <MoneyRow label="İşletmede tahsil edilecek" value={formatTRY(toCollect)} strong />}
      </dl>

      {x.collection_status === 'covered_online' && <p className="mt-3 text-xs leading-relaxed text-mist-2">Online ödendi, tutarı Rango aktaracak.</p>}
      {x.collection_status === 'refund_open' && (
        <p className="mt-3 text-xs leading-relaxed text-error-300">
          Randevu iptal edildi ama salonda alınan ücretin iadesi kaydedilmedi. Müşteriye geri ödeme yaptıysanız tahsilat satırından &quot;İade kaydet&quot;e dokunun.
        </p>
      )}
      {x.collection_status === 'not_tracked' && (
        <p className="mt-3 text-xs leading-relaxed text-mist-2">Bu randevu salon ödemelerinin kaydedilmeye başlandığı tarihten önce; ödeme kaydı yok.</p>
      )}

      {collections.length > 0 && (
        <div className="mt-3 border-t border-line-soft pt-3">
          <p className="mb-1 text-xs font-medium text-mist-2">Tahsilatlar</p>
          <ul className="divide-y divide-line-soft">
            {collections.map((c) => {
              const left = refundableOf(c);
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3 py-1">
                  <p className="min-w-0 text-sm tabular-nums">
                    <CollectionText c={c} />
                    {Number(c.refunded) > 0 && <span className="block text-[11px] text-mist-3">{formatTRY(c.refunded)} iade edildi</span>}
                  </p>
                  <span className="-mr-2 flex shrink-0 items-center">
                    {left > 0 && (
                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => onRefund(c)}
                        className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-medium text-mist transition hover:bg-white/5 hover:text-white disabled:opacity-50"
                      >
                        <Undo2 className="h-3.5 w-3.5" aria-hidden /> İade kaydet
                      </button>
                    )}
                    {c.voidable && (
                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => onVoid(c)}
                        className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-medium text-error-300 transition hover:bg-error-500/10 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden /> Sil
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {(canPay || canPayExtra) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {canPay && (
            <Button variant="outline" disabled={actionsDisabled} onClick={onPay} icon={<Banknote className="h-4 w-4" />}>
              Ödeme kaydet
            </Button>
          )}
          {canPayExtra && (
            <button
              type="button"
              disabled={actionsDisabled}
              onClick={onPayExtra}
              className="inline-flex min-h-10 items-center text-xs font-medium text-gold-400 underline-offset-2 transition hover:text-gold-300 hover:underline disabled:opacity-50"
            >
              Ek ödeme kaydet
            </button>
          )}
        </div>
      )}
    </section>
  );
}
