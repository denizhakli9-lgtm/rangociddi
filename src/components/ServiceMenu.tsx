import { useMemo, useState, type ReactNode } from 'react';
import { Check, Clock, Plus, Search, Tag, X } from 'lucide-react';
import type { Business, Service, ServiceCategory, ServicePrice } from '@/lib/types';
import { depositFor, formatDuration, formatTRY } from '@/lib/format';
import { CART_MAX } from '@/lib/cart';
import { discountLabel } from '@/lib/pricing';
import { foldSearch, groupServices } from '@/lib/serviceCategories';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { EmptyState } from '@/components/ui/Feedback';
import { tx } from '@/i18n/locale';
import { isNative } from '@/lib/platform';

/** The search box appears with categories, or when a flat list is longer than this. */
const SEARCH_FROM = 8;

interface Props {
  services: Service[];
  categories: ServiceCategory[];
  /** Server prices after campaigns (fetchServicePrices); an empty map shows the normal prices. */
  prices: Map<string, ServicePrice>;
  business: Pick<Business, 'deposit_type' | 'deposit_value'>;
  /** Sample business: the buttons are disabled. */
  disabled?: boolean;
  disabledTitle?: string;
  /** Ids of the services the customer has put in the cart. */
  cart: string[];
  /** Adds the service to the cart, or takes it out again. */
  onToggle: (serviceId: string) => void;
  /** Why a service cannot join the current cart (cartBlock), or null when it can. */
  blocked?: (serviceId: string) => 'full' | 'staff' | null;
}

const headingId = (category: ServiceCategory | null) => `hizmetler-${category?.id ?? 'diger'}`;
const otherLabel = () => tx('Diğer hizmetler', 'Other services');

/**
 * The service list of a business profile. Without categories it is the flat list it always was;
 * with categories the services sit under their headings (uncategorised last under "Diğer hizmetler"),
 * with a chip row to jump to a heading and a search across all of them. Every row has an add button:
 * the services added make up the cart the page books in one appointment.
 */
export function ServiceMenu({ services, categories, prices, business, disabled, disabledTitle, cart, onToggle, blocked }: Props) {
  const [query, setQuery] = useState('');
  const groups = useMemo(() => groupServices(services, categories), [services, categories]);
  // Only real headings count: a business whose categories are all empty still gets the flat list.
  const grouped = groups.some((g) => g.category);
  const showSearch = grouped || services.length > SEARCH_FROM;

  const index = useMemo(
    () =>
      groups.flatMap((g) =>
        g.services.map((s) => {
          const label = grouped ? (g.category?.name ?? otherLabel()) : null;
          return { service: s, label, key: foldSearch(`${s.name} ${label ?? ''}`) };
        }),
      ),
    [groups, grouped],
  );
  const q = foldSearch(query);
  const results = q ? index.filter((r) => r.key.includes(q)) : [];
  // What a package includes, by name (only services on this page). When one of them is switched off or
  // deleted the line is left out rather than shown incomplete (it would understate what the price buys).
  const names = useMemo(() => new Map(services.map((s) => [s.id, s.name])), [services]);
  const includes = (s: Service) => {
    const ids = s.package_items ?? [];
    const found = ids.flatMap((id) => names.get(id) ?? []);
    return found.length === ids.length ? found : [];
  };

  const jump = (id: string) => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  const row = (s: Service, label?: string | null) => (
    <ServiceRow key={s.id} service={s} price={prices.get(s.id)} label={label} includes={includes(s)} business={business} disabled={disabled} disabledTitle={disabledTitle} cart={cart} onToggle={onToggle} blocked={blocked} />
  );
  const list = (children: ReactNode) => <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-coal">{children}</div>;

  return (
    <div>
      {showSearch && (
        <div className="mb-4">
          <Input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            aria-label={tx('Hizmet ara', 'Search services')}
            placeholder={tx('Hizmet ara (ör. saç, manikür)', 'Search services (e.g. hair, manicure)')}
            icon={<Search className="h-4 w-4" />}
            value={query}
            maxLength={80}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('');
              // App only. The list already filters while typing, so the keyboard's search key ("Ara") only has
              // to put the keyboard away: on iPhone there is no other key for it, and the tab and booking bars
              // stay hidden while it is up (kb-open). On the website Enter keeps doing nothing, so focus stays.
              else if (isNative && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            trailing={
              query ? (
                <button type="button" onClick={() => setQuery('')} className="flex h-9 w-9 items-center justify-center rounded-lg text-mist-2 transition-colors hover:bg-white/5 hover:text-white" aria-label={tx('Aramayı temizle', 'Clear search')}>
                  <X className="h-4 w-4" />
                </button>
              ) : undefined
            }
          />
        </div>
      )}

      {q ? (
        <div>
          <p className="mb-3 text-xs text-mist-2" aria-live="polite">
            {results.length ? tx(`${results.length} hizmet bulundu`, results.length === 1 ? '1 service found' : `${results.length} services found`) : ''}
          </p>
          {results.length ? (
            list(results.map((r) => row(r.service, r.label)))
          ) : (
            <EmptyState
              icon={<Search className="h-6 w-6" />}
              title={tx('Hizmet bulunamadı', 'No services found')}
              text={tx(`“${query.trim()}” ile eşleşen bir hizmet yok. Farklı bir kelime deneyin.`, `No service matches “${query.trim()}”. Try another word.`)}
              action={<Button variant="outline" size="sm" onClick={() => setQuery('')}>{tx('Tüm hizmetleri göster', 'Show all services')}</Button>}
            />
          )}
        </div>
      ) : grouped ? (
        <>
          <nav
            aria-label={tx('Hizmet kategorileri', 'Service categories')}
            className="no-scrollbar sticky top-[calc(4rem+env(safe-area-inset-top))] z-20 -mx-4 mb-4 flex gap-2 overflow-x-auto bg-ink/95 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6"
          >
            {groups.map((g) => (
              <button
                key={headingId(g.category)}
                type="button"
                onClick={() => jump(headingId(g.category))}
                // 38px to look at; the ::before reaches into the row's 8px padding above and below for a 44px tall
                // target, and stays inside the scrolling row's padding box, so it is not clipped.
                className="relative flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-coal px-3.5 py-2 text-[13px] font-medium text-mist transition-colors before:absolute before:inset-x-0 before:-inset-y-1 hover:border-white/40 hover:text-white"
              >
                {g.category?.name ?? otherLabel()}
                <span className="rounded bg-coal-3 px-1.5 text-[11px] tabular-nums">{g.services.length}</span>
              </button>
            ))}
          </nav>
          <div className="space-y-8">
            {groups.map((g) => (
              <div key={headingId(g.category)}>
                <h3 id={headingId(g.category)} className="mb-3 scroll-mt-[calc(8rem+env(safe-area-inset-top))] text-lg font-semibold tracking-tight text-white">
                  {g.category?.name ?? otherLabel()}
                </h3>
                {list(g.services.map((s) => row(s)))}
              </div>
            ))}
          </div>
        </>
      ) : (
        list(services.map((s) => row(s)))
      )}
    </div>
  );
}

function ServiceRow({ service: s, price, label, includes, business, disabled, disabledTitle, cart, onToggle, blocked }: { service: Service; price?: ServicePrice; label?: string | null; includes: string[] } & Pick<Props, 'business' | 'disabled' | 'disabledTitle' | 'cart' | 'onToggle' | 'blocked'>) {
  const added = cart.includes(s.id);
  const block = added ? null : blocked?.(s.id) ?? null;
  const blockText = block === 'full'
    ? tx(`Bir randevuda en fazla ${CART_MAX} hizmet seçebilirsiniz.`, `One booking can hold up to ${CART_MAX} services.`)
    : block === 'staff'
      ? tx('Seçtiğiniz hizmetlerle aynı uzmanda yapılamıyor; ayrı randevu alabilirsiniz.', 'No specialist offers this together with your selection; you can book it separately.')
      : '';
  const discounted = !!price && price.discount_amount > 0 && price.final_price < price.list_price;
  const listPrice = discounted ? price.list_price : Number(s.price);
  const finalPrice = discounted ? price.final_price : Number(s.price);
  const offer = discounted ? discountLabel(price.discount_type, price.discount_value) : '';
  const badge = discounted ? [price.campaign_name, offer && tx(`${offer} indirim`, `${offer} off`)].filter(Boolean).join(' · ') || tx('Kampanya', 'Offer') : '';
  // Phones: the name, description and badge get the full width, with the price and "Ekle" on a line below
  // (side by side, the price column and the button squeezed the name into one-word lines). From sm: one row.
  return (
    <div className={`flex flex-wrap items-center gap-4 px-5 py-4 transition max-sm:gap-y-3 sm:flex-nowrap ${added ? 'bg-gold-500/[0.06]' : 'hover:bg-white/[0.02]'}`}>
      <div className="min-w-0 flex-1 basis-full sm:basis-0">
        {label && <p className="mb-0.5 text-[11px] font-medium text-mist-2">{label}</p>}
        <p className="text-[15px] font-medium text-white">{s.name}</p>
        {s.description && <p className="mt-0.5 line-clamp-2 text-xs text-mist-2">{s.description}</p>}
        {includes.length > 0 && <p data-package-items className="mt-0.5 text-xs text-mist-2">{tx('Pakete dahil: ', 'Includes: ')}{includes.join(', ')}</p>}
        <p className="mt-1.5 flex items-center gap-1 text-xs text-mist"><Clock className="h-3 w-3" />{formatDuration(s.duration_minutes)}</p>
        {badge && (
          // Wraps rather than cutting the campaign name off.
          <span className="mt-1.5 inline-flex max-w-full items-start gap-1 rounded-md border border-gold-500/40 bg-gold-500/10 px-2 py-0.5 text-[11px] font-medium text-gold-300">
            {/* One line box high, so the icon stays centred on the first line when the name wraps. 1.5em is the
                inherited line height, for engines without the lh unit (Safari before 16.4). */}
            <span className="flex h-[1.5em] shrink-0 items-center supports-[height:1lh]:h-[1lh]"><Tag className="h-3 w-3" /></span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{badge}</span>
          </span>
        )}
        {blockText && <p className="mt-1.5 text-[11px] leading-snug text-mist-2">{blockText}</p>}
      </div>
      <div className="min-w-0 flex-1 sm:flex-none sm:text-right">
        <div className="flex flex-wrap items-baseline gap-x-2 sm:block">
          {discounted && (
            <p className="text-xs text-mist-2 line-through">
              <span className="sr-only">{tx('Liste fiyatı', 'List price')} </span>
              {formatTRY(listPrice)}
            </p>
          )}
          <p className={`font-semibold ${discounted ? 'text-gold-300' : 'text-white'}`}>
            {discounted && <span className="sr-only">{tx('İndirimli fiyat', 'Discounted price')} </span>}
            {formatTRY(finalPrice)}
          </p>
        </div>
        <p className="text-[11px] text-mist-2">{tx('Kapora', 'Deposit')} {formatTRY(depositFor(finalPrice, business.deposit_type, Number(business.deposit_value)))}</p>
      </div>
      <Button
        size="sm"
        variant={added ? 'gold' : 'outline'}
        className="shrink-0 whitespace-nowrap"
        aria-pressed={added}
        aria-label={added ? tx(`${s.name}: eklendi, çıkarmak için dokunun`, `${s.name}: added, tap to remove`) : tx(`${s.name}: ekle`, `Add ${s.name}`)}
        disabled={disabled || !!block}
        title={disabled ? disabledTitle : blockText || undefined}
        icon={added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
        onClick={() => onToggle(s.id)}
      >
        {added ? tx('Eklendi', 'Added') : tx('Ekle', 'Add')}
      </Button>
    </div>
  );
}
