import { useState } from 'react';
import { Check } from 'lucide-react';
import { CategoryIcon } from '@/components/CategoryIcon';
import { SECTORS, categoriesOfSector, categorySector } from '@/lib/sectors';
import type { Category } from '@/lib/types';

/** Extra categories besides the primary one (the database allows up to 4, see businesses.extra_category_ids). */
export const MAX_EXTRA_CATEGORIES = 4;

interface Props {
  categories: Category[];
  /** The primary category: it is not offered again here. */
  primaryId: string;
  value: string[];
  onChange: (value: string[]) => void;
}

/**
 * The options of a category select under their sectors ("Güzellik ve Bakım", "Eğitim ve Dersler"),
 * so that a tutor finds the lessons and a salon its own trade without reading the whole list.
 */
export function CategoryOptions({ categories }: { categories: Category[] }) {
  const groups = SECTORS.map((sector) => ({ sector, items: categoriesOfSector(categories, sector.id) })).filter((g) => g.items.length > 0);
  const options = (items: Category[]) =>
    items.map((c) => (
      <option key={c.id} value={c.id}>
        {c.name}
      </option>
    ));
  if (groups.length < 2) return <>{options(categories)}</>;
  return (
    <>
      {groups.map(({ sector, items }) => (
        <optgroup key={sector.id} label={sector.name.tr}>
          {options(items)}
        </optgroup>
      ))}
    </>
  );
}

/**
 * "Diğer hizmet kategorileri": a beauty centre that also does nails and laser epilation is then
 * listed on those category pages too. Chips in the owner's order of choice. The categories of the
 * primary category's sector are offered first; those of the other sectors on request.
 */
export function ExtraCategoriesField({ categories, primaryId, value, onChange }: Props) {
  const selected = value.filter((id) => id !== primaryId);
  const full = selected.length >= MAX_EXTRA_CATEGORIES;
  const primary = categories.find((c) => c.id === primaryId);
  const ownSector = categorySector(primary);
  const others = categories.filter((c) => c.id !== primaryId);
  const own = primary ? categoriesOfSector(others, ownSector) : others;
  const rest = others.filter((c) => !own.includes(c));
  // Categories of another sector stay in sight once one of them is chosen.
  const [showAll, setShowAll] = useState(false);
  const options = showAll || rest.some((c) => selected.includes(c.id)) ? [...own, ...rest] : own;
  const hidden = options.length < others.length;
  const toggle = (id: string) => {
    if (selected.includes(id)) onChange(selected.filter((x) => x !== id));
    else if (!full) onChange([...selected, id]);
  };

  return (
    <fieldset className="space-y-1.5">
      <legend className="block text-[13px] font-medium text-mist">
        Diğer hizmet kategorileri <span className="font-normal text-mist-2">(isteğe bağlı, en fazla {MAX_EXTRA_CATEGORIES})</span>
      </legend>
      <p className="text-xs text-mist-2">
        Ana kategorinizin dışında verdiğiniz hizmetleri seçin. İşletmeniz bu kategorilerin sayfalarında ve aramalarında da çıkar.
      </p>
      <div className="flex flex-wrap gap-2 pt-1">
        {options.map((c) => {
          const on = selected.includes(c.id);
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              disabled={!on && full}
              onClick={() => toggle(c.id)}
              className={`flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                on ? 'border-gold-500 bg-primary text-primary-fg' : 'border-line bg-coal text-white hover:border-white/40'
              }`}
            >
              {on ? <Check className="h-4 w-4" /> : <CategoryIcon name={c.icon} className="h-4 w-4 text-mist-2" />}
              {c.name}
            </button>
          );
        })}
      </div>
      {hidden && (
        <button type="button" onClick={() => setShowAll(true)} className="min-h-11 text-sm text-mist underline underline-offset-4 hover:text-white">
          Diğer sektörlerin kategorilerini göster
        </button>
      )}
      {full && <p className="text-xs text-mist-2">En fazla {MAX_EXTRA_CATEGORIES} ek kategori seçebilirsiniz. Değiştirmek için birini kaldırın.</p>}
    </fieldset>
  );
}
