import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Clock, FolderInput, FolderPlus, Pencil, Plus, Scissors, Search, Trash2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { depositFor, formatDuration, formatTRY, toKurus } from '@/lib/format';
import { friendlyError } from '@/lib/errors';
import {
  MAX_ASSIGN,
  MAX_SERVICE_CATEGORIES,
  assignServicesCategory,
  deleteServiceCategory,
  fetchServiceCategories,
  foldSearch,
  groupServices,
  reorderServiceCategories,
  saveServiceCategory,
} from '@/lib/serviceCategories';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea, Toggle } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import { ServicePicker } from '@/components/campaigns/CampaignPickers';
import type { Service, ServiceCategory } from '@/lib/types';
import { editsOnBehalf, useOwnerBusiness } from './OwnerContext';
import { parseTrNumber } from './number';
import { NOT_SAVED } from './notSaved';
import { dashboardStickyCard } from '@/components/layout/tabBar';

interface Draft {
  id?: string;
  name: string;
  description: string;
  price: string;
  duration_minutes: string;
  is_active: boolean;
  /** '' = no category. */
  category_id: string;
  /** Services this package includes that can still be picked; [] = a normal service (or none left). */
  package_items: string[];
  /** The contents exactly as saved (deleted ones included), to know whether the column must be written. */
  saved_items: string[];
  /** Opened from the "Paket mi?" link: contents guessed from the name, shown pre-ticked but not saved yet. */
  suggested?: string[];
}

const EMPTY: Draft = { name: '', description: '', price: '', duration_minutes: '45', is_active: true, category_id: '', package_items: [], saved_items: [] };

/** A package includes 2–6 services (services_package_items_check, 20261213100000_service_packages.sql). */
const PACKAGE_MIN = 2;
const PACKAGE_MAX = 6;

const isPackage = (s: Pick<Service, 'package_items'>) => !!s.package_items?.length;

/** What a package can include: the other services that are not packages themselves (packages are one level deep). */
const packageCandidates = (services: Service[], selfId?: string) => services.filter((c) => c.id !== selfId && !isPackage(c));

/** The same contents in any order. */
const sameItems = (a: string[], b: string[]) => [...a].sort().join(',') === [...b].sort().join(',');

/** “Saç ve Sakal Tıraşı” paketinin / “A”, “B” paketlerinin */
const packagesOf = (list: Service[]) => `${list.map((p) => `“${p.name}”`).join(', ')} ${list.length > 1 ? 'paketlerinin' : 'paketinin'}`;

/** A name that reads like a package: "Saç + Sakal", "Kesim & Fön", "Saç ve Sakal", "Bakım paketi". */
const PACKAGE_LIKE = /[+&,]|\sve\s|paket/i;

/**
 * A guess for the "Paket mi?" link, only ever shown pre-ticked for the owner to check: the services
 * named exactly like a part of the name ("Saç Kesimi + Sakal Kesimi", "Kesim ve Fön").
 */
function suggestedItems(name: string, candidates: Service[]): string[] {
  const parts = new Set(name.split(/[+&,/]|\s+ve\s+/i).map(foldSearch).filter(Boolean));
  return candidates.filter((c) => parts.has(foldSearch(c.name))).map((c) => c.id).slice(0, PACKAGE_MAX);
}

/** Filter values besides a category id: every service, or only the uncategorised ones. */
const ALL = 'all';
const NONE = 'none';
const UNCATEGORISED = 'Kategorisiz';

/** VEYRA_LIMIT's general text is about bookings; here it can only mean the category limit. */
function categoryError(err: unknown): string {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  return /VEYRA_LIMIT\b/.test(message) ? `En fazla ${MAX_SERVICE_CATEGORIES} kategori oluşturabilirsiniz.` : friendlyError(err);
}

export default function Services() {
  const { business, reload: reloadBusiness, actor } = useOwnerBusiness();
  const { toast } = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<Service | null>(null);
  const [busy, setBusy] = useState(false);
  const [categoryDraft, setCategoryDraft] = useState<{ id: string | null; name: string } | null>(null);
  const [removingCategory, setRemovingCategory] = useState<ServiceCategory | null>(null);
  const [reordering, setReordering] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>(ALL);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [target, setTarget] = useState('');
  const [moving, setMoving] = useState(false);

  const { data, loading, error, reload, setData } = useAsync(async () => {
    const [rows, categories] = await Promise.all([
      supabase.from('services').select('*').eq('business_id', business.id).order('sort_order').order('created_at'),
      fetchServiceCategories(business.id),
    ]);
    if (rows.error) throw rows.error;
    return { services: (rows.data ?? []) as Service[], categories };
  }, [business.id]);

  const services = useMemo(() => data?.services ?? [], [data]);
  const categories = useMemo(() => data?.categories ?? [], [data]);
  const hasCategories = categories.length > 0;
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const serviceById = useMemo(() => new Map(services.map((s) => [s.id, s])), [services]);
  /** The packages each service is part of. */
  const packagesWith = useMemo(() => {
    const out = new Map<string, Service[]>();
    for (const p of services) for (const id of p.package_items ?? []) out.set(id, [...(out.get(id) ?? []), p]);
    return out;
  }, [services]);

  // A filter or a move target that no longer exists (deleted, possibly by someone else) falls back.
  useEffect(() => {
    if (filter !== ALL && filter !== NONE && !categoryById.has(filter)) setFilter(ALL);
    if (target && target !== NONE && !categoryById.has(target)) setTarget('');
  }, [categoryById, filter, target]);

  // Only services that still exist stay selected.
  const selectedIds = useMemo(() => services.filter((s) => selected.has(s.id)).map((s) => s.id), [services, selected]);

  const q = foldSearch(query);
  const filtering = !!q || filter !== ALL;
  const filtered = useMemo(
    () =>
      services.filter((s) => {
        const known = !!s.category_id && categoryById.has(s.category_id);
        if (filter === NONE && known) return false;
        if (filter !== ALL && filter !== NONE && s.category_id !== filter) return false;
        return !q || foldSearch(`${s.name} ${s.description ?? ''}`).includes(q);
      }),
    [services, categoryById, filter, q],
  );
  // Without a filter the owner also sees empty categories, so a new heading can be filled.
  const groups = useMemo(
    () => (hasCategories ? groupServices(filtered, categories, !filtering).filter((g) => g.category || g.services.length) : null),
    [filtered, categories, hasCategories, filtering],
  );

  const allFilteredSelected = filtered.length > 0 && filtered.every((s) => selected.has(s.id));
  const someFilteredSelected = filtered.some((s) => selected.has(s.id));
  const selectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someFilteredSelected && !allFilteredSelected;
  }, [someFilteredSelected, allFilteredSelected]);

  const afterChange = () => {
    reload();
    reloadBusiness();
  };

  const toggleSelected = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAllFiltered = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const s of filtered) {
        if (allFilteredSelected) next.delete(s.id);
        else next.add(s.id);
      }
      return next;
    });

  const toggleActive = async (s: Service) => {
    const { data: rows, error: err } = await supabase.from('services').update({ is_active: !s.is_active }).eq('id', s.id).select('id');
    if (err || !rows?.length) return toast(friendlyError(err ?? NOT_SAVED), 'error');
    toast(s.is_active ? 'Hizmet randevuya kapatıldı.' : 'Hizmet tekrar yayında.', 'success');
    afterChange();
  };

  /** The packages that include the service about to be deleted. */
  const removingFrom = (removing && packagesWith.get(removing.id)) || [];

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    const { data: rows, error: err } = await supabase.from('services').delete().eq('id', removing.id).select('id');
    setBusy(false);
    if (err || !rows?.length) return toast(friendlyError(err ?? NOT_SAVED), 'error');
    toast('Hizmet silindi.', 'success');
    setRemoving(null);
    afterChange();
  };

  const moveCategory = async (c: ServiceCategory, dir: -1 | 1) => {
    const ids = categories.map((x) => x.id);
    const i = ids.indexOf(c.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setReordering(true);
    // Shown at once; reloaded from the server only if the save fails.
    setData((prev) => prev && { ...prev, categories: ids.map((id, k) => ({ ...(categoryById.get(id) as ServiceCategory), sort_order: k })) });
    try {
      await reorderServiceCategories(business.id, ids);
    } catch (err) {
      toast(friendlyError(err), 'error');
      reload();
    } finally {
      setReordering(false);
    }
  };

  const removeCategory = async () => {
    if (!removingCategory) return;
    setBusy(true);
    try {
      await deleteServiceCategory(removingCategory.id);
      toast(`Kategori silindi. Hizmetleri “${UNCATEGORISED}” bölümüne taşındı.`, 'success');
      setRemovingCategory(null);
      reload();
    } catch (err) {
      toast(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const moveSelected = async () => {
    if (!target || !selectedIds.length) return;
    if (selectedIds.length > MAX_ASSIGN) return toast(`Tek seferde en fazla ${MAX_ASSIGN} hizmet taşınabilir.`, 'error');
    const categoryId = target === NONE ? null : target;
    const name = categoryId ? (categoryById.get(categoryId)?.name ?? '') : UNCATEGORISED;
    setMoving(true);
    try {
      const moved = await assignServicesCategory(business.id, selectedIds, categoryId);
      toast(moved ? `${moved} hizmet “${name}” bölümüne taşındı.` : `Seçilen hizmetler zaten “${name}” bölümünde.`, 'success');
      setSelected(new Set());
      reload();
    } catch (err) {
      toast(friendlyError(err), 'error');
    } finally {
      setMoving(false);
    }
  };

  const newService = () => setDraft({ ...EMPTY, category_id: filter !== ALL && filter !== NONE ? filter : '' });
  const clearFilters = () => {
    setQuery('');
    setFilter(ALL);
  };

  const draftOf = (s: Service): Draft => {
    const candidates = new Set(packageCandidates(services, s.id).map((c) => c.id));
    return {
      id: s.id,
      name: s.name,
      description: s.description,
      price: String(s.price),
      duration_minutes: String(s.duration_minutes),
      is_active: s.is_active,
      category_id: s.category_id && categoryById.has(s.category_id) ? s.category_id : '',
      // Contents deleted meanwhile (or made packages themselves) are left out; the owner picks again.
      package_items: (s.package_items ?? []).filter((id) => candidates.has(id)),
      saved_items: s.package_items ?? [],
    };
  };

  const card = (s: Service) => {
    const items = s.package_items ?? [];
    const contents = items.flatMap((id) => serviceById.get(id) ?? []);
    // The site only suggests a package whose every service can be booked on its own.
    const broken = contents.length < items.length || contents.some((c) => !c.is_active || isPackage(c));
    const candidates = items.length || packagesWith.has(s.id) || !PACKAGE_LIKE.test(s.name) ? [] : packageCandidates(services, s.id);
    return (
      <div key={s.id} className={`card flex flex-col gap-4 p-5 transition hover:border-white/30 ${s.is_active ? '' : 'opacity-60'} ${selected.has(s.id) ? 'border-gold-500/50' : ''}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            {hasCategories && (
              // Padding with an equal negative margin: a 44px tap area around the 16px box (into the card's 20px
              // padding on the left and up to the name on the right), while the box stays where it was.
              <label className="-my-3.5 -ml-4 -mr-3 flex shrink-0 cursor-pointer py-3.5 pl-4 pr-3">
                <input type="checkbox" checked={selected.has(s.id)} onChange={() => toggleSelected(s.id)} className="mt-0.5 h-4 w-4 accent-[#D4AF37]" aria-label={`${s.name} seç`} />
              </label>
            )}
            <div className="min-w-0">
              <p className="font-medium text-white">{s.name}</p>
              {s.description && <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-mist-2">{s.description}</p>}
              {contents.length > 0 && <p className="mt-1 text-xs leading-relaxed text-mist">İçerik: {contents.map((c) => c.name).join(' + ')}</p>}
              {items.length > 0 && broken && <p className="mt-1 text-xs leading-relaxed text-warning-300">İçeriğinde pasif ya da silinmiş hizmet var; paket müşterilere önerilmez.</p>}
              {candidates.length >= PACKAGE_MIN && (
                // The ::before makes the one-line link a 44px tall tap target without moving it.
                <button
                  type="button"
                  className="relative mt-1.5 text-xs font-medium text-gold-300 underline underline-offset-2 before:absolute before:inset-x-0 before:-inset-y-3.5 hover:text-gold-200"
                  onClick={() => setDraft({ ...draftOf(s), suggested: suggestedItems(s.name, candidates) })}
                >
                  Paket mi? İçeriğini seçin
                </button>
              )}
            </div>
          </div>
          <p className="shrink-0 text-base font-semibold text-gold-300">{formatTRY(s.price)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-mist-2">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" /> {formatDuration(s.duration_minutes)}
          </span>
          <span>· Kapora {formatTRY(depositFor(Number(s.price), business.deposit_type, Number(business.deposit_value)))}</span>
          {items.length > 0 && <Badge tone="gold">Paket</Badge>}
          {!s.is_active && <Badge>Pasif</Badge>}
        </div>
        <div className="flex gap-2 border-t border-line-soft pt-3">
          <Button size="sm" variant="dark" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setDraft(draftOf(s))}>
            Düzenle
          </Button>
          <Button size="sm" variant="ghost" onClick={() => toggleActive(s)}>
            {s.is_active ? 'Pasif yap' : 'Aktif yap'}
          </Button>
          <Button size="sm" variant="ghost" className="ml-auto text-error-300" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setRemoving(s)} aria-label="Sil" />
        </div>
      </div>
    );
  };

  const grid = (list: Service[]) => <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{list.map(card)}</div>;

  return (
    <div>
      <PageHeader
        eyebrow="Hizmetler"
        title={editsOnBehalf(actor) ? 'Hizmetler ve fiyatlar' : 'Hizmet menünüz'}
        text={
          editsOnBehalf(actor)
            ? 'Fiyat ve süreler müşteri uygulamasında anında güncellenir. Kapora, işletme sahibinin belirlediği ayara göre hesaplanır.'
            : 'Fiyat ve süreler müşteri uygulamasında anında güncellenir. Kapora, işletme profilinizdeki ayara göre hesaplanır.'
        }
        action={
          <>
            <Button variant="dark" icon={<FolderPlus className="h-4 w-4" />} disabled={!data || categories.length >= MAX_SERVICE_CATEGORIES} onClick={() => setCategoryDraft({ id: null, name: '' })}>
              Kategori ekle
            </Button>
            <Button icon={<Plus className="h-4 w-4" />} onClick={newService}>
              Hizmet ekle
            </Button>
          </>
        }
      />

      {loading && !data ? (
        <SkeletonList count={4} className="h-20" />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : !services.length && !hasCategories ? (
        <EmptyState
          icon={<Scissors className="h-6 w-6" />}
          title="Henüz hizmet eklemediniz"
          text="Müşterilerin randevu alabilmesi için en az bir hizmet tanımlayın."
          action={<Button onClick={newService}>İlk hizmeti ekle</Button>}
        />
      ) : (
        <div>
          {!hasCategories && (
            <div className="mb-5 flex flex-col gap-3 rounded-xl border border-line bg-coal-2 px-4 py-3 text-sm leading-relaxed text-mist sm:flex-row sm:items-center sm:justify-between">
              <p>Hizmetlerinizi “Saç Boyama”, “Manikür” gibi kategorilere ayırın; müşteriler profilinizde aradıklarını daha hızlı bulur.</p>
              <Button size="sm" variant="outline" className="shrink-0" icon={<FolderPlus className="h-3.5 w-3.5" />} onClick={() => setCategoryDraft({ id: null, name: '' })}>
                İlk kategoriyi ekle
              </Button>
            </div>
          )}

          {(hasCategories || services.length > 8) && services.length > 0 && (
            <div className="mb-5 space-y-3">
              <div className={`grid grid-cols-1 gap-3 ${hasCategories ? 'sm:grid-cols-[minmax(0,1fr)_240px]' : ''}`}>
                <Input
                  type="text"
                  inputMode="search"
                  autoComplete="off"
                  aria-label="Hizmet ara"
                  placeholder="Hizmet ara"
                  icon={<Search className="h-4 w-4" />}
                  value={query}
                  maxLength={80}
                  onChange={(e) => setQuery(e.target.value)}
                  trailing={
                    query ? (
                      <button type="button" onClick={() => setQuery('')} className="flex h-9 w-9 items-center justify-center rounded-lg text-mist-2 transition-colors hover:bg-white/5 hover:text-white" aria-label="Aramayı temizle">
                        <X className="h-4 w-4" />
                      </button>
                    ) : undefined
                  }
                />
                {hasCategories && (
                  <Select aria-label="Kategoriye göre filtrele" value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value={ALL}>Tüm kategoriler</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    <option value={NONE}>{UNCATEGORISED}</option>
                  </Select>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-mist-2">
                {hasCategories ? (
                  // 44px tall, but takes the 36px it had in the row (negative margin): a bigger tap target, same layout.
                  <label className="-my-1 inline-flex min-h-11 cursor-pointer items-center gap-2 text-mist">
                    <input ref={selectAllRef} type="checkbox" checked={allFilteredSelected} disabled={!filtered.length} onChange={toggleAllFiltered} className="h-4 w-4 accent-[#D4AF37]" />
                    {filtering ? `Listelenenlerin tümünü seç (${filtered.length})` : `Tümünü seç (${filtered.length})`}
                  </label>
                ) : (
                  <span />
                )}
                <span>{filtering ? `${services.length} hizmetten ${filtered.length} tanesi gösteriliyor` : `${services.length} hizmet`}</span>
              </div>
            </div>
          )}

          {!filtered.length && filtering ? (
            <EmptyState icon={<Search className="h-6 w-6" />} title="Eşleşen hizmet yok" text="Aramayı veya kategori filtresini değiştirin." action={<Button variant="outline" onClick={clearFilters}>Filtreleri temizle</Button>} />
          ) : groups ? (
            <div className="space-y-8">
              {groups.map((g) => {
                const c = g.category;
                const index = c ? categories.findIndex((x) => x.id === c.id) : -1;
                return (
                  <section key={c?.id ?? NONE} aria-label={c?.name ?? UNCATEGORISED}>
                    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h2 className="text-lg font-semibold tracking-tight text-white">{c?.name ?? UNCATEGORISED}</h2>
                      <span className="text-xs text-mist-2">{g.services.length} hizmet</span>
                      {c && (
                        <div className="ml-auto flex items-center gap-1">
                          <Button size="sm" variant="ghost" icon={<ArrowUp className="h-3.5 w-3.5" />} disabled={reordering || index <= 0} onClick={() => moveCategory(c, -1)} aria-label={`${c.name} kategorisini yukarı taşı`} title="Yukarı taşı" />
                          <Button size="sm" variant="ghost" icon={<ArrowDown className="h-3.5 w-3.5" />} disabled={reordering || index >= categories.length - 1} onClick={() => moveCategory(c, 1)} aria-label={`${c.name} kategorisini aşağı taşı`} title="Aşağı taşı" />
                          <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setCategoryDraft({ id: c.id, name: c.name })} aria-label={`${c.name} kategorisini yeniden adlandır`} title="Yeniden adlandır" />
                          <Button size="sm" variant="ghost" className="text-error-300" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setRemovingCategory(c)} aria-label={`${c.name} kategorisini sil`} title="Kategoriyi sil" />
                        </div>
                      )}
                    </div>
                    {g.services.length ? (
                      grid(g.services)
                    ) : (
                      <p className="rounded-xl border border-dashed border-line px-4 py-5 text-sm text-mist-2">
                        Bu kategoride henüz hizmet yok. Hizmetleri seçip “Seçilenleri taşı” ile ya da hizmeti düzenleyerek ekleyebilirsiniz.
                      </p>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            grid(filtered)
          )}

          {hasCategories && selectedIds.length > 0 && (
            <div data-bulk-bar className={`sticky z-20 mt-6 ${dashboardStickyCard}`}>
              <div className="card flex flex-col gap-3 p-3 shadow-pop sm:flex-row sm:items-center">
                <p className="text-sm font-medium text-white sm:shrink-0">{selectedIds.length} hizmet seçildi</p>
                <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="sm:flex-1">
                    <Select aria-label="Taşınacak kategori" value={target} onChange={(e) => setTarget(e.target.value)}>
                      <option value="">Kategori seçin…</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                      <option value={NONE}>{UNCATEGORISED}</option>
                    </Select>
                  </div>
                  <Button icon={<FolderInput className="h-4 w-4" />} loading={moving} disabled={!target || selectedIds.length > MAX_ASSIGN} onClick={moveSelected}>
                    Seçilenleri taşı
                  </Button>
                  <Button variant="ghost" onClick={() => setSelected(new Set())}>
                    Seçimi kaldır
                  </Button>
                </div>
                {selectedIds.length > MAX_ASSIGN && <p className="text-xs text-error-300">Tek seferde en fazla {MAX_ASSIGN} hizmet taşınabilir.</p>}
              </div>
            </div>
          )}
        </div>
      )}

      {draft && (
        <ServiceModal
          key={draft.id ?? 'new'}
          draft={draft}
          businessId={business.id}
          categories={categories}
          services={services}
          sortOrder={services.length}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null);
            afterChange();
          }}
        />
      )}

      {categoryDraft && (
        <CategoryModal
          key={categoryDraft.id ?? 'new'}
          initial={categoryDraft}
          businessId={business.id}
          onClose={() => setCategoryDraft(null)}
          onSaved={() => {
            setCategoryDraft(null);
            reload();
          }}
        />
      )}

      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Hizmet silinsin mi?"
        subtitle={removing?.name}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              Vazgeç
            </Button>
            <Button variant="danger" loading={busy} onClick={remove}>
              Sil
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-mist">Geçmiş randevu kayıtları korunur. Hizmeti yalnızca geçici olarak kapatmak istiyorsanız “Pasif yap” seçeneğini kullanın.</p>
        {removingFrom.length > 0 && (
          // The package keeps its contents (no clean-up in the database); the site just stops suggesting it.
          <p className="mt-3 text-sm leading-relaxed text-warning-300">
            Bu hizmet {packagesOf(removingFrom)} içeriğindedir; silinirse {removingFrom.length > 1 ? 'paketler' : 'paket'} müşterilere önerilmez.
          </p>
        )}
      </Modal>

      <Modal
        open={!!removingCategory}
        onClose={() => setRemovingCategory(null)}
        title="Kategori silinsin mi?"
        subtitle={removingCategory?.name}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemovingCategory(null)}>
              Vazgeç
            </Button>
            <Button variant="danger" loading={busy} onClick={removeCategory}>
              Kategoriyi sil
            </Button>
          </>
        }
      >
        {removingCategory && (
          <div className="space-y-3 text-sm leading-relaxed text-mist">
            <p>
              Yalnızca kategori başlığı silinir. Bu kategorideki{' '}
              <span className="text-white">{services.filter((s) => s.category_id === removingCategory.id).length} hizmet</span> silinmez; fiyatı, süresi ve randevu bağlantısı aynı kalır ve “{UNCATEGORISED}” bölümüne
              taşınır (müşteri profilinde “Diğer hizmetler” altında görünür).
            </p>
            <p className="text-mist-2">Bu kategoriye tanımlı bir kampanya varsa artık hiçbir hizmete uygulanmaz.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

function CategoryModal({ initial, businessId, onClose, onSaved }: { initial: { id: string | null; name: string }; businessId: string; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [name, setName] = useState(initial.name);
  const [err, setErr] = useState<string>();
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = name.trim().replace(/\s+/g, ' ');
    if (value.length < 1 || value.length > 60) return setErr('Kategori adı 1 ile 60 karakter arasında olmalıdır.');
    setErr(undefined);
    if (initial.id && value === initial.name) return onClose();
    setSaving(true);
    try {
      await saveServiceCategory(businessId, initial.id, value);
      toast(initial.id ? 'Kategori adı güncellendi.' : 'Kategori eklendi.', 'success');
      onSaved();
    } catch (error) {
      toast(categoryError(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={initial.id ? 'Kategoriyi yeniden adlandır' : 'Yeni kategori'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="service-category-form" loading={saving}>
            Kaydet
          </Button>
        </>
      }
    >
      <form id="service-category-form" onSubmit={submit} noValidate>
        <Input
          label="Kategori adı"
          value={name}
          error={err}
          maxLength={60}
          hint="Müşteriler hizmetlerinizi profilinizde bu başlıklar altında görür."
          onChange={(e) => setName(e.target.value)}
          placeholder="ör. Saç Boyama"
        />
      </form>
    </Modal>
  );
}

function ServiceModal({
  draft,
  businessId,
  categories,
  services,
  sortOrder,
  onClose,
  onSaved,
}: {
  draft: Draft;
  businessId: string;
  categories: ServiceCategory[];
  /** Every service of the business, for the package contents. */
  services: Service[];
  sortOrder: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { actor } = useOwnerBusiness();
  const { toast } = useToast();
  const [form, setForm] = useState<Draft>(() => (draft.suggested ? { ...draft, package_items: draft.suggested } : draft));
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [saving, setSaving] = useState(false);
  const parsedPrice = parseTrNumber(form.price);

  // Still a package in the database (even if all its contents were deleted): the toggle starts on, so the
  // owner sees it and can pick new contents or switch it off (which saves an empty list).
  const [asPackage, setAsPackage] = useState(draft.saved_items.length > 0 || !!draft.suggested);
  const candidates = useMemo(() => packageCandidates(services, form.id), [services, form.id]);
  // In menu order, so the contents read the same as the menu.
  const picked = candidates.filter((c) => form.package_items.includes(c.id));
  // A service inside another package cannot be a package itself (packages are one level deep).
  const containedIn = asPackage ? [] : services.filter((p) => p.id !== form.id && !!form.id && p.package_items?.includes(form.id));
  const separateK = picked.reduce((sum, c) => sum + toKurus(c.price), 0);
  const packageK = parsedPrice != null && parsedPrice > 0 ? toKurus(parsedPrice) : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const price = parseTrNumber(form.price) ?? NaN;
    const duration = Number(form.duration_minutes);
    const v: typeof errors = {};
    if (form.name.trim().length < 2) v.name = 'Hizmet adı en az 2 karakter olmalıdır.';
    if (!(price > 0 && price <= 1000000)) v.price = 'Geçerli bir fiyat girin.';
    if (!(Number.isInteger(duration) && duration >= 5 && duration <= 600)) v.duration_minutes = '5 ile 600 dakika arasında bir süre girin.';
    if (asPackage && (picked.length < PACKAGE_MIN || picked.length > PACKAGE_MAX)) v.package_items = `Paket için en az ${PACKAGE_MIN}, en fazla ${PACKAGE_MAX} hizmet seçin.`;
    setErrors(v);
    if (Object.keys(v).length) return;
    const items = asPackage ? picked.map((c) => c.id) : [];
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      price,
      duration_minutes: duration,
      is_active: form.is_active,
      // Only written for a package (or a former one): a plain service keeps the column's '{}' default.
      ...(items.length || draft.saved_items.length ? { package_items: items } : {}),
    };
    // A field agent or admin sends only what they changed, so the owner's newer edits (e.g. switching the
    // service off) are not overwritten by values loaded when the form opened.
    const original = { name: draft.name.trim(), description: draft.description.trim(), price: parseTrNumber(draft.price), duration_minutes: Number(draft.duration_minutes), is_active: draft.is_active };
    const changed = ([k, val]: [string, unknown]) =>
      k === 'package_items' ? !sameItems(items, draft.saved_items) : val !== original[k as keyof typeof original];
    const changes = editsOnBehalf(actor) && form.id ? Object.fromEntries(Object.entries(payload).filter(changed)) : payload;
    const fieldsChanged = Object.keys(changes).length > 0;
    const categoryChanged = form.category_id !== draft.category_id;
    if (form.id && !fieldsChanged && !categoryChanged) {
      onClose();
      return;
    }
    setSaving(true);
    if (form.id) {
      if (fieldsChanged) {
        const { data: rows, error } = await supabase.from('services').update(changes).eq('id', form.id).select('id');
        if (error || !rows?.length) {
          setSaving(false);
          return toast(friendlyError(error ?? NOT_SAVED), 'error');
        }
      }
      // The category moves through the same server function as the bulk move.
      if (categoryChanged) {
        try {
          await assignServicesCategory(businessId, [form.id], form.category_id || null);
        } catch (error) {
          setSaving(false);
          toast(friendlyError(error), 'error');
          // The other fields are already saved: refresh the list behind the form.
          if (fieldsChanged) onSaved();
          return;
        }
      }
    } else {
      const { data: rows, error } = await supabase
        .from('services')
        .insert({ ...payload, business_id: businessId, sort_order: sortOrder, ...(form.category_id ? { category_id: form.category_id } : {}) })
        .select('id');
      if (error || !rows?.length) {
        setSaving(false);
        return toast(friendlyError(error ?? NOT_SAVED), 'error');
      }
    }
    setSaving(false);
    toast(form.id ? 'Hizmet güncellendi.' : 'Hizmet eklendi.', 'success');
    onSaved();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={form.id ? 'Hizmeti düzenle' : 'Yeni hizmet'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" form="service-form" loading={saving}>
            Kaydet
          </Button>
        </>
      }
    >
      <form id="service-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2">
          <Input label="Hizmet adı" value={form.name} error={errors.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ör. Fön & Şekillendirme" />
        </div>
        {categories.length > 0 && (
          <div className="sm:col-span-2">
            <Select label="Kategori" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} hint="Müşteri profilinde hizmet bu başlık altında görünür.">
              <option value="">{UNCATEGORISED}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="sm:col-span-2">
          <fieldset disabled={containedIn.length > 0} className={`min-w-0 ${containedIn.length ? 'opacity-60' : ''}`}>
            <Toggle
              checked={asPackage}
              onChange={setAsPackage}
              label="Bu hizmet bir paket"
              description={
                containedIn.length
                  ? `Bu hizmet ${packagesOf(containedIn)} içinde olduğu için paket yapılamaz.`
                  : 'Paketin içerdiği hizmetleri seçin. Müşteri bu hizmetleri ayrı ayrı sepete eklediğinde, paket daha uygunsa ona otomatik önerilir.'
              }
            />
          </fieldset>
          {asPackage && (
            <div className="mt-3 space-y-2">
              <ServicePicker
                services={candidates}
                categories={categories}
                value={form.package_items}
                onChange={(ids) => {
                  setForm({ ...form, package_items: ids });
                  setErrors((e) => ({ ...e, package_items: undefined }));
                }}
                error={errors.package_items}
              />
              {picked.length >= PACKAGE_MIN && packageK != null && (
                <p className={`text-xs leading-relaxed ${packageK < separateK ? 'text-success-300' : 'text-warning-300'}`} role="status">
                  {packageK < separateK
                    ? `Ayrı ayrı toplam: ${formatTRY(separateK / 100)} · Paket fiyatı: ${formatTRY(packageK / 100)} · Müşteri ${formatTRY((separateK - packageK) / 100)} kazanır.`
                    : `Paket fiyatı içerdiği hizmetlerin toplamından (${formatTRY(separateK / 100)}) düşük değil; müşterilere öneri gösterilmez.`}
                </p>
              )}
              <p className="text-xs leading-relaxed text-mist-2">Paketi yapan uzmanları Çalışanlar sayfasında seçmeyi unutmayın.</p>
            </div>
          )}
        </div>
        <Input
          label="Fiyat (₺, KDV dahil)"
          inputMode="decimal"
          value={form.price}
          error={errors.price}
          hint={parsedPrice != null ? `Kaydedilecek: ${formatTRY(parsedPrice)}` : 'ör. 750 veya 1.250,50'}
          onChange={(e) => setForm({ ...form, price: e.target.value })}
          placeholder="750"
        />
        <Input label="Süre (dakika)" inputMode="numeric" value={form.duration_minutes} error={errors.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: e.target.value.replace(/\D/g, '') })} />
        <div className="sm:col-span-2">
          <Textarea label="Açıklama" value={form.description} maxLength={1000} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Hizmetin içeriği, kullanılan ürünler vb." />
        </div>
        <div className="sm:col-span-2">
          <Toggle checked={form.is_active} onChange={(v) => setForm({ ...form, is_active: v })} label="Randevuya açık" description="Kapalı hizmetler müşterilere gösterilmez." />
        </div>
      </form>
    </Modal>
  );
}
