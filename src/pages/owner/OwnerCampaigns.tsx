import { useState } from 'react';
import { BadgePercent, Pause, Pencil, Play, Plus, Sparkles } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { campaignState } from '@/lib/pricing';
import { campaignError, fetchCatalog, fetchOwnerCampaigns, setCampaignStatus, type CampaignRow } from '@/lib/campaigns';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import { CampaignCard, StopCampaignModal } from '@/components/campaigns/CampaignCard';
import { CampaignForm } from '@/components/campaigns/CampaignForm';
import { useOwnerBusiness } from './OwnerContext';

type Editing = { campaign: CampaignRow | null } | null;

export default function OwnerCampaigns() {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const [editing, setEditing] = useState<Editing>(null);
  const [stopping, setStopping] = useState<CampaignRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const { data, loading, error, reload } = useAsync(() => fetchOwnerCampaigns(business.id), [business.id]);
  // Only used to name categories / selected services on the cards; the list works without it.
  const catalog = useAsync(() => fetchCatalog(business.id), [business.id]);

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

  const own = data?.own ?? [];
  // Rango campaigns that ended or were stopped no longer matter to the business.
  const platform = (data?.platform ?? []).filter((c) => ['active', 'scheduled'].includes(campaignState(c)));
  const openNew = () => setEditing({ campaign: null });

  return (
    <div>
      <PageHeader
        eyebrow="Kampanyalar"
        title="Kampanyalar"
        text="Hizmetlerinize süreli indirim tanımlayın. İndirimli fiyat işletme sayfanızda, randevu adımlarında ve ödeme özetinde otomatik gösterilir."
        action={
          <Button icon={<Plus className="h-4 w-4" />} onClick={openNew}>
            Kampanya oluştur
          </Button>
        }
      />

      {loading && !data ? (
        <SkeletonList count={3} className="h-36" />
      ) : error ? (
        <ErrorState onRetry={reload} error={error} />
      ) : (
        <div className="space-y-8">
          {platform.length > 0 && (
            <section>
              <h2 className="mb-1 flex items-center gap-2 text-base font-semibold text-white">
                <Sparkles className="h-4 w-4 text-gold-400" /> Rango kampanyaları
              </h2>
              <p className="mb-3 text-sm text-mist-2">Rango’nun işletmenizde geçerli kampanyaları. Bunlar yalnızca bilgi içindir; düzenlenemez.</p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {platform.map((c) => (
                  <CampaignCard
                    key={c.id}
                    campaign={c}
                    catalog={catalog.data}
                    note={
                      <p className="rounded-xl border border-gold-500/30 bg-gold-500/[0.06] px-3 py-2 text-xs leading-relaxed text-gold-300">
                        İndirim tutarını Rango karşılar; hakedişinizden düşülmez.
                      </p>
                    }
                  />
                ))}
              </div>
            </section>
          )}

          <section>
            {platform.length > 0 && <h2 className="mb-3 text-base font-semibold text-white">Kampanyalarınız</h2>}
            {!own.length ? (
              <EmptyState
                icon={<BadgePercent className="h-6 w-6" />}
                title="Henüz kampanyanız yok"
                text="Tüm hizmetlere, bir kategoriye veya seçtiğiniz hizmetlere yüzde ya da sabit tutar indirim tanımlayabilir, ileri bir tarihe planlayabilirsiniz."
                action={<Button onClick={openNew}>İlk kampanyayı oluştur</Button>}
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {own.map((c) => {
                  const state = campaignState(c);
                  const canResume = state === 'stopped' && new Date(c.ends_at) > new Date();
                  return (
                    <CampaignCard
                      key={c.id}
                      campaign={c}
                      catalog={catalog.data}
                      actions={
                        <>
                          <Button size="sm" variant="dark" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing({ campaign: c })}>
                            Düzenle
                          </Button>
                          {(state === 'active' || state === 'scheduled') && (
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
                      }
                    />
                  );
                })}
              </div>
            )}
          </section>

          <p className="text-xs leading-relaxed text-mist-3">
            Aynı hizmete birden fazla kampanya denk gelirse kampanyalar birleşmez; müşteriye en yüksek indirimi sağlayan tek kampanya uygulanır. Fiyat hiçbir zaman 0 ₺’nin altına düşmez. Kendi
            kampanyalarınızda komisyon indirimli fiyat üzerinden hesaplanır.
          </p>
        </div>
      )}

      {editing && (
        <CampaignForm
          key={editing.campaign?.id ?? 'new'}
          mode="owner"
          businessId={business.id}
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
