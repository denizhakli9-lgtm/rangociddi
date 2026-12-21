import { useMemo, useState, type ReactNode } from 'react';
import { Check, Search } from 'lucide-react';
import { formatTRY } from '@/lib/format';
import { Input, Select } from '@/components/ui/Field';
import { Badge } from '@/components/ui/Badge';
import type { BusinessOption, CatalogService } from '@/lib/campaigns';
import type { ServiceCategory } from '@/lib/types';
import { foldSearch } from '@/lib/serviceCategories';

/** Turkish- and accent-insensitive ("ombre" finds "Ombré", "hair" finds "HAIR"). */
const norm = foldSearch;

function CheckRow({ on, onClick, title, sub, trailing, radio }: { on: boolean; onClick: () => void; title: string; sub?: string; trailing?: ReactNode; radio?: boolean }) {
  return (
    <button
      type="button"
      role={radio ? 'radio' : 'checkbox'}
      aria-checked={on}
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${on ? 'bg-gold-500/10' : 'hover:bg-white/5'}`}
    >
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center border ${radio ? 'rounded-full' : 'rounded-md'} ${on ? 'border-gold-500 bg-primary text-primary-fg' : 'border-line'}`}>
        {on && <Check className="h-3 w-3" strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-white">{title}</span>
        {sub && <span className="block truncate text-xs text-mist-2">{sub}</span>}
      </span>
      {trailing}
    </button>
  );
}

/** Searchable checkbox list over a business's services (works with hundreds of services). */
export function ServicePicker({
  services,
  categories,
  value,
  onChange,
  error,
}: {
  services: CatalogService[];
  categories: ServiceCategory[];
  value: string[];
  onChange: (ids: string[]) => void;
  error?: string;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const selected = useMemo(() => new Set(value), [value]);
  const catName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  const filtered = useMemo(() => {
    const q = norm(query.trim());
    return services.filter((s) => {
      if (category === '__none' ? s.category_id : category && s.category_id !== category) return false;
      return !q || norm(s.name).includes(q) || norm(catName.get(s.category_id ?? '') ?? '').includes(q);
    });
  }, [services, query, category, catName]);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };
  const selectShown = () => onChange([...new Set([...value, ...filtered.map((s) => s.id)])]);
  const clearShown = () => {
    const shown = new Set(filtered.map((s) => s.id));
    onChange(value.filter((id) => !shown.has(id)));
  };

  return (
    <div>
      <div className={`grid grid-cols-1 gap-2 ${categories.length ? 'sm:grid-cols-[minmax(0,1fr)_190px]' : ''}`}>
        <Input aria-label="Hizmet ara" placeholder="Hizmet ara" value={query} onChange={(e) => setQuery(e.target.value)} icon={<Search className="h-4 w-4" />} />
        {categories.length > 0 && (
          <Select aria-label="Kategoriye göre süz" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Tüm kategoriler</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="__none">Kategorisiz</option>
          </Select>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-mist-2">
        <span>
          <span className="font-medium text-white">{value.length}</span> hizmet seçili
          {filtered.length !== services.length && ` · ${filtered.length} gösteriliyor`}
        </span>
        <span className="flex gap-3">
          <button type="button" className="font-medium text-gold-300 hover:text-gold-200 disabled:opacity-50" onClick={selectShown} disabled={!filtered.length}>
            Görünenleri seç
          </button>
          <button type="button" className="font-medium text-mist hover:text-white disabled:opacity-50" onClick={clearShown} disabled={!filtered.length}>
            Temizle
          </button>
        </span>
      </div>
      <ul className={`mt-2 max-h-72 space-y-1 overflow-y-auto overscroll-contain rounded-2xl border p-2 ${error ? 'border-error-500/60' : 'border-line'}`}>
        {filtered.map((s) => (
          <li key={s.id}>
            <CheckRow
              on={selected.has(s.id)}
              onClick={() => toggle(s.id)}
              title={s.name}
              sub={catName.get(s.category_id ?? '') ?? undefined}
              trailing={
                <span className="flex shrink-0 items-center gap-2">
                  {!s.is_active && <Badge>Pasif</Badge>}
                  <span className="text-xs tabular-nums text-mist">{formatTRY(s.price)}</span>
                </span>
              }
            />
          </li>
        ))}
        {!filtered.length && <li className="px-3 py-4 text-center text-xs text-mist-2">{services.length ? 'Eşleşen hizmet yok.' : 'Bu işletmede henüz hizmet yok.'}</li>}
      </ul>
      {error && <p className="mt-2 text-xs text-error-300" role="alert">{error}</p>}
    </div>
  );
}

/** Searchable list of approved businesses; single (radio) or multiple (checkbox) selection. */
export function BusinessPicker({
  businesses,
  value,
  onChange,
  multiple,
  error,
  fallbackNames,
}: {
  businesses: BusinessOption[];
  value: string[];
  onChange: (ids: string[]) => void;
  multiple: boolean;
  error?: string;
  /** Names of already linked businesses that are not in the approved list (e.g. suspended since). */
  fallbackNames?: Map<string, string>;
}) {
  const [query, setQuery] = useState('');
  const selected = useMemo(() => new Set(value), [value]);
  const known = useMemo(() => new Set(businesses.map((b) => b.id)), [businesses]);
  const missing = value.filter((id) => !known.has(id));

  const filtered = useMemo(() => {
    const q = norm(query.trim());
    if (!q) return businesses;
    return businesses.filter((b) => norm(b.name).includes(q) || norm(b.district).includes(q) || norm(b.city).includes(q) || b.slug.includes(q));
  }, [businesses, query]);
  // A long list is only rendered when searched; the selected ones always stay visible on top.
  const LIMIT = 200;
  const shown = useMemo(() => {
    const top = filtered.filter((b) => selected.has(b.id));
    const rest = filtered.filter((b) => !selected.has(b.id));
    return [...top, ...rest].slice(0, Math.max(LIMIT, top.length));
  }, [filtered, selected]);

  const toggle = (id: string) => {
    if (!multiple) return onChange([id]);
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };

  return (
    <div>
      <Input aria-label="İşletme ara" placeholder="İşletme adı, il veya ilçe" value={query} onChange={(e) => setQuery(e.target.value)} icon={<Search className="h-4 w-4" />} />
      {multiple && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-mist-2">
          <span>
            <span className="font-medium text-white">{value.length}</span> işletme seçili
          </span>
          {value.length > 0 && (
            <button type="button" className="font-medium text-mist hover:text-white" onClick={() => onChange([])}>
              Seçimi temizle
            </button>
          )}
        </div>
      )}
      <ul role={multiple ? undefined : 'radiogroup'} aria-label="İşletmeler" className={`mt-2 max-h-72 space-y-1 overflow-y-auto overscroll-contain rounded-2xl border p-2 ${error ? 'border-error-500/60' : 'border-line'}`}>
        {missing.map((id) => (
          <li key={id}>
            <CheckRow radio={!multiple} on onClick={() => onChange(value.filter((x) => x !== id))} title={fallbackNames?.get(id) ?? 'Yayında olmayan işletme'} sub="Onaylı listede değil · kaldırmak için dokunun" />
          </li>
        ))}
        {shown.map((b) => (
          <li key={b.id}>
            <CheckRow radio={!multiple} on={selected.has(b.id)} onClick={() => toggle(b.id)} title={b.name} sub={[b.district, b.city].filter(Boolean).join(', ')} />
          </li>
        ))}
        {filtered.length > shown.length && <li className="px-3 py-2 text-center text-xs text-mist-2">{filtered.length - shown.length} işletme daha var; aramayı daraltın.</li>}
        {!filtered.length && <li className="px-3 py-4 text-center text-xs text-mist-2">Eşleşen işletme yok.</li>}
      </ul>
      {error && <p className="mt-2 text-xs text-error-300" role="alert">{error}</p>}
    </div>
  );
}
