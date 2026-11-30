import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronRight, RotateCcw, Search, UserPlus, UserSquare2 } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { formatDate } from '@/lib/format';
import { formatTrPhone } from '@/lib/validation';
import { friendlyError } from '@/lib/errors';
import { Input, Textarea } from '@/components/ui/Field';
import { Avatar } from '@/components/ui/Brand';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import { useToast } from '@/contexts/ToastContext';
import type { CustomerCard } from '@/lib/types';
import { useOwnerBusiness } from './OwnerContext';
import { CustomerDetailModal, CustomerTag } from './CustomerDetailModal';
import { NOTE_PRIVACY_HINT, fetchCustomerList, newRequestKey, phoneKey, saveCustomer } from './ledgerApi';

type Filter = 'all' | 'rango' | 'business';
type Sheet = null | { kind: 'new'; name: string; phone: string } | { kind: 'card'; id: string };

const PAGE = 100;
const NOTE_MAX = 500;
const FORM_ID = 'new-customer-form';

const trLower = (s: string) => s.toLocaleLowerCase('tr-TR');

/** Turkish numbers as "0532 123 45 67"; anything else (foreign numbers) as stored. */
function displayPhone(raw: string): string {
  const key = phoneKey(raw);
  return key && key.length === 10 ? formatTrPhone(key) : raw.trim();
}

/** The VEYRA_* code of a server error, or null when the request may not have reached the server. */
function serverCode(err: unknown): string | null {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  return message.match(/VEYRA_[A-Z0-9_]+/)?.[0] ?? null;
}

/**
 * Name contains the text (Turkish lower-case), the e-mail contains it (any case), or the phone contains the typed
 * digits in any common notation.
 */
function matchesQuery(c: CustomerCard, text: string, emailText: string, digits: string): boolean {
  if (text && trLower(c.name).includes(text)) return true;
  if (emailText && c.email && c.email.toLowerCase().includes(emailText)) return true;
  if (digits.length < 3) return false;
  const raw = (c.phone ?? '').replace(/\D/g, '');
  if (raw.includes(digits)) return true;
  const key = c.phone_key ?? phoneKey(c.phone);
  if (!key) return false;
  const typedKey = phoneKey(digits);
  if (typedKey && key.includes(typedKey)) return true;
  // "0532…", "90532…" and "532…" all search the national digits.
  const national = digits.replace(/^(?:00)?90(?=5)/, '').replace(/^0+/, '');
  return national.length >= 3 && key.includes(national);
}

/** Cards the list shows. A card the business erased itself is gone from the list (its appointments keep it). */
const isShown = (c: CustomerCard) => !(c.erased && !c.is_rango);

export default function Customers() {
  const { business } = useOwnerBusiness();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE);
  const [sheet, setSheet] = useState<Sheet>(null);
  const { data, loading, error, reload } = useAsync(() => fetchCustomerList(business.id), [business.id]);

  const cards = useMemo(() => (data ?? []).filter(isShown), [data]);
  const counts = useMemo(() => {
    const rango = cards.filter((c) => c.is_rango).length;
    return { all: cards.length, rango, business: cards.length - rango };
  }, [cards]);
  const hiddenErased = (data?.length ?? 0) - cards.length;

  const filtered = useMemo(() => {
    const q = query.trim();
    const hasText = /[\p{L}@]/u.test(q);
    const text = hasText ? trLower(q) : '';
    // E-mail addresses are compared in plain lower case ("I" → "i", not the Turkish "ı").
    const emailText = hasText ? q.toLowerCase() : '';
    const digits = q.replace(/\D/g, '');
    return cards.filter((c) => (filter === 'all' || (filter === 'rango') === c.is_rango) && (!q || matchesQuery(c, text, emailText, digits)));
  }, [cards, filter, query]);

  const openNew = (seed = '') => {
    const s = seed.trim();
    const looksLikePhone = s.replace(/\D/g, '').length >= 7 && !/\p{L}/u.test(s);
    setSheet({ kind: 'new', name: looksLikePhone ? '' : s, phone: looksLikePhone ? formatTrPhone(s) : '' });
  };

  const openCard = sheet?.kind === 'card' ? sheet.id : null;
  const listRow = openCard ? (data ?? []).find((c) => c.id === openCard) ?? null : null;
  const filters: { value: Filter; label: string; count: number }[] = [
    { value: 'all', label: 'Toplam müşteri', count: counts.all },
    { value: 'rango', label: 'Rango müşterisi', count: counts.rango },
    { value: 'business', label: 'İşletme kaydı', count: counts.business },
  ];
  const visible = filtered.slice(0, limit);

  return (
    <div>
      <PageHeader
        eyebrow="Müşteriler"
        title="Müşteriler"
        text="Rango'dan ve sizin eklediğiniz randevuların müşterileri"
        action={
          <Button type="button" icon={<UserPlus className="h-4 w-4" />} onClick={() => openNew()}>
            Müşteri
          </Button>
        }
      />

      <div className="mb-4 max-w-md">
        <Input
          aria-label="Müşteri ara"
          type="search"
          placeholder="Ad, telefon veya e-posta ile ara"
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE);
          }}
          icon={<Search className="h-4 w-4" />}
        />
      </div>

      {data && cards.length > 0 && (
        <div role="group" aria-label="Müşteri türü" className="mb-5 grid grid-cols-3 gap-2 sm:max-w-xl">
          {filters.map((f) => {
            const on = filter === f.value;
            return (
              <button
                key={f.value}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setFilter(on && f.value !== 'all' ? 'all' : f.value);
                  setLimit(PAGE);
                }}
                className={`min-h-[60px] min-w-0 rounded-xl border px-2.5 py-2.5 text-left transition-colors sm:px-3 ${
                  on ? 'border-gold-500/60 bg-gold-500/10' : 'border-line bg-coal hover:border-white/30'
                }`}
              >
                <span className="block text-lg font-semibold leading-tight tabular-nums text-white">{f.count}</span>
                <span className="mt-0.5 block text-[11px] leading-tight text-mist-2 [overflow-wrap:anywhere]">{f.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {loading && !data ? (
        <SkeletonList count={5} className="h-20" />
      ) : error && !data ? (
        <ErrorState onRetry={() => void reload()} error={error} />
      ) : !cards.length ? (
        <EmptyState
          icon={<UserSquare2 className="h-6 w-6" />}
          title="Henüz müşteri kartı yok"
          text="Rango'dan gelen ya da sizin eklediğiniz randevuların müşterileri burada listelenir. Telefonla ya da kapıdan gelen bir müşteriyi şimdi ekleyebilirsiniz."
          action={
            <Button type="button" icon={<UserPlus className="h-4 w-4" />} onClick={() => openNew()}>
              Müşteri ekle
            </Button>
          }
        />
      ) : !filtered.length ? (
        <EmptyState
          icon={<Search className="h-6 w-6" />}
          title="Sonuç bulunamadı"
          text={query.trim() ? `“${query.trim()}” ile eşleşen müşteri yok.` : 'Bu grupta müşteri yok.'}
          action={
            query.trim() ? (
              <Button type="button" variant="outline" icon={<UserPlus className="h-4 w-4" />} onClick={() => openNew(query)}>
                Yeni müşteri olarak ekle
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="card divide-y divide-line-soft overflow-hidden">
            {visible.map((c) => (
              <CustomerRow key={c.id} c={c} onOpen={() => setSheet({ kind: 'card', id: c.id })} />
            ))}
          </div>
          {filtered.length > visible.length && (
            <div className="mt-4 flex justify-center">
              <Button type="button" variant="outline" onClick={() => setLimit((n) => n + PAGE)}>
                Daha fazla göster ({filtered.length - visible.length})
              </Button>
            </div>
          )}
        </>
      )}

      {data && hiddenErased > 0 && (
        <p className="mt-4 text-center text-xs text-mist-2">
          Kaydını sildiğiniz {hiddenErased} müşteri listede gösterilmiyor; randevu ve ödeme kayıtları duruyor.
        </p>
      )}

      <NewCustomerModal
        open={sheet?.kind === 'new'}
        initialName={sheet?.kind === 'new' ? sheet.name : ''}
        initialPhone={sheet?.kind === 'new' ? sheet.phone : ''}
        cards={cards}
        onClose={(maybeSaved) => {
          setSheet(null);
          // After a request that got no answer the card may exist: show what the server has.
          if (maybeSaved) void reload();
        }}
        onListStale={reload}
        onOpenCard={(id) => setSheet({ kind: 'card', id })}
        onCreated={(id) => {
          void reload();
          setSheet({ kind: 'card', id });
        }}
      />

      <CustomerDetailModal
        customerId={openCard}
        card={listRow}
        cards={cards}
        onClose={() => setSheet(null)}
        onChanged={() => void reload()}
        onOpenCustomer={(id) => setSheet({ kind: 'card', id })}
      />
    </div>
  );
}

function CustomerRow({ c, onOpen }: { c: CustomerCard; onOpen: () => void }) {
  const when = c.last_visit ?? c.next_visit;
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-white/[0.03] sm:gap-4 sm:px-5">
      <Avatar name={c.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-white">{c.name}</p>
        <div className="mt-1 flex min-w-0 items-center gap-2">
          <CustomerTag isRango={c.is_rango} />
          <span className="min-w-0 truncate whitespace-nowrap text-xs tabular-nums text-mist-2">{c.phone ? displayPhone(c.phone) : 'Telefon yok'}</span>
        </div>
        {/* Phones: visits and date on their own line, so the phone number is never cut off. */}
        <p className="mt-1 text-[11px] tabular-nums text-mist-2 sm:hidden">
          {c.visits} ziyaret · {when ? `${c.last_visit ? 'Son' : 'Randevu'} ${formatDate(when, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Henüz ziyaret yok'}
        </p>
        {c.note.trim() && <p className="mt-1 truncate text-xs text-mist">{c.note}</p>}
      </div>
      <div className="hidden shrink-0 text-right sm:block">
        <p className="text-sm tabular-nums text-white">{c.visits} ziyaret</p>
        <p className="mt-0.5 text-[11px] text-mist-2">
          {when ? (
            <>
              <span className="hidden sm:inline">{c.last_visit ? 'Son ziyaret ' : 'Randevu '}</span>
              {!c.last_visit && <span className="sm:hidden">Randevu </span>}
              {formatDate(when, { day: 'numeric', month: 'short', year: 'numeric' })}
            </>
          ) : (
            'Henüz ziyaret yok'
          )}
        </p>
      </div>
      <ChevronRight className="hidden h-4 w-4 shrink-0 text-mist-3 sm:block" aria-hidden />
    </button>
  );
}

// -------------------------------------------------------------------------------------------------

interface NewCustomerModalProps {
  open: boolean;
  initialName: string;
  initialPhone: string;
  /** Cards of the business: a typed phone that is already on a card needs an explicit choice. */
  cards: CustomerCard[];
  /** `maybeSaved`: the last request got no answer, so the card may exist. */
  onClose: (maybeSaved: boolean) => void;
  /** The server knows a card with this phone that the loaded list does not: reload the list. */
  onListStale: () => Promise<void> | void;
  /** "Kartı aç": show an existing card instead of adding a new one. */
  onOpenCard: (id: string) => void;
  onCreated: (id: string) => void;
}

function NewCustomerModal(props: NewCustomerModalProps) {
  // Mounted only while open, so every opening starts empty (or from the search text) with a fresh request key.
  if (!props.open) return null;
  return <NewCustomerSheet {...props} />;
}

type NewErrors = Partial<Record<'name' | 'phone' | 'note' | 'match', string>>;

interface NewPayload {
  fullName: string;
  phone?: string;
  note?: string;
  confirmNew: boolean;
}

function NewCustomerSheet({ initialName, initialPhone, cards, onClose, onListStale, onOpenCard, onCreated }: NewCustomerModalProps) {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<NewErrors>({});
  const [busy, setBusy] = useState(false);
  // The last attempt got no answer (connection lost): it may or may not have been saved. The inputs stay
  // locked and "Tekrar dene" resends exactly the same request with the same key, so it is saved at most once.
  const [uncertain, setUncertain] = useState(false);
  // Phone key the owner confirmed as a different person ("Farklı kişi, yine de ekle").
  const [confirmNewKey, setConfirmNewKey] = useState<string | null>(null);
  // Phone key the server reported as already on a card although the loaded list had none.
  const [serverMatchKey, setServerMatchKey] = useState<string | null>(null);
  const keyRef = useRef(newRequestKey());
  const payloadRef = useRef<NewPayload | null>(null);
  const locked = busy || uncertain;

  const digits = phone.replace(/\D/g, '');
  const fullKey = digits.length === 11 ? phoneKey(phone) : null;
  const matched = fullKey ? cards.filter((c) => !c.erased && c.phone_key === fullKey) : [];
  const matchShown = !!fullKey && (matched.length > 0 || serverMatchKey === fullKey);
  const confirmedNew = matchShown && confirmNewKey === fullKey;
  const choicePending = matchShown && !confirmedNew;

  const validate = (): { errs: NewErrors; payload: NewPayload | null } => {
    const errs: NewErrors = {};
    const n = name.trim();
    if (n.length < 2) errs.name = 'Müşterinin adını yazın (en az 2 harf).';
    else if (n.length > 120) errs.name = 'Ad en fazla 120 karakter olabilir.';
    if (digits.length > 0 && (digits.length !== 11 || !fullKey)) errs.phone = 'Telefon numarasını eksiksiz yazın: 0532 123 45 67';
    if (note.trim().length > NOTE_MAX) errs.note = `Not en fazla ${NOTE_MAX} karakter olabilir.`;
    if (choicePending) errs.match = 'Bu numara kayıtlı. “Kartı aç” ya da “Farklı kişi, yine de ekle” seçin.';
    if (Object.keys(errs).length) return { errs, payload: null };
    return {
      errs,
      payload: { fullName: n, phone: phone.trim() || undefined, note: note.trim() || undefined, confirmNew: confirmedNew },
    };
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    let payload = uncertain ? payloadRef.current : null;
    if (!payload) {
      const { errs, payload: p } = validate();
      setErrors(errs);
      if (!p) return;
      payload = p;
      payloadRef.current = p;
    }
    setBusy(true);
    let id: string;
    try {
      id = await saveCustomer({ businessId: business.id, requestKey: keyRef.current, ...payload });
    } catch (err) {
      setBusy(false);
      const code = serverCode(err);
      if (!code) {
        toast(friendlyError(err), 'error');
        setUncertain(true);
        return;
      }
      // A definite answer from the server: nothing was saved. Unlock and use a new key for the next try.
      keyRef.current = newRequestKey();
      payloadRef.current = null;
      setUncertain(false);
      if (code === 'VEYRA_CUSTOMER_MATCH') {
        // The loaded list was out of date: show the existing card(s) and ask again.
        setServerMatchKey(fullKey);
        setConfirmNewKey(null);
        setErrors((x) => ({ ...x, match: 'Bu numara kayıtlı. “Kartı aç” ya da “Farklı kişi, yine de ekle” seçin.' }));
        void onListStale();
        return;
      }
      if (code.startsWith('VEYRA_LIMIT')) toast('Bugün için müşteri ekleme sınırına ulaşıldı. Yarın tekrar deneyin ya da destek ekibimize yazın.', 'error');
      else if (code === 'VEYRA_BOOKING_CLOSED') toast('İşletmeniz şu anda yeni müşteri kaydı ekleyemiyor. Ayrıntı için destek ekibimize yazın.', 'error');
      else toast(friendlyError(err), 'error');
      return;
    }
    keyRef.current = newRequestKey();
    payloadRef.current = null;
    setUncertain(false);
    setBusy(false);
    toast('Müşteri eklendi', 'success');
    onCreated(id);
  };

  const close = () => onClose(uncertain || busy);

  return (
    <Modal
      open
      onClose={close}
      title="Müşteri ekle"
      subtitle="Telefonla, mesajla ya da kapıdan gelen müşteriler için"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            Vazgeç
          </Button>
          <Button type="submit" form={FORM_ID} loading={busy} icon={uncertain ? <RotateCcw className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}>
            {uncertain ? 'Tekrar dene' : confirmedNew ? 'Yeni kart olarak ekle' : 'Müşteriyi ekle'}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} noValidate onSubmit={submit}>
        <fieldset disabled={locked} className="min-w-0 space-y-5">
          <Input
            label="Ad soyad"
            name="new-customer-name"
            autoComplete="off"
            autoFocus={!initialName && !initialPhone}
            maxLength={120}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (errors.name) setErrors((x) => ({ ...x, name: undefined }));
            }}
            error={errors.name}
          />
          <div className="space-y-3">
            <Input
              label="Telefon (isteğe bağlı)"
              name="new-customer-phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="0532 123 45 67"
              value={phone}
              onChange={(e) => {
                setPhone(formatTrPhone(e.target.value));
                if (errors.phone || errors.match) setErrors((x) => ({ ...x, phone: undefined, match: undefined }));
              }}
              error={errors.phone}
            />
            {matchShown && (
              <div className="space-y-3 rounded-xl border border-warning-500/30 bg-warning-500/10 p-4" data-field-error={choicePending || undefined}>
                <p className="text-sm font-medium text-white">
                  {matched.length ? `Bu numara kayıtlı: ${matched.map((m) => m.name).join(', ')}` : 'Bu numara kayıtlı bir müşteriye ait.'}
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {matched.map((m) => (
                    <Button
                      key={m.id}
                      type="button"
                      variant="outline"
                      className="max-w-full"
                      aria-label={`${m.name} kartını aç`}
                      onClick={() => onOpenCard(m.id)}
                    >
                      <span className="min-w-0 truncate">{matched.length > 1 ? `Kartı aç: ${m.name}` : 'Kartı aç'}</span>
                      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
                    </Button>
                  ))}
                  <button
                    type="button"
                    aria-pressed={confirmedNew}
                    onClick={() => {
                      setConfirmNewKey(confirmedNew ? null : fullKey);
                      if (errors.match) setErrors((x) => ({ ...x, match: undefined }));
                    }}
                    className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-colors disabled:opacity-60 ${
                      confirmedNew ? 'border-gold-500 bg-primary text-primary-fg' : 'border-line bg-coal text-white hover:border-white/30'
                    }`}
                  >
                    {confirmedNew && <Check className="h-4 w-4" aria-hidden />}
                    Farklı kişi, yine de ekle
                  </button>
                </div>
                {errors.match ? (
                  <p className="text-xs text-error-300">{errors.match}</p>
                ) : (
                  <p className="text-xs text-mist-2">Kartlar birleştirilmez. Aynı kişiyse mevcut kartı açın.</p>
                )}
              </div>
            )}
          </div>
          <Textarea
            label="Not (isteğe bağlı)"
            name="new-customer-note"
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
          {uncertain && (
            <p role="status" className="rounded-xl border border-warning-500/30 bg-warning-500/10 px-4 py-3 text-xs leading-relaxed text-warning-300">
              Bağlantı kesildi; müşteri kaydedilmiş olabilir. “Tekrar dene” aynı kaydı yeniden gönderir, ikinci bir kart açmaz.
            </p>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
