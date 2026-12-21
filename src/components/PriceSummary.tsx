import { formatTRY } from '@/lib/format';
import { priceBreakdown } from '@/lib/pricing';
import type { Appointment } from '@/lib/types';
import { tx } from '@/i18n/locale';

type Snapshot = Pick<Appointment, 'total_price' | 'deposit_amount' | 'remaining_amount'> &
  Partial<Pick<Appointment, 'list_price' | 'discount_amount' | 'campaign_name' | 'service_fee'>>;

interface Props {
  appt: Snapshot;
  /** Test mode: no deposit is charged, the whole price is paid at the business. */
  testMode?: boolean;
  /** Show the deposit / at-business split (payment and confirmation pages). */
  showSplit?: boolean;
  depositLabel?: string;
  atBusinessLabel?: string;
  className?: string;
}

// Amounts stay on one line at the right: with large system text '(0,00 ₺)' must not leave '₺)' alone below.
const VALUE = 'whitespace-nowrap text-right';

/**
 * The price lines every customer screen shows for a booking, all from the server snapshot:
 * service price, campaign discount, Rango service fee (0 ₺ today) and the total, then the
 * deposit paid online and the rest paid at the business.
 */
export function PriceSummary({ appt, testMode = false, showSplit = true, depositLabel, atBusinessLabel, className = '' }: Props) {
  const p = priceBreakdown(appt);
  const atBusiness = testMode ? p.total : p.remaining;
  return (
    <div className={`space-y-1.5 text-sm ${className}`}>
      <div className="flex justify-between gap-4 text-mist">
        <span>{tx('Hizmet bedeli', 'Service price')}</span>
        <span className={`${VALUE} ${p.discount > 0 ? 'text-mist-2 line-through' : 'text-white'}`}>{formatTRY(p.listPrice)}</span>
      </div>
      {p.discount > 0 && (
        <div className="flex justify-between gap-4 text-success-300">
          <span>{tx('İndirim', 'Discount')}{p.campaignName ? ` (${p.campaignName})` : ''}</span>
          <span className={VALUE}>−{formatTRY(p.discount)}</span>
        </div>
      )}
      <div className="flex justify-between gap-4 text-mist">
        <span>{tx('Rango hizmet bedeli', 'Rango service fee')}</span>
        <span className={`${VALUE} text-white`}>{p.serviceFee > 0 ? formatTRY(p.serviceFee) : tx('Ücretsiz (0,00 ₺)', 'Free (₺0.00)')}</span>
      </div>
      <div className="flex justify-between gap-4 border-t border-line pt-2 font-semibold text-white">
        <span>{tx('Toplam', 'Total')}</span>
        <span className={VALUE}>{formatTRY(p.total)}</span>
      </div>
      {showSplit && (
        <>
          {p.deposit > 0 && (
            <div className="flex justify-between gap-4 text-mist">
              <span>{depositLabel ?? (testMode ? tx('Kapora (test, tahsil edilmez)', 'Deposit (test, not charged)') : tx('Şimdi ödenecek kapora', 'Deposit to pay now'))}</span>
              <span className={`${VALUE} text-gold-400`}>{formatTRY(p.deposit)}</span>
            </div>
          )}
          <div className="flex justify-between gap-4 text-mist">
            <span>{atBusinessLabel ?? tx('İşletmede ödenecek', 'To pay at the business')}</span>
            <span className={`${VALUE} text-white`}>{formatTRY(atBusiness)}</span>
          </div>
        </>
      )}
    </div>
  );
}
