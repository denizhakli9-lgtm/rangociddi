import { locale } from '@/i18n/locale';
import { formatTRY } from '@/lib/format';

/**
 * Notifications are written by the database in Turkish. For English visitors the customer
 * notifications are translated on the device: titles are a fixed set, bodies are built from
 * fixed phrases around names, dates and amounts. Anything not recognised (for example a
 * notification added later) is shown as written.
 */
const TITLES: Record<string, string> = {
  'Randevunuz onaylandı': 'Your booking is confirmed',
  'Randevu talebiniz alındı': 'Booking request received',
  'Randevunuz işletme onayı bekliyor': 'Your booking is awaiting approval',
  'Kapora ödemesi alındı': 'Deposit received',
  'Test ödemesi kaydedildi': 'Test payment recorded',
  'Randevunuz iptal edildi': 'Your booking was cancelled',
  'Randevunuz güncellendi': 'Your booking was updated',
  'Randevu talebiniz reddedildi': 'Your booking request was declined',
  'Randevu talebiniz zaman aşımına uğradı': 'Your booking request expired',
  'Deneyiminizi değerlendirin': 'Review your experience',
  'Randevu hatırlatması': 'Booking reminder',
  'Kapora iadeniz onaylandı': 'Your deposit refund was approved',
  'İade talebiniz onaylandı': 'Your refund request was approved',
  'İade talebiniz sonuçlandı': 'Your refund request was decided',
  'Destek ekibinden yeni yanıt': 'New reply from support',
  'İşletmeden yeni mesaj': 'New message from the business',
  'Hizmet bedeli kesinleşti': 'Service fee finalised',
  'Hizmet bedeli güncellendi': 'Service fee updated',
};

/**
 * An amount from the database in the reader's format (₺1,250 / ₺1,250.50). Two writers exist:
 * private.format_tl ("1.250", "1.250,50") and to_char(x, 'FM999G999D00') under the server's en_US
 * lc_numeric ("80.00", "1,250.50"). Both write exactly two decimals, and thousands groups have three
 * digits, so 1–2 digits after the last separator are decimals and every other separator is grouping.
 */
function amount(raw: string): string {
  const s = raw.trim();
  const m = s.match(/^(.*)[.,](\d{1,2})$/);
  const n = m ? Number(`${m[1].replace(/[.,\s]/g, '')}.${m[2]}`) : Number(s.replace(/[.,\s]/g, ''));
  return s && Number.isFinite(n) ? formatTRY(n) : `₺${s}`;
}
/** A range that never wraps at the dash. */
const range = (min: string, max: string) => `${amount(min)}\u00a0–\u00a0${amount(max)}`;

// Applied in order; each turns one fixed Turkish phrase into English. Amounts go through amount().
type Rule = [RegExp, string | ((match: string, ...groups: string[]) => string)];
const BODY_RULES: Rule[] = [
  // The PayTR callback writes it without "başarıyla".
  [/^([\d.,\s]+) ₺ kapora ödemeniz (?:başarıyla )?alındı\.$/, (_, a) => `Your ${amount(a)} deposit payment was received.`],
  [/^([\d.,\s]+) ₺ kapora (?:PayTR )?test modunda kaydedildi\. Kartınızdan herhangi bir tahsilat yapılmadı\.$/, (_, a) => `${amount(a)} deposit recorded in test mode. Nothing was charged to your card.`],
  [/^([\d.,\s]+) ₺ iadeniz kartınıza gönderildi\. Bankanıza bağlı olarak hesabınıza yansıması birkaç gün sürebilir\.$/, (_, a) => `Your ${amount(a)} refund has been sent to your card. Depending on your bank, it may take a few days to appear.`],
  [/^([\d.,\s]+) ₺ kapora test modunda alındığı için kartınızdan herhangi bir tahsilat yapılmamıştı\. İade kaydınız kapatıldı\.$/, (_, a) => `The ${amount(a)} deposit was taken in test mode, so nothing was charged to your card. Your refund record has been closed.`],
  [/^(.+) ziyaretiniz nasıldı\? Yorumunuzu paylaşın\.$/, 'How was your visit to $1? Share your review.'],
  [/^İptal politikası süresi geçtiği için kapora iade edilmeyecektir\.$/, 'The deposit will not be refunded because the cancellation window had passed.'],
  [/^İade talebiniz onaylanmadı\./, 'Your refund request was not approved.'],
  [/^Destek konuşmana yeni bir yanıt geldi\.$/, 'There is a new reply in your support conversation.'],
  [/^(.+), ([\d.]+ [\d:]+) randevunuz için yeni bir mesajınız var\.$/, '$1, $2: you have a new message about your booking.'],
  // Price ranges: the final fee (amounts from private.format_tl, e.g. 1.250 or 1.250,50) and its correction by Rango.
  [/: kesinleşen hizmet bedeli ([\d.,]+) ₺ \(fiyat aralığı ([\d.,]+) – ([\d.,]+) ₺\)\./, (_, fee, min, max) => `: final service fee ${amount(fee)} (price range ${range(min, max)}).`],
  [/ Bedel fiyat aralığının üzerinde; işletmenin açıklamasını Randevularım sayfasında görebilirsiniz\./, ' The fee is above the price range; you can see the business’s explanation on the My bookings page.'],
  [/ Tutara itirazınız varsa Yardım ve Destek sayfasından bize yazabilirsiniz\./, ' If you disagree with the amount, write to us from the Help & support page.'],
  [/: hizmet bedeli Rango ekibi tarafından ([\d.,]+) ₺ olarak güncellendi \(fiyat aralığı ([\d.,]+) – ([\d.,]+) ₺\)\./, (_, fee, min, max) => `: the service fee was updated to ${amount(fee)} by the Rango team (price range ${range(min, max)}).`],
  [/^(.+), ([\d.]+ [\d:]+) randevusunun hizmet bedeli Rango ekibi tarafından ([\d.,]+) ₺ olarak güncellendi\. Komisyon yeni tutar üzerinden hesaplandı\.$/, (_, service, when, fee) => `${service}, ${when}: the Rango team updated the service fee of this booking to ${amount(fee)}. The commission was recalculated on the new amount.`],
  [/ randevunuz iptal edildi\. Bu işletme platformdaki örnek kayıtlardan biridir ve randevu kabul etmemektedir\./, ': your booking was cancelled. This is a sample business on the platform and does not take bookings.'],
  [/ randevu talebiniz başlangıç saatine kadar onaylanmadığı için iptal edildi\./, ': your booking request was cancelled because it was not approved before the start time.'],
  [/ randevunuz Rango tarafından iptal edildi\./, ': your booking was cancelled by Rango.'],
  [/^(.+) randevunuzu onaylayamadı\./, '$1: the business could not accept your booking.'],
  [/^(.+) randevunuz iptal edildi\.$/, 'Your booking at $1 was cancelled.'],
  [/ - yeni tarih: /, ' - new date: '],
  [/\. Randevunuz işletme onayından sonra kesinleşir\./, '. Your booking is final once the business approves it.'],
  [/\. Aynı gün randevuları işletme onayından sonra kesinleşir\./, '. Same-day bookings are final once the business approves them.'],
  [/ ?Kapora iadeniz işleme alındı\./, ' Your deposit refund is being processed.'],
  [/ Not: /, ' Note: '],
];

export function notificationTitle(title: string): string {
  if (locale() !== 'en') return title;
  return TITLES[title] ?? title;
}

export function notificationBody(body: string): string {
  if (locale() !== 'en' || !body) return body;
  return BODY_RULES.reduce((text, [re, to]) => (typeof to === 'string' ? text.replace(re, to) : text.replace(re, to)), body).trim();
}
