import type { ReactNode } from 'react';
import { CalendarRange, Store, Tag } from 'lucide-react';
import { campaignState, discountLabel } from '@/lib/pricing';
import { STATE_LABEL, STATE_TONE, businessScopeSummary, formatPeriod, serviceScopeSummary, type CampaignRow, type Catalog } from '@/lib/campaigns';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { CampaignState } from '@/lib/types';

export function CampaignStateBadge({ state }: { state: CampaignState }) {
  return <Badge tone={STATE_TONE[state]}>{STATE_LABEL[state]}</Badge>;
}

export function CostBadge({ ownerType }: { ownerType: CampaignRow['owner_type'] }) {
  return ownerType === 'platform' ? <Badge tone="gold">Maliyet: Rango</Badge> : <Badge>Maliyet: İşletme</Badge>;
}

/** One campaign in a list: name, state, discount, period, scope; actions go in the footer. */
export function CampaignCard({
  campaign: c,
  catalog,
  showBusinesses,
  businessName,
  showCost,
  note,
  actions,
}: {
  campaign: CampaignRow;
  /** The business catalogue, to name a category / the selected services. */
  catalog?: Catalog | null;
  /** Show which businesses the campaign covers (admin list). */
  showBusinesses?: boolean;
  businessName?: string | null;
  showCost?: boolean;
  note?: ReactNode;
  actions?: ReactNode;
}) {
  const state = campaignState(c);
  const faded = state === 'ended' || state === 'stopped';
  return (
    <div className={`card flex flex-col gap-4 p-5 transition hover:border-white/30 ${faded ? 'opacity-75' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words font-medium text-white">{c.name}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <CampaignStateBadge state={state} />
            {showCost && <CostBadge ownerType={c.owner_type} />}
          </div>
        </div>
        <p className="shrink-0 text-lg font-semibold text-gold-300">{discountLabel(c.discount_type, c.discount_value)}</p>
      </div>
      <div className="space-y-1.5 text-xs text-mist-2">
        <p className="flex items-start gap-1.5">
          <CalendarRange className="mt-px h-3.5 w-3.5 shrink-0" /> {formatPeriod(c)}
        </p>
        <p className="flex items-start gap-1.5">
          <Tag className="mt-px h-3.5 w-3.5 shrink-0" /> {serviceScopeSummary(c, catalog)}
        </p>
        {showBusinesses && (
          <p className="flex items-start gap-1.5">
            <Store className="mt-px h-3.5 w-3.5 shrink-0" /> {businessScopeSummary(c, businessName ?? c.businesses?.name)}
          </p>
        )}
      </div>
      {note}
      {actions && <div className="flex flex-wrap gap-2 border-t border-line-soft pt-3">{actions}</div>}
    </div>
  );
}

/** Asks before stopping: customers lose the discount at once (it can be resumed until the end date). */
export function StopCampaignModal({ campaign, busy, onClose, onConfirm }: { campaign: CampaignRow | null; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal
      open={!!campaign}
      onClose={() => !busy && onClose()}
      title="Kampanya durdurulsun mu?"
      subtitle={campaign?.name}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Vazgeç
          </Button>
          <Button variant="danger" loading={busy} onClick={onConfirm}>
            Durdur
          </Button>
        </div>
      }
    >
      <p className="text-sm leading-relaxed text-mist">
        İndirim hemen kalkar; yeni randevular normal fiyattan alınır. Daha önce alınmış randevuların fiyatı değişmez. Bitiş tarihine kadar kampanyayı yeniden devam ettirebilirsiniz.
      </p>
    </Modal>
  );
}
