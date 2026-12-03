import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarRange, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { formatDateTime, formatPriceRange, formatTRY, toKurus } from '@/lib/format';
import { friendlyError, hasErrorCode } from '@/lib/errors';
import { tr } from '@/i18n/tr';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { AppointmentStatusBadge, PaymentStatusBadge, TestBadge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import type { Appointment, AppointmentStatus, CommissionStatus } from '@/lib/types';
import { isTestPayment } from '@/pages/owner/ownerApi';
import { parseTrNumber } from '@/pages/owner/number';
import { depositPayment } from '@/lib/demo';

const STATUSES = Object.keys(tr.appointmentStatus) as AppointmentStatus[];
const SELECT =
  '*, businesses(id, name, slug, cover_url, address, district, city, latitude, longitude, cancellation_hours, phone), profiles(full_name, phone, email), payments(id, status, amount, card_last4, provider_payment_id, payment_type), commission_records(status)';
/** A booking code as the database makes it: two letters and 6 (older rows) or 10 hex digits (e.g. VY1A2B3C4D5E). */
const BOOKING_CODE = /^[a-z]{2}(?:[0-9a-f]{6}|[0-9a-f]{10})$/i;
const ACTIVE = ['pending_payment', 'pending_approval', 'confirmed'];

// Same limits as private.check_final_price in 20261203190000_service_price_ranges.sql.
const MAX_FINAL_PRICE = 1_000_000;
const NOTE_MIN = 3;
const NOTE_MAX = 300;

type CommissionEmbed = { status: CommissionStatus };
// One-to-one through the UNIQUE appointment_id, but PostgREST may still return it as an array.
type Row = Appointment & { commission_records?: CommissionEmbed | CommissionEmbed[] | null };

function commissionStatus(a: Row): CommissionStatus | null {
  const c = a.commission_records;
  return (Array.isArray(c) ? c[0]?.status : c?.status) ?? null;
}

/** A completed price range booking; only these can get a corrected final price. */
function isCompletedRange(a: Row): boolean {
  return a.status === 'completed' && a.price_max != null;
}

/** An amount as a Turkish input value: 1250 or 1250,50 (parseTrNumber reads both back). */
function toInput(value: number | string | null | undefined): string {
  const kurus = toKurus(value);
  const frac = kurus % 100;
  return frac ? `${Math.trunc(kurus / 100)},${String(frac).padStart(2, '0')}` : String(kurus / 100);
}

interface FinalCheck {
  price: number | null;
  priceError?: string;
  /** Above the upper bound: the server requires a note the customer sees. */
  above: boolean;
  noteLength: number;
  noteError?: string;
}

/** Mirrors the server's final price rules so the admin sees the problem before the call. */
function checkFinal(raw: string, note: string, min: number, max: number): FinalCheck {
  const price = parseTrNumber(raw);
  // Code points, like Postgres char_length.
  const noteLength = Array.from(note.trim()).length;
  const above = price != null && toKurus(price) > toKurus(max);
  let priceError: string | undefined;
  if (price == null) priceError = 'Geçerli bir tutar girin (en çok 2 kuruş hanesi).';
  else if (toKurus(price) < toKurus(min)) priceError = `En az ${formatTRY(min)} olabilir (fiyat aralığının alt sınırı).`;
  else if (price > MAX_FINAL_PRICE) priceError = `En fazla ${formatTRY(MAX_FINAL_PRICE)} olabilir.`;
  let noteError: string | undefined;
  if (above && noteLength === 0) noteError = 'Tutar fiyat aralığının üzerinde olduğu için açıklama zorunlu.';
  else if (noteLength > 0 && noteLength < NOTE_MIN) noteError = `Açıklama en az ${NOTE_MIN} karakter olmalı.`;
  else if (noteLength > NOTE_MAX) noteError = `Açıklama en fazla ${NOTE_MAX} karakter olabilir.`;
  return { price, priceError, above, noteLength, noteError };
}

export default function AdminAppointments() {
  const { toast } = useToast();
  const [params] = useSearchParams();
  const [status, setStatus] = useState('');
  // ?q= prefills the search (the commission list links here by booking code).
  const [query, setQuery] = useState(() => params.get('q') ?? '');
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  // Final price correction after a customer objection (completed range bookings only).
  const [correcting, setCorrecting] = useState<Row | null>(null);
  const [finalPrice, setFinalPrice] = useState('');
  const [priceNote, setPriceNote] = useState('');
  const [correctTried, setCorrectTried] = useState(false);
  const [priceTouched, setPriceTouched] = useState(false);

  const { data, loading, error, reload: reloadList } = useAsync(async () => {
    const { data: rows, error: err } = await supabase.from('appointments').select(SELECT).order('starts_at', { ascending: false }).limit(500);
    if (err) throw err;
    return (rows ?? []) as Row[];
  }, []);

  // Only the newest 500 bookings are loaded. A full booking code is also looked up on the server, so an
  // older booking (e.g. one a customer objects to weeks later) can still be found and corrected.
  const code = BOOKING_CODE.test(query.trim()) ? query.trim().toUpperCase() : '';
  const { data: byCode, loading: codeLoading, error: codeError, reload: reloadByCode } = useAsync(async () => {
    if (!code) return null;
    const { data: row, error: err } = await supabase.from('appointments').select(SELECT).eq('booking_code', code).maybeSingle();
    if (err) throw err;
    return (row ?? null) as Row | null;
  }, [code]);
  const reload = () => {
    void reloadList();
    void reloadByCode();
  };

  const list = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    const rows = data ?? [];
    const all = byCode && !rows.some((a) => a.id === byCode.id) ? [byCode, ...rows] : rows;
    return all.filter(
      (a) =>
        (!status || a.status === status) &&
        (!q ||
          a.booking_code.toLowerCase().includes(q) ||
          (a.businesses?.name ?? '').toLocaleLowerCase('tr-TR').includes(q) ||
          (a.profiles?.full_name ?? '').toLocaleLowerCase('tr-TR').includes(q)),
    );
  }, [data, byCode, status, query]);

  const closeCancel = () => {
    setCancelling(null);
    setReason('');
  };

  const cancel = async () => {
    if (!cancelling) return;
    if (reason.trim().length < 3) return toast('Bir iptal nedeni yazın.', 'error');
    setBusy(true);
    const { error: err } = await supabase.rpc('cancel_appointment', { p_appointment: cancelling.id, p_reason: reason.trim() });
    setBusy(false);
    if (err) return toast(friendlyError(err), 'error');
    toast('Randevu iptal edildi, varsa kapora iadesi başlatıldı.', 'success');
    setCancelling(null);
    setReason('');
    reload();
  };

  const openCorrect = (a: Row) => {
    // Prefilled: the RPC replaces the note, so an untouched field keeps the business's explanation.
    setFinalPrice(toInput(a.total_price));
    setPriceNote(a.final_price_note ?? '');
    setCorrectTried(false);
    setPriceTouched(false);
    setCorrecting(a);
  };

  const closeCorrect = () => {
    setCorrecting(null);
    setFinalPrice('');
    setPriceNote('');
    setCorrectTried(false);
    setPriceTouched(false);
  };

  const correctMin = correcting ? Number(correcting.price_min ?? 0) : 0;
  const correctMax = correcting ? Number(correcting.price_max) : 0;
  const check = correcting ? checkFinal(finalPrice, priceNote, correctMin, correctMax) : null;
  // A test deposit moved no money: the whole fee is paid at the business (as the customer's screens say).
  const correctingTest = correcting ? isTestPayment(depositPayment(correcting.payments)) : false;

  const correct = async () => {
    if (!correcting || !check) return;
    setCorrectTried(true);
    const problem = check.priceError ?? check.noteError;
    if (problem || check.price == null) return toast(problem ?? 'Geçerli bir tutar girin.', 'error');
    const note = priceNote.trim();
    // The server writes and notifies nothing for an unchanged correction; say so instead of a false success.
    if (toKurus(check.price) === toKurus(correcting.total_price) && note === (correcting.final_price_note ?? '').trim()) {
      return toast('Tutar ve açıklama aynı; değişiklik yapılmadı.', 'info');
    }
    const price = check.price;
    setBusy(true);
    // p_note is always a string: '' clears the note, null (never sent here) would keep the old one.
    const { error: err } = await supabase.rpc('admin_set_final_price', { p_appointment: correcting.id, p_final_price: price, p_note: note });
    setBusy(false);
    if (err) {
      toast(friendlyError(err), 'error');
      // The commission was settled meanwhile: refresh so the row shows the hint instead of the button.
      if (hasErrorCode(err, 'RANGO_INVALID_STATE_COMMISSION', 'RANGO_INVALID_STATE')) {
        closeCorrect();
        reload();
      }
      return;
    }
    toast(`Kesin hizmet bedeli ${formatTRY(price)} olarak güncellendi; müşteri ve işletme bilgilendirildi.`, 'success');
    closeCorrect();
    reload();
  };

  return (
    <div>
      <PageHeader eyebrow="Randevular" title="Randevu izleme" text="Son 500 randevu; daha eskisi için tam randevu kodunu arayın. Gerektiğinde müşteri lehine iptal edebilirsiniz; ödenen kapora iade sürecine alınır. Fiyat aralıklı randevularda müşteri itirazından sonra kesin hizmet bedelini düzeltebilirsiniz." />
      <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_240px]">
        <Input aria-label="Randevu ara" placeholder="Kod, işletme veya müşteri" value={query} onChange={(e) => setQuery(e.target.value)} icon={<Search className="h-4 w-4" />} />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Duruma göre filtrele">
          <option value="">Tüm durumlar</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {tr.appointmentStatus[s]}
            </option>
          ))}
        </Select>
      </div>
      {/* A code lookup still running or failed must not read as "not found": that booking may well exist. */}
      {(loading && !data) || (code && codeLoading && !list.length) ? (
        <SkeletonList count={6} className="h-16" />
      ) : error || (code && codeError && !list.length) ? (
        <ErrorState onRetry={reload} />
      ) : !list.length ? (
        <EmptyState icon={<CalendarRange className="h-6 w-6" />} title="Randevu bulunamadı" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-mist-2">
                <th className="px-4 py-3 font-medium">Kod</th>
                <th className="px-4 py-3 font-medium">Tarih</th>
                <th className="px-4 py-3 font-medium">İşletme / Hizmet</th>
                <th className="px-4 py-3 font-medium">Müşteri</th>
                <th className="px-4 py-3 font-medium">Tutar</th>
                <th className="px-4 py-3 font-medium">Durum</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {list.map((a) => (
                <tr key={a.id} className="transition hover:bg-white/[0.02]">
                  <td className="px-4 py-3 font-mono text-xs text-gold-300">{a.booking_code}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-mist">{formatDateTime(a.starts_at)}</td>
                  <td className="px-4 py-3">
                    <p className="text-white">{a.businesses?.name}</p>
                    <p className="text-xs text-mist-2">
                      {a.service_name} · {a.employee_name}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-mist">{a.profiles?.full_name ?? '—'}</td>
                  <td className="px-4 py-3">
                    {a.price_max != null ? (
                      <>
                        <p className="whitespace-nowrap text-white">{a.final_price_at ? `Kesin ${formatTRY(a.total_price)}` : <span className="text-mist">Kesinleşmedi</span>}</p>
                        <p className="whitespace-nowrap text-xs text-mist-2">Aralık {formatPriceRange(a.price_min ?? a.total_price, a.price_max)}</p>
                      </>
                    ) : (
                      <p className="text-white">{formatTRY(a.total_price)}</p>
                    )}
                    <p className="text-xs text-mist-2">Kapora {formatTRY(a.deposit_amount)}</p>
                    {a.final_price_note && (
                      <p className="mt-0.5 max-w-[200px] truncate text-xs italic text-mist" title={a.final_price_note}>
                        {a.final_price_note}
                      </p>
                    )}
                  </td>
                  <td className="space-y-1 px-4 py-3">
                    <AppointmentStatusBadge status={a.status} />
                    {depositPayment(a.payments) && (
                      <div className="flex flex-wrap gap-1">
                        <PaymentStatusBadge status={depositPayment(a.payments)!.status} />
                        {isTestPayment(depositPayment(a.payments)) && <TestBadge />}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {ACTIVE.includes(a.status) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-error-300"
                        onClick={() => {
                          setReason('');
                          setCancelling(a);
                        }}
                      >
                        İptal
                      </Button>
                    )}
                    {isCompletedRange(a) &&
                      (commissionStatus(a) == null || commissionStatus(a) === 'pending' ? (
                        <Button size="sm" variant="outline" className="whitespace-nowrap" onClick={() => openCorrect(a)}>
                          Bedeli düzelt
                        </Button>
                      ) : (
                        // Invoiced/paid commissions are settled off-platform; the server refuses corrections until set back.
                        <p className="ml-auto max-w-[200px] text-left text-xs leading-relaxed text-mist-2">
                          Komisyon faturalandı/ödendi; düzeltmek için{' '}
                          <Link to="/yonetim/komisyon" className="text-gold-300 underline-offset-2 hover:underline">
                            Komisyonlar
                          </Link>
                          {"'dan “Bekliyor”a alın."}
                        </p>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={!!cancelling}
        onClose={closeCancel}
        title="Randevuyu iptal et"
        subtitle={cancelling ? `${cancelling.booking_code} · ${cancelling.businesses?.name ?? ''}` : ''}
        footer={
          <>
            <Button variant="ghost" onClick={closeCancel}>
              Vazgeç
            </Button>
            <Button variant="danger" loading={busy} onClick={cancel}>
              İptal et
            </Button>
          </>
        }
      >
        <Textarea label="İptal nedeni" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} hint="Müşteriye bildirilir." />
      </Modal>

      <Modal
        open={!!correcting}
        onClose={closeCorrect}
        title="Kesin hizmet bedelini düzelt"
        subtitle={correcting ? `${correcting.booking_code} · ${correcting.businesses?.name ?? ''}` : ''}
        footer={
          <>
            <Button variant="ghost" onClick={closeCorrect}>
              Vazgeç
            </Button>
            <Button loading={busy} onClick={correct}>
              Kaydet
            </Button>
          </>
        }
      >
        {correcting && check && (
          <div className="space-y-4">
            <p className="rounded-xl border border-line bg-ink/40 p-3 text-xs leading-relaxed text-mist">
              {correcting.service_name} · Fiyat aralığı <span className="font-medium text-white">{formatPriceRange(correctMin, correctMax)}</span> · Şu anki kesin bedel{' '}
              <span className="font-medium text-white">{formatTRY(correcting.total_price)}</span> · Kapora {formatTRY(correcting.deposit_amount)}
              {correctingTest ? ' (test ödemesi)' : ''}
            </p>
            <Input
              label="Kesin hizmet bedeli (₺)"
              inputMode="decimal"
              autoComplete="off"
              value={finalPrice}
              onChange={(e) => setFinalPrice(e.target.value)}
              onBlur={() => setPriceTouched(true)}
              // Shown after leaving the field or pressing Kaydet, not on every keystroke.
              error={correctTried || priceTouched ? check.priceError : undefined}
              hint={check.price != null && !check.priceError ? `Kaydedilecek: ${formatTRY(check.price)} · İşletmede kalan: ${formatTRY(check.price - (correctingTest ? 0 : Number(correcting.deposit_amount)))}` : `En az ${formatTRY(correctMin)}`}
            />
            <Textarea
              label="Açıklama (müşteriye gösterilir)"
              value={priceNote}
              maxLength={NOTE_MAX}
              onChange={(e) => setPriceNote(e.target.value)}
              error={correctTried || check.above ? check.noteError : undefined}
              hint={`${check.above ? 'Aralığın üzerinde: zorunlu' : 'İsteğe bağlı'} · ${check.noteLength}/${NOTE_MAX}`}
            />
            <p className="text-xs leading-relaxed text-mist-2">
              Müşteriye ve işletmeye bildirim gider; komisyon yeni tutardan yeniden hesaplanır.
              {correcting.final_price_note && ' Açıklamayı boşaltırsanız işletmenin açıklaması silinir.'}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
