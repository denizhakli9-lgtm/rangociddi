import { useCallback, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, Banknote, ChevronDown, Clock3, History, Landmark, Percent, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { dateKey, formatDate, formatDateTime, formatTRY, keyLabel, toKurus } from '@/lib/format';
import { friendlyError } from '@/lib/errors';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { AppointmentStatusBadge, Badge } from '@/components/ui/Badge';
import { SectionTitle, StatCard } from '@/components/ui/Brand';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import type { AppointmentStatus, BusinessPayout, CommissionStatus, PayoutAccountStatus, PayoutCandidate, PayoutCandidateItem } from '@/lib/types';
import { fetchBusinessPayouts, fetchPayoutCandidates, newRequestKey, recordBusinessPayout, voidBusinessPayout } from '@/pages/owner/ledgerApi';
import { parseTrNumber } from '@/pages/owner/number';

// ---------------------------------------------------------------------------------------------
// Helpers

/** The VEYRA_* code of a server error, or null when the request may not have reached the server. */
function serverCode(err: unknown): string | null {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  return message.match(/VEYRA_[A-Z0-9_]+/)?.[0] ?? null;
}

/** Amount of kuruş as lira (for the RPC, which takes numeric lira with two decimals). */
const lira = (kurus: number) => kurus / 100;

/** "29 Kas 2026" for a YYYY-MM-DD key. */
const dayLabel = (key: string) => keyLabel(key, { day: 'numeric', month: 'short', year: 'numeric' });

const IBAN_LABEL: Record<PayoutAccountStatus, string> = { verified: 'IBAN doğrulandı', pending: 'IBAN onay bekliyor', rejected: 'IBAN reddedildi' };
const IBAN_TONE: Record<PayoutAccountStatus, 'success' | 'warning' | 'error'> = { verified: 'success', pending: 'warning', rejected: 'error' };
const COMMISSION_LABEL: Record<CommissionStatus, string> = { pending: 'Bekliyor', invoiced: 'Faturalandı', paid: 'Tahsil edildi' };

function IbanBadge({ status }: { status: PayoutAccountStatus | null }) {
  if (!status) return <Badge tone="error">IBAN eklenmedi</Badge>;
  return <Badge tone={IBAN_TONE[status]}>{IBAN_LABEL[status]}</Badge>;
}

function Dot() {
  return (
    <span aria-hidden className="text-mist-3">
      ·
    </span>
  );
}

/** Remounts a business card (fresh form + request key) whenever what can be transferred for it changed. */
function candidateSignature(c: PayoutCandidate): string {
  return [
    c.business_id,
    c.items.map((i) => i.payment_id).join(','),
    (c.needs_review ?? []).map((i) => i.payment_id).join(','),
    (c.legacy ?? []).map((i) => i.payment_id).join(','),
    c.commissions.map((x) => x.id).join(','),
  ].join('|');
}

/** A server that does not send the newer groups yet: treat them as empty. */
function withGroups(c: PayoutCandidate): PayoutCandidate {
  return { ...c, needs_review: c.needs_review ?? [], legacy: c.legacy ?? [] };
}

/**
 * An old deposit can be recorded as transferred only once its appointment is over (the server refuses it while
 * the appointment is still to take place).
 */
const OPEN_APPOINTMENT: AppointmentStatus[] = ['pending_payment', 'pending_approval', 'confirmed'];
const legacySelectable = (i: PayoutCandidateItem) => !OPEN_APPOINTMENT.includes(i.appointment_status);

const sumK = (items: PayoutCandidateItem[]) => items.reduce((t, i) => t + toKurus(i.amount), 0);

// ---------------------------------------------------------------------------------------------
// Page

export default function AdminPayouts() {
  const candidates = useAsync(fetchPayoutCandidates, []);
  const history = useAsync(() => fetchBusinessPayouts(), []);
  const reloadCandidates = candidates.reload;
  const reloadHistory = history.reload;
  const reloadAll = useCallback(() => {
    reloadCandidates();
    reloadHistory();
  }, [reloadCandidates, reloadHistory]);

  // Businesses with something to transfer first; the server already sorts by name.
  const list = useMemo(() => {
    const rows = (candidates.data ?? []).map(withGroups);
    return [...rows.filter((c) => c.items.length > 0), ...rows.filter((c) => c.items.length === 0)];
  }, [candidates.data]);

  const stats = useMemo(() => {
    let eligibleK = 0;
    let eligibleCount = 0;
    let businesses = 0;
    let reviewCount = 0;
    let reviewK = 0;
    let legacyCount = 0;
    let legacyK = 0;
    let commissionK = 0;
    let commissionCount = 0;
    for (const c of list) {
      if (c.items.length) businesses += 1;
      eligibleCount += c.items.length;
      eligibleK += sumK(c.items);
      reviewCount += c.needs_review.length;
      reviewK += sumK(c.needs_review);
      legacyCount += c.legacy.length;
      legacyK += sumK(c.legacy);
      commissionCount += c.commissions.length;
      commissionK += c.commissions.reduce((t, x) => t + toKurus(x.commission_amount), 0);
    }
    return { eligibleK, eligibleCount, businesses, reviewCount, reviewK, legacyCount, legacyK, commissionK, commissionCount };
  }, [list]);

  const refreshing = (candidates.loading && !!candidates.data) || (history.loading && !!history.data);

  return (
    <div>
      <PageHeader
        eyebrow="Ödemeler"
        title="İşletmeye aktarımlar"
        text="PayTR işletmeye aktarım bilgisi göndermez. Banka aktarımını yaptıktan sonra burada kaydedin; işletmenin Gelir & Gider ekranına aktarım tarihiyle bir kez girer."
        action={
          <Button variant="outline" icon={<RefreshCw className="h-4 w-4" />} loading={refreshing} onClick={reloadAll}>
            Yenile
          </Button>
        }
      />

      {candidates.loading && !candidates.data ? (
        <SkeletonList count={3} className="h-40" />
      ) : candidates.error ? (
        <ErrorState error={candidates.error} onRetry={reloadCandidates} />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="col-span-2 lg:col-span-1">
              <StatCard
                label="Aktarılabilir kapora"
                value={formatTRY(lira(stats.eligibleK))}
                sub={`${stats.businesses} işletme · ${stats.eligibleCount} randevu`}
                icon={<Banknote className="h-4 w-4" />}
              />
            </div>
            {/* Counts on the small cards (two per row on a phone); the amounts go into the sub line. */}
            <StatCard label="İnceleme gerekiyor" value={String(stats.reviewCount)} sub={stats.reviewCount ? formatTRY(lira(stats.reviewK)) : undefined} icon={<AlertTriangle className="h-4 w-4" />} />
            <StatCard
              label="Eski kapora (mutabakat)"
              value={String(stats.legacyCount)}
              sub={stats.legacyCount ? formatTRY(lira(stats.legacyK)) : undefined}
              icon={<Clock3 className="h-4 w-4" />}
            />
            <div className="col-span-2 lg:col-span-1">
              <StatCard
                label="Mahsup edilebilir komisyon"
                value={String(stats.commissionCount)}
                sub={stats.commissionCount ? formatTRY(lira(stats.commissionK)) : undefined}
                icon={<Percent className="h-4 w-4" />}
              />
            </div>
          </div>

          <section aria-labelledby="payout-candidates" className="mb-10">
            <div id="payout-candidates">
              <SectionTitle title="Aktarım bekleyenler" />
            </div>
            {!list.length ? (
              <EmptyState
                icon={<Landmark className="h-6 w-6" />}
                title="Aktarım bekleyen kapora yok"
                text="Tamamlanan, gelinmedi olarak işaretlenen veya müşterinin iptal ettiği randevuların ödenmiş kaporaları; incelenmesi gereken ve takip başlamadan önce ödenmiş eski kaporalar burada listelenir."
              />
            ) : (
              <div className="space-y-4">
                {list.map((c) => (
                  <CandidateCard key={candidateSignature(c)} c={c} defaultOpen={list.length <= 3} onReload={reloadAll} />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <PayoutHistory data={history.data} loading={history.loading} error={history.error} onRetry={reloadHistory} onChanged={reloadAll} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// One business: deposits to transfer, deductions, the transfer form

interface Payload {
  paymentIds: string[];
  commissionIds: string[];
  otherDeduction: number;
  otherNote: string;
  transferredOn: string;
  reference: string;
}

type Errors = Partial<Record<'items' | 'other' | 'date' | 'total', string>>;

function CandidateCard({ c, defaultOpen, onReload }: { c: PayoutCandidate; defaultOpen: boolean; onReload: () => void }) {
  const { toast } = useToast();
  const today = dateKey();
  const hasItems = c.items.length > 0;
  // Deposits that can be ticked: eligible ones (pre-selected), and — only when ticked explicitly — the ones under
  // review and old ones paid before tracking started (once their appointment is over).
  const legacyOpenCount = c.legacy.filter((i) => !legacySelectable(i)).length;
  const hasAny = hasItems || c.needs_review.length > 0 || c.legacy.length > legacyOpenCount;
  const [open, setOpen] = useState(defaultOpen && (hasItems || c.needs_review.length > 0 || c.legacy.length > 0));
  const [legacyOpen, setLegacyOpen] = useState(false);

  const [selected, setSelected] = useState<Set<string>>(() => new Set(c.items.map((i) => i.payment_id)));
  const [commissions, setCommissions] = useState<Set<string>>(() => new Set());
  const [other, setOther] = useState('');
  const [otherNote, setOtherNote] = useState('');
  const [date, setDate] = useState(today);
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  // The last attempt got no answer (connection lost): it may or may not have been recorded. The inputs stay
  // locked and "Tekrar dene" resends exactly the same request with the same key, so it is recorded at most once.
  const [uncertain, setUncertain] = useState(false);
  const keyRef = useRef(newRequestKey());
  const payloadRef = useRef<Payload | null>(null);

  const locked = busy || confirming || uncertain;
  const verified = c.iban_status === 'verified';

  // Booking codes for the commission rows (a commission belongs to an appointment whose deposit may be listed here).
  const codeByAppointment = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of c.commissions) if (x.booking_code) m.set(x.appointment_id, x.booking_code);
    for (const i of [...c.items, ...c.needs_review, ...c.legacy]) m.set(i.appointment_id, i.booking_code);
    return m;
  }, [c.items, c.needs_review, c.legacy, c.commissions]);

  // Everything ticked, whatever its group: the totals, the date rule and the request all use it.
  const chosenEligible = c.items.filter((i) => selected.has(i.payment_id));
  const chosenReview = c.needs_review.filter((i) => selected.has(i.payment_id));
  const chosenLegacy = c.legacy.filter((i) => legacySelectable(i) && selected.has(i.payment_id));
  const chosen = [...chosenEligible, ...chosenReview, ...chosenLegacy];
  const grossK = chosen.reduce((t, i) => t + toKurus(i.amount), 0);
  const commissionK = c.commissions.filter((x) => commissions.has(x.id)).reduce((t, x) => t + toKurus(x.commission_amount), 0);
  const otherParsed = other.trim() ? parseTrNumber(other) : 0;
  const otherK = otherParsed != null ? toKurus(otherParsed) : 0;
  const deductionK = commissionK + otherK;
  const netK = grossK - deductionK;
  // A transfer cannot be dated before the last selected deposit was paid (Istanbul date).
  const minDate = chosen.reduce<string | null>((m, i) => {
    if (!i.paid_at) return m;
    const k = dateKey(new Date(i.paid_at));
    return !m || k > m ? k : m;
  }, null);

  const clearError = (k: keyof Errors) => errors[k] && setErrors((x) => ({ ...x, [k]: undefined }));

  const toggleItem = (id: string) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    clearError('items');
    clearError('total');
    clearError('date');
  };
  const toggleCommission = (id: string) => {
    setCommissions((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    clearError('total');
  };
  const allSelected = chosenEligible.length === c.items.length;

  const validate = (): { errs: Errors; payload: Payload | null } => {
    const errs: Errors = {};
    if (!chosen.length) errs.items = 'Aktarılan en az bir kaporayı seçin.';
    if (other.trim() && otherParsed == null) errs.other = 'Tutarı 1.250 veya 1250,50 biçiminde yazın.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errs.date = 'Aktarım tarihini seçin.';
    else if (date > today) errs.date = 'Aktarım tarihi bugünden ileri olamaz.';
    else if (minDate && date < minDate) errs.date = `Seçili kaporaların en son ödendiği günden (${dayLabel(minDate)}) önce olamaz.`;
    if (chosen.length && netK < 0) errs.total = 'Kesintiler, seçili kaporaların toplamını aşamaz.';
    const ok = !Object.keys(errs).length;
    return {
      errs,
      payload: ok
        ? {
            paymentIds: chosen.map((i) => i.payment_id),
            commissionIds: c.commissions.filter((x) => commissions.has(x.id)).map((x) => x.id),
            otherDeduction: lira(otherK),
            otherNote: otherK > 0 ? otherNote.trim() : '',
            transferredOn: date,
            reference: reference.trim(),
          }
        : null,
    };
  };

  const ask = (e: FormEvent) => {
    e.preventDefault();
    if (locked) return;
    const { errs, payload } = validate();
    setErrors(errs);
    if (!payload) return;
    payloadRef.current = payload;
    setConfirming(true);
  };

  const submit = async () => {
    const payload = payloadRef.current;
    if (busy || !payload) return;
    setBusy(true);
    try {
      await recordBusinessPayout({ businessId: c.business_id, requestKey: keyRef.current, ...payload });
    } catch (err) {
      setBusy(false);
      const code = serverCode(err);
      if (code) {
        // A definite answer from the server: nothing was recorded. Unlock and use a new key for the next try.
        keyRef.current = newRequestKey();
        payloadRef.current = null;
        setUncertain(false);
        setConfirming(false);
        if (code === 'VEYRA_INVALID_STATE') toast('Seçili kaporalardan biri artık aktarılamaz durumda. Liste yenilendi.', 'error');
        else toast(friendlyError(err), 'error');
        // The candidates changed under us (another admin, a refund, an earlier attempt): show the current state.
        if (code === 'VEYRA_INVALID_STATE' || code === 'VEYRA_ALREADY_TRANSFERRED' || code === 'VEYRA_NOT_FOUND') onReload();
      } else {
        toast(friendlyError(err), 'error');
        setUncertain(true);
      }
      return;
    }
    const net = formatTRY(lira(netK));
    keyRef.current = newRequestKey();
    payloadRef.current = null;
    setUncertain(false);
    setConfirming(false);
    setBusy(false);
    toast(`Aktarım kaydedildi: ${net} · ${c.business_name}. İşletmeye bildirildi.`, 'success');
    onReload();
  };

  // After a lost answer: give up this attempt and look at the current state. A deposit can be in only one
  // active transfer (database rule), so starting over cannot record it twice.
  const discard = () => {
    keyRef.current = newRequestKey();
    payloadRef.current = null;
    setUncertain(false);
    setConfirming(false);
    onReload();
  };

  const bodyId = `payout-card-${c.business_id}`;

  return (
    <article className="card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex min-h-[56px] w-full items-start justify-between gap-3 px-4 py-4 text-left transition-colors hover:bg-white/[0.02] sm:px-5"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-white [overflow-wrap:anywhere]">{c.business_name}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mist-2">
            {hasItems ? (
              <span>{c.items.length} kapora</span>
            ) : (
              <span>Aktarılabilir kapora yok</span>
            )}
            {c.needs_review.length > 0 && <Badge tone="warning">{c.needs_review.length} inceleme</Badge>}
            {c.legacy.length > 0 && <Badge tone="warning">{c.legacy.length} eski kapora</Badge>}
            {c.commissions.length > 0 && <Badge tone="neutral">{c.commissions.length} komisyon</Badge>}
            <IbanBadge status={c.iban_status} />
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {hasItems && <span className="text-base font-semibold tabular-nums text-white">{formatTRY(c.total_eligible)}</span>}
          <ChevronDown className={`h-5 w-5 text-mist-2 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
        </span>
      </button>

      {open && (
        <div id={bodyId} className="space-y-5 border-t border-line-soft px-4 py-4 sm:px-5">
          <div className={`rounded-xl border px-3 py-3 text-xs ${verified ? 'border-line bg-coal-2' : c.iban_status === 'pending' ? 'border-warning-500/30 bg-warning-500/10' : 'border-error-500/30 bg-error-500/10'}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Landmark className="h-4 w-4 shrink-0 text-mist-2" aria-hidden />
              <span className="font-mono text-sm tracking-wider text-white">{c.iban_masked ?? 'IBAN yok'}</span>
              <IbanBadge status={c.iban_status} />
            </div>
            {c.holder && <p className="mt-1.5 text-mist-2 [overflow-wrap:anywhere]">Hesap sahibi: {c.holder}</p>}
            {!verified && (
              <p className={`mt-1.5 leading-relaxed ${c.iban_status === 'pending' ? 'text-warning-300' : 'text-error-300'}`}>
                {c.iban_status ? 'IBAN henüz doğrulanmadı.' : 'İşletme IBAN eklemedi.'} Aktarım yapmadan önce İşletmeler sayfasından ödeme hesabını kontrol edin.
              </p>
            )}
            {verified && <p className="mt-1.5 text-mist-2">Tam IBAN İşletmeler sayfasındaki ödeme hesabı bölümündedir.</p>}
          </div>

          {!hasAny ? (
            <>
              {c.legacy.length > 0 && (
                <LegacyGroup items={c.legacy} selected={selected} onToggle={toggleItem} open={legacyOpen} onOpenChange={setLegacyOpen} />
              )}
              {c.commissions.length > 0 && (
                <p className="rounded-xl border border-line bg-coal-2 px-3 py-3 text-xs leading-relaxed text-mist-2">
                  Mahsup bekleyen komisyon: {formatTRY(lira(c.commissions.reduce((t, x) => t + toKurus(x.commission_amount), 0)))} ({c.commissions.length} kayıt). Komisyon
                  yalnızca bir kapora aktarımından düşülebilir; aktarılabilir kapora olduğunda burada seçebilirsiniz.
                </p>
              )}
            </>
          ) : (
            <form noValidate onSubmit={ask} className="space-y-5">
              <fieldset disabled={locked} className="min-w-0 space-y-5">
                {hasItems && (
                  <Group
                    title={`Aktarılan kaporalar (${chosenEligible.length}/${c.items.length})`}
                    action={
                      c.items.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            // Only the eligible group: deposits under review and old ones stay as they are.
                            setSelected((s) => {
                              const n = new Set(s);
                              for (const i of c.items) {
                                if (allSelected) n.delete(i.payment_id);
                                else n.add(i.payment_id);
                              }
                              return n;
                            });
                            clearError('items');
                            clearError('date');
                            clearError('total');
                          }}
                        >
                          {allSelected ? 'Seçimi kaldır' : 'Tümünü seç'}
                        </Button>
                      )
                    }
                    hint="Tamamlanan, gelinmedi olarak işaretlenen veya müşterinin iptal ettiği randevuların ödenmiş kaporaları. Bu aktarıma girmeyenlerin işaretini kaldırın."
                  >
                    <ItemChecklist items={c.items} selected={selected} onToggle={toggleItem} />
                  </Group>
                )}

                {c.needs_review.length > 0 && <ReviewGroup items={c.needs_review} selected={selected} onToggle={toggleItem} />}

                {c.legacy.length > 0 && (
                  <LegacyGroup items={c.legacy} selected={selected} onToggle={toggleItem} open={legacyOpen} onOpenChange={setLegacyOpen} />
                )}

                {errors.items && <p className="text-xs text-error-300">{errors.items}</p>}

                {c.commissions.length > 0 && (
                  <Group title="Komisyon mahsubu" hint="Seçilen komisyonlar aktarılan tutardan düşülür ve tahsil edildi olarak işaretlenir. Aktarım iptal edilirse eski durumuna döner.">
                    <ul className="divide-y divide-line-soft rounded-xl border border-line">
                      {c.commissions.map((x) => {
                        const code = codeByAppointment.get(x.appointment_id);
                        return (
                          <li key={x.id}>
                            <label className="flex min-h-[48px] cursor-pointer items-start gap-3 px-3 py-2.5">
                              <input type="checkbox" checked={commissions.has(x.id)} onChange={() => toggleCommission(x.id)} className="mt-0.5 h-5 w-5 shrink-0 accent-gold-500" />
                              <span className="min-w-0 flex-1">
                                <span className="flex items-start justify-between gap-2">
                                  <span className="text-sm text-white">Komisyon mahsubu</span>
                                  <span className="shrink-0 text-sm font-semibold tabular-nums text-white">−{formatTRY(x.commission_amount)}</span>
                                </span>
                                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mist-2">
                                  {code && <span className="font-mono text-gold-300">{code}</span>}
                                  {code && <Dot />}
                                  <span>{formatDate(x.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                                  <Dot />
                                  <span>{COMMISSION_LABEL[x.status]}</span>
                                </span>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </Group>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Diğer kesinti (PayTR komisyonu vb.)"
                    name={`payout-other-${c.business_id}`}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    value={other}
                    onChange={(e) => {
                      setOther(e.target.value);
                      clearError('other');
                      clearError('total');
                    }}
                    trailing={
                      <span className="px-2 text-sm text-mist-2" aria-hidden>
                        ₺
                      </span>
                    }
                    error={errors.other}
                  />
                  <Input
                    label="Kesinti açıklaması (isteğe bağlı)"
                    name={`payout-other-note-${c.business_id}`}
                    autoComplete="off"
                    maxLength={200}
                    placeholder="ör. PayTR işlem ücreti"
                    value={otherNote}
                    onChange={(e) => setOtherNote(e.target.value)}
                  />
                  <Input
                    label="Aktarım tarihi"
                    name={`payout-date-${c.business_id}`}
                    type="date"
                    min={minDate ?? undefined}
                    max={today}
                    value={date}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setDate(e.target.value);
                      clearError('date');
                    }}
                    error={errors.date}
                    hint="Bankadan paranın gönderildiği gün."
                  />
                  <Input
                    label="Referans (isteğe bağlı)"
                    name={`payout-ref-${c.business_id}`}
                    autoComplete="off"
                    maxLength={100}
                    placeholder="Dekont veya EFT referansı"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </div>
              </fieldset>

              <div className={`rounded-xl border px-3 py-3 ${errors.total ? 'border-error-500/40 bg-error-500/10' : 'border-line bg-coal-2'}`} aria-live="polite">
                <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm tabular-nums text-mist">
                  <span>Brüt {formatTRY(lira(grossK))}</span>
                  <span aria-hidden>−</span>
                  <span className="sr-only">eksi</span>
                  <span>Kesinti {formatTRY(lira(deductionK))}</span>
                  <span aria-hidden>=</span>
                  <span className="sr-only">eşittir</span>
                  <span className={`font-semibold ${netK < 0 ? 'text-error-300' : 'text-white'}`}>Aktarılan {formatTRY(lira(netK))}</span>
                </p>
                {errors.total && <p className="mt-1.5 text-xs text-error-300">{errors.total}</p>}
              </div>

              {uncertain ? (
                <div role="status" className="space-y-3 rounded-xl border border-warning-500/30 bg-warning-500/10 px-3 py-3">
                  <p className="text-xs leading-relaxed text-warning-300">
                    Sunucudan yanıt alınamadı; aktarımın kaydedilip kaydedilmediği belli değil. &quot;Tekrar dene&quot; aynı aktarımı ikinci kez oluşturmaz, bu yüzden
                    bilgiler kilitli.
                  </p>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" variant="ghost" onClick={discard} disabled={busy}>
                      Vazgeç ve listeyi yenile
                    </Button>
                    <Button type="button" loading={busy} icon={<RotateCcw className="h-4 w-4" />} onClick={submit}>
                      Tekrar dene
                    </Button>
                  </div>
                </div>
              ) : confirming ? (
                <div role="group" aria-label="Aktarımı onayla" className="space-y-3 rounded-xl border border-gold-500/40 bg-gold-500/10 px-3 py-3">
                  <p className="text-sm leading-relaxed text-white">
                    <strong className="font-semibold">{formatTRY(lira(netK))}</strong>, {dayLabel(date)} tarihinde işletmenin hesabına aktarıldı olarak
                    kaydedilsin mi?
                  </p>
                  <p className="text-xs leading-relaxed text-mist-2">
                    {chosen.length} kapora aktarılmış sayılır{commissionK > 0 ? `, ${formatTRY(lira(commissionK))} komisyon tahsil edildi olarak işaretlenir` : ''}. İşletmeye
                    bildirim gönderilir ve tutar Gelir & Gider ekranına girer.
                  </p>
                  {chosenReview.length > 0 && (
                    <p className="text-xs leading-relaxed text-warning-300">
                      Seçimde incelemedeki {chosenReview.length} kapora var ({formatTRY(lira(sumK(chosenReview)))}): müşteriye iade edilmez, işletmeye aktarılmış sayılır.
                    </p>
                  )}
                  {chosenLegacy.length > 0 && (
                    <p className="text-xs leading-relaxed text-warning-300">
                      Seçimde takip başlamadan önce ödenmiş {chosenLegacy.length} eski kapora var ({formatTRY(lira(sumK(chosenLegacy)))}). İşletmeyle mutabakat
                      yaptığınızdan ve bu kaporaların başka bir kayıtta aktarılmış görünmediğinden emin olun.
                    </p>
                  )}
                  {!verified && <p className="text-xs text-warning-300">Dikkat: işletmenin IBAN&apos;ı doğrulanmadı.</p>}
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
                      Vazgeç
                    </Button>
                    <Button type="button" loading={busy} onClick={submit}>
                      Evet, kaydet
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex justify-end">
                  <Button type="submit" className="w-full sm:w-auto" icon={<Landmark className="h-4 w-4" />}>
                    Aktarıldı olarak kaydet
                  </Button>
                </div>
              )}
            </form>
          )}
        </div>
      )}
    </article>
  );
}

function Group({ title, hint, action, error, children }: { title: string; hint?: string; action?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <p className="text-[13px] font-medium text-mist">{title}</p>
        {action}
      </div>
      {hint && <p className="text-xs leading-relaxed text-mist-2">{hint}</p>}
      {children}
      {error && <p className="text-xs text-error-300">{error}</p>}
    </div>
  );
}

function ItemText({ item }: { item: PayoutCandidateItem }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0 text-sm text-white [overflow-wrap:anywhere]">{item.service_name}</span>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-white">{formatTRY(item.amount)}</span>
      </span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mist-2">
        <span className="font-mono text-gold-300">{item.booking_code}</span>
        <Dot />
        <span>{formatDateTime(item.starts_at)}</span>
        <AppointmentStatusBadge status={item.appointment_status} />
      </span>
    </span>
  );
}

interface ChecklistProps {
  items: PayoutCandidateItem[];
  selected: Set<string>;
  onToggle: (paymentId: string) => void;
}

/** Deposits with a checkbox each. `blocked` returns why an item cannot be ticked (the checkbox is then disabled). */
function ItemChecklist({ items, selected, onToggle, blocked, tone = 'border-line' }: ChecklistProps & { blocked?: (i: PayoutCandidateItem) => string | null; tone?: string }) {
  return (
    <ul className={`divide-y divide-line-soft rounded-xl border ${tone}`}>
      {items.map((i) => {
        const reason = blocked?.(i) ?? null;
        return (
          <li key={i.payment_id}>
            <label className={`flex min-h-[48px] items-start gap-3 px-3 py-2.5 ${reason ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
              <input
                type="checkbox"
                checked={!reason && selected.has(i.payment_id)}
                disabled={!!reason}
                onChange={() => onToggle(i.payment_id)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-gold-500 disabled:opacity-40"
              />
              <span className="min-w-0 flex-1">
                <ItemText item={i} />
                {reason && <span className="mt-1 block text-xs text-mist-2">{reason}</span>}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Kept on a rejected booking or one cancelled by the business, an admin or the system: never pre-selected. The
 * admin ticks one only after deciding that it goes to the business (not back to the customer).
 */
function ReviewGroup({ items, selected, onToggle }: ChecklistProps) {
  const ticked = items.filter((i) => selected.has(i.payment_id)).length;
  return (
    <div className="space-y-2">
      <p className="flex min-h-9 items-center gap-2 text-[13px] font-medium text-warning-300">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0">
          İnceleme gerekiyor ({ticked}/{items.length})
        </span>
      </p>
      <p className="rounded-xl border border-warning-500/30 bg-warning-500/10 px-3 py-2.5 text-xs leading-relaxed text-warning-300">
        Bu kaporalar otomatik olarak aktarılabilir sayılmaz: iade talebi reddedilmiş ya da randevu işletme veya sistem tarafından iptal edilmiş. Önceden seçili
        değildir. Yalnızca kaporanın müşteriye iade edilmeyeceğine ve işletmeye aktarılacağına karar verdiyseniz işaretleyin.
      </p>
      <ItemChecklist items={items} selected={selected} onToggle={onToggle} tone="border-warning-500/30" />
    </div>
  );
}

/**
 * Paid before deposit tracking started: the deposit may already have been settled with the business outside Rango.
 * Collapsed and never pre-selected; ticked only after reconciling with the business.
 */
function LegacyGroup({
  items,
  selected,
  onToggle,
  open,
  onOpenChange,
}: ChecklistProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const ticked = items.filter((i) => legacySelectable(i) && selected.has(i.payment_id)).length;
  const totalK = sumK(items);
  const id = `legacy-${items[0]?.payment_id ?? 'none'}`;
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-warning-500/30 bg-warning-500/10 px-3 py-2 text-left"
      >
        <span className="flex min-w-0 items-start gap-2 text-[13px] font-medium text-warning-300">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0">
            Eski kaporalar (mutabakat gerekli) · {items.length} kapora · <span className="tabular-nums">{formatTRY(lira(totalK))}</span>
            {ticked > 0 && <span className="text-white"> · {ticked} seçili</span>}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-warning-300 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div id={id} className="space-y-2">
          <p className="text-xs leading-relaxed text-warning-300">
            Bu kaporalar aktarım takibi başlamadan önce ödendi ve Rango dışında (elden ya da havaleyle) işletmeye zaten aktarılmış olabilir. Önceden seçili
            değildir; işletmeyle mutabakat yapmadan seçmeyin. Daha önce yapılmış bir aktarımı kaydediyorsanız yalnızca o kaporaları seçin ve aktarım tarihini
            gerçek aktarım gününe alın.
          </p>
          <ItemChecklist
            items={items}
            selected={selected}
            onToggle={onToggle}
            tone="border-warning-500/30"
            blocked={(i) => (legacySelectable(i) ? null : 'Randevu henüz gerçekleşmedi; tamamlandıktan sonra seçilebilir.')}
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// History

const PAGE = 20;

function PayoutHistory({
  data,
  loading,
  error,
  onRetry,
  onChanged,
}: {
  data: BusinessPayout[] | null;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  onChanged: () => void;
}) {
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    return (data ?? []).filter((p) => !q || p.business_name.toLocaleLowerCase('tr-TR').includes(q) || p.reference.toLocaleLowerCase('tr-TR').includes(q));
  }, [data, query]);

  return (
    <section aria-labelledby="payout-history">
      <div id="payout-history">
        <SectionTitle title="Son aktarımlar" />
      </div>
      {loading && !data ? (
        <SkeletonList count={3} className="h-20" />
      ) : error ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : !data?.length ? (
        <EmptyState icon={<History className="h-6 w-6" />} title="Henüz aktarım kaydı yok" text="Kaydettiğiniz aktarımlar burada listelenir; yanlış kayıtları buradan iptal edebilirsiniz." />
      ) : (
        <>
          {data.length > 8 && (
            <div className="mb-4 sm:max-w-sm">
              <Input
                aria-label="Aktarım ara"
                placeholder="İşletme veya referans"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShown(PAGE);
                }}
                icon={<Search className="h-4 w-4" />}
              />
            </div>
          )}
          {!rows.length ? (
            <p className="card px-4 py-6 text-center text-sm text-mist-2">Aramanızla eşleşen aktarım yok.</p>
          ) : (
            <ul className="card divide-y divide-line-soft">
              {rows.slice(0, shown).map((p) => (
                <HistoryRow key={p.id} p={p} onChanged={onChanged} />
              ))}
            </ul>
          )}
          {rows.length > shown && (
            <div className="mt-4 flex justify-center">
              <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>
                Daha fazla göster ({rows.length - shown})
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function HistoryRow({ p, onChanged }: { p: BusinessPayout; onChanged: () => void }) {
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const voided = !!p.voided_at;

  const voidPayout = async () => {
    if (busy) return;
    const r = reason.trim();
    if (r.length < 3) return setReasonError('İptal nedenini yazın (en az 3 karakter).');
    setBusy(true);
    try {
      // Idempotent on the server: a retry after a lost answer is harmless.
      await voidBusinessPayout(p.id, r);
    } catch (err) {
      setBusy(false);
      toast(friendlyError(err), 'error');
      return;
    }
    setBusy(false);
    setConfirming(false);
    setReason('');
    toast('Aktarım kaydı iptal edildi. Kaporalar yeniden aktarılabilir; işletmeye bildirildi.', 'success');
    onChanged();
  };

  return (
    <li className={`px-4 py-3 sm:px-5 ${voided ? 'bg-coal-2/40' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <p className={`min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere] ${voided ? 'text-mist-2' : 'text-white'}`}>{p.business_name}</p>
        <span className={`shrink-0 text-sm font-semibold tabular-nums ${voided ? 'text-mist-3 line-through' : 'text-white'}`}>{formatTRY(p.amount)}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mist-2">
        <span className="tabular-nums">{dayLabel(p.transferred_on)}</span>
        <Dot />
        <span>{p.item_count} kapora</span>
        <Dot />
        <span className="tabular-nums">Brüt {formatTRY(p.gross_amount)}</span>
        {Number(p.deduction_amount) > 0 && (
          <>
            <Dot />
            <span className="tabular-nums">Kesinti {formatTRY(p.deduction_amount)}</span>
          </>
        )}
        {p.reference && (
          <>
            <Dot />
            <span className="[overflow-wrap:anywhere]">Ref: {p.reference}</span>
          </>
        )}
        {voided && <Badge tone="error">İptal edildi</Badge>}
      </div>
      {voided && (
        <p className="mt-1 text-xs text-mist-2 [overflow-wrap:anywhere]">
          {formatDate(p.voided_at as string, { day: 'numeric', month: 'short', year: 'numeric' })} tarihinde iptal edildi
          {p.void_reason ? `: ${p.void_reason}` : '.'}
        </p>
      )}
      {p.note && <p className="mt-1 text-xs text-mist-2 [overflow-wrap:anywhere]">Not: {p.note}</p>}

      {!voided &&
        (confirming ? (
          <div className="mt-3 space-y-3 rounded-xl border border-error-500/30 bg-error-500/5 p-3">
            <p className="text-xs leading-relaxed text-error-300">
              Bu aktarım kaydı iptal edilsin mi? İşletmenin Gelir & Gider ekranından çıkar, kaporalar yeniden aktarılabilir olur ve mahsup edilen komisyonlar eski
              durumuna döner. İşletmeye bildirim gönderilir. Banka aktarımı geri alınmaz.
            </p>
            <Input
              label="İptal nedeni"
              name={`payout-void-${p.id}`}
              autoComplete="off"
              maxLength={200}
              placeholder="ör. Yanlış işletmeye kaydedildi"
              value={reason}
              disabled={busy}
              onChange={(e) => {
                setReason(e.target.value);
                if (reasonError) setReasonError(undefined);
              }}
              error={reasonError}
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setConfirming(false);
                  setReason('');
                  setReasonError(undefined);
                }}
              >
                Vazgeç
              </Button>
              <Button type="button" variant="danger" loading={busy} onClick={voidPayout}>
                Aktarımı iptal et
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-2 flex justify-end">
            <Button type="button" variant="ghost" className="text-error-300" onClick={() => setConfirming(true)}>
              İptal et
            </Button>
          </div>
        ))}
    </li>
  );
}
