import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Star } from 'lucide-react';
import { initials } from '@/lib/format';
import { safeImageUrl } from '@/lib/safeUrl';
import { tx } from '@/i18n/locale';

export function Logo({ size = 'md', withMark = true }: { size?: 'sm' | 'md' | 'lg'; withMark?: boolean }) {
  const text = { sm: 'text-[22px]', md: 'text-2xl', lg: 'text-5xl' }[size];
  const mark = { sm: 'h-7 w-7', md: 'h-8 w-8', lg: 'h-14 w-14' }[size];
  return (
    <span className="inline-flex items-center gap-2.5">
      {withMark && <BrandMark className={mark} />}
      <WordMark className={text} />
    </span>
  );
}

/**
 * The "R" monogram: the same mark as the app icon and the favicon. The brand-* class names carry
 * no style of their own: the new look recolours the mark through them (src/index.css).
 */
export function BrandMark({ className = 'h-8 w-8' }: { className?: string; iconClassName?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect className="brand-mark-bg" width="64" height="64" rx="15" fill="#0a0a0a" />
      <rect className="brand-mark-frame" x="4.5" y="4.5" width="55" height="55" rx="11" fill="none" stroke="#D4AF37" strokeOpacity="0.35" strokeWidth="1.5" />
      <path className="brand-mark-r" d="M22 47V17h11.5a8.5 8.5 0 0 1 0 17H22m11 0l10 13" fill="none" stroke="#D4AF37" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function WordMark({ className = '' }: { className?: string }) {
  return (
    <span className={`brand-word whitespace-nowrap font-display font-semibold leading-none tracking-[-0.01em] text-white ${className}`}>
      Rango<span className="brand-word-dot text-gold-500">.</span>
    </span>
  );
}

export function RangoSignature({ className = '' }: { className?: string }) {
  return (
    <p className={`text-xs text-mist-3 ${className}`}>
      Rango · Türkiye
    </p>
  );
}

export function Stars({ value, size = 'h-3.5 w-3.5', onChange }: { value: number; size?: string; onChange?: (v: number) => void }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => {
        const filled = i <= Math.round(value);
        const icon = <Star className={`${size} ${filled ? 'fill-gold-500 text-gold-500' : 'text-mist-3'}`} />;
        return onChange ? (
          <button key={i} type="button" onClick={() => onChange(i)} className="p-1 transition hover:scale-110" aria-label={tx(`${i} yıldız`, i === 1 ? '1 star' : `${i} stars`)}>
            {icon}
          </button>
        ) : (
          <span key={i}>{icon}</span>
        );
      })}
    </span>
  );
}

export function Avatar({ name, src, size = 'h-10 w-10 text-sm' }: { name: string; src?: string | null; size?: string }) {
  // Avatar URLs are user-writable; only trusted storage/seed hosts are rendered, anything else falls back to initials.
  const safe = safeImageUrl(src);
  if (safe) return <img src={safe} alt={name} loading="lazy" decoding="async" className={`${size} shrink-0 rounded-full object-cover`} />;
  return (
    <span className={`${size} flex shrink-0 items-center justify-center rounded-full border border-line bg-coal-2 font-semibold text-white`}>
      {initials(name) || 'R'}
    </span>
  );
}

/** Room kept between the selected segment and the row's edge, so it never sits under an edge fade. */
const SEGMENT_EDGE = 40;

function countBadge(count: number, selected: boolean) {
  return <span className={`rounded px-1.5 text-[11px] tabular-nums ${selected ? 'bg-primary-fg/15' : 'bg-coal-3'}`}>{count}</span>;
}

/**
 * compact: for rows with many tabs. Below sm the padding is tighter and the counts are only read out
 * (sr-only, still part of each button's name, never display:none).
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  compact = false,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number }[];
  compact?: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  // Set while the user swipes the row, so a late size change (counts loading) does not pull it back.
  const browsing = useRef(false);
  const shownValue = useRef<T | null>(null);

  // Scrolls the row itself (never the page) so the selected segment is fully visible.
  const reveal = useCallback((smooth: boolean) => {
    const el = row.current;
    const btn = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!el || !btn || el.scrollWidth <= el.clientWidth) return;
    const r = el.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    const shift = b.left < r.left + SEGMENT_EDGE ? b.left - r.left - SEGMENT_EDGE : b.right > r.right - SEGMENT_EDGE ? b.right - r.right + SEGMENT_EDGE : 0;
    if (Math.abs(shift) > 1) el.scrollTo({ left: el.scrollLeft + shift, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Instant on the first render, smooth when the selection changes.
  useLayoutEffect(() => {
    browsing.current = false;
    reveal(shownValue.current !== null && shownValue.current !== value);
    shownValue.current = value;
  }, [value, reveal]);

  const keys = options.map((o) => o.value).join('|');
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const edges = () => {
      const max = el.scrollWidth - el.clientWidth;
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft < max - 1;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    const resized = () => {
      if (!browsing.current) reveal(false);
      edges();
    };
    const touched = () => {
      browsing.current = true;
    };
    edges();
    el.addEventListener('scroll', edges, { passive: true });
    el.addEventListener('pointerdown', touched, { passive: true });
    el.addEventListener('wheel', touched, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resized);
    if (ro) [el, ...Array.from(el.children)].forEach((c) => ro.observe(c));
    return () => {
      el.removeEventListener('scroll', edges);
      el.removeEventListener('pointerdown', touched);
      el.removeEventListener('wheel', touched);
      ro?.disconnect();
    };
  }, [keys, reveal]);

  return (
    <div className="relative overflow-hidden rounded-xl border border-line bg-coal-2">
      <div ref={row} className="no-scrollbar flex gap-1 overflow-x-auto p-1">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={value === o.value}
            // The ::before covers the row's 4px padding above and below, so the 36px segment is a 44px tall target;
            // it stays inside the row's padding box, so the scrolling row does not clip it.
            className={`relative flex shrink-0 items-center gap-1.5 rounded-lg py-2 text-[13px] font-medium transition-colors before:absolute before:inset-x-0 before:-inset-y-1 ${compact ? 'px-2.5 sm:px-3.5' : 'px-3.5'} ${value === o.value ? 'bg-primary text-primary-fg' : 'text-mist hover:text-white'}`}
          >
            {o.label}
            {o.count !== undefined &&
              (compact ? (
                // sr-only goes on a wrapper, not on the badge, so the badge keeps its padding on sm+; flex keeps the badge a block box.
                <span className="flex max-sm:sr-only">{countBadge(o.count, value === o.value)}</span>
              ) : (
                countBadge(o.count, value === o.value)
              ))}
          </button>
        ))}
      </div>
      {/* Hidden scrollbar: a fade on the edge that has more segments shows the row continues. */}
      <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-coal-2 transition-opacity ${more.left ? 'opacity-100' : 'opacity-0'}`} />
      <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-coal-2 transition-opacity ${more.right ? 'opacity-100' : 'opacity-0'}`} />
    </div>
  );
}

export function SectionTitle({ title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <h2 className="text-lg font-semibold tracking-tight text-white">{title}</h2>
      {action}
    </div>
  );
}

export function StatCard({ label, value, sub, icon }: { label: string; value: string; sub?: string; icon: ReactNode }) {
  return (
    <div className="card min-w-0 p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[13px] font-medium text-mist-2">{label}</p>
        <span className="shrink-0 text-mist-3 [&>svg]:h-[18px] [&>svg]:w-[18px]">{icon}</span>
      </div>
      <FitLine className="mt-3 text-[28px] font-semibold leading-none tracking-tight text-white tabular-nums">{value}</FitLine>
      {sub && <p className="mt-2 text-xs text-mist-2">{sub}</p>}
    </div>
  );
}

/**
 * One line of text that shrinks to the width it is given (never grows), e.g. '₺1.864.207,50' in a
 * half-width card. It measures the rendered text, so it also holds under the browser's or Android's
 * text zoom, and scales with a transform instead of setting a font size the text zoom would enlarge again.
 */
function FitLine({ children, className = '' }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLSpanElement>(null);

  const fit = useCallback(() => {
    const outer = box.current;
    const inner = text.current;
    if (!outer || !inner) return;
    const need = parseFloat(getComputedStyle(inner).width); // fractional layout width: the transform is not counted
    const room = outer.clientWidth;
    const scale = need > room && room > 0 ? room / need : 1;
    inner.style.transform = scale < 1 ? `scale(${scale})` : '';
    // A transform keeps the layout height: give back the height the smaller text no longer needs.
    inner.style.marginBottom = scale < 1 ? `${-(1 - scale) * inner.offsetHeight}px` : '';
  }, []);

  // A new value is fitted before it is painted.
  useLayoutEffect(fit, [children, fit]);

  // Card width (rotation, layout) and text width (web font loaded, text zoom) can change later.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    // Refit on the next frame: changing sizes inside the observer callback would trip its loop guard.
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    if (box.current) ro.observe(box.current);
    if (text.current) ro.observe(text.current);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [fit]);

  return (
    <div ref={box} className={`flex overflow-x-clip ${className}`}>
      <span ref={text} className="shrink-0 origin-top-left whitespace-nowrap">
        {children}
      </span>
    </div>
  );
}
