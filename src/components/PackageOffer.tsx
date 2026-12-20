import { BadgePercent, X } from 'lucide-react';
import type { PackageOffer } from '@/lib/cart';
import { formatDuration, formatTRY } from '@/lib/format';
import { foldSearch } from '@/lib/serviceCategories';
import { Button } from '@/components/ui/Button';
import { tx } from '@/i18n/locale';

interface Props {
  offer: PackageOffer;
  /** Swaps the cart to offer.nextIds. */
  onAccept: () => void;
  /** Hides this package's offer for the rest of the visit. */
  onDismiss: () => void;
  /** Inside a bottom bar: without the "includes" line. */
  compact?: boolean;
  className?: string;
}

/** "Saç Kesimi ve Sakal Kesimi" / "A, B and C". */
function listJoin(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${tx('ve', 'and')} ${names[names.length - 1]}`;
}

/** The package's name in quotes, followed by "paketi" / "package" unless the name already says so. */
function packageLabel(name: string): string {
  return tx(foldSearch(name).includes('paket') ? `“${name}”` : `“${name}” paketi`, /package/i.test(name) ? `“${name}”` : `“${name}” package`);
}

/**
 * Suggests a cheaper package for the services in the cart (src/lib/cart.ts packageOffer), or offers
 * to take out a service the package in the cart already includes. Only numbers the customer can check:
 * the campaign prices of the cart and the package's own price and duration.
 */
export function PackageOfferBanner({ offer, onAccept, onDismiss, compact, className = '' }: Props) {
  const { pkg, items, removes, inCart, after, save, durationBefore, durationAfter } = offer;
  const removed = listJoin(removes.map((s) => s.name));
  const title = inCart
    ? foldSearch(pkg.name).includes('paket')
      ? tx(`${removed} zaten “${pkg.name}” içinde.`, `${removed} ${removes.length > 1 ? 'are' : 'is'} already included in “${pkg.name}”.`)
      : tx(`${removed} zaten “${pkg.name}” paketine dahil.`, `${removed} ${removes.length > 1 ? 'are' : 'is'} already included in “${pkg.name}”.`)
    : tx(`${packageLabel(pkg.name)} ${formatTRY(after)} — ${formatTRY(save)} daha uygun`, `${packageLabel(pkg.name)} ${formatTRY(after)} — save ${formatTRY(save)}`);
  const names = listJoin(items.map((s) => s.name));
  const showDuration = !inCart && durationAfter !== durationBefore;

  return (
    <div data-package-offer role="status" className={`flex items-start gap-2.5 rounded-xl border border-success-500/30 bg-success-500/10 ${compact ? 'px-3 py-2.5' : 'px-3.5 py-3'} ${className}`}>
      <BadgePercent className="mt-0.5 h-4 w-4 shrink-0 text-success-300" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className={`font-medium leading-snug text-white ${compact ? 'text-[13px]' : 'text-sm'}`}>{title}</p>
        {!compact && !inCart && <p className="mt-1 text-xs leading-relaxed text-mist">{tx(`${names} hizmetlerini tek pakette içerir.`, `Includes ${names} in one package.`)}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button size="sm" onClick={onAccept}>{inCart ? tx('Sepetten çıkar', 'Remove from cart') : tx('Paketle değiştir', 'Switch to package')}</Button>
          {showDuration && (
            <span className="text-xs text-mist-2">
              {tx(`Süre: ${formatDuration(durationAfter)} (şu an ${formatDuration(durationBefore)})`, `Duration: ${formatDuration(durationAfter)} (now ${formatDuration(durationBefore)})`)}
            </span>
          )}
        </div>
      </div>
      {/* 32px to look at; the ::before makes it a 44px touch target. */}
      <button type="button" onClick={onDismiss} aria-label={tx('Öneriyi kapat', 'Dismiss suggestion')} className="relative -mr-1.5 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-mist-2 transition-colors before:absolute before:-inset-1.5 hover:bg-white/5 hover:text-white">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
