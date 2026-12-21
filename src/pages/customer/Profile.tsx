import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Briefcase, CalendarDays, Check, ChevronRight, Heart, KeyRound, LayoutDashboard, Link2, LogOut, MapPin, Phone, ShieldCheck, User } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { isPhone } from '@/lib/validation';
import { isPhoneLoginEmail, isReservedEmail, phoneFromLoginEmail } from '@/lib/phoneLogin';
import { formatDate } from '@/lib/format';
import { useAuth } from '@/contexts/AuthContext';
import { useUserLocation } from '@/contexts/LocationContext';
import { useToast } from '@/contexts/ToastContext';
import { useT } from '@/i18n/I18nProvider';
import { Avatar, RangoSignature } from '@/components/ui/Brand';
import { Button } from '@/components/ui/Button';
import { ThemeSelect } from '@/components/ui/ThemeSelect';
import { LanguageSelect } from '@/components/ui/LanguageToggle';
import { Input, Select } from '@/components/ui/Field';
import type { Gender } from '@/lib/types';
import { WhatsAppIcon } from '@/components/WhatsAppSupport';
import { WHATSAPP_SUPPORT, whatsAppLinkProps } from '@/lib/whatsapp';
import { PrivacyPanel } from './PrivacyPanel';
import { tx } from '@/i18n/locale';
import { useAsync } from '@/lib/useAsync';
import { fetchFieldAgentMe } from '@/lib/fieldAgent';
import {
  cachedSocialProviders,
  EmailProofRequiredError,
  hasRecentEmailProof,
  linkedSocialProviders,
  linkSocialProvider,
  loadSocialProviders,
  PROVIDER_NAMES,
  socialErrorMessage,
  type SocialProvider,
} from '@/lib/socialAuth';
import { AppleLogo, GoogleLogo } from '@/components/SocialLoginButtons';
import { EmailCodeStep } from '@/components/EmailCodeStep';
import { Modal } from '@/components/ui/Modal';
import { LegalFooter } from '@/components/legal/LegalFooter';
import { isNative } from '@/lib/platform';
import { InstagramRow } from '@/components/InstagramFollow';

/**
 * "Bağlı hesaplar": which of Google / Apple can sign in to this customer account, and a "Bağla" button for the
 * others. Linking needs the same proof as on the login page: a session opened with a code e-mailed to the
 * account's address in the last 10 minutes (being signed in, even with the password, is not enough), then
 * begin_identity_link and linkIdentity. On the website the browser visits Google / Apple and comes back
 * through /giris to this page.
 */
function LinkedAccounts() {
  const { toast } = useToast();
  const { session } = useAuth();
  // Provider waiting for the e-mail code step.
  const [proofFor, setProofFor] = useState<SocialProvider | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [available, setAvailable] = useState<SocialProvider[]>(cachedSocialProviders);
  const [linked, setLinked] = useState<SocialProvider[] | null>(null);
  const [busy, setBusy] = useState<SocialProvider | null>(null);

  useEffect(() => {
    let active = true;
    void loadSocialProviders().then((list) => active && setAvailable(list));
    linkedSocialProviders()
      .then((list) => active && setLinked(list))
      .catch(() => active && setLinked([]));
    return () => {
      active = false;
    };
  }, []);

  const rows = (['apple', 'google'] as const).filter((p) => linked?.includes(p) || available.includes(p));
  if (linked === null || !rows.length) return null;
  // Only the providers listed below (the Android app offers only Google).
  const rowNames = (['google', 'apple'] as const).filter((p) => rows.includes(p)).map((p) => PROVIDER_NAMES[p]);

  const runLink = async (provider: SocialProvider) => {
    setBusy(provider);
    try {
      const result = await linkSocialProvider(provider, '/profil');
      // Website: the browser leaves for Google / Apple; stay busy until then.
      if (result === 'redirecting') return new Promise<void>(() => {});
      if (result === 'linked') {
        toast(tx(`${PROVIDER_NAMES[provider]} hesabınız bağlandı.`, `Your ${PROVIDER_NAMES[provider]} account is linked.`), 'success');
        setLinked(await linkedSocialProviders().catch(() => [...(linked ?? []), provider]));
      }
    } catch (err) {
      if (err instanceof EmailProofRequiredError) {
        setBusy(null);
        setProofFor(provider);
        return;
      }
      toast(socialErrorMessage(err, provider), 'error');
    }
    setBusy(null);
  };

  const link = (provider: SocialProvider) => {
    if (busy) return;
    // No recent e-mail code in this session: prove the address first (the database checks it again).
    if (!hasRecentEmailProof(session)) setProofFor(provider);
    else void runLink(provider);
  };

  const proofEmail = session?.user.email ?? null;

  return (
    <section className="mt-8">
      <h2 className="mb-4 text-xl font-semibold tracking-tight text-white">{tx('Bağlı hesaplar', 'Linked accounts')}</h2>
      <div className="card divide-y divide-line">
        <p className="px-6 py-4 text-xs leading-relaxed text-mist-2">
          {tx(`${rowNames.join(' veya ')} hesabınızı bağlayarak Rango’ya şifre yazmadan da giriş yapabilirsiniz.`, `Link your ${rowNames.join(' or ')} account to sign in to Rango without typing a password.`)}
        </p>
        {rows.map((provider) => {
          const isLinked = linked.includes(provider);
          return (
            <div key={provider} className="flex items-center gap-3 px-6 py-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-coal-2 text-white">
                {provider === 'apple' ? <AppleLogo className="h-4 w-4" /> : <GoogleLogo className="h-4 w-4" />}
              </span>
              <span className="flex-1 text-sm font-medium text-white">{PROVIDER_NAMES[provider]}</span>
              {isLinked ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-success-300">
                  <Check className="h-3.5 w-3.5" />
                  {tx('Bağlı', 'Linked')}
                </span>
              ) : (
                <Button size="sm" variant="outline" onClick={() => link(provider)} loading={busy === provider} disabled={busy !== null} icon={<Link2 className="h-3.5 w-3.5" />}>
                  {tx('Bağla', 'Link')}
                </Button>
              )}
            </div>
          );
        })}
      </div>
      <Modal
        open={proofFor !== null}
        onClose={() => !verifying && setProofFor(null)}
        title={tx('E-posta adresinizi doğrulayın', 'Verify your email address')}
        subtitle={tx(
          `${proofFor ? PROVIDER_NAMES[proofFor] : ''} hesabınızı bağlamadan önce bu hesabın size ait olduğunu doğrulamak için e-postanıza bir kod göndereceğiz.`,
          `Before linking your ${proofFor ? PROVIDER_NAMES[proofFor] : ''} account, we will email you a code to confirm this account is yours.`,
        )}
      >
        {proofFor && (
          <EmailCodeStep
            initialEmail={proofEmail}
            lockedEmail={!!proofEmail}
            submitLabel={tx('Doğrula ve bağla', 'Verify and link')}
            onBusyChange={setVerifying}
            onVerified={async () => {
              const provider = proofFor;
              setProofFor(null);
              await runLink(provider);
            }}
            onCancel={() => setProofFor(null)}
          />
        )}
      </Modal>
    </section>
  );
}

export default function Profile() {
  const t = useT();
  const { session, profile, refreshProfile, signOut } = useAuth();
  const { location } = useUserLocation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ full_name: '', phone: '', gender: 'unspecified' as Gender });
  const [errors, setErrors] = useState<{ full_name?: string; phone?: string }>({});
  const fieldAgent = useAsync(() => fetchFieldAgentMe().catch(() => null), [profile?.id]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) setForm({ full_name: profile.full_name, phone: profile.phone ?? '', gender: profile.gender });
  }, [profile]);

  if (!profile) return null;

  // Business owner who signed up with a mobile number: the number is the sign-in identifier and the
  // auth address is technical (src/lib/phoneLogin.ts), so it is never shown and the number is locked.
  const phoneAccount = isPhoneLoginEmail(session?.user.email);
  const loginPhone = phoneAccount ? profile.phone || phoneFromLoginEmail(session?.user.email) : null;
  const shownEmail = profile.email && !isReservedEmail(profile.email) ? profile.email : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (form.full_name.trim().length < 3) next.full_name = t.validation.name;
    if (!phoneAccount && form.phone && !isPhone(form.phone)) next.phone = t.validation.phone;
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    const changes = { full_name: form.full_name.trim(), gender: form.gender, ...(phoneAccount ? {} : { phone: form.phone.trim() || null }) };
    const { error } = await supabase.from('profiles').update(changes).eq('id', profile.id);
    setSaving(false);
    if (error) return toast(friendlyError(error), 'error');
    await refreshProfile();
    toast(t.common.saved, 'success');
  };

  const links = [
    ...(profile.role === 'customer'
      ? [
          { to: '/randevularim', label: tx('Randevularım', 'My bookings'), icon: CalendarDays },
          { to: '/favoriler', label: tx('Favorilerim', 'My favourites'), icon: Heart },
        ]
      : []),
    ...(profile.role === 'business' ? [{ to: '/isletme', label: tx('İşletme Paneli', 'Business panel (Turkish)'), icon: LayoutDashboard }] : []),
    ...(profile.role === 'admin' ? [{ to: '/yonetim', label: tx('Yönetim Paneli', 'Admin panel (Turkish)'), icon: ShieldCheck }] : []),
    ...(fieldAgent.data ? [{ to: '/saha', label: tx('Saha Paneli', 'Field panel (Turkish)'), icon: Briefcase }] : []),
    // A phone account gets no reset e-mail: /sifre-yenile lets it change its (possibly temporary) password in place.
    ...(phoneAccount ? [{ to: '/sifre-yenile', label: tx('Şifre değiştir', 'Change password'), icon: KeyRound }] : []),
    { to: '/destek', label: tx('Yardım ve Destek', 'Help & support'), icon: Phone },
    { to: '/bildirimler', label: t.nav.notifications, icon: Bell },
    { to: '/konum', label: `${tx('Konum', 'Location')} · ${location.label}`, icon: MapPin },
  ];

  return (
    <div className="mx-auto grid max-w-4xl grid-cols-1 gap-8 lg:grid-cols-[300px_minmax(0,1fr)]">
      <aside className="space-y-4">
        <div className="card-gold flex flex-col items-center p-6 text-center">
          <Avatar name={profile.full_name || 'R'} src={profile.avatar_url} size="h-20 w-20 text-2xl" />
          <p className="mt-4 text-lg font-semibold tracking-tight text-white">{profile.full_name}</p>
          {/* A long e-mail has no spaces: let it break instead of running out of the card. */}
          <p className="max-w-full text-xs text-mist-2 [overflow-wrap:anywhere]">{shownEmail ?? loginPhone ?? profile.phone}</p>
          <span className="mt-3 rounded-full border border-gold-500/40 px-3 py-1 text-[11px] text-gold-300">{t.role[profile.role]}</span>
          <p className="mt-3 text-[11px] text-mist-3">{tx('Üyelik:', 'Member since')} {formatDate(profile.created_at, { month: 'long', year: 'numeric' })}</p>
        </div>
        <nav className="card divide-y divide-line overflow-hidden">
          {links.map(({ to, label, icon: Icon }) => (
            <Fragment key={to}>
              <Link to={to} className="flex items-center gap-3 px-5 py-3.5 text-sm text-mist transition hover:bg-white/[0.03] hover:text-white">
                <Icon className="h-4 w-4 text-gold-500" />
                <span className="flex-1">{label}</span>
                <ChevronRight className="h-4 w-4 text-mist-3" />
              </Link>
              {/* The 24/7 WhatsApp line; on phones this is the only way in (the floating button is computer-only). */}
              {to === '/destek' && (
                <a {...whatsAppLinkProps()} className="flex items-center gap-3 px-5 py-3.5 text-sm text-mist transition hover:bg-white/[0.03] hover:text-white">
                  <WhatsAppIcon className="h-4 w-4 text-[#25D366]" />
                  <span className="flex-1">
                    <span className="block">{tx('WhatsApp destek hattı', 'WhatsApp support')}</span>
                    <span className="block text-xs text-mist-2">{WHATSAPP_SUPPORT.display}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-mist-3" />
                </a>
              )}
              {/* Rango's Instagram account; drawn only once a handle is set (src/lib/contact.ts). */}
              {to === '/destek' && <InstagramRow />}
            </Fragment>
          ))}
          <button
            onClick={async () => {
              await signOut();
              navigate('/giris');
            }}
            className="flex w-full items-center gap-3 px-5 py-3.5 text-sm text-error-300 transition hover:bg-error-500/5"
          >
            <LogOut className="h-4 w-4" />
            {t.nav.signOut}
          </button>
        </nav>
        <LanguageSelect />
        <ThemeSelect />
        <RangoSignature className="pt-2 text-center" />
      </aside>

      <section>
        <h1 className="mb-6 text-2xl font-semibold tracking-tight sm:text-[28px] text-white">{tx('Kişisel bilgiler', 'Personal details')}</h1>
        <form onSubmit={save} className="card space-y-5 p-6" noValidate>
          <Input label={tx('Ad Soyad', 'Full name')} name="full_name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} error={errors.full_name} icon={<User className="h-4 w-4" />} />
          {phoneAccount ? (
            <>
              {shownEmail && <Input label={tx('E-posta', 'Email')} value={shownEmail} disabled />}
              <Input
                label={tx('Giriş telefonu', 'Sign-in phone')}
                name="phone"
                type="tel"
                value={loginPhone ?? ''}
                disabled
                icon={<Phone className="h-4 w-4" />}
                hint={tx('Hesabınıza bu numarayla giriş yaparsınız; giriş numarası buradan değiştirilemez.', 'You sign in with this number; the sign-in number cannot be changed here.')}
              />
            </>
          ) : (
            <>
              <Input label={tx('E-posta', 'Email')} value={shownEmail ?? ''} disabled hint={tx('E-posta adresi değiştirilemez.', 'The email address cannot be changed.')} />
              <Input label={tx('Telefon', 'Phone')} name="phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} error={errors.phone} icon={<Phone className="h-4 w-4" />} />
            </>
          )}
          <Select label={tx('Cinsiyet', 'Gender')} value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as Gender })} hint={tx('Keşfet sayfasındaki önerileri kişiselleştirir.', 'Personalises the suggestions on the Discover page.')}>
            {(Object.keys(t.gender) as Gender[]).map((g) => <option key={g} value={g}>{t.gender[g]}</option>)}
          </Select>
          <div className="flex justify-end">
            <Button type="submit" loading={saving}>{t.common.save}</Button>
          </div>
        </form>
        {profile.role === 'customer' && <LinkedAccounts />}
        <PrivacyPanel profile={profile} />
      </section>
      {/* The app has no website footer: the legal links and the payment provider notice live here. */}
      {isNative && <LegalFooter className="lg:col-span-2" />}
    </div>
  );
}
