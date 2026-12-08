import type { SectorId } from '@/lib/sectors';

/** The small coloured dot that stands for a sector next to its name. */
export function SectorDot({ sector, className = 'h-2 w-2' }: { sector: SectorId; className?: string }) {
  return <span aria-hidden="true" data-sector={sector} className={`inline-block shrink-0 rounded-full bg-sector ${className}`} />;
}
