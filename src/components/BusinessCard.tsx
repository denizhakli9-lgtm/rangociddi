import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Heart, Star } from 'lucide-react';
import type { Business } from '@/lib/types';
import type { TodayAvailability } from '@/lib/homeData';
import { formatTRY, formatTime, fromPrice } from '@/lib/format';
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
  variant?: 'grid' | 'row';
  /** Today's next free times and the service they are for (home page). */
  today?: TodayAvailability;
}

/**
 * A business in a list. The grid card is the same tile the content pages draw
 * (`BLOCK_STYLES` in src/lib/seo/blockStyles.ts) with the live details added: favourite,
 * distance, whether it is open and, on the home page, today's free times.
 */
export function BusinessCard({ business: b, distance, favorite, onToggleFavorite, openNow, variant = 'grid', today }: Props) {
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

  // What a visitor wants to know next: is it open, and from how much.
  const status = demo ? (
    <span className="text-mist-2">{tx('Örnek profil · randevu alınamaz', 'Sample profile · not bookable')}</span>
  ) : openNow !== undefined ? (
    <span className={openNow ? 'font-medium text-success-300' : 'text-mist-2'}>{openNow ? tx('Şu an açık', 'Open now') : tx('Şu an kapalı', 'Closed now')}</span>
  ) : null;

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
            {demo && <span className="mt-1.5 inline-flex h-6 items-center rounded-full bg-coal-2 px-2.5 text-xs font-medium text-mist">{dict().demo.badge}</span>}
          </div>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{demo ? <span className="text-mist-2">{dict().demo.notBookable}</span> : status}</span>
            {!demo && price && <span className={S.businessFootValue}>{price}</span>}
          </div>
        </div>
        {heart}
      </Link>
    );
  }

  const foot = today ? (
    <>
      <span className={S.businessFootLabel}>{today.serviceName}</span>
      <span className={S.businessFootValue}>{formatTRY(today.price)}</span>
    </>
  ) : (
    <>
      <span className={S.businessFootLabel}>{status}</span>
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
        {where && <p className={S.businessPlace}>{where}</p>}
        {today && (
          <div className={S.businessSlots}>
            <span className={S.businessSlotsLabel}>{tx('Bugün', 'Today')}</span>
            {today.slots.map((slot) => <span key={slot} className={S.businessSlot}>{formatTime(slot)}</span>)}
          </div>
        )}
        <div className={S.businessFoot}>
          <div className={S.businessFootRow}>{foot}</div>
        </div>
      </div>
    </Link>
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
