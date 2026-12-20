import { useCallback } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Clock, ExternalLink, Images, Info, Scissors, Store, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { BUSINESS_LIST_COLUMNS } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { newTabClick } from '@/lib/platform';
import { Badge, BusinessStatusBadge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import type { Business } from '@/lib/types';
import { OwnerContext } from '@/pages/owner/OwnerContext';
import Services from '@/pages/owner/Services';
import Employees from '@/pages/owner/Employees';
import Hours from '@/pages/owner/Hours';
import Works from '@/pages/owner/Works';

const TABS = [
  { to: '', label: 'Hizmetler ve fiyatlar', icon: Scissors, end: true },
  { to: 'calisanlar', label: 'Çalışanlar', icon: Users },
  { to: 'saatler', label: 'Çalışma saatleri', icon: Clock },
  { to: 'calismalar', label: 'Çalışmalar', icon: Images },
];

interface Readiness {
  /** Active services: at least one puts the business on the home page and the city / category pages. */
  services: number;
  /** Active employees who do at least one active service: without one no time can be booked. */
  staff: number;
  /** Active services no active employee does: they show no free times (the slot search only uses linked staff). */
  unstaffed: number;
  /** Weekdays that are not closed. */
  openDays: number;
}

async function fetchBusiness(id: string): Promise<Business | null> {
  const { data, error } = await supabase.from('businesses').select(BUSINESS_LIST_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as unknown as Business | null) ?? null;
}

async function fetchReadiness(businessId: string): Promise<Readiness> {
  const [svc, emp, hrs] = await Promise.all([
    supabase.from('services').select('id').eq('business_id', businessId).eq('is_active', true),
    supabase.from('employees').select('id, employee_services(service_id)').eq('business_id', businessId).eq('is_active', true),
    supabase.from('working_hours').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('is_closed', false),
  ]);
  if (svc.error) throw svc.error;
  if (emp.error) throw emp.error;
  if (hrs.error) throw hrs.error;
  const active = new Set((svc.data ?? []).map((s) => s.id as string));
  const links = ((emp.data ?? []) as { employee_services: { service_id: string }[] | null }[]).map((e) =>
    (e.employee_services ?? []).map((l) => l.service_id).filter((id) => active.has(id)),
  );
  const staffed = new Set(links.flat());
  return {
    services: active.size,
    staff: links.filter((ids) => ids.length > 0).length,
    unstaffed: [...active].filter((id) => !staffed.has(id)).length,
    openDays: hrs.count ?? 0,
  };
}

/**
 * An admin fills in or corrects any business's catalogue: the owner's own service, staff and hours
 * screens, run for that business. The database decides what an admin may change
 * (20261203130000_admin_business_editing.sql) and tells the owner.
 */
export default function AdminBusinessEdit() {
  const { id = '' } = useParams();
  const { data: business, loading, error, reload } = useAsync(() => fetchBusiness(id), [id]);
  const readinessQ = useAsync(() => fetchReadiness(id), [id]);
  const reloadReadiness = readinessQ.reload;

  // The visibility checklist follows every change made on the screens below.
  const refresh = useCallback(async () => {
    await Promise.all([reload(), reloadReadiness()]);
  }, [reload, reloadReadiness]);

  if (loading && !business) return <SkeletonList count={3} className="h-24" />;
  if (error && !business) {
    return (
      <div>
        <BackLink />
        <ErrorState onRetry={reload} />
      </div>
    );
  }
  if (!business) {
    return (
      <div>
        <BackLink />
        <EmptyState icon={<Store className="h-6 w-6" />} title="İşletme bulunamadı" text="Bu işletme silinmiş olabilir." />
      </div>
    );
  }

  const base = `/yonetim/isletmeler/${business.id}`;

  return (
    <div>
      <BackLink />
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {/* Not a heading: each section below has its own page title. */}
          <p className="truncate text-xl font-semibold tracking-tight text-white sm:text-2xl">{business.name}</p>
          <p className="text-xs text-mist-2">
            {[business.categories?.name, business.district, business.city].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!business.owner_id && <Badge>Örnek işletme</Badge>}
          <BusinessStatusBadge status={business.status} />
          {business.status === 'approved' && (
            // The ::before reaches 6px above and below the 32px pill (7px from its padding box, inside the 1px
            // border): a 44px tap target with the same look.
            <Link to={`/i/${business.slug}`} target="_blank" onClick={newTabClick(`/i/${business.slug}`)} className="relative inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs text-white transition before:absolute before:inset-x-0 before:-inset-y-[7px] hover:border-white/30">
              <ExternalLink className="h-3.5 w-3.5 text-gold-400" /> Sayfayı gör
            </Link>
          )}
        </div>
      </div>

      <div className="mb-4 flex gap-3 rounded-2xl border border-gold-500/25 bg-gold-500/5 p-4 text-xs leading-relaxed text-mist">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" />
        <p>
          Bu işletmenin hizmet, fiyat, çalışan ve çalışma saati bilgilerini yönetici olarak düzenliyorsunuz. Değişiklikler hemen yayına yansır.
          {business.owner_id ? ' İşletme sahibine bildirim gider (6 saatte en fazla bir kez).' : ''} Kapora, iptal süresi, otomatik onay, ödeme hesabı, randevular ve takvim blokları işletme sahibinde kalır.
        </p>
      </div>

      <VisibilityCard business={business} readiness={readinessQ.data} loading={readinessQ.loading && !readinessQ.data} failed={!!readinessQ.error && !readinessQ.data} onRetry={reloadReadiness} />

      {/* Each pill's ::before covers the bar's 4px padding above and below it: 44px tap targets (36px pills). It
          ends exactly at the scrolling bar's padding edge, so it neither gets clipped nor makes the bar scroll. */}
      <nav aria-label="Düzenleme bölümleri" className="no-scrollbar mb-6 flex gap-1 overflow-x-auto rounded-xl border border-line bg-coal-2 p-1">
        {TABS.map((t) => (
          <NavLink
            key={t.label}
            to={t.to ? `${base}/${t.to}` : base}
            end={t.end}
            className={({ isActive }) =>
              `relative flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors before:absolute before:inset-x-0 before:-inset-y-1 ${isActive ? 'bg-primary text-primary-fg' : 'text-mist hover:text-white'}`
            }
          >
            <t.icon className="h-3.5 w-3.5" /> {t.label}
          </NavLink>
        ))}
      </nav>

      {/* key: a different business starts from a fresh form, not the previous one's state. */}
      <OwnerContext.Provider key={business.id} value={{ business, reload: refresh, actor: 'admin' }}>
        <Routes>
          <Route index element={<Services />} />
          <Route path="calisanlar" element={<Employees />} />
          <Route path="saatler" element={<Hours />} />
          <Route path="calismalar" element={<Works />} />
          <Route path="*" element={<Navigate to={base} replace />} />
        </Routes>
      </OwnerContext.Provider>
    </div>
  );
}

function VisibilityCard({ business, readiness, loading, failed, onRetry }: { business: Business; readiness: Readiness | null; loading: boolean; failed: boolean; onRetry: () => void }) {
  if (loading) return <div className="skeleton mb-6 h-28" aria-label="Görünürlük kontrol ediliyor" />;
  if (failed || !readiness) {
    return (
      <div className="mb-6">
        <ErrorState message="Görünürlük durumu yüklenemedi." onRetry={onRetry} />
      </div>
    );
  }
  const live = business.status === 'approved' && !!business.owner_id;
  const listed = live && readiness.services > 0;
  const bookable = listed && readiness.staff > 0 && readiness.openDays > 0;
  const summary = business.status !== 'approved'
    ? 'İşletme onaylı olmadığı için müşterilere görünmüyor. Bilgileri şimdiden doldurabilirsiniz.'
    : !business.owner_id
      ? 'Örnek işletme: randevu alamaz; yalnızca web sitesinde örnek profil olarak görünür.'
      : bookable
        ? 'Müşterilere görünüyor ve randevu alabiliyor.'
        : listed
          ? 'Listelerde görünüyor ama henüz randevu alamıyor.'
          : 'Yalnızca aramada ve kendi sayfasında görünüyor; ana sayfa ve kategori sayfalarında görünmüyor.';
  const items = [
    {
      ok: readiness.services > 0,
      label: 'Aktif hizmet',
      value: readiness.services > 0 ? `${readiness.services} hizmet` : 'Yok: ana sayfada ve kategori sayfalarında görünmez',
    },
    {
      ok: readiness.staff > 0,
      label: 'Hizmete atanmış aktif çalışan',
      value: readiness.staff > 0 ? `${readiness.staff} çalışan` : 'Yok: müşteriler saat seçemez, randevu alınamaz',
    },
    {
      ok: readiness.openDays > 0,
      label: 'Açık gün',
      value: readiness.openDays > 0 ? `Haftada ${readiness.openDays} gün` : 'Yok: randevu alınamaz',
    },
  ];
  return (
    <section aria-label="Müşterilere görünürlük" className="card mb-6 p-4 sm:p-5">
      <p className={`text-sm font-medium ${bookable ? 'text-success-300' : 'text-white'}`}>{summary}</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-3">
        {items.map((item) => (
          <li key={item.label} className="flex items-start gap-2 text-xs">
            {item.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success-500" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning-500" />}
            <span>
              <span className="block text-mist-2">{item.label}</span>
              <span className={item.ok ? 'text-white' : 'text-warning-300'}>{item.value}</span>
            </span>
          </li>
        ))}
      </ul>
      {readiness.unstaffed > 0 && (
        <p className="mt-3 flex items-start gap-2 text-xs text-warning-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning-500" />
          {readiness.unstaffed} aktif hizmete hiçbir çalışan atanmamış; bu hizmetlerde müşterilere saat çıkmaz. Çalışanlar sekmesinde çalışanın verdiği hizmetleri işaretleyin.
        </p>
      )}
    </section>
  );
}

function BackLink() {
  return (
    <Link to="/yonetim/isletmeler" className="mb-4 inline-flex items-center gap-1.5 text-xs text-mist-2 transition hover:text-white">
      <ArrowLeft className="h-3.5 w-3.5" /> İşletmeler
    </Link>
  );
}
