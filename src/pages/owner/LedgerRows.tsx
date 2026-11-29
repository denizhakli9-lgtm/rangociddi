import { ChevronRight, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { SourceBadge } from '@/components/ui/Badge';
import { Spinner } from '@/components/ui/Feedback';
import { dateKey, formatTRY, keyLabel, toKurus } from '@/lib/format';
import type { LedgerCashRow, LedgerPendingRow } from '@/lib/types';
import { CATEGORY_LABEL, METHOD_LABEL, TXN_STATUS_LABEL } from './ledgerApi';

/** "+₺1.250" / "−₺300" (true minus sign) / "₺0". */
function signedTRY(value: number): string {
  const k = toKurus(value);
  if (k === 0) return formatTRY(0);
  return `${k > 0 ? '+' : '−'}${formatTRY(Math.abs(k) / 100)}`;
}

/** "29 Kas"; with the year when it is not the current one ("29 Kas 2025"). */
function shortDate(key: string): string {
  const sameYear = key.slice(0, 4) === dateKey().slice(0, 4);
  return keyLabel(key, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

function Dot() {
  return (
    <span aria-hidden className="text-mist-3">
      ·
    </span>
  );
}

const VOID_TEXT: Record<'collection' | 'refund' | 'expense', string> = {
  collection: 'Bu tahsilat kaydı silinsin mi? Tutar toplamlardan çıkar; randevu yeniden ödeme bekleyen olarak görünebilir.',
  refund: 'Bu iade kaydı silinsin mi? İade edilen tutar yeniden tahsil edilmiş sayılır.',
  expense: 'Bu gider kaydı silinsin mi? Tutar giderlerden çıkar.',
};

/**
 * One cash movement, two stacked lines so it fits a 390px screen:
 *   description ................................ +₺1.250
 *   29 Kas · [Rango] · Tahsil edildi · Nakit        [Sil]
 * Deleted (voided) rows stay in the list, muted and struck through, and are not part of the total.
 */
export function CashRow({
  row,
  confirming,
  busy,
  uncertain,
  locked,
  onAskVoid,
  onCancelVoid,
  onConfirmVoid,
}: {
  row: LedgerCashRow;
  /** The inline "Silinsin mi?" box of this row is open. */
  confirming: boolean;
  /** The delete request of this row is in flight. */
  busy: boolean;
  /** The last delete attempt of this row got no answer (connection lost): the button reads "Tekrar dene". */
  uncertain: boolean;
  /** Another row's delete is in flight: actions are disabled. */
  locked: boolean;
  onAskVoid: () => void;
  onCancelVoid: () => void;
  onConfirmVoid: () => void;
}) {
  const voided = row.voided;
  const amount = Number(row.amount);
  const amountTone = voided ? 'text-mist-3 line-through' : toKurus(amount) > 0 ? 'text-success-300' : toKurus(amount) < 0 ? 'text-error-300' : 'text-white';
  const canVoid = row.voidable && !voided && (row.kind === 'collection' || row.kind === 'refund' || row.kind === 'expense');
  const descId = `cash-${row.kind}-${row.id}`;

  return (
    <li className={`px-4 py-3 sm:px-5 ${voided ? 'bg-coal-2/40' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <p id={descId} className={`min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere] ${voided ? 'text-mist-2 line-through' : 'text-white'}`}>
          {row.description || '—'}
        </p>
        <span className={`shrink-0 text-sm font-semibold tabular-nums ${amountTone}`}>{signedTRY(amount)}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mist-2">
        <span className="tabular-nums">{shortDate(row.date)}</span>
        <Dot />
        {row.kind === 'expense' ? <span>Gider · {row.category ? CATEGORY_LABEL[row.category] : CATEGORY_LABEL.other}</span> : <SourceBadge source={row.source} />}
        <Dot />
        <span className={voided ? 'font-medium text-mist' : ''}>
          {TXN_STATUS_LABEL[row.status] ?? row.status}
          {!voided && row.method ? ` · ${METHOD_LABEL[row.method]}` : ''}
        </span>
        {canVoid && !confirming && (
          <button
            type="button"
            onClick={onAskVoid}
            disabled={locked}
            aria-describedby={descId}
            className="-my-2 ml-auto inline-flex min-h-10 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-mist transition-colors hover:bg-white/5 hover:text-error-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
            Sil
          </button>
        )}
      </div>
      {canVoid && confirming && (
        <div role="group" aria-labelledby={`${descId}-q`} className="mt-3 animate-fade-in rounded-xl border border-error-500/30 bg-error-500/5 p-3">
          <p id={`${descId}-q`} className="text-xs leading-relaxed text-error-300">
            {uncertain
              ? 'Bağlantı kesildi, silme işleminin sonucu alınamadı. Tekrar deneyebilirsiniz; kayıt iki kez silinmez.'
              : `${VOID_TEXT[row.kind as 'collection' | 'refund' | 'expense']} Kayıt listede "Silindi" olarak kalır.`}
          </p>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" className="min-h-10" onClick={onCancelVoid} disabled={busy}>
              Vazgeç
            </Button>
            <Button type="button" size="sm" variant="danger" className="min-h-10" icon={<Trash2 className="h-4 w-4" />} loading={busy} onClick={onConfirmVoid}>
              {uncertain ? 'Tekrar dene' : 'Sil'}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * One open amount (not cash). Rows the owner can act on (the customer still owes the salon, or a
 * cancelled visit whose collection was not refunded) are buttons that open the appointment.
 */
export function PendingRow({ row, onOpen, loading, disabled }: { row: LedgerPendingRow; onOpen?: () => void; loading?: boolean; disabled?: boolean }) {
  const body = (
    <>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 flex-1 text-sm font-medium text-white [overflow-wrap:anywhere]">{row.description || '—'}</p>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-white">{formatTRY(row.amount)}</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mist-2">
          <span className="tabular-nums">{shortDate(row.date)}</span>
          {row.source && (
            <>
              <Dot />
              <SourceBadge source={row.source} />
            </>
          )}
          <Dot />
          <span>{TXN_STATUS_LABEL[row.status] ?? row.status}</span>
        </div>
      </div>
      {onOpen && (
        <span className="flex h-10 w-6 shrink-0 items-center justify-end self-center text-mist-3" aria-hidden>
          {loading ? <Spinner className="h-4 w-4" /> : <ChevronRight className="h-4 w-4 transition group-hover:translate-x-0.5" />}
        </span>
      )}
    </>
  );

  if (!onOpen) return <li className="flex items-start gap-2 px-4 py-3 sm:px-5">{body}</li>;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        aria-busy={loading || undefined}
        className="group flex min-h-[56px] w-full items-start gap-2 px-4 py-3 text-left transition-colors hover:bg-white/[0.03] disabled:cursor-wait sm:px-5"
      >
        {body}
      </button>
    </li>
  );
}
