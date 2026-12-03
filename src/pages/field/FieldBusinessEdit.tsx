import { useCallback } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { ArrowLeft, Clock, ExternalLink, Images, Info, Scissors, Store, Users } from 'lucide-react';
import { BusinessStatusBadge } from '@/components/ui/Badge';
import { EmptyState, ErrorState, SkeletonList } from '@/components/ui/Feedback';
import { useAsync } from '@/lib/useAsync';
import { useAuth } from '@/contexts/AuthContext';
import { fetchFieldAgentBusiness } from '@/lib/fieldAgent';
import { newTabClick } from '@/lib/platform';
import { useActiveTabIntoView } from '@/lib/useActiveTabIntoView';
import { OwnerContext } from '@/pages/owner/OwnerContext';
import Services from '@/pages/owner/Services';
import Employees from '@/pages/owner/Employees';
import Hours from '@/pages/owner/Hours';
import BusinessProfile from '@/pages/owner/BusinessProfile';
import BusinessPhotos from '@/pages/owner/BusinessPhotos';
import { useField } from './FieldContext';

const TABS = [
  { to: '', label: 'Hizmetler ve fiyatlar', icon: Scissors, end: true },
  { to: 'calisanlar', label: 'Çalışanlar', icon: Users },
  { to: 'saatler', label: 'Çalışma saatleri', icon: Clock },
  { to: 'profil', label: 'Profil', icon: Store },
  { to: 'fotograflar', label: 'Fotoğraflar', icon: Images },
];

/**
 * A field agent fills in a business they brought in: the owner's own service, staff, hours and
 * profile screens, run for that business, and the Fotoğraflar tab (logo, cover, gallery). The
 * database decides what the agent may change.
 */
export default function FieldBusinessEdit() {
  const { id = '' } = useParams();
  const { profile } = useAuth();
  const agentId = profile?.id ?? '';
  const { reload: reloadList } = useField();
  const { data: business, loading, error, reload } = useAsync(() => fetchFieldAgentBusiness(id, agentId), [id, agentId]);

  // Setup gaps on "İşletmelerim" follow the agent's changes.
  const refresh = useCallback(async () => {
    await Promise.all([reload(), reloadList()]);
  }, [reload, reloadList]);

  const tabsRef = useActiveTabIntoView<HTMLElement>(!!business && business.status !== 'suspended' && !!business.owner_id);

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
        <EmptyState
          icon={<Store className="h-6 w-6" />}
          title="İşletme bulunamadı"
          text="Bu işletme size bağlı değil veya artık başka bir temsilciye aktarılmış."
        />
      </div>
    );
  }

  const base = `/saha/isletmeler/${business.id}`;

  return (
    <div>
      <BackLink />
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {/* Not a heading: each section below has its own page title. */}
          <p className="truncate text-xl font-semibold tracking-tight text-white sm:text-2xl">{business.name}</p>
          <p className="text-xs text-mist-2">
            {business.district}
            {business.city ? `, ${business.city}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BusinessStatusBadge status={business.status} />
          {business.status === 'approved' && (
            <Link to={`/i/${business.slug}`} target="_blank" onClick={newTabClick(`/i/${business.slug}`)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs text-white transition hover:border-white/30">
              <ExternalLink className="h-3.5 w-3.5 text-gold-400" /> Sayfayı gör
            </Link>
          )}
        </div>
      </div>

      {/* Same rule as the database: suspended or ownerless businesses stay with admins. */}
      {business.status === 'suspended' || !business.owner_id ? (
        <EmptyState
          icon={<Info className="h-6 w-6" />}
          title={business.status === 'suspended' ? 'Bu işletme askıya alınmış' : 'Bu işletmenin sahibi yok'}
          text="Bu işletmenin bilgilerini yalnızca Rango yöneticileri değiştirebilir."
        />
      ) : (
        <>
          <div className="mb-6 flex gap-3 rounded-2xl border border-gold-500/25 bg-gold-500/5 p-4 text-xs leading-relaxed text-mist">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" />
            <p>
              Bu işletmenin hizmet, fiyat, çalışan, çalışma saati, profil bilgilerini ve fotoğraflarını sahibi adına giriyorsunuz. Değişiklikler hemen yayına yansır ve işletme sahibine bildirim gider.
              Kapora, iptal süresi, ödeme hesabı ve randevular yalnızca işletme sahibindedir.
            </p>
          </div>

          <nav ref={tabsRef} aria-label="Düzenleme bölümleri" className="no-scrollbar mb-6 flex gap-1 overflow-x-auto rounded-xl border border-line bg-coal-2 p-1">
            {TABS.map((t) => (
              <NavLink
                key={t.label}
                to={t.to ? `${base}/${t.to}` : base}
                end={t.end}
                className={({ isActive }) =>
                  `flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors ${isActive ? 'bg-primary text-primary-fg' : 'text-mist hover:text-white'}`
                }
              >
                <t.icon className="h-3.5 w-3.5" /> {t.label}
              </NavLink>
            ))}
          </nav>

          {/* key: a different business starts from a fresh form, not the previous one's state. */}
          <OwnerContext.Provider key={business.id} value={{ business, reload: refresh, actor: 'field' }}>
            <Routes>
              <Route index element={<Services />} />
              <Route path="calisanlar" element={<Employees />} />
              <Route path="saatler" element={<Hours />} />
              <Route path="profil" element={<BusinessProfile />} />
              <Route path="fotograflar" element={<BusinessPhotos />} />
              <Route path="*" element={<Navigate to={base} replace />} />
            </Routes>
          </OwnerContext.Provider>
        </>
      )}
    </div>
  );
}

function BackLink() {
  return (
    <Link to="/saha/isletmeler" className="mb-4 inline-flex items-center gap-1.5 text-xs text-mist-2 transition hover:text-white">
      <ArrowLeft className="h-3.5 w-3.5" /> İşletmelerim
    </Link>
  );
}
