import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Store, Trash2 } from 'lucide-react';
import { FieldWrap, Input } from '@/components/ui/Field';
import { formatTRY, keyLabel, toKurus } from '@/lib/format';
import type { CollectionEntry, PaymentMethod } from '@/lib/types';
import { METHOD_LABEL, METHOD_OPTIONS } from './ledgerApi';
import { parseTrNumber } from './number';

/** What the owner typed in a salon payment or refund form. `amount` is the raw text (Turkish number format). */
export interface MoneyDraft {
  amount: string;
  method: PaymentMethod | null;
  date: string;
  /** Pay form only: the amount is less than what is due and the rest is waived (discount). */
  closesDue?: boolean;
}

/** What stays open after paying `amount` of `due` (0 when the amount covers it). */
function restAfter(due: number, amount: number | null): number {
  if (amount == null || amount <= 0) return 0;
  return Math.max(0, toKurus(due) - toKurus(amount)) / 100;
}

export interface MoneyErrors {
  amount?: string;
  method?: string;
  date?: string;
}

/**
 * Amount, method and date of one salon collection ('pay') or of a refund of one collection ('refund').
 * Used inside AppointmentDetailModal as an in-place mode (never as a modal of its own).
 */
export function MoneyFields({
  kind,
  draft,
  onChange,
  errors,
  disabled,
  minDate,
  maxDate,
  amountHint,
  due,
}: {
  kind: 'pay' | 'refund';
  draft: MoneyDraft;
  onChange: (next: MoneyDraft) => void;
  errors: MoneyErrors;
  disabled: boolean;
  minDate?: string;
  maxDate: string;
  /** Shown under the amount ("Kalan ₺X", "En fazla ₺Y"). */
  amountHint?: string;
  /** Pay form: the open amount. A smaller amount offers "Kalan ₺X indirim olarak kapatılsın". */
  due?: number;
}) {
  const parsed = parseTrNumber(draft.amount);
  const rest = kind === 'pay' && due != null ? restAfter(due, parsed) : 0;
  const hint = [parsed != null && parsed > 0 ? `Kaydedilecek: ${formatTRY(parsed)}` : '', amountHint ?? ''].filter(Boolean).join(' · ') || undefined;
  const methodLabel = kind === 'pay' ? 'Salonda nasıl ödendi?' : 'İade nasıl yapıldı?';
  return (
    <div className="space-y-4">
      <Input
        label={kind === 'pay' ? 'Alınan tutar (₺)' : 'İade tutarı (₺)'}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        value={draft.amount}
        disabled={disabled}
        error={errors.amount}
        hint={hint}
        onChange={(e) => onChange({ ...draft, amount: e.target.value })}
      />
      <FieldWrap label={methodLabel} error={errors.method}>
        <div role="radiogroup" aria-label={methodLabel} className="flex flex-wrap gap-2">
          {METHOD_OPTIONS.map((m) => {
            const on = draft.method === m;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={disabled}
                onClick={() => onChange({ ...draft, method: m })}
                className={`min-h-11 rounded-full border px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  on ? 'border-gold-500 bg-primary text-primary-fg' : 'border-line bg-coal text-mist hover:border-white/30 hover:text-white'
                }`}
              >
                {METHOD_LABEL[m]}
              </button>
            );
          })}
        </div>
      </FieldWrap>
      <Input
        type="date"
        label={kind === 'pay' ? 'Ödeme tarihi' : 'İade tarihi'}
        value={draft.date}
        min={minDate}
        max={maxDate}
        disabled={disabled}
        error={errors.date}
        onChange={(e) => onChange({ ...draft, date: e.target.value })}
      />
      {rest > 0 && (
        <label className={`flex items-start gap-3 rounded-xl border border-line bg-coal px-4 py-3 ${disabled ? 'opacity-60' : 'cursor-pointer hover:border-white/30'}`}>
          <input
            type="checkbox"
            checked={!!draft.closesDue}
            disabled={disabled}
            onChange={(e) => onChange({ ...draft, closesDue: e.target.checked })}
            className="mt-0.5 h-5 w-5 shrink-0 accent-gold-500"
          />
          <span className="min-w-0">
            <span className="block text-sm text-white">Kalan {formatTRY(rest)} indirim olarak kapatılsın</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-mist-2">
              {draft.closesDue
                ? 'Randevu ödendi sayılır; kalan tutar beklenmez.'
                : 'İşaretlemezseniz kalan tutar “Ödeme bekliyor” olarak görünmeye devam eder.'}
            </span>
          </span>
        </label>
      )}
    </div>
  );
}

/** One salon collection as "₺500 · Nakit · 29 Kas 2026". */
export function CollectionText({ c }: { c: Pick<CollectionEntry, 'amount' | 'method' | 'entry_date'> }) {
  return (
    <>
      <span className="font-medium text-white">{formatTRY(c.amount)}</span>
      <span className="text-mist-2">
        {' '}
        · {METHOD_LABEL[c.method]} · {keyLabel(c.entry_date, { day: 'numeric', month: 'short', year: 'numeric' })}
      </span>
    </>
  );
}

/** Inline confirmation for deleting (voiding) a salon collection. */
export function VoidConfirm({ collection, reason, onReason, disabled }: { collection: CollectionEntry; reason: string; onReason: (v: string) => void; disabled: boolean }) {
  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-xl border border-error-500/30 bg-error-500/10 p-4 text-sm text-error-300">
        <Trash2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="font-medium">Bu tahsilat kaydı silinsin mi?</p>
          <p className="mt-1 tabular-nums">
            <CollectionText c={collection} />
          </p>
          <p className="mt-2 text-xs leading-relaxed">Kayıt Gelir &amp; Gider&apos;de &quot;Silindi&quot; olarak görünür ve toplamlara katılmaz. Yanlış girilen kayıtlar için kullanın; müşteriye geri ödeme yaptıysanız &quot;İade kaydet&quot;i seçin.</p>
        </div>
      </div>
      <Input label="Silme nedeni (isteğe bağlı)" value={reason} maxLength={200} disabled={disabled} placeholder="Örn. yanlış tutar girildi" onChange={(e) => onReason(e.target.value)} />
    </div>
  );
}

/** Inline confirmation after a cancellation: the business keeps this payment, nothing is owed back. */
export function RetainConfirm({ collection, note, onNote, disabled }: { collection: CollectionEntry; note: string; onNote: (v: string) => void; disabled: boolean }) {
  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-xl border border-line bg-ink/40 p-4 text-sm text-mist">
        <Store className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" aria-hidden />
        <div className="min-w-0">
          <p className="font-medium text-white">Bu ücret işletmede kalsın mı?</p>
          <p className="mt-1 tabular-nums">
            <CollectionText c={collection} />
          </p>
          <p className="mt-2 text-xs leading-relaxed text-mist-2">
            Örneğin iptal ücreti olarak alıkonduysa seçin. Tahsilat Gelir &amp; Gider&apos;de kalır, &quot;İadesi kaydedilmemiş iptal&quot; listesinden çıkar. Müşteriye geri ödeme yaptıysanız bunun yerine &quot;İade kaydet&quot;i kullanın.
          </p>
        </div>
      </div>
      <Input label="Not (isteğe bağlı)" value={note} maxLength={200} disabled={disabled} placeholder="Örn. son dakika iptal ücreti" onChange={(e) => onNote(e.target.value)} />
    </div>
  );
}

/** Warning box used inside the in-place money forms. */
export function MoneyNotice({ children, tone = 'warning' }: { children: ReactNode; tone?: 'warning' | 'info' | 'success' }) {
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertTriangle;
  const cls =
    tone === 'success'
      ? 'border-success-500/30 bg-success-500/10 text-success-300'
      : tone === 'info'
        ? 'border-info-500/30 bg-info-500/10 text-info-300'
        : 'border-warning-500/30 bg-warning-500/10 text-warning-300';
  return (
    <div className={`flex gap-2.5 rounded-xl border p-3 text-xs leading-relaxed ${cls}`} role={tone === 'warning' ? 'alert' : undefined}>
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
