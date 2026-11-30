import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, ArrowRightLeft, CalendarClock, ChevronRight, Info, Mail, Phone, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Textarea } from '@/components/ui/Field';
import { Avatar } from '@/components/ui/Brand';
import { AppointmentStatusBadge, Badge, CollectionBadge, SourceBadge } from '@/components/ui/Badge';
import { ErrorState, SkeletonList, Spinner } from '@/components/ui/Feedback';
import { useToast } from '@/contexts/ToastContext';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatDateTime, formatTime, formatTRY } from '@/lib/format';
import { formatTrPhone } from '@/lib/validation';
import type { Appointment, CustomerCard, CustomerDetail, CustomerHistoryItem, CustomerMatch } from '@/lib/types';
import { useOwnerBusiness } from './OwnerContext';
import { fetchOwnerAppointment } from './ownerApi';
import { AppointmentDetailModal } from './AppointmentDetailModal';
import { NewAppointmentModal } from './NewAppointmentModal';
import { NOTE_PRIVACY_HINT, eraseCustomer, fetchCustomerDetail, moveCustomerAppointments, newRequestKey, phoneKey, saveCustomer } from './ledgerApi';

export interface CustomerDetailModalProps {
  /** The card to show; null = closed. */
  customerId: string | null;
  /** The card's list row, shown while the detail loads. */
  card?: CustomerCard | null;
  /** Every card of the business: used to warn when an edited phone already belongs to another card. */
  cards?: CustomerCard[] | null;
  onClose: () => void;
  /** Something on the card changed (saved, erased, an appointment added or paid): reload the list. The sheet stays open. */
  onChanged?: () => void;
  /** Open another card (from the "same phone" notice). Without it the notice only lists the names. */
  onOpenCustomer?: (id: string) => void;
}

/** Name the server shows for a Rango card whose profile is hidden and that has no name of the business's own. */
const RANGO_FALLBACK_NAME = 'Rango müşterisi';
const NOTE_MAX = 500;
const HISTORY_MAX = 300;

/** "Rango müşterisi" (gold) or "İşletme kaydı" (neutral): who the card belongs to. */
export function CustomerTag({ isRango }: { isRango: boolean }) {
  return isRango ? (
    <Badge tone="gold" icon={<span aria-hidden className="font-display text-[11px] font-semibold leading-none">R</span>}>
      Rango müşterisi
    </Badge>
  ) : (
    <Badge tone="neutral">İşletme kaydı</Badge>
  );
}

/**
 * A customer card of the business (Müşteriler): contact, visit counts, the business's own note and name/phone,
 * cards with the same phone (never merged), and the appointment history. "+ Randevu" and an opened history item
 * replace this sheet (sheets are never stacked) and come back to it when they close.
 */
export function CustomerDetailModal(props: CustomerDetailModalProps) {
  // Mounted per card: every card starts with fresh state and a fresh request key.
  if (!props.customerId) return null;
  return <CustomerSheet key={props.customerId} {...props} customerId={props.customerId} />;
}

// -------------------------------------------------------------------------------------------------

type View = { kind: 'card' } | { kind: 'new-appointment' } | { kind: 'appointment'; appt: Appointment };

/** The VEYRA_* code of a server error, or null when the request may not have reached the server. */
function serverCode(err: unknown): string | null {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  return message.match(/VEYRA_[A-Z0-9_]+/)?.[0] ?? null;
}

/** Turkish numbers as "0532 123 45 67"; anything else (foreign numbers) as stored. */
function displayPhone(raw: string): string {
  const key = phoneKey(raw);
  return key && key.length === 10 ? formatTrPhone(key) : raw.trim();
}

function telHref(raw: string): string {
  return `tel:${raw.replace(/[^\d+]/g, '')}`;
}

function historyWhen(iso: string): string {
  return `${formatDate(iso, { day: 'numeric', month: 'short', year: 'numeric' })} · ${formatTime(iso)}`;
}

function CustomerSheet({ customerId, card, cards, onClose, onChanged, onOpenCustomer }: CustomerDetailModalProps & { customerId: string }) {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const { data, loading, error, reload } = useAsync<CustomerDetail>(() => fetchCustomerDetail(customerId), [customerId]);
  const [view, setView] = useState<View>({ kind: 'card' });
  const [opening, setOpening] = useState<string | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const [erasing, setErasing] = useState(false);
  // Set right after this sheet erased the card: if the card is no longer listable, close without a second toast.
  const quietGoneRef = useRef(false);
  // Target of a "Randevuları bu karta taşı" whose answer was lost: if this card turns out to be gone, it was moved there.
  const movedToRef = useRef<string | null>(null);
  const goneHandledRef = useRef(false);

  const refresh = () => {
    void reload();
    onChanged?.();
  };

  // The card was erased elsewhere or is no longer visible to the business (KVKK window): close the sheet.
  const gone = serverCode(error) === 'VEYRA_NOT_FOUND';
  useEffect(() => {
    if (!gone || goneHandledRef.current) return;
    goneHandledRef.current = true;
    const movedTo = movedToRef.current;
    onChanged?.();
    if (movedTo && onOpenCustomer) {
      toast('Randevular diğer karta taşınmış; o kart açılıyor.', 'info');
      onOpenCustomer(movedTo);
      return;
    }
    if (!quietGoneRef.current) toast('Bu müşteri kartı artık görüntülenemiyor.', 'info');
    onClose();
  }, [gone, toast, onChanged, onClose, onOpenCustomer]);

  // A reload that still finds this card answers the question of a lost move: it was not applied.
  useEffect(() => {
    movedToRef.current = null;
  }, [data]);

  const backToCard = () => setView({ kind: 'card' });

  if (view.kind === 'new-appointment') {
    return (
      <NewAppointmentModal
        open
        prefill={{ customerId }}
        onClose={() => {
          backToCard();
          // After a request that got no answer the appointment may exist: show what the server has.
          refresh();
        }}
        onSaved={() => {
          backToCard();
          refresh();
        }}
      />
    );
  }

  if (view.kind === 'appointment') {
    return (
      <AppointmentDetailModal
        appt={view.appt}
        onClose={backToCard}
        onDone={() => {
          backToCard();
          refresh();
        }}
        onChanged={refresh}
      />
    );
  }

  const openAppointment = async (id: string) => {
    if (opening) return;
    setOpening(id);
    try {
      const appt = await fetchOwnerAppointment(business.id, id);
      if (!appt) {
        toast('Randevu bulunamadı.', 'error');
        void reload();
        return;
      }
      setView({ kind: 'appointment', appt });
    } catch (err) {
      toast(friendlyError(err), 'error');
    } finally {
      setOpening(null);
    }
  };

  const c = data?.customer ?? null;
  const shown = c ?? card ?? null;
  const canBook = !!c && !c.erased;

  const erase = async () => {
    if (erasing || !c) return;
    setErasing(true);
    try {
      // Idempotent on the server: a retry after a dropped connection is safe.
      await eraseCustomer(c.id);
    } catch (err) {
      setErasing(false);
      if (serverCode(err) === 'VEYRA_NOT_FOUND') {
        void reload();
        return;
      }
      toast(friendlyError(err), 'error');
      return;
    }
    setErasing(false);
    setConfirmErase(false);
    quietGoneRef.current = true;
    movedToRef.current = null;
    toast('Müşteri kaydı silindi', 'success');
    refresh();
  };

  let footer: ReactNode = undefined;
  if (c && !c.erased && confirmErase) {
    footer = (
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium text-white">Müşteri kaydı silinsin mi?</p>
          <p className="mt-1 text-xs leading-relaxed text-mist-2">
            {c.is_rango
              ? 'Bu kartta sizin kaydettiğiniz ad, telefon ve not ile eklediğiniz randevulardaki notlar silinir. Müşterinin Rango hesabı, randevu ve ödeme kayıtları silinmez. Bu işlem geri alınamaz.'
              : 'Müşterinin adı, telefonu ve notu ile eklediğiniz randevulardaki notlar silinir. Randevu ve ödeme kayıtları silinmez; bu kayıtlarda müşteri “Silinmiş müşteri” olarak görünür. Bu işlem geri alınamaz.'}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setConfirmErase(false)} disabled={erasing}>
            Vazgeç
          </Button>
          <Button type="button" variant="danger" loading={erasing} icon={<Trash2 className="h-4 w-4" />} onClick={() => void erase()}>
            Evet, kaydı sil
          </Button>
        </div>
      </div>
    );
  } else if (c && !c.erased) {
    footer = (
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmErase(true)}>
          Müşteri kaydını sil
        </Button>
        {canBook && (
          <Button type="button" icon={<Plus className="h-4 w-4" />} onClick={() => setView({ kind: 'new-appointment' })}>
            Randevu
          </Button>
        )}
      </div>
    );
  }

  const subtitle = shown
    ? shown.last_visit
      ? `Son ziyaret: ${formatDate(shown.last_visit)}`
      : 'Henüz ziyaret yok'
    : undefined;

  return (
    <Modal open onClose={onClose} title={shown?.name ?? 'Müşteri'} subtitle={subtitle} wide footer={footer}>
      {!data ? (
        loading || gone ? (
          <SkeletonList count={3} className="h-20" />
        ) : (
          <ErrorState onRetry={() => void reload()} error={error} />
        )
      ) : (
        <div className="space-y-6">
          {error != null && !gone && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-ink/40 px-4 py-3 text-xs text-mist-2">
              <span>Güncel bilgiler yüklenemedi.</span>
              <Button type="button" variant="dark" size="sm" className="min-h-10" loading={loading} onClick={() => void reload()}>
                Tekrar dene
              </Button>
            </div>
          )}

          <Identity c={data.customer} />
          <Stats c={data.customer} />

          {data.matches.length > 0 && (
            <SamePhoneNotice
              c={data.customer}
              matches={data.matches}
              appointmentCount={data.appointments.length}
              onOpenCustomer={onOpenCustomer}
              onMoved={(toId) => {
                movedToRef.current = null;
                onChanged?.();
                if (onOpenCustomer) onOpenCustomer(toId);
                else {
                  quietGoneRef.current = true;
                  onClose();
                }
              }}
              onUnsure={(toId) => {
                // The lost request may have been applied: if this card is gone now, open the other one.
                movedToRef.current = toId;
                refresh();
              }}
              onStale={refresh}
            />
          )}

          {data.customer.erased ? (
            <div className="flex items-start gap-2 rounded-xl border border-line bg-ink/40 p-4 text-sm text-mist">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-mist-2" aria-hidden />
              <p>
                {data.customer.is_rango
                  ? 'Bu kartta kaydettiğiniz ad, telefon ve not silindi. Randevu ve ödeme kayıtları duruyor.'
                  : 'Bu müşteri kaydı silindi: ad, telefon ve not kaldırıldı. Randevu ve ödeme kayıtları duruyor.'}
              </p>
            </div>
          ) : (
            <CustomerForm
              key={[data.customer.id, data.customer.name, data.customer.phone ?? '', data.customer.note, data.customer.profile_visible].join('|')}
              c={data.customer}
              cards={cards}
              onSaved={async () => {
                onChanged?.();
                await reload();
              }}
            />
          )}

          <History items={data.appointments} opening={opening} onOpen={(id) => void openAppointment(id)} />
        </div>
      )}
    </Modal>
  );
}

// -------------------------------------------------------------------------------------------------

function Identity({ c }: { c: CustomerCard }) {
  const pill =
    'inline-flex min-h-10 min-w-0 max-w-full items-center gap-2 rounded-xl border border-line px-3.5 text-sm text-white transition hover:border-white/30';
  return (
    <div className="flex items-start gap-3">
      <Avatar name={c.name} size="h-12 w-12 text-base" />
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <CustomerTag isRango={c.is_rango} />
          {c.erased && <Badge tone="neutral">Kayıt silindi</Badge>}
        </div>
        {c.phone || c.email ? (
          <div className="flex flex-wrap gap-2">
            {c.phone && (
              <a href={telHref(c.phone)} className={pill}>
                <Phone className="h-4 w-4 shrink-0 text-mist-2" aria-hidden />
                <span className="min-w-0 truncate tabular-nums">{displayPhone(c.phone)}</span>
              </a>
            )}
            {c.email && (
              <a href={`mailto:${c.email}`} className={pill}>
                <Mail className="h-4 w-4 shrink-0 text-mist-2" aria-hidden />
                <span className="min-w-0 truncate">{c.email}</span>
              </a>
            )}
          </div>
        ) : (
          <p className="text-sm text-mist-2">Telefon kayıtlı değil</p>
        )}
      </div>
    </div>
  );
}

function Stats({ c }: { c: CustomerCard }) {
  const split = c.rango_visits > 0 && c.business_visits > 0 ? `Rango ${c.rango_visits} · İşletme ${c.business_visits}` : undefined;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        <Mini label="Ziyaret" value={String(c.visits)} sub={split} />
        <Mini label="Gelmedi" value={String(c.no_shows)} />
        <Mini label="Tahsil edilen" value={formatTRY(c.collected)} />
      </div>
      {c.next_visit && (
        <p className="flex items-center gap-2 text-xs text-mist-2">
          <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
          Sonraki randevu: <span className="text-white">{formatDateTime(c.next_visit)}</span>
        </p>
      )}
    </div>
  );
}

/** One figure of the card. Never cut off: long values ("₺123.456,50") get a smaller size and may wrap on narrow phones. */
function Mini({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-ink/40 px-1.5 py-3 text-center sm:px-2">
      <p className={`font-semibold leading-tight tabular-nums text-white [overflow-wrap:anywhere] ${value.length > 8 ? 'text-sm' : 'text-base'}`}>{value}</p>
      <p className="mt-0.5 text-[11px] leading-tight text-mist-2">{label}</p>
      {sub && <p className="mt-0.5 text-[10px] leading-tight text-mist-2">{sub}</p>}
    </div>
  );
}

// -------------------------------------------------------------------------------------------------

/**
 * Other cards with the same phone. Cards are never merged automatically; on a card the business entered itself
 * the owner can move its appointments onto one of the other cards (e.g. the person's Rango card) after an
 * explicit confirmation. One request key per move: a retry after a lost answer resends the same move with the
 * same key (applied at most once); a definite answer starts a new key.
 */
function SamePhoneNotice({
  c,
  matches,
  appointmentCount,
  onOpenCustomer,
  onMoved,
  onUnsure,
  onStale,
}: {
  c: CustomerCard;
  matches: CustomerMatch[];
  appointmentCount: number;
  onOpenCustomer?: (id: string) => void;
  /** The move was applied: this card no longer exists. */
  onMoved: (toId: string) => void;
  /** The owner gave up a move whose answer was lost: reload and find out. */
  onUnsure: (toId: string) => void;
  /** A definite refusal (a card is gone or was erased): reload. */
  onStale: () => void;
}) {
  const { toast } = useToast();
  const canMove = !c.is_rango && !c.erased;
  const [confirmFor, setConfirmFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The target of a move that got no answer: the choice stays locked until it is resent or given up.
  const [uncertainFor, setUncertainFor] = useState<string | null>(null);
  const keyRef = useRef(newRequestKey());
  const locked = busy || !!uncertainFor;

  const move = async (target: CustomerMatch) => {
    if (busy) return;
    setBusy(true);
    try {
      await moveCustomerAppointments(c.id, target.id, keyRef.current);
    } catch (err) {
      setBusy(false);
      const code = serverCode(err);
      if (!code) {
        toast(friendlyError(err), 'error');
        setUncertainFor(target.id);
        return;
      }
      // A definite answer: nothing was moved. Close the question and use a new key for the next try.
      keyRef.current = newRequestKey();
      setUncertainFor(null);
      setConfirmFor(null);
      if (code === 'VEYRA_NOT_FOUND') toast('Kartlardan biri artık görüntülenemiyor; randevular taşınmadı.', 'error');
      else if (code === 'VEYRA_INVALID_STATE') toast('Kartlardan birinin kaydı silinmiş; randevular taşınmadı.', 'error');
      else toast(friendlyError(err), 'error');
      onStale();
      return;
    }
    keyRef.current = newRequestKey();
    setBusy(false);
    setUncertainFor(null);
    setConfirmFor(null);
    toast(`Randevular “${target.name}” kartına taşındı.`, 'success');
    onMoved(target.id);
  };

  const giveUp = (target: CustomerMatch) => {
    keyRef.current = newRequestKey();
    setUncertainFor(null);
    setConfirmFor(null);
    onUnsure(target.id);
  };

  const what = (m: CustomerMatch) =>
    appointmentCount > 0
      ? `${appointmentCount >= HISTORY_MAX ? 'Bu kartın tüm randevuları' : `Bu karttaki ${appointmentCount} randevu`} “${m.name}” kartına taşınır, iki kartın notları birleştirilir ve bu kart (“${c.name}”) silinir.`
      : `Bu kartta randevu yok. Notu “${m.name}” kartına eklenir ve bu kart (“${c.name}”) silinir.`;
  const anyManualMatch = matches.some((m) => !m.is_rango);

  return (
    <div className="rounded-xl border border-warning-500/30 bg-warning-500/10 p-4">
      <p className="flex items-start gap-2 text-sm text-white">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-300" aria-hidden />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          Aynı telefonla {matches.length} başka kart var: {matches.map((m) => m.name).join(', ')}.
        </span>
      </p>
      <p className="mt-1 pl-6 text-xs leading-relaxed text-mist-2">
        Kartlar otomatik olarak birleştirilmez.{' '}
        {canMove
          ? 'Aynı kişiyse bu kartın randevularını diğer karta taşıyarak tek kartta toplayabilirsiniz.'
          : c.is_rango && anyManualMatch
            ? 'Aynı kişiyse işletme kaydını açıp “Randevuları bu karta taşı” ile randevuları bu kartta toplayabilirsiniz.'
            : 'Aynı kişiyse randevularını tek kartta toplamak için doğru kartı kullanın.'}
      </p>

      {(onOpenCustomer || canMove) && (
        <ul className="mt-3 space-y-2 pl-6">
          {matches.map((m) => {
            const confirming = confirmFor === m.id || uncertainFor === m.id;
            const uncertain = uncertainFor === m.id;
            return (
              <li key={m.id} className="min-w-0 rounded-xl border border-line bg-ink/40 p-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 text-sm font-medium text-white [overflow-wrap:anywhere]">{m.name}</span>
                  <CustomerTag isRango={m.is_rango} />
                </div>
                {!confirming && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {onOpenCustomer && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-10"
                        aria-label={`${m.name} kartını aç`}
                        disabled={busy}
                        onClick={() => onOpenCustomer(m.id)}
                      >
                        Kartı aç
                        <ChevronRight className="h-4 w-4 shrink-0 text-mist-2" aria-hidden />
                      </Button>
                    )}
                    {canMove && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-10"
                        aria-label={`Randevuları ${m.name} kartına taşı`}
                        icon={<ArrowRightLeft className="h-4 w-4" />}
                        disabled={locked}
                        onClick={() => setConfirmFor(m.id)}
                      >
                        Randevuları bu karta taşı
                      </Button>
                    )}
                  </div>
                )}
                {canMove && confirming && (
                  <div role="group" aria-label="Randevuları taşımayı onayla" className="mt-3 space-y-3 rounded-xl border border-warning-500/30 bg-ink/60 p-3">
                    {uncertain ? (
                      <p role="status" className="text-xs leading-relaxed text-warning-300">
                        Bağlantı kesildi; randevular taşınmış olabilir. “Tekrar dene” aynı isteği yeniden gönderir, iki kez uygulanmaz.
                      </p>
                    ) : (
                      <p className="text-xs leading-relaxed text-white">
                        {what(m)} Bu işlem geri alınamaz.
                      </p>
                    )}
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-10"
                        disabled={busy}
                        onClick={() => (uncertain ? giveUp(m) : setConfirmFor(null))}
                      >
                        Vazgeç
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="min-h-10"
                        loading={busy}
                        icon={uncertain ? <RotateCcw className="h-4 w-4" /> : <ArrowRightLeft className="h-4 w-4" />}
                        onClick={() => void move(m)}
                      >
                        {uncertain ? 'Tekrar dene' : 'Evet, taşı'}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// -------------------------------------------------------------------------------------------------

type FormErrors = Partial<Record<'name' | 'phone' | 'note', string>>;

interface SavePayload {
  fullName?: string;
  phone?: string;
  note?: string;
}

/**
 * The business's own data on the card. Cards it entered itself: name, phone and note. Rango cards: only the note,
 * plus — while the customer's Rango profile is not visible to the business — a name and phone of its own
 * ("İşletmenin kaydı"). Only changed fields are sent. One request key per edit session: a retry after a dropped
 * connection resends the same request; a definite answer or a success starts a new key.
 */
function CustomerForm({ c, cards, onSaved }: { c: CustomerCard; cards?: CustomerCard[] | null; onSaved: () => Promise<void> | void }) {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const manual = !c.is_rango;
  const ownIdentity = manual || !c.profile_visible;
  // For a Rango card only the business's own fallback name/phone are editable (shown while the profile is hidden).
  const initialName = manual ? c.name : ownIdentity ? (c.own_name ?? '') : '';
  const initialPhone = manual ? (c.phone ?? '') : ownIdentity ? (c.own_phone ?? '') : '';
  const initialNote = c.note ?? '';

  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [note, setNote] = useState(initialNote);
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  // The last attempt got no answer: it may have been saved. Inputs stay locked and "Tekrar dene" resends the
  // same request with the same key, so it is applied at most once.
  const [uncertain, setUncertain] = useState(false);
  const keyRef = useRef(newRequestKey());
  const payloadRef = useRef<SavePayload | null>(null);
  const locked = busy || uncertain;

  const nameChanged = ownIdentity && name.trim() !== initialName.trim();
  const phoneChanged = ownIdentity && phone.trim() !== initialPhone.trim();
  const noteChanged = note.trim() !== initialNote.trim();
  const dirty = nameChanged || phoneChanged || noteChanged;

  const digits = phone.replace(/\D/g, '');
  const typedKey = phoneChanged && digits.length === 11 ? phoneKey(phone) : null;
  const sharedWith = typedKey ? (cards ?? []).filter((x) => x.id !== c.id && !x.erased && x.phone_key === typedKey) : [];

  const validate = (): { errs: FormErrors; payload: SavePayload | null } => {
    const errs: FormErrors = {};
    const n = name.trim();
    if (nameChanged) {
      if (manual && n.length < 2) errs.name = 'Müşterinin adını yazın (en az 2 harf).';
      else if (n.length === 1) errs.name = 'Ad en az 2 harf olmalı ya da boş bırakılmalı.';
      else if (n.length > 120) errs.name = 'Ad en fazla 120 karakter olabilir.';
    }
    if (phoneChanged && digits.length > 0 && (digits.length !== 11 || !phoneKey(phone))) errs.phone = 'Telefon numarasını eksiksiz yazın: 0532 123 45 67';
    if (note.trim().length > NOTE_MAX) errs.note = `Not en fazla ${NOTE_MAX} karakter olabilir.`;
    if (Object.keys(errs).length) return { errs, payload: null };
    return {
      errs,
      payload: {
        fullName: nameChanged ? n : undefined,
        phone: phoneChanged ? phone.trim() : undefined,
        note: noteChanged ? note.trim() : undefined,
      },
    };
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    let payload = uncertain ? payloadRef.current : null;
    if (!payload) {
      if (!dirty) return;
      const { errs, payload: p } = validate();
      setErrors(errs);
      if (!p) return;
      payload = p;
      payloadRef.current = p;
    }
    setBusy(true);
    try {
      await saveCustomer({ businessId: business.id, requestKey: keyRef.current, customerId: c.id, ...payload });
    } catch (err) {
      setBusy(false);
      const code = serverCode(err);
      if (!code) {
        toast(friendlyError(err), 'error');
        setUncertain(true);
        return;
      }
      // A definite answer: nothing was saved. Unlock and use a new key for the next try.
      keyRef.current = newRequestKey();
      payloadRef.current = null;
      setUncertain(false);
      if (code === 'VEYRA_NOT_FOUND') {
        // The sheet closes itself with a notice once the reload confirms the card is gone.
        void onSaved();
        return;
      }
      if (code === 'VEYRA_INVALID_STATE') {
        toast('Bu müşteri kaydı silinmiş; artık değiştirilemez.', 'error');
        void onSaved();
        return;
      }
      toast(friendlyError(err), 'error');
      return;
    }
    keyRef.current = newRequestKey();
    payloadRef.current = null;
    setUncertain(false);
    toast('Müşteri kartı kaydedildi', 'success');
    try {
      // Stay busy until the fresh card arrives (the form then restarts from it), so a second tap cannot resend.
      await onSaved();
    } finally {
      setBusy(false);
    }
  };

  const discard = () => {
    keyRef.current = newRequestKey();
    payloadRef.current = null;
    setUncertain(false);
    setName(initialName);
    setPhone(initialPhone);
    setNote(initialNote);
    setErrors({});
    // The lost request may have been applied: show what the server has now.
    void onSaved();
  };

  const title = manual ? 'Kart bilgileri' : c.profile_visible ? 'Not' : 'İşletmenin kaydı';

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      <div>
        <h3 className="text-xs font-medium uppercase tracking-[0.16em] text-mist-2">{title}</h3>
        {c.is_rango && c.profile_visible && (
          <p className="mt-1.5 text-xs leading-relaxed text-mist-2">Ad, telefon ve e-posta müşterinin Rango hesabından gelir; buradan değiştirilemez.</p>
        )}
        {c.is_rango && !c.profile_visible && (
          <p className="mt-1.5 text-xs leading-relaxed text-mist-2">
            Müşterinin Rango hesap bilgileri şu an paylaşılmıyor (son 24 ayda işletmenizde Rango randevusu yok). Burada kendi kaydınızı
            tutabilirsiniz; müşterinin Rango hesabı değişmez.
          </p>
        )}
      </div>

      <fieldset disabled={locked} className="min-w-0 space-y-4">
        {ownIdentity && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label={manual ? 'Ad soyad' : 'Ad soyad (isteğe bağlı)'}
              name="customer-name"
              autoComplete="off"
              maxLength={120}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((x) => ({ ...x, name: undefined }));
              }}
              error={errors.name}
              hint={!manual && !name.trim() ? `Boş bırakılırsa “${RANGO_FALLBACK_NAME}” görünür.` : undefined}
            />
            <Input
              label="Telefon (isteğe bağlı)"
              name="customer-phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="0532 123 45 67"
              value={phone}
              onChange={(e) => {
                setPhone(formatTrPhone(e.target.value));
                if (errors.phone) setErrors((x) => ({ ...x, phone: undefined }));
              }}
              error={errors.phone}
              hint={
                sharedWith.length
                  ? `Bu numara başka bir kartta da kayıtlı: ${sharedWith.map((x) => x.name).join(', ')}. Kartlar birleştirilmez.`
                  : undefined
              }
            />
          </div>
        )}
        <Textarea
          label="Not (isteğe bağlı)"
          name="customer-note"
          maxLength={NOTE_MAX}
          rows={3}
          placeholder="ör. Tercih ettiği çalışan, aranmak istediği saatler"
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (errors.note) setErrors((x) => ({ ...x, note: undefined }));
          }}
          error={errors.note}
          hint={`${NOTE_PRIVACY_HINT} ${note.length}/${NOTE_MAX}`}
        />
      </fieldset>

      {uncertain && (
        <p role="status" className="rounded-xl border border-warning-500/30 bg-warning-500/10 px-4 py-3 text-xs leading-relaxed text-warning-300">
          Bağlantı kesildi; değişiklik kaydedilmiş olabilir. “Tekrar dene” aynı isteği yeniden gönderir, iki kez uygulanmaz.
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {uncertain && (
          <Button type="button" variant="ghost" onClick={discard} disabled={busy}>
            Vazgeç
          </Button>
        )}
        <Button
          type="submit"
          variant={dirty || uncertain ? 'gold' : 'dark'}
          loading={busy}
          disabled={!dirty && !uncertain}
          icon={uncertain ? <RotateCcw className="h-4 w-4" /> : <Save className="h-4 w-4" />}
        >
          {uncertain ? 'Tekrar dene' : 'Kaydet'}
        </Button>
      </div>
    </form>
  );
}

// -------------------------------------------------------------------------------------------------

function History({ items, opening, onOpen }: { items: CustomerHistoryItem[]; opening: string | null; onOpen: (id: string) => void }) {
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-mist-2">
        Randevu geçmişi
        {items.length > 0 && <span className="rounded-md bg-coal-3 px-1.5 text-[11px] tabular-nums tracking-normal text-mist">{items.length}</span>}
      </h3>
      {!items.length ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-mist-2">Bu kartta henüz randevu yok.</p>
      ) : (
        <div className="space-y-2">
          {items.map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => onOpen(h.id)}
              disabled={!!opening && opening !== h.id}
              aria-busy={opening === h.id || undefined}
              className="block w-full rounded-xl border border-line-soft px-4 py-3 text-left transition hover:border-white/30 disabled:opacity-60"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 text-sm font-medium tabular-nums text-white">{historyWhen(h.starts_at)}</p>
                <p className="shrink-0 text-sm tabular-nums text-white">{formatTRY(h.total_price)}</p>
              </div>
              <p className="mt-0.5 truncate text-xs text-mist-2">
                {h.service_name} · {h.employee_name}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <SourceBadge source={h.source} />
                <AppointmentStatusBadge status={h.status} owner />
                <CollectionBadge status={h.collection_status} />
                {opening === h.id && <Spinner className="h-4 w-4" />}
              </div>
            </button>
          ))}
          {items.length >= HISTORY_MAX && <p className="pt-1 text-center text-xs text-mist-2">Son {HISTORY_MAX} randevu gösteriliyor.</p>}
        </div>
      )}
    </section>
  );
}
