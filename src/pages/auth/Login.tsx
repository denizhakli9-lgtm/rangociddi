import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Link2, Lock, MessageCircle, UserRound } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchFieldAgentMe } from '@/lib/fieldAgent';
import { friendlyError } from '@/lib/errors';
import { isEmail } from '@/lib/validation';
import { isTrMobile, looksLikePhone, phoneLoginEmail } from '@/lib/phoneLogin';
import { whatsAppLinkProps } from '@/lib/whatsapp';
import { safeInternalPath } from '@/lib/safeRedirect';
import { homePathFor, useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import {
  cachedSocialProviders,
  clearLinkIntent,
  clearPendingSocial,
  finishSocialSignIn,
  isLinkRequired,
  linkedSocialProviders,
  linkSocialProvider,
  loadSocialProviders,
  noteNewSocialAccount,
  PROVIDER_NAMES,
  peekPendingSocial,
  readAuthUrlError,
  readLinkIntent,
  returnedWithSession,
  saveLinkIntent,
  socialErrorMessage,
  takePendingSocial,
  type LinkIntent,
  type SocialProvider,
} from '@/lib/socialAuth';
import { SocialLoginButtons } from '@/components/SocialLoginButtons';
import { EmailCodeStep } from '@/components/EmailCodeStep';
import { ProfileLoadError } from '@/components/layout/RequireAuth';
import { Input } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { PageLoader } from '@/components/ui/Feedback';
import { useT } from '@/i18n/I18nProvider';
import type { Profile } from '@/lib/types';
import { AuthShell } from './AuthShell';
import { tx } from '@/i18n/locale';

export default function Login() {
  const t = useT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = safeInternalPath(params.get('sonra'));
  const { toast } = useToast();
  // A Google / Apple sign-in found an existing account with the same e-mail: the person proves the address
  // with an e-mailed code (a password is no proof), and the provider is linked right after (never silently).
  const [linkIntent, setLinkIntent] = useState<LinkIntent | null>(readLinkIntent);
  // E-mail address, or the mobile number of a business account that signed up by phone.
  const [identifier, setIdentifier] = useState(() => linkIntent?.email ?? '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);
  const { session, profile: authProfile, loading: authLoading, refreshProfile } = useAuth();
  // Website: back from Google / Apple with a session in the URL (finished below), or with an error.
  const [returning] = useState(() => returnedWithSession() && !!peekPendingSocial());
  const [urlError] = useState(readAuthUrlError);
  const [socialBusy, setSocialBusy] = useState(false);
  // From the code check until the link has finished: the code signs the person in, which must not
  // trigger the "already signed in" redirect below.
  const [linking, setLinking] = useState(false);
  const [finishing, setFinishing] = useState(false);
  // Where a signed-in visitor goes when a website link attempt came back with an error.
  const [afterLinkError, setAfterLinkError] = useState<string | null>(null);
  const urlHandled = useRef(false);
  const finishStarted = useRef(false);
  // The providers SocialLoginButtons shows on this device (the Android app offers only Google), so the
  // business-owner hint names only buttons that are on the screen. Same cached request as the buttons.
  const [providers, setProviders] = useState<SocialProvider[]>(cachedSocialProviders);
  useEffect(() => {
    let active = true;
    void loadSocialProviders().then((list) => active && setProviders(list));
    return () => {
      active = false;
    };
  }, []);
  const providerNames = (['google', 'apple'] as const).filter((p) => providers.includes(p)).map((p) => PROVIDER_NAMES[p]);

  const linkedText = (provider: SocialProvider) =>
    tx(`${PROVIDER_NAMES[provider]} hesabınız bağlandı. Artık ${PROVIDER_NAMES[provider]} ile de giriş yapabilirsiniz.`, `Your ${PROVIDER_NAMES[provider]} account is linked. You can now also sign in with ${PROVIDER_NAMES[provider]}.`);

  const showLinkIntent = (intent: LinkIntent) => {
    setLinkIntent(intent);
    if (intent.email) setIdentifier(intent.email);
    setPassword('');
    setErrors({});
    setFormError('');
  };

  const cancelLink = () => {
    clearLinkIntent();
    setLinkIntent(null);
  };

  // An error the provider or Supabase Auth put in the address (#error_description=…), e.g. the database
  // refusing to attach a Google account to an existing password account.
  useEffect(() => {
    if (urlHandled.current) return;
    urlHandled.current = true;
    // A website redirect that did not come back with a session is over (back button, closed tab…).
    if (!returnedWithSession() && !urlError) clearPendingSocial();
    if (!urlError) return;
    const pending = takePendingSocial();
    const err = { message: urlError.message, code: urlError.code || urlError.error };
    // A clean address again, keeping the return path (e.g. the booking) the redirect carried in storage,
    // so the password form, the Register link and a second try still return there.
    const keep = redirect ?? pending?.next ?? (pending?.mode === 'link' ? '/profil' : null);
    navigate(`/giris${keep ? `?sonra=${encodeURIComponent(keep)}` : ''}`, { replace: true });
    if (pending?.mode === 'link') {
      // Still signed in: say what went wrong and continue where the person was.
      toast(socialErrorMessage(err, pending.provider), 'error');
      setAfterLinkError(pending.next ?? '/profil');
    } else if (pending && isLinkRequired(err)) {
      showLinkIntent(saveLinkIntent(pending.provider, pending.next, null));
    } else if (pending) {
      setFormError(socialErrorMessage(err, pending.provider));
    } else {
      setFormError(friendlyError(err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Website: the session from Google / Apple is in; record consent, keep the Apple token, go on.
  useEffect(() => {
    if (!returning || finishStarted.current || authLoading || !session || !authProfile) return;
    finishStarted.current = true;
    setFinishing(true);
    void (async () => {
      const pending = takePendingSocial();
      let next = redirect ?? pending?.next ?? null;
      if (pending) {
        // The session supabase-js stored from the URL still carries Apple's refresh token (website flow).
        const { data } = await supabase.auth.getSession();
        const current = data.session ?? session;
        let changed = false;
        if (pending.mode === 'link') {
          const linked = await linkedSocialProviders().catch(() => [] as SocialProvider[]);
          if (linked.includes(pending.provider)) {
            changed = await finishSocialSignIn(current, pending.provider);
            toast(linkedText(pending.provider), 'success');
          }
          next ??= '/profil';
        } else {
          noteNewSocialAccount(current, pending.provider, next);
          changed = await finishSocialSignIn(current, pending.provider);
        }
        if (changed) await refreshProfile();
      }
      let home = homePathFor(authProfile);
      if (!next && home === '/kesfet' && (await fetchFieldAgentMe().catch(() => null))) home = '/saha';
      navigate(next ?? home, { replace: true });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returning, authLoading, session, authProfile]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    const byPhone = looksLikePhone(identifier);
    if (byPhone ? !isTrMobile(identifier) : !isEmail(identifier)) next.identifier = t.validation.loginId;
    if (!password) next.password = t.validation.required;
    setErrors(next);
    setFormError('');
    if (Object.keys(next).length) return;

    setLoading(true);
    clearPendingSocial();
    const email = byPhone ? phoneLoginEmail(identifier) : identifier.trim().toLowerCase();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      setLoading(false);
      setFormError(
        byPhone && /invalid login credentials/i.test(error?.message ?? '')
          ? tx('Telefon numarası veya şifre hatalı. Telefonla giriş yalnızca telefon numarasıyla kaydolan işletme hesaplarında geçerlidir; e-postayla kaydolduysanız e-posta adresinizi girin.', 'Incorrect phone number or password. Phone sign-in only works for business accounts created with a phone number; if you signed up with email, enter your email address.')
          : friendlyError(error),
      );
      return;
    }
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
    // A plain password sign-in links nothing (a password is no proof of the e-mail); drop a pending link.
    const target = redirect ?? linkIntent?.next ?? null;
    clearLinkIntent();
    let home = homePathFor(profile as Profile | null);
    // Field agents have ordinary customer accounts; send them to their own panel.
    if (!target && home === '/kesfet' && (await fetchFieldAgentMe().catch(() => null))) home = '/saha';
    setLoading(false);
    navigate(target ?? home, { replace: true });
  };

  // The e-mailed code was right: the session now belongs to the account with that address (amr "otp").
  // Link the Google / Apple account that was refused a moment ago, then continue.
  const completeLink = async () => {
    const intent = linkIntent;
    if (!intent) return;
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    const { data: profile } = userId ? await supabase.from('profiles').select('role').eq('id', userId).maybeSingle() : { data: null };
    const target = redirect ?? intent.next ?? null;
    clearLinkIntent();
    if (profile?.role !== 'customer') {
      // Google / Apple are for customer accounts only (begin_identity_link refuses the others).
      toast(socialErrorMessage({ message: 'VEYRA_CUSTOMER_ONLY' }, intent.provider), 'error');
    } else {
      try {
        const result = await linkSocialProvider(intent.provider, target);
        // Website: the browser leaves for Google / Apple and comes back to this page; stay busy until then.
        if (result === 'redirecting') return new Promise<void>(() => {});
        if (result === 'linked') toast(linkedText(intent.provider), 'success');
        else toast(tx('Hesap bağlama iptal edildi. Dilediğinizde Profil → Bağlı hesaplar bölümünden bağlayabilirsiniz.', 'Linking was cancelled. You can link it any time under Profile → Linked accounts.'), 'info');
      } catch (err) {
        toast(socialErrorMessage(err, intent.provider), 'error');
      }
    }
    setLinkIntent(null);
    let home = homePathFor(profile as Profile | null);
    if (!target && home === '/kesfet' && (await fetchFieldAgentMe().catch(() => null))) home = '/saha';
    navigate(target ?? home, { replace: true });
  };

  // Back from Google / Apple: wait for the session and finish (effect above) instead of showing the form.
  if (returning && !finishing && !authLoading && session && !authProfile) return <ProfileLoadError />;
  if (finishing || (returning && (authLoading || session))) return <PageLoader />;
  // Already signed in (e.g. arriving from an e-mail confirmation link, which
  // auth-js turns into a session): skip the form. `!loading` / `!socialBusy` keep
  // this from racing the navigate in submit() and in the native Google / Apple flow.
  if (!loading && !socialBusy && !linking) {
    if (!authLoading && session && authProfile) return <Navigate to={redirect ?? afterLinkError ?? homePathFor(authProfile)} replace />;
    // The stored session is still being read; avoid flashing the form at a signed-in user.
    if (authLoading) return <PageLoader />;
  }

  return (
    <AuthShell eyebrow={tx('Tekrar hoş geldiniz', 'Welcome back')} title={tx('Giriş yap', 'Sign in')} subtitle={tx('Randevularınızı yönetmek için hesabınıza giriş yapın.', 'Sign in to your account to manage your bookings.')}>
      {linkIntent ? (
        <div className="mb-6 rounded-2xl border border-gold-500/40 bg-gold-500/10 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-white">
            <Link2 className="h-4 w-4 text-gold-400" />
            {tx(`${PROVIDER_NAMES[linkIntent.provider]} hesabınızı bağlayın`, `Link your ${PROVIDER_NAMES[linkIntent.provider]} account`)}
          </p>
          <p className="mb-4 mt-1.5 text-sm leading-relaxed text-mist">{t.errors.VEYRA_IDENTITY_LINK_REQUIRED}</p>
          <EmailCodeStep
            initialEmail={linkIntent.email}
            submitLabel={tx('Doğrula ve bağla', 'Verify and link')}
            onVerified={completeLink}
            onBusyChange={setLinking}
            onCancel={cancelLink}
          />
          <p className="mt-4 border-t border-gold-500/20 pt-3 text-xs leading-relaxed text-mist-2">
            {tx('Hesapları bağlamadan giriş yapmak isterseniz aşağıdan şifrenizle de giriş yapabilirsiniz.', 'To sign in without linking, you can also use your password below.')}
          </p>
        </div>
      ) : (
        <SocialLoginButtons
          next={redirect}
          onSignedIn={(path) => navigate(path, { replace: true })}
          onLinkRequired={showLinkIntent}
          onError={setFormError}
          onBusyChange={setSocialBusy}
          hint={{
            title: tx('İşletme sahibi misiniz?', 'Own a business?'),
            text: tx(
              `${providerNames.join(' ve ')} ile giriş yeni bir müşteri hesabı açar, işletme hesabına girmez. İşletme hesabınıza aşağıdan telefon numaranız veya e-postanız ve şifrenizle girin.`,
              `${providerNames.join(' and ')} sign-in opens a new customer account, not your business account. Sign in to your business account below with your phone number or email and your password.`,
            ),
          }}
          divider={tx('veya', 'or')}
          className="mb-6"
        />
      )}
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Input
          label={tx('E-posta veya telefon', 'Email or phone')}
          name="username"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          error={errors.identifier}
          icon={<UserRound className="h-4 w-4" />}
          placeholder={tx('ornek@eposta.com veya 05XX XXX XX XX', 'you@example.com or 05XX XXX XX XX')}
        />
        <div>
          <Input label={tx('Şifre', 'Password')} name="password" type="password" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} icon={<Lock className="h-4 w-4" />} placeholder="••••••••" />
          {/* min-h-11: a thumb-sized target; -mr-2 / px-2 keep the text lined up with the field's edge. */}
          <div className="mt-1 text-right">
            <Link to="/sifremi-unuttum" className="-mr-2 inline-flex min-h-11 items-center px-2 text-xs font-medium text-mist transition hover:text-gold-300">
              {tx('Şifremi unuttum', 'Forgot password')}
            </Link>
          </div>
        </div>
        {formError && <p className="rounded-xl border border-error-500/30 bg-error-500/10 px-4 py-3 text-sm text-error-300">{formError}</p>}
        <Button type="submit" size="lg" full loading={loading}>
          {tx('Giriş yap', 'Sign in')}
        </Button>
      </form>
      {/* The links below are at least 44px tall and kept apart, so a thumb does not hit the wrong one. */}
      <p className="mt-6 text-center text-sm text-mist">
        {tx('Hesabınız yok mu?', 'No account yet?')}{' '}
        <Link to={`/kayit${redirect ? `?sonra=${encodeURIComponent(redirect)}` : ''}`} className="inline-flex min-h-11 items-center font-semibold text-gold-400 hover:text-gold-300">
          {tx('Hemen kaydolun', 'Sign up now')}
        </Link>
      </p>
      <div className="mt-2 flex flex-col items-center gap-2 text-center text-xs text-mist-2">
        <a {...whatsAppLinkProps(tx('Merhaba, Rango hesabıma giriş yapamıyorum.', 'Hello, I cannot sign in to my Rango account.'))} className="inline-flex min-h-11 items-center justify-center px-2 hover:text-white">
          {/* The icon flows with the text, so a wrapped line stays centred under it with large text. */}
          <span>
            <MessageCircle className="mr-1 inline h-3.5 w-3.5 align-[-0.2em]" />
            {tx('Giriş yapamıyor musunuz? WhatsApp’tan yazın', 'Cannot sign in? Message us on WhatsApp')}
          </span>
        </a>
        <Link to="/kesfet" className="inline-flex min-h-11 items-center justify-center px-2 hover:text-white">{tx('Giriş yapmadan keşfetmeye devam et', 'Continue browsing without signing in')}</Link>
      </div>
    </AuthShell>
  );
}
