import { useEffect, useState } from 'react';
import { AlertTriangle, Ban, CalendarClock, Check, CheckCircle2, Mail, Phone, UserX, X } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Textarea } from '@/components/ui/Field';
import { AppointmentStatusBadge, PaymentStatusBadge, TestBadge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Brand';
import { appointmentPrice, atBusinessPrice, formatDate, formatDuration, formatPriceRange, formatTime, formatTRY, isOpenRange, toKurus } from '@/lib/format';
import { friendlyError } from '@/lib/errors';
import { useToast } from '@/contexts/ToastContext';
import type { Appointment } from '@/lib/types';
import { awaitsOwnerDecision, isTestPayment, ownerCancel, runOwnerAction, type OwnerAction } from './ownerApi';
import { AppointmentChat } from '@/components/AppointmentChat';
import { canMessage, hasChat } from '@/lib/appointmentMessages';
import { depositPayment } from '@/lib/demo';
import { parseTrNumber } from './number';

const ACTION_DONE: Record<OwnerAction, string> = {
  approve: 'Randevu onaylandı.',
  reject: 'Randevu onaylanmadı, kapora iadesi başlatıldı.',
  complete: 'Randevu tamamlandı olarak işaretlendi.',
  no_show: 'Müşteri gelmedi olarak işaretlendi.',
};

// Same limits as private.check_final_price in 20261203190000_service_price_ranges.sql.
const MAX_FINAL_PRICE = 1_000_000;
const NOTE_MIN = 3;
const NOTE_MAX = 300;

interface FinalPriceCheck {
  /** Parsed amount, or null when empty or not a valid amount. */
  price: number | null;
  priceError?: string;
  /** Above the upper bound: the note is required and the customer sees it. */
  above: boolean;
  /** More than twice the upper bound: probably a typo, so the owner is asked to double-check. */
  farAbove: boolean;
  noteLength: number;
  noteError?: string;
}

/** Validates a range booking's final price and note the way the server will, so errors show before the call. */
function checkFinalPrice(raw: string, note: string, min: number, max: number): FinalPriceCheck {
  const parsed = parseTrNumber(raw);
  const tooBig = parsed != null && parsed > MAX_FINAL_PRICE;
  const price = parsed != null && !tooBig ? parsed : null;
  // Code points, like Postgres char_length (an emoji is one character there, two in String.length).
  const noteLength = Array.from(note.trim()).length;
  const above = price != null && toKurus(price) > toKurus(max);
  const farAbove = price != null && toKurus(price) > 2 * toKurus(max);
  let priceError: string | undefined;
  if (tooBig) priceError = `En fazla ${formatTRY(MAX_FINAL_PRICE)} olabilir.`;
  else if (price == null) priceError = 'Geçerli bir tutar girin.';
  else if (toKurus(price) < toKurus(min)) priceError = `En az ${formatTRY(min)} olabilir (fiyat aralığının alt sınırı).`;
  let noteError: string | undefined;
  if (above && noteLength === 0) noteError = 'Tutar fiyat aralığının üzerinde olduğu için açıklama yazın.';
  // The server also refuses an optional note shorter than 3 characters.
  else if (noteLength > 0 && noteLength < NOTE_MIN) noteError = `Açıklama en az ${NOTE_MIN} karakter olmalı.`;
  else if (noteLength > NOTE_MAX) noteError = `Açıklama en fazla ${NOTE_MAX} karakter olabilir.`;
  return { price, priceError, above, farAbove, noteLength, noteError };
}

export function AppointmentDetailModal({
  appt,
  onClose,
  onDone,
  onMessagesRead,
}: {
  appt: Appointment | null;
  onClose: () => void;
  onDone: () => void;
  /** Called when the customer's messages were marked read, so unread badges can refresh. */
  onMessagesRead?: () => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelMode, setCancelMode] = useState(false);
  const [declineMode, setDeclineMode] = useState(false);
  const [reason, setReason] = useState('');
  // Completing a price range booking: the business enters the final price (and maybe a note) first.
  const [completeMode, setCompleteMode] = useState(false);
  const [finalPrice, setFinalPrice] = useState('');
  const [priceNote, setPriceNote] = useState('');
  const [priceTouched, setPriceTouched] = useState(false);
  const [completeTried, setCompleteTried] = useState(false);

  useEffect(() => {
    setCancelMode(false);
    setDeclineMode(false);
    setReason('');
    setCompleteMode(false);
    setFinalPrice('');
    setPriceNote('');
    setPriceTouched(false);
    setCompleteTried(false);
  }, [appt?.id]);

  if (!appt) return null;
  const started = new Date(appt.starts_at).getTime() <= Date.now();
  const payment = depositPayment(appt.payments);
  const testPayment = isTestPayment(payment);
  // Paid and confirmed automatically: the business has not said yes or no yet.
  const autoConfirmed = awaitsOwnerDecision(appt);
  const canDecline = appt.status === 'pending_approval' || autoConfirmed;
  // Range booking: price_max is set (undefined on rows from before the migration = fixed price).
  const ranged = appt.price_max != null;
  const openRange = isOpenRange(appt);
  const priceMin = Number(appt.price_min ?? appt.total_price);
  const priceMax = Number(appt.price_max);
  const rangeText = formatPriceRange(priceMin, appt.price_max);
  const final = ranged ? checkFinalPrice(finalPrice, priceNote, priceMin, priceMax) : null;
  const finalValid = !!final && final.price != null && !final.priceError;
  // The midpoint as a typing example, e.g. 'ör. 750' for ₺500 – ₺1.000; the field itself starts empty.
  const examplePrice = Math.round((priceMin + priceMax) / 2);

  const act = async (action: OwnerAction, note = '') => {
    setBusy(action);
    try {
      await runOwnerAction(appt.id, action, note);
      toast(
        action === 'reject' && testPayment
          ? 'Randevu onaylanmadı. Kapora test ödemesi olduğu için müşterinin kartından tahsilat yapılmamıştı.'
          : action === 'approve' && autoConfirmed
            ? 'Onayınız kaydedildi.'
            : ACTION_DONE[action],
        'success',
      );
      onDone();
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const completeRange = async () => {
    if (!final) return;
    setCompleteTried(true);
    const problem = final.priceError ?? final.noteError;
    if (problem || final.price == null) {
      toast(problem ?? 'Geçerli bir tutar girin.', 'error');
      return;
    }
    const price = final.price;
    setBusy('complete');
    try {
      await runOwnerAction(appt.id, 'complete', '', { price, note: priceNote });
      toast(`Randevu tamamlandı. Kesin hizmet bedeli (${formatTRY(price)}) müşteriye bildirildi.`, 'success');
      onDone();
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    if (reason.trim().length < 3) {
      toast('Müşteriye iletilecek bir iptal nedeni yazın.', 'error');
      return;
    }
    setBusy('cancel');
    try {
      await ownerCancel(appt.id, reason.trim());
      toast('Randevu iptal edildi. Müşteriye bildirim gönderildi.', 'success');
      onDone();
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  // Once the start time has passed, a confirmed visit is closed with "Tamamlandı"/"Gelmedi" and a
  // pending request with "Reddet" (which refunds); the server refuses cancel/approve after the start.
  // Where the business can still decline, "Onaylamıyorum" takes the place of a plain cancel.
  const canCancel = ['pending_payment', 'pending_approval', 'confirmed'].includes(appt.status) && !started && !canDecline;

  const footer = declineMode ? (
    <div className="flex w-full flex-wrap justify-end gap-2">
      <Button variant="ghost" onClick={() => setDeclineMode(false)}>
        Vazgeç
      </Button>
      <Button variant="danger" loading={busy === 'reject'} onClick={() => act('reject', reason.trim())} icon={<X className="h-4 w-4" />}>
        Onaylamıyorum
      </Button>
    </div>
  ) : completeMode ? (
    <div className="flex w-full flex-wrap justify-end gap-2">
      <Button variant="ghost" onClick={() => setCompleteMode(false)}>
        Vazgeç
      </Button>
      <Button loading={busy === 'complete'} onClick={completeRange} icon={<CheckCircle2 className="h-4 w-4" />}>
        Tamamla
      </Button>
    </div>
  ) : cancelMode ? (
    <div className="flex w-full flex-wrap justify-end gap-2">
      <Button variant="ghost" onClick={() => setCancelMode(false)}>
        Vazgeç
      </Button>
      <Button variant="danger" loading={busy === 'cancel'} onClick={cancel} icon={<Ban className="h-4 w-4" />}>
        İptal et
      </Button>
    </div>
  ) : (
    <div className="flex w-full flex-wrap justify-end gap-2">
      {canCancel && (
        <Button variant="ghost" onClick={() => setCancelMode(true)} icon={<Ban className="h-4 w-4" />}>
          İptal
        </Button>
      )}
      {canDecline && (
        <>
          <Button variant="danger" onClick={() => setDeclineMode(true)} icon={<X className="h-4 w-4" />}>
            Onaylamıyorum
          </Button>
          {!started && (
            <Button loading={busy === 'approve'} onClick={() => act('approve')} icon={<Check className="h-4 w-4" />}>
              Onayla
            </Button>
          )}
        </>
      )}
      {appt.status === 'confirmed' && started && (
        <>
          <Button variant="danger" loading={busy === 'no_show'} onClick={() => act('no_show')} icon={<UserX className="h-4 w-4" />}>
            Gelmedi
          </Button>
          {/* A range booking needs its final price first; a fixed-price booking completes in one tap. */}
          <Button
            loading={busy === 'complete'}
            onClick={() => (ranged ? setCompleteMode(true) : act('complete'))}
            icon={<CheckCircle2 className="h-4 w-4" />}
          >
            Tamamlandı
          </Button>
        </>
      )}
    </div>
  );

  return (
    <Modal open={!!appt} onClose={onClose} title={appt.service_name} subtitle={`Rezervasyon kodu ${appt.booking_code}`} footer={footer}>
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <AppointmentStatusBadge status={appt.status} />
          {payment && (
            <span className="flex items-center gap-1.5">
              {testPayment && <TestBadge />}
              <PaymentStatusBadge status={payment.status} />
            </span>
          )}
        </div>
        {appt.status === 'pending_approval' && started && (
          <p className="text-xs text-warning-300">
            Başlangıç saati geçtiği için bu talep onaylanamaz;{' '}
            {!testPayment && Number(appt.deposit_amount) > 0 ? 'onaylamayarak kaporayı iade edebilirsiniz.' : 'talebi onaylamayabilirsiniz.'}
          </p>
        )}
        {autoConfirmed && (
          <p className="rounded-xl border border-info-500/30 bg-info-500/10 p-3 text-xs leading-relaxed text-info-300">
            Müşteri ödemeyi yaptı ve randevu otomatik onaylandı. Randevu saatine kadar onaylamayabilirsiniz; bu durumda
            {!testPayment && Number(appt.deposit_amount) > 0 ? ' ödenen kapora müşteriye tam olarak iade edilir.' : ' randevu iptal edilir ve müşteriye bildirilir.'}
          </p>
        )}

        <div className="card flex items-center gap-4 p-4">
          <Avatar name={appt.profiles?.full_name ?? 'Müşteri'} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-white">{appt.profiles?.full_name ?? 'Müşteri'}</p>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mist-2">
              {appt.profiles?.phone && (
                <a href={`tel:${appt.profiles.phone}`} className="inline-flex items-center gap-1 hover:text-gold-300">
                  <Phone className="h-3 w-3" /> {appt.profiles.phone}
                </a>
              )}
              {appt.profiles?.email && (
                <a href={`mailto:${appt.profiles.email}`} className="inline-flex items-center gap-1 truncate hover:text-gold-300">
                  <Mail className="h-3 w-3" /> {appt.profiles.email}
                </a>
              )}
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-4 text-sm">
          <Item label="Tarih" value={formatDate(appt.starts_at, { day: 'numeric', month: 'long', weekday: 'long' })} />
          <Item label="Saat" value={`${formatTime(appt.starts_at)} – ${formatTime(appt.ends_at)}`} />
          <Item label="Uzman" value={appt.employee_name} />
          <Item label="Süre" value={formatDuration(appt.duration_minutes)} />
          {openRange ? (
            <Item label="Hizmet bedeli (aralık)" value={appointmentPrice(appt)} />
          ) : ranged ? (
            <>
              <Item label="Kesin hizmet bedeli" value={formatTRY(appt.total_price)} />
              <Item label="Fiyat aralığı" value={rangeText} />
            </>
          ) : (
            <Item label="Hizmet bedeli" value={formatTRY(appt.total_price)} />
          )}
          <Item label={testPayment ? 'Kapora (test ödemesi)' : 'Ödenen kapora'} value={formatTRY(payment?.status === 'paid' ? appt.deposit_amount : 0)} />
          <Item
            label="İşletmede tahsil"
            // A test deposit moved no money, so the whole fee is collected at the business (as the customer was told).
            value={atBusinessPrice(appt, testPayment)}
            strong
            // Until completion the amount is only a range; say when it becomes final (not for closed bookings).
            note={openRange && ['pending_payment', 'pending_approval', 'confirmed'].includes(appt.status) ? 'Tamamlarken kesinleşir' : undefined}
          />
          {appt.reschedule_count > 0 && <Item label="Erteleme" value={`${appt.reschedule_count} kez`} />}
        </dl>

        {testPayment && (
          <p className="rounded-xl border border-warning-500/30 bg-warning-500/10 p-3 text-xs leading-relaxed text-warning-300">
            Bu kapora test modunda kaydedildi; müşterinin kartından gerçek bir tahsilat yapılmadı ve tutar hesabınıza aktarılmaz.
          </p>
        )}

        {appt.customer_note && (
          <div className="rounded-xl border border-line bg-ink/40 p-4">
            <p className="mb-1 text-xs text-mist-2">Müşteri notu</p>
            <p className="text-sm leading-relaxed text-mist">{appt.customer_note}</p>
          </div>
        )}
        {appt.final_price_note && (
          <div className="rounded-xl border border-line bg-ink/40 p-4">
            <p className="mb-1 text-xs text-mist-2">Fiyat açıklaması (müşteriye gösterildi)</p>
            <p className="whitespace-pre-line break-words text-sm leading-relaxed text-mist">{appt.final_price_note}</p>
          </div>
        )}
        {appt.cancellation_reason && (
          <div className="rounded-xl border border-error-500/20 bg-error-500/10 p-4 text-sm text-error-300">İptal nedeni: {appt.cancellation_reason}</div>
        )}
        {appt.status === 'confirmed' && !started && (
          <p className="flex items-center gap-2 text-xs text-mist-2">
            <CalendarClock className="h-3.5 w-3.5 shrink-0 text-gold-400" />
            <span>
              Randevu saati geldiğinde tamamlandı veya gelmedi olarak işaretleyebilirsiniz
              {ranged ? '; tamamlarken kesin hizmet bedelini gireceksiniz.' : '.'}
            </span>
          </p>
        )}
        {declineMode && (
          <div className="animate-fade-in space-y-2">
            <Textarea
              label="Onaylamama nedeni (isteğe bağlı)"
              value={reason}
              maxLength={500}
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
        {completeMode && final && (
          <div className="animate-fade-in space-y-3">
            <p className="rounded-xl border border-line bg-ink/40 p-3 text-xs leading-relaxed text-mist">
              Fiyat aralığı <span className="font-medium text-white">{rangeText}</span> · Kapora {formatTRY(appt.deposit_amount)}
              {testPayment ? ' (test ödemesi)' : ''}
            </p>
            <Input
              label="Kesin hizmet bedeli (₺)"
              inputMode="decimal"
              // The panel opens below the fold on small phones: focusing scrolls it into view.
              autoFocus
              autoComplete="off"
              value={finalPrice}
              onChange={(e) => setFinalPrice(e.target.value)}
              onBlur={() => setPriceTouched(true)}
              placeholder={`ör. ${examplePrice}`}
              // Shown once the owner leaves a filled field or presses Tamamla, not on every keystroke.
              error={completeTried || (priceTouched && finalPrice.trim() !== '') ? final.priceError : undefined}
              hint={finalValid && final.price != null ? `Kaydedilecek: ${formatTRY(final.price)}` : `En az ${formatTRY(priceMin)}`}
            />
            {final.above && (
              <p className="flex gap-2 rounded-xl border border-warning-500/30 bg-warning-500/10 p-3 text-xs leading-relaxed text-warning-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Tutar fiyat aralığının üzerinde; açıklama zorunlu ve müşteriye gösterilir.
                  {/* "650.555" reads as 650.555 ₺ (dot = thousands): the likely typo behind a far-too-high amount. */}
                  {final.farAbove && ` Tutar üst sınırın (${formatTRY(Number(appt.price_max))}) iki katından fazla; doğru yazdığınızdan emin olun. Kuruş için virgül kullanın (ör. 650,50).`}
                </span>
              </p>
            )}
            <Textarea
              label="Açıklama (müşteriye gösterilir)"
              value={priceNote}
              maxLength={NOTE_MAX}
              onChange={(e) => setPriceNote(e.target.value)}
              placeholder="Ör. ek işlem veya kullanılan ürün"
              error={completeTried ? final.noteError : undefined}
              hint={`${final.above ? 'Zorunlu' : 'İsteğe bağlı'} · ${final.noteLength}/${NOTE_MAX}`}
            />
            {finalValid && final.price != null && (
              <p className="text-sm text-mist">
                İşletmede tahsil edilecek: <span className="font-semibold text-gold-300">{formatTRY(final.price - (testPayment ? 0 : Number(appt.deposit_amount)))}</span>
              </p>
            )}
            <p className="text-xs leading-relaxed text-mist-2">
              Komisyon bu tutar üzerinden hesaplanır. Kesinleşen bedel müşteriye bildirilir; müşteri itiraz ederse Rango ekibi inceler ve gerekirse düzeltir. Kaydettikten sonra
              tutarı siz değiştiremezsiniz.
            </p>
          </div>
        )}
        {hasChat(appt) && !declineMode && !cancelMode && !completeMode && (
          <AppointmentChat
            appointmentId={appt.id}
            role="business"
            canSend={canMessage(appt)}
            otherName={appt.profiles?.full_name ?? 'Müşteri'}
            onRead={onMessagesRead}
          />
        )}
        {cancelMode && (
          <div className="animate-fade-in space-y-2">
            <Textarea label="İptal nedeni" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Müşteriye iletilecek kısa açıklama" />
            <p className="text-xs text-mist-2">
              {testPayment ? 'Kapora test ödemesi olduğu için karta iade yapılmaz; iade yalnızca kayıtta tamamlanır.' : 'İşletme kaynaklı iptallerde ödenen kapora müşteriye tam olarak iade edilir.'}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Item({ label, value, strong, note }: { label: string; value: string; strong?: boolean; note?: string }) {
  return (
    <div>
      <dt className="text-xs text-mist-2">{label}</dt>
      <dd className={`mt-0.5 ${strong ? 'font-semibold text-gold-300' : 'text-white'}`}>{value}</dd>
      {note && <dd className="mt-0.5 text-[11px] text-mist-2">{note}</dd>}
    </div>
  );
}
