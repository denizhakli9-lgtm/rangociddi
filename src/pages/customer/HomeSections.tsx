import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { BusinessCard } from '@/components/BusinessCard';
import { ErrorState } from '@/components/ui/Feedback';
import type { DiscoveryItem } from '@/lib/useDiscovery';
import { BLOCK_STYLES as S } from '@/lib/seo/blockStyles';
import { tx } from '@/i18n/locale';

interface Props {
  title: string;
  description?: string;
  /** Where "see all" leads; left out when the section has no fuller list. */
  href?: string;
  items: DiscoveryItem[];
  loading: boolean;
  error: unknown;
  reload: () => void;
  favorites: Set<string>;
  toggle: (id: string) => void;
  showDistance: boolean;
  /** A secondary section: it shows nothing while loading or on error, so it never draws attention to itself. */
  quiet?: boolean;
  /** Drawn on the calm, page-wide band (the main list of the home page). */
  soft?: boolean;
  /** Shown between the heading and the list, e.g. the sector pills. */
  filter?: ReactNode;
}

/**
 * On phones the cards scroll sideways; from tablets up they form a grid. `relative` makes the row
 * the containing block of the cards' absolutely placed parts (the sr-only "Bugün" label, badges):
 * without it they escape the row's scrolling, the page itself becomes three screens wide and
 * phones lay out the fixed tab bar off the bottom of the screen.
 */
const LIST = 'no-scrollbar relative -mx-4 mt-6 flex snap-x snap-mandatory scroll-pl-4 gap-3 overflow-x-auto px-4 pb-1 pt-px sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:p-0 lg:grid-cols-3';

/**
 * A titled list of businesses on the home page, each with its first free time (today's free times
 * on the card when there are some). A section without businesses is not shown at all.
 */
export function HomeBusinessSection({ title, description, href, items, loading, error, reload, favorites, toggle, showDistance, quiet, soft, filter }: Props) {
  if (quiet && (loading || error)) return null;
  if (!loading && !error && !items.length && !filter) return null;
  return (
    <section aria-label={title} className={soft ? S.softBand : undefined}>
      <div className={S.sectionHead}>
        <h2 className={S.sectionTitle}>{title}</h2>
        {href && <Link to={href} className={S.sectionAction}>{tx('Tümünü gör', 'See all')}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}
      </div>
      {description && <p className={S.sectionText}>{description}</p>}
      {filter}
      {error ? <div className="mt-6"><ErrorState onRetry={reload} /></div> : loading ? (
        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-label={tx('İşletmeler yükleniyor', 'Loading businesses')} aria-busy="true">
          {[0, 1, 2].map((i) => <div key={i} className={`skeleton h-[330px] !rounded-2xl ${i === 1 ? 'hidden sm:block' : i === 2 ? 'hidden lg:block' : ''}`} />)}
        </div>
      ) : (
        <div className={LIST}>
          {items.map((item) => (
            <div key={item.business.id} className="w-[76%] min-w-[236px] max-w-[280px] shrink-0 snap-start sm:w-auto sm:min-w-0 sm:max-w-none">
              <BusinessCard
                business={item.business}
                distance={showDistance ? item.distance : null}
                openNow={item.openNow}
                worksToday={item.worksToday}
                firstSlot={item.firstSlot}
                match={item.match}
                favorite={favorites.has(item.business.id)}
                onToggleFavorite={toggle}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
