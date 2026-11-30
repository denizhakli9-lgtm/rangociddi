import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Receipt, RotateCcw } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FieldWrap, Input } from '@/components/ui/Field';
import { useToast } from '@/contexts/ToastContext';
import { friendlyError } from '@/lib/errors';
import { addDays, dateKey, formatTRY, keyLabel } from '@/lib/format';
import type { ExpenseCategory } from '@/lib/types';
import { useOwnerBusiness } from './OwnerContext';
import { CATEGORY_LABEL, CATEGORY_OPTIONS, addExpense, newRequestKey } from './ledgerApi';
import { parseTrNumber } from './number';

export interface ExpenseModalProps {
  open: boolean;
  /**
   * The sheet was closed. `maybeSaved` is true when the last attempt got no answer, so the expense may have
   * been saved: the parent should reload what it shows. Closing is not possible while a request is running.
   */
  onClose: (maybeSaved?: boolean) => void;
  /** Called after the expense was saved. The sheet then closes itself (onClose) as well. */
  onSaved: () => void;
}

const FORM_ID = 'expense-form';
const MAX_AMOUNT = 1_000_000;
const MAX_PAST_DAYS = 370;

/** "+ Gider": one business expense (rent, salary, supplies …) paid on a given day. */
export function ExpenseModal(props: ExpenseModalProps) {
  // Mounted only while open, so every opening starts with an empty form and a fresh request key.
  if (!props.open) return null;
  return <ExpenseSheet {...props} />;
}

interface Payload {
  amount: number;
  date: string;
  category: ExpenseCategory;
  description: string;
}

type Errors = Partial<Record<'amount' | 'date' | 'category', string>>;

/** The VEYRA_* code of a server error, or null when the request may not have reached the server. */
function serverCode(err: unknown): string | null {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  return message.match(/VEYRA_[A-Z0-9_]+/)?.[0] ?? null;
}

function ExpenseSheet({ onClose, onSaved }: ExpenseModalProps) {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const today = useMemo(() => dateKey(), []);
  const minDate = addDays(today, -MAX_PAST_DAYS);

  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState<ExpenseCategory | null>(null);
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  // The last attempt got no answer (connection lost): it may or may not have been saved. The inputs stay
  // locked and "Tekrar dene" resends exactly the same request with the same key, so it is saved at most once.
  const [uncertain, setUncertain] = useState(false);
  const keyRef = useRef(newRequestKey());
  const payloadRef = useRef<Payload | null>(null);

  const parsed = parseTrNumber(amount);
  const locked = busy || uncertain;
  // Escape, the backdrop, X and "Vazgeç": not while a request runs; after a lost answer the parent reloads.
  const close = () => {
    if (busy) return;
    onClose(uncertain);
  };

  const validate = (): { errs: Errors; payload: Payload | null } => {
    const errs: Errors = {};
    if (!amount.trim()) errs.amount = 'Tutarı yazın.';
    else if (parsed == null) errs.amount = 'Tutarı 1.250 veya 1250,50 biçiminde yazın.';
    else if (parsed <= 0) errs.amount = 'Tutar sıfırdan büyük olmalı.';
    else if (parsed > MAX_AMOUNT) errs.amount = `Tutar en fazla ${formatTRY(MAX_AMOUNT)} olabilir.`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errs.date = 'Tarih seçin.';
    else if (date > today) errs.date = 'Tarih bugünden ileri olamaz.';
    else if (date < minDate) errs.date = `En fazla ${MAX_PAST_DAYS} gün öncesine gider kaydedilebilir.`;
    if (!category) errs.category = 'Kategori seçin.';
    const ok = !Object.keys(errs).length && parsed != null && category != null;
    return { errs, payload: ok ? { amount: parsed, date, category, description: description.trim() } : null };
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
    try {
      await addExpense({ businessId: business.id, requestKey: keyRef.current, ...payload });
    } catch (err) {
      setBusy(false);
      toast(friendlyError(err), 'error');
      if (serverCode(err)) {
        // A definite answer from the server: nothing was saved. Unlock and use a new key for the next try.
        keyRef.current = newRequestKey();
        payloadRef.current = null;
        setUncertain(false);
      } else {
        setUncertain(true);
      }
      return;
    }
    keyRef.current = newRequestKey();
    payloadRef.current = null;
    setUncertain(false);
    setBusy(false);
    toast('Gider kaydedildi', 'success');
    onSaved();
    onClose(false);
  };

  return (
    <Modal
      open
      onClose={close}
      title="Gider ekle"
      subtitle="Kira, maaş, malzeme gibi işletme giderleri"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={close}>
            Vazgeç
          </Button>
          <Button type="submit" form={FORM_ID} loading={busy} icon={uncertain ? <RotateCcw className="h-4 w-4" /> : <Receipt className="h-4 w-4" />}>
            {uncertain ? 'Tekrar dene' : 'Gideri kaydet'}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} noValidate onSubmit={submit}>
        <fieldset disabled={locked} className="min-w-0 space-y-5">
          <Input
            label="Tutar"
            name="expense-amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              if (errors.amount) setErrors((x) => ({ ...x, amount: undefined }));
            }}
            trailing={<span className="px-2 text-sm text-mist-2" aria-hidden>₺</span>}
            error={errors.amount}
            hint={parsed != null && parsed > 0 ? `Kaydedilecek: ${formatTRY(parsed)}` : undefined}
          />

          <Input
            label="Tarih"
            name="expense-date"
            type="date"
            min={minDate}
            max={today}
            value={date}
            onChange={(e) => {
              if (!e.target.value) return;
              setDate(e.target.value);
              if (errors.date) setErrors((x) => ({ ...x, date: undefined }));
            }}
            error={errors.date}
            hint={/^\d{4}-\d{2}-\d{2}$/.test(date) ? keyLabel(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : undefined}
          />

          <FieldWrap label="Kategori" error={errors.category}>
            <div role="radiogroup" aria-label="Kategori" className="flex flex-wrap gap-2">
              {CATEGORY_OPTIONS.map((c) => {
                const on = category === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setCategory(c);
                      if (errors.category) setErrors((x) => ({ ...x, category: undefined }));
                    }}
                    className={`min-h-11 rounded-full border px-4 text-sm font-medium transition-colors disabled:opacity-60 ${
                      on ? 'border-gold-500 bg-primary text-primary-fg' : 'border-line bg-coal text-white hover:border-white/30'
                    }`}
                  >
                    {CATEGORY_LABEL[c]}
                  </button>
                );
              })}
            </div>
          </FieldWrap>

          <Input
            label="Açıklama (isteğe bağlı)"
            name="expense-description"
            autoComplete="off"
            maxLength={200}
            placeholder="ör. Kasım kirası"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          {uncertain && (
            <p role="status" className="rounded-xl border border-warning-500/30 bg-warning-500/10 px-4 py-3 text-xs leading-relaxed text-warning-300">
              Sunucudan yanıt alınamadı; gider kaydedilmiş olabilir. &quot;Tekrar dene&quot; aynı kaydı yeniden gönderir ve ikinci kez
              oluşturmaz, bu yüzden bilgiler kilitli. Kapatırsanız liste yenilenir; gideri orada kontrol edin.
            </p>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
