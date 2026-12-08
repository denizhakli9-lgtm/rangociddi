import { SECTORS, type SectorId } from '@/lib/sectors';
import { tx } from '@/i18n/locale';
import { SectorDot } from './SectorTag';

const BASE = 'inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold transition-colors';
const IDLE = 'border-line bg-coal text-white hover:border-line-strong';

/**
 * "Tümü" and one pill per sector, in a row that scrolls sideways on phones. `null` is "Tümü".
 * The chosen sector's pill takes that sector's tint.
 */
export function SectorFilter({ value, onChange, sectors = SECTORS, className = '' }: { value: SectorId | null; onChange: (value: SectorId | null) => void; sectors?: readonly { id: SectorId; short: { tr: string; en: string } }[]; className?: string }) {
  return (
    <div role="group" aria-label={tx('Sektör', 'Sector')} className={`no-scrollbar flex gap-2 overflow-x-auto ${className}`}>
      <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={`${BASE} ${value === null ? 'border-primary bg-primary text-primary-fg' : IDLE}`}>
        {tx('Tümü', 'All')}
      </button>
      {sectors.map((s) => (
        <button
          key={s.id}
          type="button"
          data-sector={s.id}
          aria-pressed={value === s.id}
          onClick={() => onChange(s.id)}
          className={`${BASE} ${value === s.id ? 'border-sector/30 bg-sector-tint text-sector' : IDLE}`}
        >
          <SectorDot sector={s.id} />
          {tx(s.short.tr, s.short.en)}
        </button>
      ))}
    </div>
  );
}
