import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Banknote, ChevronRight, FlaskConical, Landmark, Percent, Receipt, Sparkles, Undo2, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { dateKey, formatDate, formatTRY, keyLabel } from '@/lib/format';
import { StatCard } from '@/components/ui/Brand';
import { Badge, PayoutStatusBadge, TestBadge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import type { CommissionRecord, Payment, PayoutAccount } from '@/lib/types';
import { maskIban } from '@/lib/validation';
import { useOwnerBusiness } from './OwnerContext';
import { isTestPayment } from './ownerApi';

const COMMISSION_TONE = { pending: 'warning', invoiced: 'info', paid: 'success' } as const;
const COMMISSION_LABEL = { pending: 'Bekliyor', invoiced: 'Faturalandı', paid: 'Ödendi' } as const;
// Rango-funded campaign discount owed to the business (commission_records.platform_discount_*; undefined on an older backend).
const PLATFORM_TONE = { pending: 'warning', settled: 'success' } as const;
const PLATFORM_LABEL = { pending: 'Ödeme bekliyor', settled: 'Ödendi' } as const;
const platformAmount = (r: CommissionRecord) => (r.platform_discount_status === 'pending' || r.platform_discount_status === 'settled' ? Number(r.platform_discount_amount ?? 0) : 0);
/** Chart labels on phones: five-digit and larger amounts as "₺48 B" so six columns fit a 360px screen at large text.
    minimumFractionDigits: 0 is required: TRY defaults it to 2, and older engines (iOS 15.0-15.3 WebView) throw a RangeError at
    module load when the maximum is below it, which would break this whole lazy page. It also drops the trailing ",0" ("₺2 Mn"). */
const COMPACT_TRY = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const COMPACT_TRY_MN = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 });
const shortTRY = (v: number) => (v >= 1e6 ? COMPACT_TRY_MN.format(v) : v >= 1e4 ? COMPACT_TRY.format(v) : formatTRY(v));

/**
 * A phone chart label that shrinks (never grows) to its column, centred: '₺1,5 Mn' at 130% Android text needs
 * 46px where a 360px phone gives a column 44px, and was cut to '₺1,5 …'. Like FitLine (Brand.tsx) it scales with
 * a transform, which the text zoom cannot enlarge again, and negative side margins give back the width the
 * smaller text no longer needs, so the label's own truncate never shows "…". While hidden (sm+) it does nothing.
 */
function FitLabel({ children, className = '' }: { children: ReactNode; className?: string }) {
  const text = useRef<HTMLSpanElement>(null);

  const fit = useCallback(() => {
    const el = text.current;
    // label span (max-w-full) > column: the column's width is the room.
    const room = el?.parentElement?.parentElement?.clientWidth ?? 0;
    if (!el) return;
    const need = parseFloat(getComputedStyle(el).width); // layout width: neither the transform nor the margins change it
    const scale = need > room && room > 0 ? room / need : 1;
    el.style.transform = scale < 1 ? `scale(${scale})` : '';
    el.style.marginInline = scale < 1 ? `${(-(1 - scale) * need) / 2}px` : '';
  }, []);

  useLayoutEffect(fit, [children, fit]);

  // Column width (rotation) and text width (web font loaded, text zoom) can change later.
  useEffect(() => {
    const el = text.current;
    const column = el?.parentElement?.parentElement;
    if (typeof ResizeObserver === 'undefined' || !el || !column) return;
    let frame = 0;
    // Refit on the next frame: changing sizes inside the observer callback would trip its loop guard.
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    ro.observe(column);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [fit]);

  return (
    <span ref={text} className={`inline-block origin-center whitespace-nowrap ${className}`}>
      {children}
    </span>
  );
}

export default function Earnings() {
  const { business } = useOwnerBusiness();
  const { data, loading, error, reload } = useAsync(async () => {
    const [records, payments, payout, settings] = await Promise.all([
      supabase.from('commission_records').select('*').eq('business_id', business.id).order('created_at', { ascending: false }),
      // Card brand/last 4 are not needed here, so they are not read (KVKK data minimisation).
      supabase.from('payments').select('id, appointment_id, amount, status, refunded_amount, provider_payment_id, payment_type, created_at').eq('business_id', business.id).order('created_at', { ascending: false }),
      supabase.from('business_payout_accounts').select('*').eq('business_id', business.id).maybeSingle(),
      // Only used to label test payments; the page still works if it cannot be read.
      supabase.from('platform_settings').select('payment_mode').eq('id', 1).maybeSingle(),
    ]);
    if (records.error) throw records.error;
    if (payments.error) throw payments.error;
    if (payout.error) throw payout.error;
    const paymentMode = settings.error ? null : ((settings.data as { payment_mode?: string } | null)?.payment_mode ?? null);
    return { records: (records.data ?? []) as CommissionRecord[], payments: (payments.data ?? []) as Payment[], payout: (payout.data as PayoutAccount | null) ?? null, paymentMode };
  }, [business.id]);

  const summary = useMemo(() => {
    const records = data?.records ?? [];
    const payments = data?.payments ?? [];
    const gross = records.reduce((s, r) => s + Number(r.total_amount), 0);
    const commission = records.reduce((s, r) => s + Number(r.commission_amount), 0);
    const owed = records.filter((r) => r.status !== 'paid').reduce((s, r) => s + Number(r.commission_amount), 0);
    // Zero-deposit bookings get a ₺0 'paid' row; no deposit existed, so they are not counted as test deposits.
    // An overpayment (a second payment for a paid booking) is always refunded to the customer: not the business's money.
    const captured = payments.filter((p) => p.payment_type !== 'overpayment' && ['paid', 'refund_pending', 'refunded'].includes(p.status) && Number(p.amount) > 0);
    // Test payments never charged a card, so they are kept out of the collected totals.
    const realPayments = captured.filter((p) => !isTestPayment(p, data?.paymentMode));
    const testPayments = captured.filter((p) => isTestPayment(p, data?.paymentMode));
    const deposits = realPayments.reduce((s, p) => s + Number(p.amount), 0);
    const refunded = payments.filter((p) => p.payment_type !== 'overpayment' && !isTestPayment(p, data?.paymentMode)).reduce((s, p) => s + Number(p.refunded_amount ?? 0), 0);
    const testTotal = testPayments.reduce((s, p) => s + Number(p.amount), 0);

    // Month buckets follow İstanbul time, matching invoices and the rest of the app.
    const [cy, cm] = dateKey().slice(0, 7).split('-').map(Number);
    const months: { key: string; label: string; gross: number; commission: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const idx = cy * 12 + (cm - 1) - i;
      const key = `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
      months.push({ key, label: keyLabel(`${key}-01`, { month: 'short' }), gross: 0, commission: 0 });
    }
    records.forEach((r) => {
      const recordMonth = dateKey(new Date(r.created_at)).slice(0, 7);
      const m = months.find((x) => x.key === recordMonth);
      if (m) {
        m.gross += Number(r.total_amount);
        m.commission += Number(r.commission_amount);
      }
    });
    const max = Math.max(1, ...months.map((m) => m.gross));
    const platformPending = records.filter((r) => r.platform_discount_status === 'pending').reduce((s, r) => s + platformAmount(r), 0);
    const platformSettled = records.filter((r) => r.platform_discount_status === 'settled').reduce((s, r) => s + platformAmount(r), 0);
    const platformCount = records.filter((r) => platformAmount(r) > 0).length;
    return { gross, commission, owed, net: gross - commission, deposits, refunded, testCount: testPayments.length, testTotal, months, max, platformPending, platformSettled, platformCount };
  }, [data]);

  return (
    <div>
      <PageHeader eyebrow="Kazanç & Komisyon" title="Finansal özet" text="Komisyon, tamamlanan randevuların toplam hizmet bedeli üzerinden hesaplanır. Kalan tutarlar işletmede tahsil edilir." />

      {loading && !data ? (
        <SkeletonList count={3} className="h-28" />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : (
        <div className="space-y-8">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Brüt ciro" value={formatTRY(summary.gross)} sub={`${data?.records.length ?? 0} tamamlanan randevu`} icon={<Wallet className="h-4 w-4" />} />
            <StatCard label="Net kazanç" value={formatTRY(summary.net)} sub={summary.platformCount ? 'Komisyon sonrası · Rango katkısı dahil' : 'Komisyon sonrası'} icon={<Banknote className="h-4 w-4" />} />
            <StatCard label="Platform komisyonu" value={formatTRY(summary.commission)} sub={`Ödenmemiş ${formatTRY(summary.owed)}`} icon={<Percent className="h-4 w-4" />} />
            <StatCard
              label="Online kapora"
              value={formatTRY(summary.deposits)}
              sub={summary.testCount ? `Test ödemeleri hariç · İade edilen ${formatTRY(summary.refunded)}` : `İade edilen ${formatTRY(summary.refunded)}`}
              icon={<Undo2 className="h-4 w-4" />}
            />
          </div>

          {summary.testCount > 0 && (
            <div className="flex gap-3 rounded-2xl border border-warning-500/30 bg-warning-500/10 p-4 text-sm leading-relaxed text-warning-300">
              <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  <TestBadge /> {summary.testCount} kapora test ödemesi ({formatTRY(summary.testTotal)})
                </p>
                <p className="mt-1 text-xs text-warning-300/90">
                  {data?.paymentMode === 'test' ? 'Ödeme sistemi şu anda test modunda. ' : ''}
                  Bu kaporalar için müşterilerin kartından tahsilat yapılmadı ve hesabınıza aktarılmaz; bu nedenle online kapora toplamına eklenmez.
                </p>
              </div>
            </div>
          )}

          {summary.platformCount > 0 && (
            <section className="card p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-gold-400" strokeWidth={1.75} />
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-semibold text-white">Rango kampanya katkısı</h2>
                  <p className="mt-1 text-xs leading-relaxed text-mist-2">
                    Rango kampanyalarında müşteri indirimli fiyatı öder; aradaki indirim tutarını Rango size öder. Bu tutar hakedişinizden veya komisyonunuzdan düşülmez. Bu randevularda
                    hizmet bedeli ve komisyon, kampanyasız normal fiyat üzerinden gösterilir.
                  </p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-warning-500/30 bg-warning-500/10 p-4">
                  <p className="text-xs text-warning-300">Rango’dan bekleyen</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-white">{formatTRY(summary.platformPending)}</p>
                </div>
                <div className="rounded-xl border border-success-500/30 bg-success-500/10 p-4">
                  <p className="text-xs text-success-300">Rango’nun ödediği</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-white">{formatTRY(summary.platformSettled)}</p>
                </div>
              </div>
              <p className="mt-3 text-xs text-mist-3">{summary.platformCount} randevuda Rango kampanyası uygulandı.</p>
            </section>
          )}

          <Link to="/isletme/profil" className="card group flex items-center gap-4 p-5 transition hover:border-gold/40">
            <Landmark className="h-5 w-5 shrink-0 text-mist-3" strokeWidth={1.75} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-white">Ödeme hesabı</p>
              <p className={`truncate text-xs text-mist-2 ${data?.payout ? 'font-mono' : ''}`}>{data?.payout ? maskIban(data.payout.iban) : 'Kazancınızı alabilmek için IBAN ekleyin'}</p>
            </div>
            <PayoutStatusBadge status={data?.payout?.status ?? null} />
            <ChevronRight className="h-4 w-4 text-mist-3 transition group-hover:translate-x-0.5 group-hover:text-gold" />
          </Link>

          <section className="card p-5 sm:p-6">
            <h2 className="mb-6 text-base font-semibold text-white">Son 6 ay</h2>
            {/* Columns stretch to the chart height (no items-end here), so the bars' % heights have something to resolve against.
                They are equal (min-w-0): a long amount label must not widen its column and push the last month out of the card. */}
            <div className="flex h-48 gap-1 sm:gap-6">
              {summary.months.map((m) => (
                <div key={m.key} className="group flex min-w-0 flex-1 flex-col items-center gap-2">
                  <span className="max-w-full truncate text-[10px] text-mist-2 opacity-100 transition can-hover:opacity-0 group-hover:opacity-100">
                    <FitLabel className="sm:hidden">{shortTRY(m.gross)}</FitLabel>
                    <span className="hidden sm:inline">{formatTRY(m.gross)}</span>
                  </span>
                  <div className="relative flex w-4/5 max-w-[56px] flex-1 items-end sm:w-full">
                    <div className="w-full rounded-t-lg bg-gold-500 transition-all duration-700" style={{ height: `${(m.gross / summary.max) * 100}%`, minHeight: m.gross ? 4 : 2 }} />
                  </div>
                  <span className="text-xs capitalize text-mist">{m.label}</span>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-white">Komisyon kayıtları</h2>
            {!data?.records.length ? (
              <EmptyState icon={<Receipt className="h-6 w-6" />} title="Henüz kayıt yok" text="Randevuları tamamlandı olarak işaretlediğinizde komisyon kayıtları burada oluşur." />
            ) : (
              <div className="card overflow-x-auto">
                <table className={`w-full text-sm ${summary.platformCount ? 'min-w-[680px]' : 'min-w-[560px]'}`}>
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-mist-2">
                      <th className="px-5 py-3 font-medium">Tarih</th>
                      <th className="px-5 py-3 font-medium">Hizmet bedeli</th>
                      <th className="px-5 py-3 font-medium">Oran</th>
                      <th className="px-5 py-3 font-medium">Komisyon</th>
                      {summary.platformCount > 0 && <th className="px-5 py-3 font-medium">Rango katkısı</th>}
                      <th className="px-5 py-3 font-medium">Durum</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {data.records.map((r) => (
                      <tr key={r.id} className="transition hover:bg-white/[0.02]">
                        <td className="px-5 py-3 text-mist">{formatDate(r.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                        <td className="px-5 py-3 text-white">{formatTRY(r.total_amount)}</td>
                        <td className="px-5 py-3 text-mist">%{Number(r.commission_rate)}</td>
                        <td className="px-5 py-3 text-gold-300">{formatTRY(r.commission_amount)}</td>
                        {summary.platformCount > 0 && (
                          <td className="px-5 py-3">
                            {platformAmount(r) > 0 && (r.platform_discount_status === 'pending' || r.platform_discount_status === 'settled') ? (
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="text-white">{formatTRY(platformAmount(r))}</span>
                                <Badge tone={PLATFORM_TONE[r.platform_discount_status]}>{PLATFORM_LABEL[r.platform_discount_status]}</Badge>
                              </span>
                            ) : (
                              <span className="text-mist-3">—</span>
                            )}
                          </td>
                        )}
                        <td className="px-5 py-3">
                          <Badge tone={COMMISSION_TONE[r.status]}>{COMMISSION_LABEL[r.status]}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
