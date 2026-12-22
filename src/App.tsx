import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CustomerLayout } from '@/components/layout/CustomerLayout';
import { ProfileLoadError, RequireAuth } from '@/components/layout/RequireAuth';
import { PageLoader } from '@/components/ui/Feedback';
import { ScrollToTop } from '@/components/ScrollToTop';
import { CookieNotice } from '@/components/legal/CookieNotice';
import { NewSocialAccountNotice } from '@/components/NewSocialAccountNotice';
import { PushSync } from '@/components/PushSync';
import { maintenanceActive } from '@/lib/maintenance';
import { isNative, openedFromApp } from '@/lib/platform';
import { lazyPage } from '@/lib/lazyPage';
import { homePathFor, useAuth } from '@/contexts/AuthContext';
import { RouteSeo } from '@/lib/seo/useSeo';
import { CITIES } from '@/lib/seo/places';
import Splash from '@/pages/Splash';
import Login from '@/pages/auth/Login';
import Home from '@/pages/customer/Home';

const Onboarding = lazy(() => import('@/pages/Onboarding'));
const Register = lazy(() => import('@/pages/auth/Register'));
const ForgotPassword = lazy(() => import('@/pages/auth/ForgotPassword'));
const ResetPassword = lazy(() => import('@/pages/auth/ResetPassword'));
const LocationSelect = lazy(() => import('@/pages/customer/LocationSelect'));
const SearchPage = lazyPage(() => import('@/pages/customer/Search'), /^\/ara\/?$/);
const Categories = lazyPage(() => import('@/pages/customer/Categories'), /^\/kategoriler\/?$/);
const BusinessDetail = lazyPage(() => import('@/pages/customer/BusinessDetail'), /^\/i\/[^/]+\/?$/);
const BookingWizard = lazy(() => import('@/pages/customer/booking/BookingWizard'));
const Payment = lazy(() => import('@/pages/customer/booking/Payment'));
const Confirmation = lazy(() => import('@/pages/customer/booking/Confirmation'));
const Appointments = lazy(() => import('@/pages/customer/Appointments'));
const AppointmentDetail = lazy(() => import('@/pages/customer/AppointmentDetail'));
const Favorites = lazy(() => import('@/pages/customer/Favorites'));
const Profile = lazy(() => import('@/pages/customer/Profile'));
const SupportCenter = lazy(() => import('@/pages/support/SupportCenter'));
const Notifications = lazy(() => import('@/pages/Notifications'));
const LegalPage = lazyPage(() => import('@/pages/legal/LegalPage'), /^\/yasal\//);
const Landing = lazyPage(() => import('@/pages/customer/Landing'), new RegExp(`^/(?:${CITIES.map((c) => c.slug).join('|')})(?:/|$)`));
const Faq = lazyPage(() => import('@/pages/Faq'), /^\/sss\/?$/);
const ForBusiness = lazyPage(() => import('@/pages/ForBusiness'), /^\/isletmeler-icin\/?$/);

const OwnerArea = lazy(() => import('@/pages/owner/OwnerArea'));
const AdminArea = lazy(() => import('@/pages/admin/AdminArea'));
const AdminSetup = lazy(() => import('@/pages/admin/AdminSetup'));
const FieldArea = lazy(() => import('@/pages/field/FieldArea'));
const Maintenance = lazy(() => import('@/pages/Maintenance'));
// Unlinked page that shows the new look's tokens and sector components (TEMA-REHBERI.md).

/** True when the site was opened through a password-recovery link (read before the auth client tidies the address). */
const OPENED_WITH_RECOVERY = /type=recovery/.test(window.location.hash);

/**
 * The website's home page. The mobile app starts with the splash screen and the welcome
 * slides; on the web "/" shows the home page itself, without a redirect, because it is the
 * address search engines index and most visitors land on.
 *
 * It is used for both "/" and "/kesfet", so moving between the two addresses keeps the page
 * mounted. What the old splash screen decided happens only when the site is opened at "/".
 */
function WebHome() {
  const location = useLocation();
  const { session, profile, loading } = useAuth();
  if (location.pathname === '/') {
    // `key` is "default" only for the address the site was opened with.
    if (OPENED_WITH_RECOVERY && location.key === 'default') return <Navigate to="/sifre-yenile" replace />;
    // Signed in, but the profile could not be read: offer retry / sign-out.
    if (!loading && session && !profile) return <ProfileLoadError />;
    // Business owners and admins continue to their own panel.
    if (!loading && profile && homePathFor(profile) !== '/kesfet') return <Navigate to={homePathFor(profile)} replace />;
  }
  return maintenanceActive ? <Maintenance /> : <Home />;
}

/**
 * The addresses maintenance mode closes: the pages that present Rango (home, search, categories,
 * city pages, FAQ, the page for businesses). Everything a customer or a business needs for a
 * booking that exists or a link that was shared stays open: sign-in, a business's own page and
 * booking, a customer's bookings, the business, admin and field panels, the legal texts.
 */
const CLOSED_IN_MAINTENANCE = ['/', '/kesfet', '/konum', '/ara', '/kategoriler', '/sss', '/isletmeler-icin', ...CITIES.map((city) => `/${city.slug}/:first?/:second?`)];

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <RouteSeo />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          {isNative && <Route path="/" element={<Splash />} />}
          <Route path="/hosgeldin" element={<Onboarding />} />
          <Route path="/giris" element={<Login />} />
          <Route path="/kayit" element={<Register />} />
          <Route path="/sifremi-unuttum" element={<ForgotPassword />} />
          <Route path="/sifre-yenile" element={<ResetPassword />} />

          {/* Maintenance mode (website only): the notice takes the place of the closed pages, without the site's header and footer. */}
          {maintenanceActive &&
            CLOSED_IN_MAINTENANCE.map((path) => <Route key={path} path={path} element={path === '/' || path === '/kesfet' ? <WebHome /> : <Maintenance />} />)}

          <Route element={<CustomerLayout />}>
            {!maintenanceActive && (
              <>
                {!isNative && <Route path="/" element={<WebHome />} />}
                <Route path="/kesfet" element={isNative ? <Home /> : <WebHome />} />
                <Route path="/konum" element={<LocationSelect />} />
                <Route path="/ara" element={<SearchPage />} />
                <Route path="/kategoriler" element={<Categories />} />
                <Route path="/sss" element={<Faq />} />
                <Route path="/isletmeler-icin" element={<ForBusiness />} />
                {/* City, district and category pages: /izmir, /izmir/kuafor, /izmir/karsiyaka, /izmir/karsiyaka/berber */}
                {CITIES.map((city) => (
                  <Route key={city.slug} path={`/${city.slug}/:first?/:second?`} element={<Landing />} />
                ))}
              </>
            )}
            <Route path="/i/:slug" element={<BusinessDetail />} />
            <Route path="/i/:slug/randevu" element={<RequireAuth roles={['customer']} allowGuest><BookingWizard /></RequireAuth>} />
            <Route path="/odeme/:id" element={<RequireAuth roles={['customer']}><Payment /></RequireAuth>} />
            <Route path="/onay/:id" element={<RequireAuth roles={['customer']}><Confirmation /></RequireAuth>} />
            <Route path="/randevularim" element={<RequireAuth roles={['customer']}><Appointments /></RequireAuth>} />
            <Route path="/randevularim/:id" element={<RequireAuth roles={['customer']}><AppointmentDetail /></RequireAuth>} />
            <Route path="/favoriler" element={<RequireAuth roles={['customer']}><Favorites /></RequireAuth>} />
            <Route path="/destek" element={<RequireAuth><SupportCenter /></RequireAuth>} />
            <Route path="/profil" element={<RequireAuth><Profile /></RequireAuth>} />
            <Route path="/bildirimler" element={<RequireAuth><Notifications /></RequireAuth>} />
            <Route path="/yasal" element={<Navigate to="/yasal/aydinlatma-metni" replace />} />
            <Route path="/yasal/:slug" element={<LegalPage />} />
          </Route>

          <Route path="/isletme/*" element={<RequireAuth roles={['business']}><OwnerArea /></RequireAuth>} />
          {/* First-admin setup is a one-time website task; the store apps do not offer it. */}
          {!isNative && <Route path="/yonetim/kurulum" element={<RequireAuth><AdminSetup /></RequireAuth>} />}
          <Route path="/yonetim/destek-ekibi" element={<RequireAuth><div className="min-h-screen bg-ink p-4 pt-[calc(1rem+env(safe-area-inset-top))] sm:p-8 sm:pt-[calc(2rem+env(safe-area-inset-top))]"><SupportCenter workspace /></div></RequireAuth>} />
          <Route path="/yonetim/*" element={<RequireAuth roles={['admin']}><AdminArea /></RequireAuth>} />
          {/* Field agents are ordinary accounts listed in field_agents; FieldArea checks membership itself. */}
          <Route path="/saha/*" element={<RequireAuth><FieldArea /></RequireAuth>} />
          <Route path="*" element={<Navigate to="/kesfet" replace />} />
        </Routes>
      </Suspense>
      {/* Website only, and not on site pages the app opens in its in-app browser sheet. The app stores
          nothing but the session and the user's choices on the device (strictly necessary, no tracking),
          which the privacy notice and cookie policy pages explain. A cookie banner in the app made
          App Review assume tracking (guideline 5.1.2(i), Dec 2026). */}
      {!isNative && !openedFromApp && <CookieNotice />}
      {/* Once, after a Google / Apple sign-in opened a new customer account (a business owner may have meant their business account). */}
      <NewSocialAccountNotice />
      <PushSync />
    </BrowserRouter>
  );
}
