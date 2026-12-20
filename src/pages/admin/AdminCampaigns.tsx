import { useMemo, useState } from 'react';
import { BadgePercent, Pause, Pencil, Play, Plus, Search } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { campaignState } from '@/lib/pricing';
import { campaignError, fetchAllCampaigns, fetchApprovedBusinesses, setCampaignStatus, type CampaignRow } from '@/lib/campaigns';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Brand';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import { CampaignCard, StopCampaignModal } from '@/components/campaigns/CampaignCard';
import { CampaignForm } from '@/components/campaigns/CampaignForm';
import type { CampaignOwnerType, CampaignState } from '@/lib/types';
import { foldSearch } from '@/lib/serviceCategories';

type OwnerFilter = 'all' | CampaignOwnerType;
type StateFilter = 'all' | CampaignState;
type Editing = { campaign: CampaignRow | null } | null;

/** Turkish- and accent-insensitive ("ombre" finds "Ombré", "hair" finds "HAIR"). */
const norm = foldSearch;

export default function AdminCampaigns() {
  const { toast } = useToast();
  const [owner, setOwner] = useState<OwnerFilter>('all');
  const [state, setState] = useState<StateFilter>('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Editing>(null);
  const [stopping, setStopping] = useState<CampaignRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const { data, loading, error, reload } = useAsync(fetchAllCampaigns, []);
  const businesses = useAsync(fetchApprovedBusinesses, []);

  const names = useMemo(() => {
    const m = new Map<string, string>();
    (businesses.data ?? []).forEach((b) => m.set(b.id, b.name));
    (data ?? []).forEach((c) => c.business_id && c.businesses?.name && m.set(c.business_id, c.businesses.name));
    return m;
  }, [businesses.data, data]);

  const coverage = (c: CampaignRow): string | null => {
    if (c.scope === 'business') return c.businesses?.name ?? (c.business_id ? (names.get(c.business_id) ?? null) : null);
    if (c.scope !== 'selected') return null;
    const ids = (c.campaign_businesses ?? []).map((b) => b.business_id);
    const known = ids.map((id) => names.get(id)).filter(Boolean) as string[];
    if (!known.length) return null;
    return `${ids.length} işletme: ${known.slice(0, 3).join(', ')}${ids.length > 3 ? ', …' : ''}`;
  };

  const all = useMemo(() => data ?? [], [data]);
  const byOwner = useMemo(() => all.filter((c) => owner === 'all' || c.owner_type === owner), [all, owner]);
  const list = useMemo(() => {
    const q = norm(query.trim());
    return byOwner.filter((c) => {
      if (state !== 'all' && campaignState(c) !== state) return false;
      if (!q) return true;
      return norm(c.name).includes(q) || norm(c.businesses?.name ?? '').includes(q);
    });
  }, [byOwner, state, query]);
  const ownerCount = (o: OwnerFilter) => all.filter((c) => o === 'all' || c.owner_type === o).length;
  const stateCount = (s: StateFilter) => byOwner.filter((c) => s === 'all' || campaignState(c) === s).length;

  const changeStatus = async (c: CampaignRow, status: 'active' | 'stopped') => {
    setBusy(c.id);
    try {
      await setCampaignStatus(c.id, status);
    } catch (err) {
      setBusy(null);
      toast(campaignError(err, 'status'), 'error');
      return;
    }
    setBusy(null);
    setStopping(null);
    toast(status === 'stopped' ? 'Kampanya durduruldu.' : 'Kampanya yeniden etkin.', 'success');
    reload();
  };

  return (
    <div>
      <PageHeader
        eyebrow="Kampanyalar"
        title="Kampanyalar"
        text="Rango kampanyalarını tek işletme, seçili işletmeler veya tüm platform için oluşturun. Rango kampanyalarının indirimini Rango karşılar; işletmeye katkı olarak ödenir."
        action={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ campaign: null })} disabled={businesses.loading && !businesses.data}>
            Rango kampanyası oluştur
          </Button>
        }
      />

      {loading && !data ? (
        <SkeletonList count={4} className="h-36" />
      ) : error ? (
        <ErrorState onRetry={reload} error={error} />
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="overflow-x-auto no-scrollbar">
              <Segmented<OwnerFilter>
                value={owner}
                onChange={setOwner}
                options={[
                  { value: 'all', label: 'Tümü', count: ownerCount('all') },
                  { value: 'platform', label: 'Rango', count: ownerCount('platform') },
                  { value: 'business', label: 'İşletme', count: ownerCount('business') },
                ]}
              />
            </div>
            <div className="overflow-x-auto no-scrollbar">
              <Segmented<StateFilter>
                value={state}
                onChange={setState}
                options={[
                  { value: 'all', label: 'Tüm durumlar', count: stateCount('all') },
                  { value: 'active', label: 'Aktif', count: stateCount('active') },
                  { value: 'scheduled', label: 'Planlandı', count: stateCount('scheduled') },
                  { value: 'stopped', label: 'Durduruldu', count: stateCount('stopped') },
                  { value: 'ended', label: 'Sona erdi', count: stateCount('ended') },
                ]}
              />
            </div>
          </div>
          <div className="mb-4 max-w-md">
            <Input aria-label="Kampanya ara" placeholder="Kampanya veya işletme adı" value={query} onChange={(e) => setQuery(e.target.value)} icon={<Search className="h-4 w-4" />} />
          </div>

          {!list.length ? (
            <EmptyState
              icon={<BadgePercent className="h-6 w-6" />}
              title={all.length ? 'Bu filtrede kampanya yok' : 'Henüz kampanya yok'}
              text={all.length ? 'Filtreleri değiştirerek diğer kampanyaları görebilirsiniz.' : 'İşletmelerin ve Rango’nun kampanyaları burada listelenir.'}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {list.map((c) => {
                const s = campaignState(c);
                const canResume = s === 'stopped' && new Date(c.ends_at) > new Date();
                return (
                  <CampaignCard
                    key={c.id}
                    campaign={c}
                    showCost
                    showBusinesses
                    businessName={coverage(c)}
                    actions={
                      c.owner_type === 'platform' || s === 'active' || s === 'scheduled' || canResume ? (
                        <>
                          {c.owner_type === 'platform' && (
                            <Button size="sm" variant="dark" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing({ campaign: c })} disabled={businesses.loading && !businesses.data}>
                              Düzenle
                            </Button>
                          )}
                          {(s === 'active' || s === 'scheduled') && (
                            <Button size="sm" variant="ghost" icon={<Pause className="h-3.5 w-3.5" />} onClick={() => setStopping(c)}>
                              Durdur
                            </Button>
                          )}
                          {canResume && (
                            <Button size="sm" variant="ghost" loading={busy === c.id} icon={<Play className="h-3.5 w-3.5" />} onClick={() => changeStatus(c, 'active')}>
                              Devam ettir
                            </Button>
                          )}
                        </>
                      ) : undefined
                    }
                  />
                );
              })}
            </div>
          )}
        </>
      )}

      {editing && (
        <CampaignForm
          key={editing.campaign?.id ?? 'new'}
          mode="admin"
          businesses={businesses.data ?? []}
          businessNames={names}
          initial={editing.campaign}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}

      <StopCampaignModal campaign={stopping} busy={!!stopping && busy === stopping.id} onClose={() => setStopping(null)} onConfirm={() => stopping && changeStatus(stopping, 'stopped')} />
    </div>
  );
}
