import { Capacitor } from '@capacitor/core';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { invokeEdge } from '@/lib/functions';
import { friendlyError } from '@/lib/errors';
import { LEGAL_VERSIONS } from '@/lib/legal';
import { fetchFieldAgentMe } from '@/lib/fieldAgent';
import { homePathFor } from '@/contexts/AuthContext';
import { chosenLocale, tx } from '@/i18n/locale';
import type { Profile } from '@/lib/types';

/**
 * "Google ile devam et" / "Apple ile devam et" for customers.
 *
 * Website: Supabase's redirect flow (signInWithOAuth, Apple's official web flow through Supabase). The page
 * leaves for the provider and comes back to /giris with the session in the URL hash; the return path and
 * what was being done are kept in sessionStorage (PENDING_KEY) because the redirect URL is a fixed
 * /giris (it must match Supabase's Redirect URLs list exactly).
 *
 * App: native sheets through @capgo/capacitor-social-login (Sign in with Apple via AuthenticationServices,
 * Google Sign-In on iOS, Credential Manager on Android), then supabase.auth.signInWithIdToken. A random raw
 * nonce stays here; the provider gets its SHA-256 (hex) and Supabase checks that hash against the token.
 * Android offers Google only: Sign in with Apple has no native API there and the plugin's Android flow needs
 * a redirect server and a way back into the app that Rango does not have (no App Links). Apple users can
 * still sign in on Android with a password set through "Şifremi unuttum".
 *
 * The first successful sign-in creates a customer account (handle_new_user). Signing in with a Google or
 * Apple account whose e-mail already belongs to a password account is refused by the database
 * (VEYRA_IDENTITY_LINK_REQUIRED, see 20261207130000_social_login.sql). A password is no proof of owning the
 * address ("Confirm email" is off, so whoever registered it chose the password): the person first signs in
 * with a code sent to the account's e-mail (signInWithOtp + verifyOtp, JWT amr "otp"), and only then is the
 * identity linked (begin_identity_link + linkIdentity). Never silently.
 */

export type SocialProvider = 'google' | 'apple';

export const PROVIDER_NAMES: Record<SocialProvider, string> = { google: 'Google', apple: 'Apple' };

const PLATFORM = Capacitor.getPlatform();
const NATIVE = PLATFORM === 'ios' || PLATFORM === 'android';
const env = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
/** Google OAuth "Web application" client: audience of Android ID tokens and Supabase's Google Client ID. */
const GOOGLE_WEB_CLIENT_ID = env(import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID);
/** Google OAuth "iOS" client for bundle tr.com.rango.app (its reversed form is the app's URL scheme). */
const GOOGLE_IOS_CLIENT_ID = env(import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID);
/** capacitor.config.ts appId: the audience of native Sign in with Apple tokens and the Apple client id. */
const APPLE_BUNDLE_ID = 'tr.com.rango.app';

/** Providers this build can offer at all, before asking Supabase which ones are switched on. */
function buildProviders(): SocialProvider[] {
  if (!NATIVE) return ['apple', 'google'];
  if (!Capacitor.isPluginAvailable('SocialLogin')) return [];
  if (PLATFORM === 'ios') return GOOGLE_IOS_CLIENT_ID ? ['apple', 'google'] : ['apple'];
  return GOOGLE_WEB_CLIENT_ID ? ['google'] : [];
}

// ------------------------------------------------------------------ Which providers are enabled
const ENABLED_KEY = 'rango.social-providers';
let enabledRequest: Promise<SocialProvider[]> | null = null;

function storedEnabled(): SocialProvider[] {
  try {
    const list = JSON.parse(localStorage.getItem(ENABLED_KEY) ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((p): p is SocialProvider => p === 'google' || p === 'apple') : [];
  } catch {
    return [];
  }
}

/** Last known answer (shown at once, so the buttons do not pop in on every visit). */
export function cachedSocialProviders(): SocialProvider[] {
  const enabled = storedEnabled();
  return buildProviders().filter((p) => enabled.includes(p));
}

/**
 * Providers shown on this device: offered by this build and switched on in Supabase (Auth → Providers).
 * Read from Auth's public settings, so the buttons only appear once the dashboard set-up is done.
 */
export function loadSocialProviders(): Promise<SocialProvider[]> {
  enabledRequest ??= (async () => {
    const base = String(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
    const key = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '');
    const res = await fetch(`${base}/auth/v1/settings`, { headers: { apikey: key } });
    if (!res.ok) throw new Error(`auth settings ${res.status}`);
    const json = (await res.json()) as { external?: Record<string, unknown> };
    const enabled = (['apple', 'google'] as const).filter((p) => json.external?.[p] === true);
    try {
      localStorage.setItem(ENABLED_KEY, JSON.stringify(enabled));
    } catch {
      /* storage blocked */
    }
    return enabled;
  })().catch(() => {
    enabledRequest = null;
    return storedEnabled();
  });
  return enabledRequest.then((enabled) => buildProviders().filter((p) => enabled.includes(p)));
}

// ------------------------------------------------------------------ Session storage records
const PENDING_KEY = 'rango.social-pending';
const LINK_KEY = 'rango.social-link';
const PENDING_TTL = 15 * 60_000;

/** A website redirect in flight: what to do when the browser comes back to /giris. */
export interface PendingSocial {
  provider: SocialProvider;
  mode: 'signin' | 'link';
  next: string | null;
  at: number;
}

/** Waiting for a password sign-in, after which the provider is linked to that account. */
export interface LinkIntent {
  provider: SocialProvider;
  next: string | null;
  email: string | null;
  at: number;
}

function readRecord<T extends { provider: unknown; at: unknown }>(key: string): T | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null') as T | null;
    if (!value || (value.provider !== 'google' && value.provider !== 'apple')) return null;
    if (typeof value.at !== 'number' || Date.now() - value.at > PENDING_TTL) {
      sessionStorage.removeItem(key);
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

function writeRecord(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: the flow still works, only the return path is lost */
  }
}

function removeRecord(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* storage blocked */
  }
}

export const peekPendingSocial = () => readRecord<PendingSocial>(PENDING_KEY);
export function takePendingSocial(): PendingSocial | null {
  const pending = readRecord<PendingSocial>(PENDING_KEY);
  removeRecord(PENDING_KEY);
  return pending;
}
export const clearPendingSocial = () => removeRecord(PENDING_KEY);

export const readLinkIntent = () => readRecord<LinkIntent>(LINK_KEY);
export const clearLinkIntent = () => removeRecord(LINK_KEY);
export function saveLinkIntent(provider: SocialProvider, next: string | null, email: string | null): LinkIntent {
  const intent: LinkIntent = { provider, next, email, at: Date.now() };
  writeRecord(LINK_KEY, intent);
  return intent;
}

// ------------------------------------------------------------------ Errors
/** The person closed the Google / Apple sheet. Not an error worth showing. */
export class SocialCancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'SocialCancelledError';
  }
}

/** The e-mail already belongs to a password account: sign in with the password first, then link. */
export class LinkRequiredError extends Error {
  provider: SocialProvider;
  email: string | null;
  constructor(provider: SocialProvider, email: string | null) {
    super('VEYRA_IDENTITY_LINK_REQUIRED');
    this.name = 'LinkRequiredError';
    this.provider = provider;
    this.email = email;
  }
}

function errorParts(err: unknown): { message: string; code: string; status: number } {
  const o = (err ?? {}) as { message?: unknown; code?: unknown; status?: unknown };
  return { message: String(o.message ?? ''), code: String(o.code ?? ''), status: Number(o.status ?? 0) };
}

/** begin_identity_link needs a session opened with an e-mailed code in the last 10 minutes. */
export class EmailProofRequiredError extends Error {
  constructor() {
    super('VEYRA_EMAIL_PROOF_REQUIRED');
    this.name = 'EmailProofRequiredError';
  }
}

/**
 * The database trigger refused to attach a Google/Apple identity to an existing account. Auth hides the
 * trigger's code: it answers "Error creating identity" (unexpected_failure), in the URL on the website and
 * in the error body in the app. Other server errors are deliberately not read as this case.
 */
export function isLinkRequired(err: unknown): boolean {
  const { message } = errorParts(err);
  return /VEYRA_IDENTITY_LINK_REQUIRED/.test(message) || /error creating identity/i.test(message);
}

function isCancelled(err: unknown): boolean {
  const { message, code } = errorParts(err);
  return code === 'USER_CANCELLED' || /cancel|AuthorizationError error 1001/i.test(message);
}

/** Text for a failed link / sign-in attempt. */
export function socialErrorMessage(err: unknown, provider: SocialProvider): string {
  const { message, code } = errorParts(err);
  if (/VEYRA_CUSTOMER_ONLY/.test(message)) {
    return tx(
      'Google ve Apple ile giriş yalnızca müşteri hesaplarında kullanılabilir. İşletme hesabınıza e-posta (veya telefon) ve şifrenizle giriş yapmaya devam edin.',
      'Google and Apple sign-in is only available for customer accounts. Keep signing in to your business account with your email (or phone) and password.',
    );
  }
  if (code === 'identity_already_exists' || /already linked|identity is already/i.test(message)) {
    return tx(
      `Bu ${PROVIDER_NAMES[provider]} hesabı başka bir Rango hesabına bağlı.`,
      `This ${PROVIDER_NAMES[provider]} account is already linked to another Rango account.`,
    );
  }
  if (code === 'manual_linking_disabled' || /manual linking/i.test(message)) {
    return tx('Hesap bağlama şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin.', 'Account linking is not available right now. Please try again later.');
  }
  if (isLinkRequired(err)) return friendlyError({ message: 'VEYRA_IDENTITY_LINK_REQUIRED' });
  if (err instanceof EmailProofRequiredError || /VEYRA_EMAIL_PROOF_REQUIRED/.test(message)) return friendlyError({ message: 'VEYRA_EMAIL_PROOF_REQUIRED' });
  if (/access_denied|user_cancelled/i.test(`${message} ${code}`)) {
    return tx(`${PROVIDER_NAMES[provider]} ile giriş tamamlanmadı.`, `Signing in with ${PROVIDER_NAMES[provider]} was not completed.`);
  }
  return friendlyError(err);
}

// ------------------------------------------------------------------ Nonce
function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomNonce(): string {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

/** Plain SHA-256, used only if the WebView offers no crypto.subtle (it is a secure context, so normally it does). */
function sha256Fallback(text: string): string {
  const frac = (x: number) => ((x - Math.floor(x)) * 2 ** 32) >>> 0;
  const primes: number[] = [];
  for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
  const K = primes.map((p) => frac(Math.cbrt(p)));
  const H = primes.slice(0, 8).map((p) => frac(Math.sqrt(p)));
  const bytes = new TextEncoder().encode(text);
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bits = bytes.length * 8;
  view.setUint32(padded.length - 8, Math.floor(bits / 2 ** 32));
  view.setUint32(padded.length - 4, bits >>> 0);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const W = new Array<number>(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => (H[i] = (H[i] + v) >>> 0));
  }
  return H.map((v) => v.toString(16).padStart(8, '0')).join('');
}

async function sha256Hex(text: string): Promise<string> {
  try {
    if (crypto.subtle) return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
  } catch {
    /* fall through */
  }
  return sha256Fallback(text);
}

/** The `email` claim of an ID token, only to pre-fill the password form (the token is verified by Supabase, not here). */
function emailFromIdToken(token: string): string | null {
  try {
    const part = token.split('.')[1] ?? '';
    const json = decodeURIComponent(
      Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''),
    );
    const email = (JSON.parse(json) as { email?: unknown }).email;
    return typeof email === 'string' && email.includes('@') ? email.toLowerCase() : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ Native sheets
interface NativeCredential {
  provider: SocialProvider;
  token: string;
  /** Raw nonce for Supabase (the provider got its SHA-256). */
  nonce: string;
  accessToken?: string;
  /** Sign in with Apple authorization code, exchanged by the apple-token function for a revocable refresh token. */
  authorizationCode?: string;
  givenName?: string | null;
  familyName?: string | null;
  email?: string | null;
}

let pluginReady: Promise<typeof import('@capgo/capacitor-social-login').SocialLogin> | null = null;

function socialPlugin() {
  pluginReady ??= (async () => {
    const { SocialLogin } = await import('@capgo/capacitor-social-login');
    await SocialLogin.initialize({
      ...(PLATFORM === 'ios'
        ? {
            // redirectUrl '' keeps the plugin from posting the result anywhere; the authorization code is
            // returned to JS (useProperTokenExchange) and exchanged server-side by apple-token.
            apple: { clientId: APPLE_BUNDLE_ID, redirectUrl: '', useProperTokenExchange: true },
            ...(GOOGLE_IOS_CLIENT_ID ? { google: { iOSClientId: GOOGLE_IOS_CLIENT_ID, mode: 'online' as const } } : {}),
          }
        : {}),
      ...(PLATFORM === 'android' && GOOGLE_WEB_CLIENT_ID
        ? {
            // Only the ID token is needed; skipping the extra authorize step avoids a known hang on a stock
            // BridgeActivity (plugin README).
            google: { webClientId: GOOGLE_WEB_CLIENT_ID, mode: 'online' as const, skipAuthOnlyAuthorizationAfterSignIn: true },
          }
        : {}),
    });
    return SocialLogin;
  })().catch((err) => {
    pluginReady = null;
    throw err;
  });
  return pluginReady;
}

async function nativeCredential(provider: SocialProvider): Promise<NativeCredential> {
  const SocialLogin = await socialPlugin();
  const nonce = randomNonce();
  const hashedNonce = await sha256Hex(nonce);
  try {
    if (provider === 'apple') {
      const res = await SocialLogin.login({ provider: 'apple', options: { scopes: ['email', 'name'], nonce: hashedNonce } });
      if (res.provider !== 'apple' || !res.result.idToken) throw new Error('Apple returned no identity token');
      const r = res.result;
      return {
        provider,
        token: r.idToken as string,
        nonce,
        authorizationCode: r.authorizationCode || r.accessToken?.token || undefined,
        givenName: r.profile?.givenName ?? null,
        familyName: r.profile?.familyName ?? null,
        email: r.profile?.email ?? null,
      };
    }
    // A login with a nonce always shows the Google sheet on iOS (a restored sign-in would carry an old nonce).
    const res = await SocialLogin.login({ provider: 'google', options: { nonce: hashedNonce } });
    if (res.provider !== 'google' || res.result.responseType !== 'online' || !res.result.idToken) {
      throw new Error('Google returned no ID token');
    }
    return {
      provider,
      token: res.result.idToken,
      nonce,
      // iOS ID tokens carry an at_hash claim, which Supabase checks against the access token.
      accessToken: res.result.accessToken?.token || undefined,
      email: res.result.profile?.email ?? null,
    };
  } catch (err) {
    if (isCancelled(err)) throw new SocialCancelledError();
    throw err;
  }
}

// ------------------------------------------------------------------ Sign-in
/** True when sign-in runs through native sheets (app), false for the website's redirect flow. */
export const socialIsNative = NATIVE;

function webReturnUrl(): string {
  return `${window.location.origin}/giris`;
}

/** Website: leaves the page for Google / Apple. Resolves only if starting the redirect failed (then it throws). */
export async function startWebSocialSignIn(provider: SocialProvider, next: string | null): Promise<void> {
  writeRecord(PENDING_KEY, { provider, mode: 'signin', next, at: Date.now() } satisfies PendingSocial);
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: webReturnUrl(),
      ...(provider === 'google' ? { queryParams: { prompt: 'select_account' } } : {}),
    },
  });
  if (error) {
    clearPendingSocial();
    throw error;
  }
}

export interface SocialExtras {
  authorizationCode?: string;
  givenName?: string | null;
  familyName?: string | null;
}

/** App: native sheet, then a Supabase session. Throws SocialCancelledError or LinkRequiredError. */
export async function nativeSocialSignIn(provider: SocialProvider): Promise<{ session: Session; extras: SocialExtras }> {
  const credential = await nativeCredential(provider);
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider,
    token: credential.token,
    nonce: credential.nonce,
    ...(credential.accessToken ? { access_token: credential.accessToken } : {}),
  });
  if (error || !data.session) {
    if (isLinkRequired(error)) throw new LinkRequiredError(provider, credential.email || emailFromIdToken(credential.token));
    throw error ?? new Error('No session');
  }
  return { session: data.session, extras: credential };
}

/**
 * Keeps the Apple refresh token server-side so account deletion can revoke it (App Store 5.1.1(v)).
 * App: the authorization code is exchanged by apple-token. Website: Supabase already exchanged the code and
 * hands the refresh token over once, in the session it returned. Best-effort: sign-in never waits on it.
 */
function storeAppleToken(session: Session, code: string | undefined) {
  const body = code
    ? { code, client_id: APPLE_BUNDLE_ID }
    : session.provider_refresh_token
      ? { refresh_token: session.provider_refresh_token }
      : null;
  if (!body) return;
  void invokeEdge('apple-token', body).catch((err) => console.warn('apple-token failed', err));
}

/**
 * After a Google / Apple sign-in or link: records the legal texts the person accepted by continuing (only once,
 * like Register.tsx does at sign-up), saves the name Apple returns on the first authorisation when the
 * profile has none, and keeps the Apple token for revocation. Returns true when the profile row changed.
 */
export async function finishSocialSignIn(session: Session, provider: SocialProvider, extras: SocialExtras = {}): Promise<boolean> {
  const user = session.user;
  if (!user.user_metadata?.terms_version) {
    const { error } = await supabase.auth.updateUser({
      data: {
        terms_version: LEGAL_VERSIONS.terms,
        privacy_notice_version: LEGAL_VERSIONS.privacy,
        terms_accepted_at: new Date().toISOString(),
        signup_method: provider,
        preferred_language: chosenLocale(),
      },
    });
    if (error) console.warn('recording terms acceptance failed', error);
  }

  let profileChanged = false;
  const name = [extras.givenName, extras.familyName].map((s) => (s ?? '').trim()).filter(Boolean).join(' ').slice(0, 120);
  if (name) {
    const { data } = await supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle();
    if (data && !String(data.full_name ?? '').trim()) {
      const { error } = await supabase.from('profiles').update({ full_name: name }).eq('id', user.id);
      if (error) console.warn('saving Apple name failed', error);
      else profileChanged = true;
    }
  }

  if (provider === 'apple') storeAppleToken(session, extras.authorizationCode);
  return profileChanged;
}

/** Where to go after a social sign-in: the saved return path, else the account's home. */
export async function socialDestination(userId: string, next: string | null): Promise<string> {
  if (next) return next;
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', userId).maybeSingle();
  const home = homePathFor(profile as Profile | null);
  // Field agents have ordinary customer accounts; send them to their own panel (as Login does).
  if (home === '/kesfet' && (await fetchFieldAgentMe().catch(() => null))) return '/saha';
  return home;
}

// ------------------------------------------------------------------ "A new customer account was opened"
// A business owner whose business sits on a phone or e-mail account can press "Google ile devam et" and land
// in a brand-new, empty customer account without noticing: no business panel, no booking requests (Dec 2026,
// a salon owner never saw a same-day booking waiting for her approval). The first Google / Apple sign-in is
// remembered here and NewSocialAccountNotice says so once, with the way back to the business account.
const NEW_ACCOUNT_KEY = 'rango.social-new-account';
const NEW_ACCOUNT_TTL = 24 * 3600_000;
/** Supabase writes created_at and last_sign_in_at in the same request on the first sign-in (milliseconds apart). */
const FIRST_SIGN_IN_WINDOW = 5 * 60_000;
/** Return paths that mean the person signed in to book or to act as a customer: no notice for them. */
const CUSTOMER_INTENT = /^\/(i|odeme|onay|randevularim|favoriler)(\/|\?|$)/;

export interface NewSocialAccount {
  userId: string;
  provider: SocialProvider;
  at: number;
}

/**
 * True when this sign-in created the account. Compares the server's own timestamps, so the device clock does
 * not matter. An account made with the registration form recorded the legal texts at sign-up (terms_version),
 * so it never counts as new.
 */
export function isFirstSocialSignIn(session: Session): boolean {
  const user = session.user;
  if (user.user_metadata?.terms_version) return false;
  const created = Date.parse(user.created_at ?? '');
  const lastSignIn = Date.parse(user.last_sign_in_at ?? '');
  return Number.isFinite(created) && Number.isFinite(lastSignIn) && Math.abs(lastSignIn - created) < FIRST_SIGN_IN_WINDOW;
}

/**
 * Call right after a Google / Apple sign-in, before finishSocialSignIn records the legal texts. Remembers a
 * newly created account unless the sign-in was made to book or act as a customer (`next`, e.g. a booking).
 * A return path to a panel (/isletme, /yonetim) still counts: that is exactly the business owner's case.
 */
export function noteNewSocialAccount(session: Session, provider: SocialProvider, next: string | null): void {
  if ((next && CUSTOMER_INTENT.test(next)) || !isFirstSocialSignIn(session)) return;
  try {
    localStorage.setItem(NEW_ACCOUNT_KEY, JSON.stringify({ userId: session.user.id, provider, at: Date.now() } satisfies NewSocialAccount));
  } catch {
    /* storage blocked: no notice */
  }
}

/** The pending notice for this signed-in user, if any (another account's or an old one is dropped). */
export function readNewSocialAccount(userId: string): NewSocialAccount | null {
  try {
    const raw = localStorage.getItem(NEW_ACCOUNT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<NewSocialAccount> | null;
    const valid =
      !!value && typeof value.userId === 'string' && (value.provider === 'google' || value.provider === 'apple') && typeof value.at === 'number' && Date.now() - value.at < NEW_ACCOUNT_TTL;
    if (!valid) {
      localStorage.removeItem(NEW_ACCOUNT_KEY);
      return null;
    }
    return value.userId === userId ? (value as NewSocialAccount) : null;
  } catch {
    return null;
  }
}

export function clearNewSocialAccount(): void {
  try {
    localStorage.removeItem(NEW_ACCOUNT_KEY);
  } catch {
    /* storage blocked */
  }
}

// ------------------------------------------------------------------ E-mail code (proof of the address)
const PROOF_METHODS = ['otp', 'magiclink', 'recovery', 'invite', 'email/signup', 'email_change'];

/**
 * Whether the current session was opened with an e-mailed code or link recently enough for
 * begin_identity_link (which checks the same JWT `amr` claim with a 10-minute window; 9 here for margin).
 * Only saves a needless round trip: the database decides.
 */
export function hasRecentEmailProof(session: Session | null): boolean {
  if (!session) return false;
  try {
    const part = session.access_token.split('.')[1] ?? '';
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { amr?: unknown };
    const amr = Array.isArray(claims.amr) ? (claims.amr as { method?: unknown; timestamp?: unknown }[]) : [];
    const since = Date.now() / 1000 - 9 * 60;
    return amr.some((a) => PROOF_METHODS.includes(String(a.method)) && Number(a.timestamp) > since);
  } catch {
    return false;
  }
}

/** E-mails a one-time code to an existing account (never creates one). Needs {{ .Token }} in the Magic Link e-mail template. */
export async function sendEmailCode(email: string): Promise<void> {
  const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: false } });
  if (error) throw error;
}

/** Signs in with the e-mailed code: a session for that account whose `amr` says "otp". */
export async function verifyEmailCode(email: string, token: string): Promise<Session> {
  const { data, error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: token.trim(), type: 'email' });
  if (error || !data.session) throw error ?? new Error('No session');
  return data.session;
}

/** Text for a failed code request / check. */
export function emailCodeErrorMessage(err: unknown): string {
  const { message, code, status } = errorParts(err);
  if (status === 429 || /rate_limit|rate limit|security purposes/i.test(`${code} ${message}`)) {
    return tx('Çok sık kod istendi. Lütfen bir dakika bekleyip tekrar deneyin.', 'A code was requested too often. Please wait a minute and try again.');
  }
  if (code === 'otp_expired' || /expired|invalid/i.test(message)) {
    return tx('Kod hatalı veya süresi dolmuş. Kodu kontrol edin ya da yeni kod isteyin.', 'The code is wrong or has expired. Check it or request a new one.');
  }
  if (code === 'otp_disabled' || /signups not allowed/i.test(message)) {
    return tx('Bu e-posta adresiyle kayıtlı bir Rango hesabı bulunamadı.', 'No Rango account was found with this email address.');
  }
  return friendlyError(err);
}

// ------------------------------------------------------------------ Secure linking
export type LinkResult = 'linked' | 'redirecting' | 'cancelled';

async function beginIdentityLink(provider: SocialProvider): Promise<void> {
  const { error } = await supabase.rpc('begin_identity_link', { p_provider: provider });
  if (error) throw /VEYRA_EMAIL_PROOF_REQUIRED/.test(error.message ?? '') ? new EmailProofRequiredError() : error;
}

/**
 * Links Google / Apple to the signed-in customer account. Call it only with a session opened by an e-mailed
 * code (verifyEmailCode) within the last 10 minutes; otherwise it throws EmailProofRequiredError and the caller
 * runs the code step first. begin_identity_link then opens a 10-minute window in which the database accepts
 * exactly one such identity for this account.
 */
export async function linkSocialProvider(provider: SocialProvider, next: string | null): Promise<LinkResult> {
  if (!NATIVE) {
    await beginIdentityLink(provider);
    writeRecord(PENDING_KEY, { provider, mode: 'link', next, at: Date.now() } satisfies PendingSocial);
    const { error } = await supabase.auth.linkIdentity({ provider, options: { redirectTo: webReturnUrl() } });
    if (error) {
      clearPendingSocial();
      throw error;
    }
    return 'redirecting';
  }

  // The native sheet first, so a cancelled sheet leaves no open link window behind.
  let credential: NativeCredential;
  try {
    credential = await nativeCredential(provider);
  } catch (err) {
    if (err instanceof SocialCancelledError) return 'cancelled';
    throw err;
  }
  await beginIdentityLink(provider);
  const { data, error } = await supabase.auth.linkIdentity({
    provider,
    token: credential.token,
    nonce: credential.nonce,
    ...(credential.accessToken ? { access_token: credential.accessToken } : {}),
  });
  if (error) throw error;
  if (data.session) await finishSocialSignIn(data.session, provider, credential);
  return 'linked';
}

/** Providers linked to the signed-in account. */
export async function linkedSocialProviders(): Promise<SocialProvider[]> {
  const { data, error } = await supabase.auth.getUserIdentities();
  if (error) throw error;
  return (data?.identities ?? [])
    .map((i) => i.provider)
    .filter((p): p is SocialProvider => p === 'google' || p === 'apple');
}

export type AppleDeletion =
  | { kind: 'deleted' }
  /** delete_my_account refused (e.g. VEYRA_ACTIVE_APPOINTMENTS): `error.message` holds the code. */
  | { kind: 'refused'; error: { message: string } }
  /** Not a Sign in with Apple account, or apple-revoke unreachable / not deployed: delete with the RPC. */
  | { kind: 'unavailable' };

/**
 * Customer account deletion for Sign in with Apple accounts (App Store 5.1.1(v)). apple-revoke runs
 * delete_my_account as the user and only when that succeeds revokes the stored Apple token, so a refused
 * deletion never revokes anything. Deletion never depends on Apple: when the function cannot be reached the
 * caller deletes through the RPC as before.
 */
export async function deleteAccountRevokingApple(): Promise<AppleDeletion> {
  try {
    if (!(await linkedSocialProviders()).includes('apple')) return { kind: 'unavailable' };
  } catch {
    return { kind: 'unavailable' };
  }
  try {
    const { data, error } = await supabase.functions.invoke('apple-revoke', { body: { delete_account: true } });
    if (!error) return (data as { deleted?: unknown } | null)?.deleted === true ? { kind: 'deleted' } : { kind: 'unavailable' };
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response && context.status >= 400 && context.status < 500 && context.status !== 404) {
      const payload = (await context.clone().json().catch(() => null)) as { error?: unknown } | null;
      if (typeof payload?.error === 'string' && payload.error.startsWith('VEYRA_')) return { kind: 'refused', error: { message: payload.error } };
    }
  } catch (err) {
    console.warn('apple-revoke failed', err);
  }
  return { kind: 'unavailable' };
}

// ------------------------------------------------------------------ Website return
/**
 * Whether this page load is the browser coming back from Google / Apple with a session in the URL hash.
 * Read when the module loads, before supabase-js consumes and clears the hash.
 */
const RETURNED_WITH_SESSION =
  !NATIVE && typeof window !== 'undefined' && /(^#|&)access_token=/.test(window.location.hash);
export const returnedWithSession = () => RETURNED_WITH_SESSION;

// ------------------------------------------------------------------ Errors returned in the URL (website)
export interface AuthUrlError {
  error: string;
  code: string;
  message: string;
}

/** `#error=…&error_code=…&error_description=…` (or the same in the query) left by a failed OAuth return. */
export function readAuthUrlError(): AuthUrlError | null {
  const sources = [new URLSearchParams(window.location.hash.replace(/^#/, '')), new URLSearchParams(window.location.search)];
  for (const p of sources) {
    const error = p.get('error') ?? '';
    const code = p.get('error_code') ?? '';
    const message = p.get('error_description') ?? '';
    if (error || code || message) return { error, code, message: message || error || code };
  }
  return null;
}
