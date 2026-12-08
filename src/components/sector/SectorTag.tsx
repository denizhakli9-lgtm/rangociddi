import type { ReactNode } from 'react';
import { Dumbbell, GraduationCap, HeartPulse, PawPrint, Sparkles, type LucideIcon } from 'lucide-react';
import type { SectorId } from '@/lib/sectors';

const ICONS: Record<SectorId, LucideIcon> = {
  guzellik: Sparkles,
  saglik: HeartPulse,
  spor: Dumbbell,
  egitim: GraduationCap,
  evcil: PawPrint,
};

/** The sector's pictogram, in the colour of the text around it. */
export function SectorIcon({ sector, className = 'h-5 w-5' }: { sector: SectorId; className?: string }) {
  const Icon = ICONS[sector];
  return <Icon aria-hidden="true" strokeWidth={1.75} className={className} />;
}

/** The small coloured dot that stands for a sector next to its name. */
export function SectorDot({ sector, className = 'h-2 w-2' }: { sector: SectorId; className?: string }) {
  return <span aria-hidden="true" data-sector={sector} className={`inline-block shrink-0 rounded-full bg-sector ${className}`} />;
}

/** A label with the sector's dot: the category chip on a photograph or in a list row. */
export function SectorTag({ sector, children, className = '' }: { sector: SectorId; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-white ${className}`}>
      <SectorDot sector={sector} />
      {children}
    </span>
  );
}
