import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Sector } from '@/lib/sectors';
import { tx } from '@/i18n/locale';
import { SectorIcon } from './SectorTag';

/**
 * A sector on its own tinted card: photograph, name in the sector's colour and example services.
 * Without `image` the card shows the sector's pictogram; without `to` (a sector that is not open
 * yet) it is not a link and says "Yakında".
 */
export function SectorCard({ sector, image, to }: { sector: Sector; image?: string | null; to?: string }) {
  const href = sector.status === 'open' ? to : undefined;
  const open = !!href;
  const body = (
    <>
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-sector/10">
        {image ? (
          <img src={image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-sector">
            <SectorIcon sector={sector.id} className="h-10 w-10" />
          </span>
        )}
        {!open && (
          <span className="absolute left-2.5 top-2.5 rounded-full bg-ink px-2.5 py-1 text-[11px] font-semibold text-white">{tx('Yakında', 'Coming soon')}</span>
        )}
      </div>
      <div className="px-1.5 pb-1.5 pt-3.5">
        <h3 className="text-[17px] font-bold leading-snug tracking-tight text-sector">{tx(sector.name.tr, sector.name.en)}</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-sector-sub">{tx(sector.examples.tr, sector.examples.en)}</p>
        {open && (
          <span className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-white">
            {tx('Keşfet', 'Explore')}
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </span>
        )}
      </div>
    </>
  );
  const className = 'group block rounded-2xl bg-sector-tint p-2.5';
  return href ? (
    <Link to={href} data-sector={sector.id} className={className}>
      {body}
    </Link>
  ) : (
    <div data-sector={sector.id} className={className}>
      {body}
    </div>
  );
}
