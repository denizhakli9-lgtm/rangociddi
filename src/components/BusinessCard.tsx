import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Heart, Star } from 'lucide-react';
import type { Business } from '@/lib/types';
import type { FirstSlot, SearchMatch } from '@/lib/api';
import { formatTRY, formatTime, fromPrice } from '@/lib/format';
import { firstSlotStatus, isSlotToday, upcomingSlots } from '@/lib/firstSlot';
import { formatDistance } from '@/lib/geo';
import { isDemoBusiness } from '@/lib/demo';
import { businessCover } from '@/lib/placeholderImages';
import { categorySector } from '@/lib/sectors';
import { BLOCK_STYLES as S } from '@/lib/seo/blockStyles';
import { PlaceholderTag } from '@/components/ui/PlaceholderTag';
import { categoryName } from '@/i18n/categories';
import { dict, tx } from '@/i18n/locale';

interface Props {
  business: Business;
  distance?: number | null;
  favorite?: boolean;
  onToggleFavorite?: (id: string) => void;
  openNow?: boolean;
  /** From working hours: open now or later today, so a first free time on another day means "fully booked today". */
  worksToday?: boolean;
  /** The first free appointment time (useDiscovery): undefined = unknown, null = nothing bookable. */
  firstSlot?: FirstSlot | null;
  /** Search results only: the service the search text matched, shown with its exact price. */
  match?: SearchMatch | null;
  /** The search has a date/time window: "no free time" then speaks of that window. */
  inWindow?: boolean;
  variant?: 'grid' | 'row';
}

/** Colour of the availability line by what it says (src/lib/firstSlot.ts). */
const TONE = { free: 'font-medium text-success-300', later: 'text-mist', none: 'text-mist-2' } as const;

/** How many of today's free times a card shows. */
const SLOTS_SHOWN = 3;

/**
 * A business in a list. The grid card is the same tile the content pages draw
 * (`BLOCK_STYLES` in src/lib/seo/blockStyles.ts) with the live details added: favourite,
 * distance, the first free time (or whether it is open), today's free times and, in search
 * results, the price of the service that was searched for.
 */
export function BusinessCard({ business: b, distance, favorite, onToggleFavorite, openNow, worksToday, firstSlot, match, inWindow, variant = 'grid' }: Props) {
  const demo = isDemoBusiness(b);
  const verified = b.is_verified && !demo;
  const cover = businessCover(b);
  const price = Number(b.min_price) > 0 ? fromPrice(b.min_price) : null;
  const category = categoryName(b.categories);
  const sector = categorySector(b.categories);
  const where = [b.district, distance != null ? formatDistance(distance) : null].filter(Boolean).join(' · ');

  const heart = onToggleFavorite && (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        onToggleFavorite(b.id);
      }}
      aria-label={favorite ? tx('Favorilerden çıkar', 'Remove from favourites') : tx('Favorilere ekle', 'Add to favourites')}
      aria-pressed={!!favorite}
      className="absolute right-2.5 top-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#fff]/90 text-[#0a0a0a] shadow-sm backdrop-blur-sm transition-colors before:absolute before:-inset-1.5 hover:bg-[#fff]"
    >
      <Heart className={`h-4 w-4 ${favorite ? 'fill-[#e11d48] text-[#e11d48]' : ''}`} strokeWidth={1.9} />
    </button>
  );

  const rating = b.review_count > 0 && (
    <span className={S.businessRating}>
      <Star aria-hidden="true" className="h-[13px] w-[13px] shrink-0 fill-current" strokeWidth={0} />
      {Number(b.rating_avg).toFixed(1)}
      <span className={S.businessRatingCount}>({b.review_count})</span>
    </span>
  );

  const name = (
    <h3 className={`${S.businessName} flex items-center gap-1.5`}>
      <span className="truncate">{b.name}</span>
      {verified && <BadgeCheck className="h-4 w-4 shrink-0 text-mist" aria-label={dict().common.verified} />}
    </h3>
  );

  // What a visitor wants to know next: when there is a free time (else whether it is open), and
  // how much. Without a known first free time the card says what the working hours say.
  // A first free time for another service than the one searched for is not shown next to its price.
  const ownSlot = firstSlot && match && firstSlot.serviceId !== match.serviceId ? undefined : firstSlot;
  const slotStatus = demo ? null : firstSlotStatus(ownSlot, { worksToday, inWindow });
  const status = demo ? (
    <span className="text-mist-2">{tx('Örnek profil · randevu alınamaz', 'Sample profile · not bookable')}</span>
  ) : slotStatus ? (
    <span className={TONE[slotStatus.tone]}><StatusText text={slotStatus.text} strong={slotStatus.tone === 'later'} /></span>
  ) : openNow !== undefined ? (
    <span className={openNow ? 'font-medium text-success-300' : 'text-mist-2'}>{openNow ? tx('Şu an açık', 'Open now') : tx('Şu an kapalı', 'Closed now')}</span>
  ) : null;
  // Today's next free times, when the first free time is today and still ahead.
  const todaySlots = !demo && firstSlot && isSlotToday(firstSlot) ? upcomingSlots(firstSlot).slice(0, SLOTS_SHOWN) : [];
  // The service the card prices exactly: the one searched for, otherwise the one today's times are for.
  const service = demo ? null : match ? { name: match.name, price: match.price } : firstSlot && todaySlots.length ? { name: firstSlot.serviceName, price: firstSlot.price } : null;
  // The times are shown only next to the price of the service they are for.
  const showSlots = todaySlots.length > 0 && (!match || firstSlot?.serviceId === match.serviceId);
  // With a service in the footer, the availability moves up next to the place.
  const statusUp = !!service && !!status;

  if (variant === 'row') {
    return (
      <Link to={`/i/${b.slug}`} data-sector={sector} className="group relative flex gap-4 rounded-2xl bg-coal p-3 shadow-tile">
        <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-coal-2 sm:h-28 sm:w-36">
          <BusinessCover src={cover.src} name={b.name} />
          {cover.placeholder && <PlaceholderTag compact className="bottom-1 left-1" />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5 pr-10">
          <div>
            <div className={S.businessHead}>
              {name}
              {rating}
            </div>
            <p className={`${S.businessPlace} flex items-center gap-1.5`}>
              {category && <span className={S.businessTagDot} />}
              <span className="truncate">{[category, where].filter(Boolean).join(' · ')}</span>
            </p>
            {statusUp && <p className="mt-0.5 text-sm leading-5">{status}</p>}
            {demo && <span className="mt-1.5 inline-flex h-6 items-center rounded-full bg-coal-2 px-2.5 text-xs font-medium text-mist">{dict().demo.badge}</span>}
          </div>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            {service ? (
              <>
                <span className="min-w-0 truncate text-mist">{service.name}</span>
                <span className={S.businessFootValue}>{formatTRY(service.price)}</span>
              </>
            ) : (
              <>
                <span className={slotStatus ? 'min-w-0' : 'min-w-0 truncate'}>{demo ? <span className="text-mist-2">{dict().demo.notBookable}</span> : status}</span>
                {!demo && price && <span className={S.businessFootValue}>{price}</span>}
              </>
            )}
          </div>
        </div>
        {heart}
      </Link>
    );
  }

  const foot = service ? (
    <>
      <span className={S.businessFootLabel}>{service.name}</span>
      <span className={S.businessFootValue}>{formatTRY(service.price)}</span>
    </>
  ) : (
    <>
      {/* A first-free-time line may wrap rather than lose its day and time. */}
      <span className={slotStatus ? 'min-w-0 text-mist' : S.businessFootLabel}>{status}</span>
      {!demo && price && <span className={S.businessFootValue}>{price}</span>}
    </>
  );

  return (
    <Link to={`/i/${b.slug}`} className={S.businessCard} data-sector={sector}>
      <div className={S.businessMedia}>
        <BusinessCover src={cover.src} name={b.name} />
        <div className={S.businessTags}>
          {category && <span className={S.businessTag}><span className={S.businessTagDot} />{category}</span>}
          {demo && <span className={S.businessBadge}>{dict().demo.badge}</span>}
          {!demo && b.is_featured && <span className={S.businessBadge}>{dict().common.featured}</span>}
        </div>
        {cover.placeholder && <PlaceholderTag className="bottom-2.5 left-2.5" />}
        {heart}
      </div>
      <div className={S.businessBody}>
        <div className={S.businessHead}>
          {name}
          {rating}
        </div>
        {statusUp ? (
          <p className="mt-0.5 text-sm leading-5 text-mist">{where && `${where} · `}{status}</p>
        ) : (
          where && <p className={S.businessPlace}>{where}</p>
        )}
        {showSlots && (
          <div className={S.businessSlots}>
            {/* On phones the line above already says "Bugün", and three times fit on one line without it. */}
            <span className={`${S.businessSlotsLabel} max-sm:sr-only`}>{tx('Bugün', 'Today')}</span>
            {todaySlots.map((slot) => <span key={slot} className={S.businessSlot}>{formatTime(slot)}</span>)}
          </div>
        )}
        <div className={S.businessFoot}>
          <div className={S.businessFootRow}>{foot}</div>
        </div>
      </div>
    </Link>
  );
}

/**
 * Keeps the day and time of an availability line ("Pzt 14 Ara 09:00") together when the line wraps;
 * `strong` sets them in the main ink, for a line otherwise drawn in the secondary colour.
 */
function StatusText({ text, strong }: { text: string; strong?: boolean }) {
  const at = text.lastIndexOf(': ');
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at + 2)}
      <span className={strong ? 'whitespace-nowrap font-medium text-white' : 'whitespace-nowrap'}>{text.slice(at + 2)}</span>
    </>
  );
}

function BusinessCover({ src, name }: { src: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-coal-3" role="img" aria-label={tx(`${name} için görsel bulunmuyor`, `No image for ${name}`)}>
        <span className="font-display text-4xl text-mist-3">{name.trim().charAt(0).toLocaleUpperCase('tr-TR')}</span>
      </div>
    );
  }
  return <img src={src} alt={name} loading="lazy" decoding="async" onError={() => setFailed(true)} className={S.businessImage} />;
}
