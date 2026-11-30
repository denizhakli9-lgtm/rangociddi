import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  FlaskConical,
  HelpCircle,
  History,
  Hourglass,
  Info,
  Landmark,
  Plus,
  Receipt,
  RotateCcw,
  SearchCheck,
  Store,
  Undo2,
  Wallet,
} from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { dateKey, formatDate, formatTRY, toKurus } from '@/lib/format';
import { friendlyError } from '@/lib/errors';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Brand';
import { EmptyState, ErrorState } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import type { Appointment, LedgerCashRow, LedgerData, LedgerPendingKind, LedgerPendingRow, LedgerSummary } from '@/lib/types';
import { useOwnerBusiness } from './OwnerContext';
import { fetchOwnerAppointment } from './ownerApi';
import { PERIOD_OPTIONS, SOURCE_LABEL, fetchLedger, periodRange, voidLedgerEntry, type PeriodKind } from './ledgerApi';
import { AppointmentDetailModal } from './AppointmentDetailModal';
import { ExpenseModal } from './ExpenseModal';
import { CashRow, PendingRow } from './LedgerRows';

/** ?donem=bugun|hafta|ay keeps the chosen period in the address (back button, reload, deep links). */
const PERIOD_PARAM: Record<PeriodKind, string> = { today: 'bugun', week: 'hafta', month: 'ay' };

function periodFromParam(raw: string | null): PeriodKind {
  return raw === PERIOD_PARAM.week ? 'week' : raw === PERIOD_PARAM.month ? 'month' : 'today';
}

/** Rows shown before "Daha fazla göster". */
const CASH_PAGE = 40;
const PENDING_PAGE = 6;

/** Why a kapora Rango holds is neither "Rango'dan aktarım bekleniyor" nor refunded yet (shown on the card and the list). */
const NEEDS_REVIEW_TEXT =
  'Kapora, reddedilen ya da işletme veya sistem tarafından iptal edilen bir randevuda kaldı. Aktarılıp aktarılmayacağına ya da iade edileceğine Rango karar verecek.';
const LEGACY_TEXT =
  'Bu özellik açılmadan önce ödenmiş kaporalar. Daha önce size elden ya da havaleyle aktarılmış olabilir; Rango kontrol edip kaydedecek.';

/** Open amounts, grouped in the order the owner should look at them (actionable first). */
const PENDING_GROUPS: { kind: LedgerPendingKind; title: string; hint?: string }[] = [
  { kind: 'awaiting', title: 'Ödeme bekleyen', hint: 'Randevuya dokunup ödemeyi kaydedin.' },
  { kind: 'refund_open', title: 'İadesi kaydedilmemiş iptal', hint: 'Randevuya dokunup iadeyi kaydedin ya da tahsilatı silin.' },
  { kind: 'pending_transfer', title: "Rango'dan aktarım bekleniyor" },
  { kind: 'after_appointment', title: 'Randevu sonrası aktarılacak' },
  { kind: 'deposit_refund_pending', title: 'Kapora iadesi sürüyor' },
  { kind: 'needs_review', title: 'Rango inceliyor', hint: NEEDS_REVIEW_TEXT },
  { kind: 'legacy_deposit', title: 'Rango ile mutabakat bekleniyor', hint: LEGACY_TEXT },
];
const OPENABLE: LedgerPendingKind[] = ['awaiting', 'refund_open'];

/** "₺1.250" or "−₺300" (true minus sign). */
function money(value: number): string {
  const k = toKurus(value);
  return k < 0 ? `−${formatTRY(-k / 100)}` : formatTRY(k / 100);
}

/** Exact sum of lira amounts (through kuruş). */
const sumTRY = (...values: (number | null | undefined)[]) => values.reduce<number>((t, v) => t + toKurus(v), 0) / 100;

/** The VEYRA_* code of a server error, or null when the request may not have reached the server. */
function serverCode(err: unknown): string | null {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  return message.match(/VEYRA_[A-Z0-9_]+/)?.[0] ?? null;
}

/**
 * "Gelir & Gider" (/isletme/gelir-gider): the business's cash summary for a period. Money counts only when it
 * really moved: salon collections and refunds recorded by the business, transfers Rango recorded, and
 * expenses. What is still owed or still held by Rango is shown separately and never added to the totals.
 */
export default function Ledger() {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const period = periodFromParam(params.get('donem'));
  const [today, setToday] = useState(() => dateKey());
  const range = useMemo(() => periodRange(period, today), [period, today]);

  const { data, loading, error, reload } = useAsync(() => fetchLedger(business.id, range.from, range.to), [business.id, range.from, range.to]);
  // useAsync keeps the previous result while the next one loads: never show another period's numbers.
  const current: LedgerData | null = data && data.from === range.from && data.to === range.to ? data : null;

  const [expenseOpen, setExpenseOpen] = useState(false);
  const [openAppt, setOpenAppt] = useState<Appointment | null>(null);
  const [loadingAppt, setLoadingAppt] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [uncertainId, setUncertainId] = useState<string | null>(null);
  const [cashLimit, setCashLimit] = useState(CASH_PAGE);

  const setPeriod = (p: PeriodKind) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('donem', PERIOD_PARAM[p]);
        return next;
      },
      { replace: true },
    );
  };

  // A new period starts with a short list and no open delete question.
  useEffect(() => {
    setCashLimit(CASH_PAGE);
    setConfirmId(null);
    setUncertainId(null);
  }, [range.from, range.to]);

  // Stay current: a new Istanbul day (page left open overnight) moves the period; coming back to the app
  // (tab or Capacitor resume) reloads, since collections entered elsewhere or Rango transfers are not pushed.
  const todayRef = useRef(today);
  const reloadRef = useRef(reload);
  useEffect(() => {
    todayRef.current = today;
    reloadRef.current = reload;
  }, [today, reload]);
  useEffect(() => {
    const check = (reloadIfSameDay: boolean) => {
      const key = dateKey();
      if (key !== todayRef.current) setToday(key);
      else if (reloadIfSameDay) void reloadRef.current();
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

  const refresh = useCallback(() => {
    void reload();
  }, [reload]);

  // ---------------------------------------------------------------------------------------------
  // Delete (void) a collection, refund or expense. The server call is idempotent (an entry that is
  // already deleted is left as it is), so "Tekrar dene" after a lost connection is safe.

  const confirmVoid = async (row: LedgerCashRow) => {
    if (voidingId) return;
    setVoidingId(row.id);
    try {
      await voidLedgerEntry(row.id);
      setConfirmId(null);
      setUncertainId(null);
      toast('Kayıt silindi.', 'success');
      await reload();
    } catch (e) {
      toast(friendlyError(e), 'error');
      if (serverCode(e)) {
        // A definite answer (e.g. the collection has refunds): close the question and show the current state.
        setConfirmId(null);
        setUncertainId(null);
        await reload();
      } else {
        setUncertainId(row.id);
      }
    } finally {
      setVoidingId(null);
    }
  };

  // ---------------------------------------------------------------------------------------------
  // Open an appointment from "Bekleyenler" (payment still owed, or a cancelled visit not refunded).

  const openPending = async (row: LedgerPendingRow) => {
    if (!row.appointment_id || loadingAppt) return;
    setLoadingAppt(row.appointment_id);
    try {
      const appt = await fetchOwnerAppointment(business.id, row.appointment_id);
      if (appt) setOpenAppt(appt);
      else {
        toast('Randevu bulunamadı.', 'error');
        refresh();
      }
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setLoadingAppt(null);
    }
  };

  const s = current?.summary;
  const cash = current?.cash ?? [];
  const pending = current?.pending ?? [];
  const cashTotal = cash.reduce((sum, r) => (r.voided ? sum : sum + toKurus(r.amount)), 0) / 100;
  const expenseCount = cash.filter((r) => r.kind === 'expense' && !r.voided).length;
  const trackingKey = current?.tracking_since ? dateKey(new Date(current.tracking_since)) : null;

  useEffect(() => {
    if (import.meta.env.DEV && current && toKurus(cashTotal) !== toKurus(current.summary.net)) {
      console.error('Gelir & Gider: kasa hareketleri toplamı nakit farkıyla eşleşmiyor', { cashTotal, net: current.summary.net });
    }
  }, [current, cashTotal]);

  return (
    <div>
      <PageHeader
        title="Gelir & Gider"
        text={range.label}
        action={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setExpenseOpen(true)}>
            Gider
          </Button>
        }
      />

      <div className="mb-6 sm:w-fit">
        <Segmented value={period} onChange={setPeriod} options={PERIOD_OPTIONS} />
      </div>

      {!current && error ? (
        <ErrorState onRetry={refresh} error={error} />
      ) : !current || !s ? (
        <LedgerSkeleton />
      ) : (
        <div className="space-y-8">
          {!!error && !loading && (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-warning-500/30 bg-warning-500/10 px-4 py-3 text-sm text-warning-300">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">Güncel veriler alınamadı; son yüklenen bilgiler gösteriliyor.</span>
              <Button size="sm" variant="dark" className="min-h-10" icon={<RotateCcw className="h-4 w-4" />} onClick={refresh}>
                Tekrar dene
              </Button>
            </div>
          )}

          <section aria-label="Nakit özeti" className="space-y-3">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <MoneyCard
                label="İşletme randevularından tahsil edilen"
                value={money(s.business_collected)}
                sub="Salonda tahsil edilen, iadeler düşülmüş"
                icon={<Store />}
              />
              <MoneyCard label="Rango randevularından tahsil edilen" value={money(s.rango_collected)} sub={rangoSub(s)} icon={<Landmark />} />
              <MoneyCard label="Ödenen giderler" value={formatTRY(s.expenses)} sub={`${expenseCount} gider kaydı`} icon={<Receipt />} />
              <MoneyCard
                label="Giderler sonrası nakit farkı"
                value={money(s.net)}
                sub="Tahsilatlar ve aktarımlar − giderler"
                icon={<Wallet />}
                negative={toKurus(s.net) < 0}
              />
            </div>

            {toKurus(s.unknown_collected) !== 0 && (
              <div className="flex items-start gap-3 rounded-2xl border border-line bg-coal p-4">
                <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-mist-3" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm font-medium text-white">
                    <span>{SOURCE_LABEL.unknown}</span>
                    <span className="tabular-nums">{money(s.unknown_collected)}</span>
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-mist-2">Eski kayıtlardan; kanal toplamlarına eklenmedi, nakit farkına dahil edildi.</p>
                </div>
              </div>
            )}

            {toKurus(s.test_deposits_ignored) > 0 && (
              <div className="flex items-start gap-3 rounded-2xl border border-warning-500/30 bg-warning-500/10 p-4 text-sm text-warning-300">
                <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <p className="min-w-0 flex-1 leading-relaxed">
                  <span className="font-medium">Test kaporaları hesaba katılmadı ({formatTRY(s.test_deposits_ignored)}).</span>{' '}
                  <span className="text-xs text-warning-300/90">Bu dönemde test ödemesiyle alınan kaporalarda karttan gerçek tahsilat yapılmadı; aktarılmaz.</span>
                </p>
              </div>
            )}

            {trackingKey && trackingKey > range.from && (
              <p className="flex items-start gap-2 text-xs leading-relaxed text-mist-2">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mist-3" aria-hidden />
                <span>
                  Tahsilat takibi {formatDate(current.tracking_since)} tarihinde başladı. Daha önceki randevular ödeme bekleyen olarak sayılmaz; o günlerin
                  tahsilatlarını randevuya girerek kaydedebilirsiniz.
                </span>
              </p>
            )}
          </section>

          <section aria-labelledby="ledger-open-title">
            <div className="mb-3">
              <h2 id="ledger-open-title" className="text-base font-semibold text-white">
                Bekleyen tutarlar
              </h2>
              <p className="mt-0.5 text-xs text-mist-2">Henüz kasaya girmemiş tutarlar; yukarıdaki toplamlara eklenmez.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <OpenCard
                label="Rango'dan beklenen aktarım"
                value={formatTRY(s.pending_transfer_amount)}
                sub={[
                  s.pending_transfer_count > 0 ? `${s.pending_transfer_count} randevu` : null,
                  toKurus(s.after_appointment_amount) > 0 ? `Randevu sonrası aktarılacak ${formatTRY(s.after_appointment_amount)}` : null,
                ]}
                note="Şu an bekleyen, tüm dönemler. Aktarımı Rango kaydeder; ödeme altyapısı aktarım bilgisi göndermez. Aktarım yapıldığında nakit özetine girer."
                icon={<Hourglass />}
              />
              <OpenCard
                label="Ödeme bekleyen (tüm günler)"
                value={formatTRY(sumTRY(s.awaiting_amount, s.awaiting_older_amount))}
                sub={[
                  `${periodName(period)}: ${s.awaiting_count} randevu (${formatTRY(s.awaiting_amount)})`,
                  `Önceki günlerden: ${s.awaiting_older_count} randevu (${formatTRY(s.awaiting_older_amount)})`,
                ]}
                note={`Müşterilerin salonda ödemesi beklenen toplam: ${periodName(period).toLocaleLowerCase('tr-TR')} ve tahsilat takibi başladığından beri önceki günler. “Bugün” sayfasındaki “Ödeme bekleyen (tüm günler)” ile aynı toplamdır. Nakit özetine dahil değildir.`}
                icon={<Receipt />}
                tone={s.awaiting_count + s.awaiting_older_count > 0 ? 'warning' : undefined}
              />
              {s.refund_open_count > 0 && (
                <OpenCard
                  label="İadesi kaydedilmemiş iptal"
                  value={formatTRY(s.refund_open_amount)}
                  sub={[`${s.refund_open_count} randevu`]}
                  note="İptal edilen randevuda tahsil edilen tutarın iadesi kaydedilmedi. Randevuyu açıp iadeyi kaydedin ya da tahsilatı silin."
                  icon={<Undo2 />}
                  tone="error"
                />
              )}
              {s.needs_review_count > 0 && (
                <OpenCard
                  label="Rango inceliyor"
                  value={formatTRY(s.needs_review_amount)}
                  sub={[`${s.needs_review_count} kapora`]}
                  note={`${NEEDS_REVIEW_TEXT} Rango'dan beklenen aktarıma dahil değildir.`}
                  icon={<SearchCheck />}
                />
              )}
              {s.legacy_deposit_count > 0 && (
                <OpenCard
                  label="Rango ile mutabakat bekleniyor"
                  value={formatTRY(s.legacy_deposit_amount)}
                  sub={[`${s.legacy_deposit_count} kapora`]}
                  note={`${LEGACY_TEXT} Rango'dan beklenen aktarıma dahil değildir.`}
                  icon={<History />}
                />
              )}
            </div>
          </section>

          <section aria-labelledby="ledger-cash-title">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <h2 id="ledger-cash-title" className="text-base font-semibold text-white">
                  Kasa hareketleri
                </h2>
                <p className="mt-0.5 text-xs text-mist-2">{range.label}</p>
              </div>
              {cash.length > 0 && <span className="shrink-0 text-xs tabular-nums text-mist-2">{cash.length} kayıt</span>}
            </div>
            {cash.length === 0 ? (
              <EmptyState
                icon={<Wallet />}
                title="Bu dönemde kasa hareketi yok"
                text="Randevularda ödeme kaydettiğinizde, gider eklediğinizde ya da Rango aktarım yaptığında burada görünür."
                action={
                  <Button variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setExpenseOpen(true)}>
                    Gider ekle
                  </Button>
                }
              />
            ) : (
              <div className="card overflow-hidden">
                <ul className="divide-y divide-line-soft">
                  {cash.slice(0, cashLimit).map((row) => (
                    <CashRow
                      key={`${row.kind}:${row.id}`}
                      row={row}
                      confirming={confirmId === row.id}
                      busy={voidingId === row.id}
                      uncertain={uncertainId === row.id}
                      locked={!!voidingId}
                      onAskVoid={() => {
                        setConfirmId(row.id);
                        setUncertainId(null);
                      }}
                      onCancelVoid={() => {
                        setConfirmId(null);
                        // After a lost connection the entry may already be deleted: show the server's state.
                        if (uncertainId === row.id) {
                          setUncertainId(null);
                          refresh();
                        }
                      }}
                      onConfirmVoid={() => void confirmVoid(row)}
                    />
                  ))}
                </ul>
                {cash.length > cashLimit && (
                  <div className="border-t border-line-soft px-4 py-2 text-center sm:px-5">
                    <Button variant="ghost" size="sm" className="min-h-10" onClick={() => setCashLimit((n) => n + CASH_PAGE)}>
                      Daha fazla göster ({cash.length - cashLimit})
                    </Button>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 border-t border-line bg-coal-2/60 px-4 py-3 sm:px-5">
                  <span className="text-sm font-medium text-mist">Toplam</span>
                  <span className={`text-sm font-semibold tabular-nums ${toKurus(cashTotal) < 0 ? 'text-error-300' : 'text-white'}`}>{money(cashTotal)}</span>
                </div>
              </div>
            )}
          </section>

          <section aria-labelledby="ledger-pending-title">
            <div className="mb-3">
              <h2 id="ledger-pending-title" className="text-base font-semibold text-white">
                Bekleyenler
              </h2>
              <p className="mt-0.5 text-xs text-mist-2">Bekleyen tutarların ayrıntısı; kasa toplamına eklenmez.</p>
            </div>
            {pending.length === 0 ? (
              <div className="rounded-2xl border border-line bg-coal px-4 py-6 text-center text-sm text-mist-2">Bekleyen tutar yok.</div>
            ) : (
              <div className="space-y-4">
                {PENDING_GROUPS.map((g) => {
                  const rows = pending.filter((r) => r.kind === g.kind);
                  if (!rows.length) return null;
                  // The server lists every unpaid visit of the period but only the newest earlier ones.
                  const olderListed = g.kind === 'awaiting' ? rows.filter((r) => r.date < range.from).length : 0;
                  const olderCut = g.kind === 'awaiting' && s.awaiting_older_count > olderListed;
                  return (
                    <PendingGroup
                      key={g.kind}
                      title={g.title}
                      hint={
                        olderCut
                          ? `${g.hint ?? ''} Önceki günlerden en yeni ${olderListed} randevu listeleniyor; toplamın tamamı yukarıdaki “Ödeme bekleyen” kartında.`.trim()
                          : g.hint
                      }
                      rows={rows}
                      openable={OPENABLE.includes(g.kind)}
                      loadingId={loadingAppt}
                      onOpen={(r) => void openPending(r)}
                      resetKey={`${range.from}:${range.to}`}
                    />
                  );
                })}
              </div>
            )}
          </section>

          <Link
            to="/isletme/kazanc"
            className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-gold-400 transition-colors hover:text-gold-300"
          >
            Komisyon &amp; kapora ayrıntıları
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      )}

      <ExpenseModal
        open={expenseOpen}
        onClose={(maybeSaved) => {
          setExpenseOpen(false);
          // The last attempt got no answer: the expense may have been saved, so show what the server has.
          if (maybeSaved) refresh();
        }}
        onSaved={refresh}
      />
      <AppointmentDetailModal
        appt={openAppt}
        onClose={() => setOpenAppt(null)}
        onDone={() => {
          setOpenAppt(null);
          refresh();
        }}
        onChanged={refresh}
      />
    </div>
  );
}

function periodName(p: PeriodKind): string {
  return PERIOD_OPTIONS.find((o) => o.value === p)?.label ?? '';
}

function rangoSub(s: LedgerSummary): string {
  let text = `Salonda ${money(s.rango_in_salon)} · Aktarım ${formatTRY(s.rango_transfers_gross)}`;
  if (toKurus(s.rango_deductions) > 0) text += ` · Kesinti ${formatTRY(s.rango_deductions)}`;
  return text;
}

/**
 * StatCard layout with a value size that fits half of a 390px screen and an optional red value for a
 * negative result (StatCard itself always renders the value in the main text colour).
 */
function MoneyCard({ label, value, sub, icon, negative }: { label: string; value: string; sub?: string; icon: ReactNode; negative?: boolean }) {
  return (
    <div className="card min-w-0 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[13px] font-medium leading-snug text-mist-2">{label}</p>
        <span className="mt-0.5 shrink-0 text-mist-3 [&>svg]:h-[18px] [&>svg]:w-[18px]" aria-hidden>
          {icon}
        </span>
      </div>
      <p className={`mt-3 text-[22px] font-semibold leading-tight tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-[28px] sm:leading-none ${negative ? 'text-error-300' : 'text-white'}`}>
        {value}
      </p>
      {sub && <p className="mt-2 text-xs leading-relaxed text-mist-2">{sub}</p>}
    </div>
  );
}

const OPEN_TONE = {
  warning: 'border-warning-500/30',
  error: 'border-error-500/40',
} as const;

/** A balance that is not cash yet (Rango still holds it, or the customer still owes it). */
function OpenCard({
  label,
  value,
  sub,
  note,
  icon,
  tone,
}: {
  label: string;
  value: string;
  sub: (string | null)[];
  note: string;
  icon: ReactNode;
  tone?: keyof typeof OPEN_TONE;
}) {
  const lines = sub.filter((x): x is string => !!x);
  return (
    <div className={`flex min-w-0 flex-col rounded-2xl border bg-coal p-4 sm:p-5 ${tone ? OPEN_TONE[tone] : 'border-line'}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[13px] font-medium leading-snug text-mist-2">{label}</p>
        <span className={`mt-0.5 shrink-0 [&>svg]:h-[18px] [&>svg]:w-[18px] ${tone === 'error' ? 'text-error-300' : tone === 'warning' ? 'text-warning-300' : 'text-mist-3'}`} aria-hidden>
          {icon}
        </span>
      </div>
      <p className="mt-3 text-[22px] font-semibold leading-none tracking-tight text-white tabular-nums [overflow-wrap:anywhere]">{value}</p>
      {lines.length > 0 && (
        <div className="mt-2 space-y-0.5 text-xs text-mist">
          {lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-mist-2">{note}</p>
    </div>
  );
}

function PendingGroup({
  title,
  hint,
  rows,
  openable,
  loadingId,
  onOpen,
  resetKey,
}: {
  title: string;
  hint?: string;
  rows: LedgerPendingRow[];
  openable: boolean;
  loadingId: string | null;
  onOpen: (r: LedgerPendingRow) => void;
  resetKey: string;
}) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [resetKey]);
  const total = rows.reduce((sum, r) => sum + toKurus(r.amount), 0) / 100;
  const shown = expanded ? rows : rows.slice(0, PENDING_PAGE);

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
        <h3 className="min-w-0 text-[13px] font-medium text-mist">
          {title} <span className="tabular-nums text-mist-2">({rows.length})</span>
        </h3>
        <span className="shrink-0 text-[13px] font-medium tabular-nums text-mist">{formatTRY(total)}</span>
      </div>
      <div className="card overflow-hidden">
        <ul className="divide-y divide-line-soft">
          {shown.map((r) => (
            <PendingRow
              key={`${r.kind}:${r.id ?? ''}:${r.appointment_id ?? ''}`}
              row={r}
              onOpen={openable && r.appointment_id ? () => onOpen(r) : undefined}
              loading={!!r.appointment_id && loadingId === r.appointment_id}
              disabled={!!loadingId}
            />
          ))}
        </ul>
        {rows.length > PENDING_PAGE && (
          <div className="border-t border-line-soft px-4 py-2 text-center sm:px-5">
            <Button variant="ghost" size="sm" className="min-h-10" onClick={() => setExpanded((v) => !v)}>
              {expanded ? 'Daha az göster' : `Tümünü göster (${rows.length})`}
            </Button>
          </div>
        )}
      </div>
      {hint && <p className="mt-1.5 px-1 text-xs text-mist-2">{hint}</p>}
    </div>
  );
}

function LedgerSkeleton() {
  return (
    <div className="space-y-8" aria-busy="true" aria-label="Yükleniyor">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton h-32" />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="skeleton h-36" />
        <div className="skeleton h-36" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton h-16" />
        ))}
      </div>
    </div>
  );
}
