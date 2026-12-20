import { useMemo, useState, type ReactNode } from 'react';
import { Check, Percent, Receipt, Sparkles, Undo2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { formatDate, formatTRY } from '@/lib/format';
import { friendlyError } from '@/lib/errors';
import { useToast } from '@/contexts/ToastContext';
import { Select } from '@/components/ui/Field';
import { Segmented, StatCard } from '@/components/ui/Brand';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { PageHeader } from '@/components/layout/PageHeader';
import type { CommissionRecord, CommissionStatus, PayoutAccountStatus } from '@/lib/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

type Row = CommissionRecord & { businesses: { name: string } | null };
type Tab = 'all' | CommissionStatus;
const LABEL: Record<CommissionStatus, string> = { pending: 'Bekliyor', invoiced: 'Faturalandı', paid: 'Tahsil edildi' };
type PlatformStatus = 'pending' | 'settled';
/** Rango-funded campaign discount owed to the business (0 / undefined: none, or an older backend). */
const platformAmount = (r: CommissionRecord) => (r.platform_discount_status === 'pending' || r.platform_discount_status === 'settled' ? Number(r.platform_discount_amount ?? 0) : 0);

export default function AdminCommissions() {
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [platformBusy, setPlatformBusy] = useState<string | null>(null);
  const { data, loading, error, reload, setData } = useAsync(async () => {
    const { data: rows, error: err } = await supabase.from('commission_records').select('*, businesses(name)').order('created_at', { ascending: false }).limit(1000);
    if (err) throw err;
    return (rows ?? []) as Row[];
  }, []);
  const { data: payoutStatus } = useAsync(async () => {
    const { data: rows, error: err } = await supabase.from('business_payout_accounts').select('business_id, status');
    if (err) throw err;
    return new Map((rows ?? []).map((p) => [p.business_id as string, p.status as PayoutAccountStatus]));
  }, []);

  const payoutBadge = (businessId: string) => {
    if (!payoutStatus) return null;
    const s = payoutStatus.get(businessId);
    if (s === 'verified') return null;
    if (!s) return <Badge tone="error">IBAN yok</Badge>;
    return s === 'pending' ? <Badge tone="warning">IBAN onay bekliyor</Badge> : <Badge tone="error">IBAN reddedildi</Badge>;
  };

  const list = useMemo(() => (data ?? []).filter((r) => tab === 'all' || r.status === tab), [data, tab]);
  const total = (s?: CommissionStatus) => (data ?? []).filter((r) => !s || r.status === s).reduce((t, r) => t + Number(r.commission_amount), 0);
  const count = (s: Tab) => (data ?? []).filter((r) => s === 'all' || r.status === s).length;
  const platformTotal = (s: PlatformStatus) => (data ?? []).filter((r) => r.platform_discount_status === s).reduce((t, r) => t + platformAmount(r), 0);
  const hasPlatform = (data ?? []).some((r) => platformAmount(r) > 0);

  const changePlatform = async (r: Row, status: PlatformStatus) => {
    setPlatformBusy(r.id);
    const { error: err } = await supabase.rpc('admin_set_platform_discount_status', { p_record: r.id, p_status: status });
    setPlatformBusy(null);
    if (err) return toast(friendlyError(err), 'error');
    toast(status === 'settled' ? 'Rango katkısı ödendi olarak işaretlendi.' : 'Rango katkısı tekrar bekliyor olarak işaretlendi.', 'success');
    setData((d) => (d ?? []).map((x) => (x.id === r.id ? { ...x, platform_discount_status: status } : x)));
  };

  const change = async (r: Row, status: CommissionStatus) => {
    setBusy(r.id);
    const { error: err } = await supabase.rpc('admin_set_commission_status', { p_record: r.id, p_status: status });
    setBusy(null);
    if (err) return toast(friendlyError(err), 'error');
    toast('Komisyon durumu güncellendi.', 'success');
    setData((d) => (d ?? []).map((x) => (x.id === r.id ? { ...x, status } : x)));
  };

  // Shared by the table and the phone cards.
  const dateText = (r: Row) => formatDate(r.created_at, { day: 'numeric', month: 'short', year: 'numeric' });
  const platformBadge = (r: Row) => (r.platform_discount_status === 'settled' ? <Badge tone="success">Ödendi</Badge> : <Badge tone="warning">Ödenecek</Badge>);
  const platformButton = (r: Row, full = false) =>
    r.platform_discount_status === 'settled' ? (
      <Button size="sm" variant="ghost" full={full} loading={platformBusy === r.id} icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => changePlatform(r, 'pending')}>
        Geri al
      </Button>
    ) : (
      <Button size="sm" variant="dark" full={full} loading={platformBusy === r.id} icon={<Check className="h-3.5 w-3.5" />} onClick={() => changePlatform(r, 'settled')}>
        Ödendi
      </Button>
    );
  const statusSelect = (r: Row, props: { label?: string; 'aria-label'?: string; className?: string }) => (
    <Select value={r.status} disabled={busy === r.id} onChange={(e) => change(r, e.target.value as CommissionStatus)} {...props}>
      {(Object.keys(LABEL) as CommissionStatus[]).map((s) => (
        <option key={s} value={s}>
          {LABEL[s]}
        </option>
      ))}
    </Select>
  );

  return (
    <div>
      <PageHeader eyebrow="Komisyon" title="Komisyon kayıtları" text="Her tamamlanan randevu, o anki komisyon oranıyla bir kayıt oluşturur." />
      {loading && !data ? (
        <SkeletonList count={5} className="h-16" />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Toplam komisyon" value={formatTRY(total())} icon={<Percent className="h-4 w-4" />} />
            <StatCard label="Bekleyen" value={formatTRY(total('pending'))} icon={<Receipt className="h-4 w-4" />} />
            <StatCard label="Faturalanan" value={formatTRY(total('invoiced'))} icon={<Receipt className="h-4 w-4" />} />
            <StatCard label="Tahsil edilen" value={formatTRY(total('paid'))} icon={<Receipt className="h-4 w-4" />} />
          </div>
          {hasPlatform && (
            <div className="mb-6 rounded-2xl border border-gold-500/30 bg-gold-500/[0.04] p-4 sm:p-5">
              <p className="flex items-center gap-2 text-sm font-semibold text-white">
                <Sparkles className="h-4 w-4 text-gold-400" /> Rango kampanya katkısı
              </p>
              <p className="mt-1 text-xs leading-relaxed text-mist-2">
                Rango kampanyalarında komisyon normal fiyat üzerinden hesaplanır; indirim tutarını Rango işletmeye öder. Bu tutar işletmenin hakedişinden otomatik düşülmez. Ödeme yapıldığında kaydı “Ödendi” olarak işaretleyin.
              </p>
              <div className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
                <span className="text-mist-2">
                  Ödenecek: <span className="font-semibold tabular-nums text-warning-300">{formatTRY(platformTotal('pending'))}</span>
                </span>
                <span className="text-mist-2">
                  Ödenen: <span className="font-semibold tabular-nums text-success-300">{formatTRY(platformTotal('settled'))}</span>
                </span>
              </div>
            </div>
          )}
          <div className="mb-4 overflow-x-auto no-scrollbar">
            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              options={[
                { value: 'all', label: 'Tümü', count: count('all') },
                { value: 'pending', label: 'Bekleyen', count: count('pending') },
                { value: 'invoiced', label: 'Faturalanan', count: count('invoiced') },
                { value: 'paid', label: 'Tahsil edilen', count: count('paid') },
              ]}
            />
          </div>
          {!list.length ? (
            <EmptyState icon={<Receipt className="h-6 w-6" />} title="Komisyon kaydı yok" text="Randevular tamamlandıkça burada görünür." />
          ) : (
            <>
              {/* One card per record until the table really fits: in a narrower table the status select (and the
                  Rango contribution action) sat behind a sideways swipe. Beside the 256px sidebar and the 24px page
                  padding the card is 820px wide (the table with the Rango column) from a 1126px window, and 680px
                  (without it) from lg. The first switch is 16px later for a desktop scrollbar that takes room: the
                  media query counts it, the card does not (lg leaves 38px to spare). */}
              <ul className={`card divide-y divide-line-soft ${hasPlatform ? 'min-[1142px]:hidden' : 'lg:hidden'}`}>
                {list.map((r) => (
                  <li key={r.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <p className="min-w-0 break-words font-medium text-white">{r.businesses?.name ?? '—'}</p>
                        {payoutBadge(r.business_id)}
                      </div>
                      <span className="whitespace-nowrap pt-0.5 text-xs text-mist">{dateText(r)}</span>
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      <CardItem label="Hizmet tutarı">{formatTRY(r.total_amount)}</CardItem>
                      <CardItem label="Oran">%{Number(r.commission_rate)}</CardItem>
                      <CardItem label="Komisyon">
                        <span className="font-medium text-gold-300">{formatTRY(r.commission_amount)}</span>
                      </CardItem>
                    </dl>
                    {platformAmount(r) > 0 && (
                      <div className="space-y-2 rounded-xl border border-line-soft p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span className="text-xs text-mist-2">Rango katkısı</span>
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="whitespace-nowrap text-white">{formatTRY(platformAmount(r))}</span>
                            {platformBadge(r)}
                          </span>
                        </div>
                        {platformButton(r, true)}
                      </div>
                    )}
                    {statusSelect(r, { label: 'Durum' })}
                  </li>
                ))}
              </ul>
              <div className={`card hidden overflow-x-auto ${hasPlatform ? 'min-[1142px]:block' : 'lg:block'}`}>
                {/* 820px with the Rango column (its content needs about 800): it then fits beside the sidebar on an
                    iPad in landscape (874px), where 900px pushed the Durum select past the right edge. */}
                <table className={`w-full text-sm ${hasPlatform ? 'min-w-[820px]' : 'min-w-[680px]'}`}>
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-mist-2">
                      <th className="px-4 py-3 font-medium">Tarih</th>
                      <th className="px-4 py-3 font-medium">İşletme</th>
                      <th className="px-4 py-3 font-medium">Hizmet tutarı</th>
                      <th className="px-4 py-3 font-medium">Oran</th>
                      <th className="px-4 py-3 font-medium">Komisyon</th>
                      {hasPlatform && <th className="px-4 py-3 font-medium">Rango katkısı</th>}
                      <th className="px-4 py-3 font-medium">Durum</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {list.map((r) => (
                      <tr key={r.id} className="transition hover:bg-white/[0.02]">
                        <td className="whitespace-nowrap px-4 py-3 text-mist">{dateText(r)}</td>
                        <td className="px-4 py-3 text-white">
                          <div className="flex flex-wrap items-center gap-2">
                            <span>{r.businesses?.name ?? '—'}</span>
                            {payoutBadge(r.business_id)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-mist">{formatTRY(r.total_amount)}</td>
                        <td className="px-4 py-3 text-mist">%{Number(r.commission_rate)}</td>
                        <td className="px-4 py-3 font-medium text-gold-300">{formatTRY(r.commission_amount)}</td>
                        {hasPlatform && (
                          <td className="px-4 py-3">
                            {platformAmount(r) > 0 ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="whitespace-nowrap text-white">{formatTRY(platformAmount(r))}</span>
                                {platformBadge(r)}
                                {platformButton(r)}
                              </div>
                            ) : (
                              <span className="text-mist-3">—</span>
                            )}
                          </td>
                        )}
                        <td className="px-4 py-3">{statusSelect(r, { 'aria-label': 'Durum', className: '!py-1.5 min-w-[8.5rem] text-xs' })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function CardItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-mist-2">{label}</dt>
      <dd className="mt-0.5 break-words text-mist">{children}</dd>
    </div>
  );
}
