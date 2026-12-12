import { Suspense } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Bell, CalendarDays, Compass, Heart, MapPin, Search, User } from 'lucide-react';
import { Logo } from '@/components/ui/Brand';
import { PageLoader } from '@/components/ui/Feedback';
import { SiteFooter } from '@/components/legal/LegalFooter';
import { SectorsMenu } from './SectorsMenu';
import { WhatsAppFab } from '@/components/WhatsAppSupport';
import { CityPrompt } from '@/components/location/CityPrompt';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { LanguageToggle } from '@/components/ui/LanguageToggle';
import { useAuth } from '@/contexts/AuthContext';
import { useUserLocation } from '@/contexts/LocationContext';
import { useUnreadCount } from '@/lib/useUnreadCount';
import { useUnreadCounts } from '@/lib/appointmentMessages';
import { useT } from '@/i18n/I18nProvider';
import { useHomePath } from '@/lib/homePath';
import { tx } from '@/i18n/locale';

/** A link of the desktop menu: a pill that takes the calm section colour on the current page. */
const menuPill = (active: boolean) =>
  `inline-flex h-10 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[15px] text-white transition-colors ${active ? 'bg-soft font-semibold' : 'font-medium hover:bg-soft'}`;
const iconButton = 'relative flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-soft';
const countBadge = 'flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-fg';

export function CustomerLayout() {
  const t = useT();
  const { pathname } = useLocation();
  const homePath = useHomePath();
  // On the website the home page also lives at "/".
  const isHome = pathname === '/kesfet' || pathname === '/';
  const { session, profile } = useAuth();
  const { location } = useUserLocation();
  const unread = useUnreadCount();
  // Unread booking messages, shown on "Randevularım" (customers only).
  const { counts: messageCounts } = useUnreadCounts('customer', !!session && profile?.role === 'customer');
  const unreadMessages = Array.from(messageCounts.values()).reduce((sum, n) => sum + n, 0);
  const messagesBadge = unreadMessages > 0 ? (
    <span
      className={countBadge}
      aria-label={tx(`${unreadMessages} okunmamış mesaj`, `${unreadMessages} unread messages`)}
    >
      {unreadMessages > 9 ? '9+' : unreadMessages}
    </span>
  ) : null;

  const tabs = [
    { to: homePath, label: t.nav.home, icon: Compass },
    { to: '/ara', label: t.nav.search, icon: Search },
    { to: '/randevularim', label: t.nav.appointments, icon: CalendarDays },
    { to: '/favoriler', label: t.nav.favorites, icon: Heart },
    { to: '/profil', label: t.nav.profile, icon: User },
  ];

  // Desktop menu: visitors see what the site offers (after "Sektörler"); signed-in customers see their own pages.
  const menu = session
    ? [
        { to: homePath, label: t.nav.home },
        { to: '/ara', label: t.nav.search },
        { to: '/randevularim', label: t.nav.appointments },
        { to: '/favoriler', label: t.nav.favorites },
      ]
    : [
        { to: '/isletmeler-icin', label: tx('İşletmeler için', 'For businesses') },
        { to: '/sss', label: tx('Yardım', 'Help') },
      ];

  return (
    // overflow-x-clip: page-wide bands (`.bleed`) are sized with 100vw, which includes the scrollbar.
    <div className="flex min-h-screen flex-col overflow-x-clip bg-ink">
      <header className="sticky top-0 z-40 border-b border-line bg-ink/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6 lg:gap-7">
          <Link to={homePath} aria-label={tx('Rango ana sayfa', 'Rango home')} className="shrink-0">
            <Logo size="sm" />
          </Link>
          <nav aria-label={tx('Ana menü', 'Main menu')} className="hidden items-center gap-0.5 md:flex">
            {!session && <SectorsMenu className={menuPill} />}
            {menu.map((item) => (
              <NavLink key={item.to} to={item.to} className={({ isActive }) => menuPill(isActive || (item.to === homePath && isHome))}>
                {item.label}
                {item.to === '/randevularim' && messagesBadge && <span className="ml-0.5">{messagesBadge}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
            <Link
              to="/konum"
              aria-label={tx(`Konum: ${location.label}. Değiştir`, `Location: ${location.label}. Change`)}
              className="hidden h-10 min-w-0 max-w-[176px] items-center gap-1.5 rounded-full px-3 text-[15px] font-medium text-white transition-colors hover:bg-soft lg:flex"
            >
              <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">{location.label}</span>
            </Link>
            <LanguageToggle />
            <ThemeToggle />
            {session ? (
              <>
                <Link to="/bildirimler" className={iconButton} aria-label={t.nav.notifications}>
                  <Bell className="h-5 w-5" strokeWidth={1.75} />
                  {unread > 0 && <span className={`absolute right-1 top-1 ${countBadge}`}>{unread > 9 ? '9+' : unread}</span>}
                </Link>
                <Link to="/profil" aria-label={t.nav.profile} className="ml-1 hidden h-10 w-10 items-center justify-center rounded-full bg-soft text-sm font-bold text-white transition-colors hover:bg-coal-3 md:flex">
                  {(profile?.full_name || 'R').charAt(0).toLocaleUpperCase('tr-TR')}
                </Link>
              </>
            ) : (
              <Link to="/giris" className="ml-1.5 inline-flex h-10 items-center whitespace-nowrap rounded-full bg-primary px-[18px] text-[15px] font-semibold text-primary-fg transition-colors hover:bg-primary/90">
                {t.nav.signIn}
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-6 sm:px-6">
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
      </main>

      <SiteFooter />

      <WhatsAppFab />
      <CityPrompt />

      <nav data-tabbar aria-label={tx('Alt menü', 'Tab bar')} className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/95 backdrop-blur-md md:hidden">
        <div className="grid grid-cols-5">
          {tabs.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex flex-col items-center gap-1 py-2.5 text-[11px] leading-[14px] transition-colors ${isActive || (to === homePath && isHome) ? 'font-bold text-white' : 'font-medium text-mist-2'}`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="relative">
                    <Icon className="h-[22px] w-[22px]" strokeWidth={isActive || (to === homePath && isHome) ? 2.1 : 1.7} />
                    {to === '/randevularim' && messagesBadge && <span className="absolute -right-2.5 -top-1.5">{messagesBadge}</span>}
                  </span>
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
