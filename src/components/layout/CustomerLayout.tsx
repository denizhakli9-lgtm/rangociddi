import { Suspense, useRef } from 'react';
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
import { isNative } from '@/lib/platform';
import { customerAppMainPadding, useTabBarHeight } from './tabBar';

/**
 * Header pills are drawn 40px tall in the 64px row; this ::before reaches 2px above and below them, a 44px
 * touch target (iPad) that changes nothing on screen. Side by side they keep their own widths.
 */
const tallTarget = 'relative before:absolute before:inset-x-0 before:-inset-y-0.5';
/** A link of the desktop menu: a pill that takes the calm section colour on the current page. */
const menuPill = (active: boolean) =>
  `inline-flex h-10 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[15px] text-white transition-colors ${tallTarget} ${active ? 'bg-soft font-semibold' : 'font-medium hover:bg-soft'}`;
const iconButton = 'relative flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-soft';
/**
 * In the app the header's icon buttons (language, theme, notifications) are 44px touch targets, Apple's
 * minimum, and touch each other below sm. They draw nothing until hovered, which a touch screen never does,
 * so only the spacing changes (6-8px in all, which a guest's row at 360px with 130% text still has).
 * The website keeps its 40px buttons and only gets the taller invisible target.
 */
const headerIcon = isNative ? 'min-h-11 min-w-11' : tallTarget;
const countBadge = 'flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-fg';
/**
 * Bottom tab-bar column: min-w-0 and a full-width label that truncates, so with large system text a
 * label shortens with "…" inside its own column instead of running into its neighbours (1px side
 * padding and a hair less letter spacing let "Randevular" fit whole at 130% text on a 384px phone).
 * The pressed state gives touch feedback (hover styles only apply to devices that can hover).
 */
const tabItem = 'flex min-w-0 flex-col items-center gap-1 px-px py-2.5 text-[11px] leading-[14px] transition-colors active:bg-soft';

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
  const tabBar = useRef<HTMLElement>(null);
  useTabBarHeight(tabBar);
  // A guest's header row also holds the sign-in button. In the app, on a 360px phone with large system
  // text (Android), it would run past the screen edge, so below sm its gaps and the button are a
  // little tighter there. The website keeps its row.
  const compactGuest = isNative && !session;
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
    // A short name: "Randevularım" / "My bookings" is wider than a fifth of a phone screen with large text.
    { to: '/randevularim', label: tx('Randevular', 'Bookings'), icon: CalendarDays },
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
    // relative: the clip then also covers absolutely positioned descendants. One of those past the screen
    // edge widens the page, and on Android the fixed tab bar with it (only "Keşfet" stayed in view).
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-ink">
      <header className="sticky top-0 z-40 border-b border-line bg-ink/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className={`mx-auto flex h-16 max-w-6xl items-center px-4 sm:px-6 lg:gap-7 ${compactGuest ? 'gap-3 sm:gap-4' : 'gap-4'}`}>
          {/* The 34px logo with a 44px tall touch target (the ::before), nothing drawn around it. */}
          <Link to={homePath} aria-label={tx('Rango ana sayfa', 'Rango home')} className="relative shrink-0 before:absolute before:inset-x-0 before:-inset-y-[5px]">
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
          <div className={`ml-auto flex items-center sm:gap-1 ${isNative ? 'gap-0' : 'gap-0.5'}`}>
            <Link
              to="/konum"
              aria-label={tx(`Konum: ${location.label}. Değiştir`, `Location: ${location.label}. Change`)}
              className={`hidden h-10 min-w-0 max-w-[176px] items-center gap-1.5 rounded-full px-3 text-[15px] font-medium text-white transition-colors hover:bg-soft lg:flex ${tallTarget}`}
            >
              <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">{location.label}</span>
            </Link>
            <LanguageToggle className={headerIcon} />
            <ThemeToggle className={headerIcon} />
            {session ? (
              <>
                <Link to="/bildirimler" className={`${iconButton} ${headerIcon}`} aria-label={t.nav.notifications}>
                  <Bell className="h-5 w-5" strokeWidth={1.75} />
                  {/* The same place next to the bell in the larger app button. */}
                  {unread > 0 && <span className={`absolute ${isNative ? 'right-1.5 top-1.5' : 'right-1 top-1'} ${countBadge}`}>{unread > 9 ? '9+' : unread}</span>}
                </Link>
                {/* A drawn 40px circle (tablets and desktop): the ::before adds 2px around it for a 44px target. */}
                <Link to="/profil" aria-label={t.nav.profile} className="relative ml-1 hidden h-10 w-10 items-center justify-center rounded-full bg-soft text-sm font-bold text-white transition-colors before:absolute before:-inset-0.5 hover:bg-coal-3 md:flex">
                  {(profile?.full_name || 'R').charAt(0).toLocaleUpperCase('tr-TR')}
                </Link>
              </>
            ) : (
              <Link
                to="/giris"
                className={`inline-flex h-10 items-center whitespace-nowrap rounded-full bg-primary font-semibold text-primary-fg transition-colors hover:bg-primary/90 ${tallTarget} ${compactGuest ? 'ml-1 px-3 text-sm sm:ml-1.5 sm:px-[18px] sm:text-[15px]' : 'ml-1.5 px-[18px] text-[15px]'}`}
              >
                {t.nav.signIn}
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* In the app there is no website footer below, so main itself clears the tab bar (its measured height, see tabBar.ts). */}
      <main className={`mx-auto w-full max-w-6xl flex-1 px-4 pt-6 sm:px-6 ${isNative ? customerAppMainPadding : 'pb-16'}`}>
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
      </main>

      {/* The website footer (site map, business sign-up, SEO links) is not app content; the app shows the
          legal links and the payment disclosure on the profile page. */}
      {!isNative && <SiteFooter />}

      <WhatsAppFab />
      <CityPrompt />

      <nav ref={tabBar} data-tabbar aria-label={tx('Alt menü', 'Tab bar')} className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/95 backdrop-blur-md md:hidden">
        <div className="grid grid-cols-5">
          {tabs.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `${tabItem} ${isActive || (to === homePath && isHome) ? 'font-bold text-white' : 'font-medium text-mist-2'}`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="relative shrink-0">
                    <Icon className="h-[22px] w-[22px]" strokeWidth={isActive || (to === homePath && isHome) ? 2.1 : 1.7} />
                    {to === '/randevularim' && messagesBadge && <span className="absolute -right-2.5 -top-1.5">{messagesBadge}</span>}
                  </span>
                  <span className="w-full truncate text-center tracking-[-0.01em]">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
