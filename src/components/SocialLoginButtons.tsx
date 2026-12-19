import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Store } from 'lucide-react';
import {
  cachedSocialProviders,
  finishSocialSignIn,
  LinkRequiredError,
  loadSocialProviders,
  nativeSocialSignIn,
  noteNewSocialAccount,
  saveLinkIntent,
  SocialCancelledError,
  socialDestination,
  socialErrorMessage,
  socialIsNative,
  startWebSocialSignIn,
  type LinkIntent,
  type SocialProvider,
} from '@/lib/socialAuth';
import { legalPath } from '@/lib/legal';
import { newTabClick } from '@/lib/platform';
import { tx } from '@/i18n/locale';

/** Apple's logo, drawn in the button's text colour (Apple: black or white only). */
export function AppleLogo({ className = 'h-[18px] w-[18px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 814 1000" aria-hidden="true" className={className} fill="currentColor">
      <path d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76.5 0-103.7 40.8-165.9 40.8s-105.6-57-155.5-127C46.7 790.7 0 663 0 541.8c0-194.4 126.4-297.5 250.8-297.5 66.1 0 121.2 43.4 162.7 43.4 39.5 0 101.1-46 176.3-46 28.5 0 130.9 2.6 198.3 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z" />
    </svg>
  );
}

/** Google's standard four-colour "G" (never recoloured, per Google's branding guidelines). */
export function GoogleLogo({ className = 'h-[18px] w-[18px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={className}>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/**
 * Brand-conformant button styles. Apple: solid black on the light theme, solid white on the dark theme
 * (Human Interface Guidelines, "Sign in with Apple"). Google: the light (#FFF / #747775 / #1F1F1F) and dark
 * (#131314 / #8E918F / #E3E3E3) "Sign in with Google" themes. The site's dark theme is the default
 * (no data-theme attribute), the light theme sets data-theme="light" on <html>.
 */
const SOCIAL_BUTTON_STYLES: Record<SocialProvider, string> = {
  apple: 'border border-[#fff] bg-[#fff] text-[#000] hover:bg-[#fff]/90 [[data-theme=light]_&]:border-[#000] [[data-theme=light]_&]:bg-[#000] [[data-theme=light]_&]:text-[#fff] [[data-theme=light]_&]:hover:bg-[#000]/85',
  google: 'border border-[#8E918F] bg-[#131314] text-[#E3E3E3] hover:bg-[#1f1f20] [[data-theme=light]_&]:border-[#747775] [[data-theme=light]_&]:bg-[#fff] [[data-theme=light]_&]:text-[#1F1F1F] [[data-theme=light]_&]:hover:bg-[#f7f8f8]',
};

const SOCIAL_LABELS: Record<SocialProvider, () => string> = {
  apple: () => tx('Apple ile devam et', 'Continue with Apple'),
  google: () => tx('Google ile devam et', 'Continue with Google'),
};

interface Props {
  /** Validated return path (`?sonra=`), kept across the website redirect. */
  next: string | null;
  /** App: signed in, go here. */
  onSignedIn: (path: string) => void | Promise<void>;
  /** The e-mail already has a password account: switch to the password form. */
  onLinkRequired: (intent: LinkIntent) => void;
  onError: (message: string) => void;
  /** True while a sheet or a redirect is running (the page must not navigate on its own meanwhile). */
  onBusyChange?: (busy: boolean) => void;
  /** Text of the rule drawn under the buttons, before the e-mail form ("veya"). */
  divider?: string;
  /** A note under the buttons (the login page tells business owners that these buttons open customer accounts). */
  hint?: { title: string; text: string };
  className?: string;
}

/**
 * "Apple ile devam et" / "Google ile devam et" for customers, with the consent notice under them.
 * Renders nothing when no provider is available on this device or switched on in Supabase.
 */
export function SocialLoginButtons({ next, onSignedIn, onLinkRequired, onError, onBusyChange, divider, hint, className = '' }: Props) {
  const [providers, setProviders] = useState<SocialProvider[]>(cachedSocialProviders);
  const [busy, setBusy] = useState<SocialProvider | null>(null);

  useEffect(() => {
    let active = true;
    void loadSocialProviders().then((list) => {
      if (active) setProviders(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const setBusyState = (value: SocialProvider | null) => {
    setBusy(value);
    onBusyChange?.(value !== null);
  };

  const start = async (provider: SocialProvider) => {
    if (busy) return;
    setBusyState(provider);
    onError('');
    try {
      if (!socialIsNative) {
        // Leaves the page; the result is handled by the login page when the browser returns.
        await startWebSocialSignIn(provider, next);
        return;
      }
      const { session, extras } = await nativeSocialSignIn(provider);
      noteNewSocialAccount(session, provider, next);
      await finishSocialSignIn(session, provider, extras);
      await onSignedIn(await socialDestination(session.user.id, next));
    } catch (err) {
      setBusyState(null);
      if (err instanceof SocialCancelledError) return;
      if (err instanceof LinkRequiredError) {
        onLinkRequired(saveLinkIntent(provider, next, err.email));
        return;
      }
      onError(socialErrorMessage(err, provider));
    }
  };

  if (!providers.length) return null;

  return (
    <div className={className}>
      <div className="space-y-3">
        {providers.map((provider) => (
          <button
            key={provider}
            type="button"
            onClick={() => void start(provider)}
            disabled={busy !== null}
            aria-busy={busy === provider}
            className={`relative flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-xl px-6 py-2.5 text-[15px] font-semibold leading-tight transition-colors duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60 ${SOCIAL_BUTTON_STYLES[provider]}`}
          >
            {busy === provider ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : provider === 'apple' ? <AppleLogo /> : <GoogleLogo />}
            {SOCIAL_LABELS[provider]()}
          </button>
        ))}
      </div>
      {hint && (
        <p className="mt-3 flex items-start gap-2.5 rounded-xl border border-line bg-coal px-3.5 py-3 text-xs leading-relaxed text-mist">
          <Store className="mt-px h-4 w-4 shrink-0 text-gold-400" aria-hidden="true" />
          <span>
            <span className="font-semibold text-white">{hint.title}</span> {hint.text}
          </span>
        </p>
      )}
      <p className="mt-3 text-center text-xs leading-relaxed text-mist-2">
        {tx('Devam ederek ', 'By continuing, you accept the ')}
        <Link to={legalPath('kullanim-kosullari')} target="_blank" onClick={newTabClick(legalPath('kullanim-kosullari'))} rel="noopener noreferrer" className="font-semibold text-gold-400 hover:text-gold-300">
          {tx('Kullanım Koşulları', 'Terms of Use')}
        </Link>
        {tx('’nı ve ', ' and the ')}
        <Link to={legalPath('aydinlatma-metni')} target="_blank" onClick={newTabClick(legalPath('aydinlatma-metni'))} rel="noopener noreferrer" className="font-semibold text-gold-400 hover:text-gold-300">
          {tx('Aydınlatma Metni', 'Privacy Notice')}
        </Link>
        {tx('’ni kabul etmiş olursunuz.', ' (legal texts are in Turkish).')}
      </p>
      {divider && (
        <div className="mt-6 flex items-center gap-3 text-xs text-mist-2" role="separator">
          <span className="h-px flex-1 bg-line" />
          {divider}
          <span className="h-px flex-1 bg-line" />
        </div>
      )}
    </div>
  );
}
