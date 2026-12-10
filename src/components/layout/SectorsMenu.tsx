import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { useCategories, useCityListing } from '@/lib/landingApi';
import { DEFAULT_CITY } from '@/lib/seo/places';
import { sectorItems } from '@/lib/seo/pages/sectorBlocks';
import { categoryName } from '@/i18n/categories';
import { locale, tx } from '@/i18n/locale';

/**
 * "Sektörler" in the header: a button that opens the list of sectors. A sector with businesses
 * that can be booked links to its page; the others say "Yakında" (the same rule as the cards on
 * the home page, `sectorItems`).
 */
export function SectorsMenu({ className }: { className: (active: boolean) => string }) {
  const [open, setOpen] = useState(false);
  const { pathname, key } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const active = pathname === '/kategoriler' || pathname === `/${DEFAULT_CITY.slug}` || pathname.startsWith(`/${DEFAULT_CITY.slug}/`);

  // Any navigation closes the menu, also one to the page that is already open ("Tüm kategoriler"
  // on the categories page), where the address stays the same.
  useEffect(() => setOpen(false), [key]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button ref={button} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className={className(active || open)}>
        {tx('Sektörler', 'Sectors')}
        <ChevronDown className={`h-[15px] w-[15px] transition-transform ${open ? 'rotate-180' : ''}`} strokeWidth={2} aria-hidden="true" />
      </button>
      {open && <SectorsPanel id={id} />}
    </div>
  );
}

const ROW = 'flex items-center gap-3 rounded-xl p-2 pr-3';

/** Mounted on first open, so the catalogue it needs is not requested by pages that never open the menu. */
function SectorsPanel({ id }: { id: string }) {
  const categoriesQ = useCategories();
  const listingQ = useCityListing(DEFAULT_CITY.name);
  const lang = locale();
  const categories = (categoriesQ.data ?? []).map((c) => ({ id: c.id, slug: c.slug, name: categoryName(c), sector: c.sector }));
  const items = sectorItems(lang, DEFAULT_CITY, listingQ.data, categories);
  return (
    <div id={id} className="absolute left-0 top-full z-50 mt-2 w-[344px] rounded-2xl bg-coal p-2 shadow-float ring-1 ring-line">
      <ul>
        {items.map((item) => {
          const inner = (
            <>
              <img src={item.image.src} alt="" width={640} height={427} loading="lazy" decoding="async" className="h-11 w-11 shrink-0 rounded-[10px] object-cover" />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-bold leading-5 text-sector">{item.name}</span>
                <span className="block truncate text-[13px] leading-[18px] text-mist">{item.text}</span>
              </span>
              {item.path ? (
                <ArrowRight className="h-4 w-4 shrink-0 text-mist-2" aria-hidden="true" />
              ) : (
                item.note && <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-soft px-2.5 text-xs font-semibold text-mist">{item.note}</span>
              )}
            </>
          );
          return (
            <li key={item.id} data-sector={item.id}>
              {item.path ? <Link to={item.path} className={`${ROW} transition-colors hover:bg-soft`}>{inner}</Link> : <div className={ROW}>{inner}</div>}
            </li>
          );
        })}
      </ul>
      <Link to="/kategoriler" className="mt-1 flex h-11 items-center justify-between rounded-xl border-t border-line px-3 text-sm font-semibold text-white transition-colors hover:bg-soft">
        {tx('Tüm kategoriler', 'All categories')}
        <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </Link>
    </div>
  );
}
