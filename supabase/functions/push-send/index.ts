import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

/**
 * Delivers queued notifications to phones: iPhones through Apple (APNs), Android through Google (FCM HTTP v1).
 *
 * Called by the database only (private.push_kick, supabase/migrations/20261222090000_push_notifications.sql):
 * right after new notification rows are written, and every minute while unsent rows remain. The request
 * carries no user token, so verify_jwt is off; the X-Push-Secret header is checked by push_claim, which
 * raises VEYRA_FORBIDDEN for a wrong one. The body is ignored: what is sent, and to whom, comes only from
 * the queue.
 *
 * Secrets (a missing service is skipped, the other one still works):
 *   iPhone:  APPLE_TEAM_ID (already set for apple-token), APNS_KEY_ID, APNS_PRIVATE_KEY (contents of an APNs .p8
 *            key), optional APNS_TOPIC (bundle id, default tr.com.rango.app)
 *   Android: FCM_SERVICE_ACCOUNT (contents of the Firebase service account JSON)
 * Supabase provides SUPABASE_URL and SUPABASE_SECRET_KEYS itself.
 */

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

interface Row {
  queue_id: number;
  token: string;
  platform: 'ios' | 'android';
  notification_id: string;
  title: string;
  body: string;
  link: string | null;
}

/** sent: delivered to Apple / Google. dead: the app is gone from that phone. drop: refused, a retry would not help. */
type Outcome = 'sent' | 'dead' | 'drop' | 'retry';

const BATCH = 200;
const PARALLEL = 20;
/** How long Apple / Google keep trying a phone that is switched off. */
const TTL_SECONDS = 24 * 60 * 60;
/** Android notification channel, created by the app (src/lib/push.ts). */
const ANDROID_CHANNEL = 'rango';
const encoder = new TextEncoder();

/** The project's `default` secret API key (see apple-token for why the legacy keys are not used). */
function secretKey(): string {
  let key: unknown;
  try {
    key = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? 'null')?.default;
  } catch {
    // Reported below.
  }
  if (typeof key !== 'string' || !key.startsWith('sb_secret_')) throw new Error('SUPABASE_SECRET_KEYS has no "default" sb_secret_ key');
  return key;
}

function base64url(data: Uint8Array | string): string {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** DER bytes of a PEM private key as pasted into a secret; "\n" escapes are accepted too. */
function pemToDer(pem: string): Uint8Array {
  const body = pem.replace(/\\n/g, '\n').replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
}

// ---------------------------------------------------------------- Apple
interface ApnsConfig {
  teamId: string;
  keyId: string;
  privateKey: string;
  topic: string;
}

function apnsConfig(): ApnsConfig | null {
  const teamId = Deno.env.get('APPLE_TEAM_ID')?.trim() ?? '';
  const keyId = Deno.env.get('APNS_KEY_ID')?.trim() ?? '';
  const privateKey = Deno.env.get('APNS_PRIVATE_KEY')?.trim() ?? '';
  if (!teamId || !keyId || !privateKey) return null;
  return { teamId, keyId, privateKey, topic: Deno.env.get('APNS_TOPIC')?.trim() || 'tr.com.rango.app' };
}

// Apple refuses tokens older than an hour and answers TooManyProviderTokenUpdates when a new one is made
// more often than every 20 minutes, so one is kept for 40 minutes.
let apnsJwt: { value: string; at: number } | null = null;
async function apnsToken(config: ApnsConfig): Promise<string> {
  if (apnsJwt && Date.now() - apnsJwt.at < 40 * 60 * 1000) return apnsJwt.value;
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(config.privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const input = `${base64url(JSON.stringify({ alg: 'ES256', kid: config.keyId }))}.${base64url(
    JSON.stringify({ iss: config.teamId, iat: Math.floor(Date.now() / 1000) }),
  )}`;
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(input)));
  apnsJwt = { value: `${input}.${base64url(signature)}`, at: Date.now() };
  return apnsJwt.value;
}

async function sendApple(config: ApnsConfig, jwt: string, row: Row): Promise<Outcome> {
  const payload = JSON.stringify({
    aps: { alert: { title: row.title, ...(row.body ? { body: row.body } : {}) }, sound: 'default' },
    notification_id: row.notification_id,
    link: row.link ?? '',
  });
  // App Store and TestFlight builds have production tokens, builds run from Xcode sandbox ones. A token does
  // not say which it is; the wrong server answers BadDeviceToken.
  for (const host of ['api.push.apple.com', 'api.sandbox.push.apple.com']) {
    const response = await fetch(`https://${host}/3/device/${encodeURIComponent(row.token)}`, {
      method: 'POST',
      headers: {
        authorization: `bearer ${jwt}`,
        'apns-topic': config.topic,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'apns-expiration': String(Math.floor(Date.now() / 1000) + TTL_SECONDS),
        // A retry after a lost answer replaces the first alert instead of showing it twice.
        'apns-collapse-id': row.notification_id,
      },
      body: payload,
      signal: AbortSignal.timeout(15000),
    });
    if (response.ok) {
      await response.body?.cancel();
      return 'sent';
    }
    const reason = String(((await response.json().catch(() => null)) as { reason?: unknown } | null)?.reason ?? '');
    if (response.status === 410) return 'dead';
    if (reason === 'BadDeviceToken') continue;
    console.error('push-send: APNs answered', response.status, reason);
    // 403: wrong key or team id. Kept for the retry, so a corrected secret still delivers.
    return response.status === 403 || response.status === 429 || response.status >= 500 ? 'retry' : 'drop';
  }
  return 'dead';
}

// ---------------------------------------------------------------- Google
interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

function fcmConfig(): FcmConfig | null {
  const raw = Deno.env.get('FCM_SERVICE_ACCOUNT')?.trim();
  if (!raw) return null;
  try {
    const account = JSON.parse(raw) as { project_id?: string; client_email?: string; private_key?: string };
    if (account.project_id && account.client_email && account.private_key) {
      return { projectId: account.project_id, clientEmail: account.client_email, privateKey: account.private_key };
    }
  } catch {
    // Reported below.
  }
  console.error('push-send: FCM_SERVICE_ACCOUNT is not a service account JSON');
  return null;
}

let fcmAccess: { value: string; until: number } | null = null;
async function fcmToken(config: FcmConfig): Promise<string> {
  if (fcmAccess && Date.now() < fcmAccess.until) return fcmAccess.value;
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(config.privateKey), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const input = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(
    JSON.stringify({
      iss: config.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  )}`;
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(input)));
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${input}.${base64url(signature)}` }),
    signal: AbortSignal.timeout(15000),
  });
  const result = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null;
  if (!response.ok || !result?.access_token) throw new Error(`Google token request failed: ${response.status} ${result?.error ?? ''}`);
  fcmAccess = { value: result.access_token, until: Date.now() + ((result.expires_in ?? 3600) - 300) * 1000 };
  return fcmAccess.value;
}

async function sendGoogle(config: FcmConfig, accessToken: string, row: Row): Promise<Outcome> {
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token: row.token,
        notification: { title: row.title, ...(row.body ? { body: row.body } : {}) },
        data: { notification_id: row.notification_id, link: row.link ?? '' },
        android: {
          priority: 'HIGH',
          ttl: `${TTL_SECONDS}s`,
          // Same tag: a retry after a lost answer replaces the first alert instead of showing it twice.
          notification: { channel_id: ANDROID_CHANNEL, tag: row.notification_id },
        },
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (response.ok) {
    await response.body?.cancel();
    return 'sent';
  }
  const error = ((await response.json().catch(() => null)) as { error?: { status?: string; details?: { errorCode?: string }[] } } | null)?.error;
  const code = error?.details?.find((d) => d.errorCode)?.errorCode ?? error?.status ?? '';
  // SENDER_ID_MISMATCH: the token was made for another Firebase project.
  if (code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH') return 'dead';
  console.error('push-send: FCM answered', response.status, code);
  if (response.status === 401) fcmAccess = null;
  return response.status === 400 ? 'drop' : 'retry';
}

// ---------------------------------------------------------------- Queue
Deno.serve(async (req: Request) => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (req.method !== 'POST') return reply({ error: 'VEYRA_INVALID_INPUT' }, 405);
  const secret = req.headers.get('X-Push-Secret') ?? '';
  if (!secret) return reply({ error: 'VEYRA_FORBIDDEN' }, 403);

  try {
    const apns = apnsConfig();
    const fcm = fcmConfig();
    const platforms = [...(apns ? ['ios'] : []), ...(fcm ? ['android'] : [])];
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, secretKey());

    const claim = async (): Promise<Row[]> => {
      const { data, error } = await admin.rpc('push_claim', { p_secret: secret, p_platforms: platforms, p_limit: BATCH });
      if (error) throw error;
      return (data ?? []) as Row[];
    };

    const deliver = async (rows: Row[]) => {
      // One sign-in per service and batch. If it fails, that service's rows stay queued for the retry.
      const signIn = async (platform: Row['platform'], get: () => Promise<string>) =>
        rows.some((r) => r.platform === platform)
          ? await get().catch((err) => {
              console.error(`push-send: ${platform} sign-in failed`, err);
              return null;
            })
          : null;
      const [jwt, access] = await Promise.all([signIn('ios', () => apnsToken(apns!)), signIn('android', () => fcmToken(fcm!))]);

      const done: number[] = [];
      const dead: string[] = [];
      const waiting = [...rows];
      const worker = async () => {
        for (let row = waiting.shift(); row; row = waiting.shift()) {
          let outcome: Outcome = 'retry';
          try {
            if (row.platform === 'ios' && jwt) outcome = await sendApple(apns!, jwt, row);
            else if (row.platform === 'android' && access) outcome = await sendGoogle(fcm!, access, row);
          } catch (err) {
            console.error('push-send: send failed', err);
          }
          if (outcome !== 'retry') done.push(row.queue_id);
          if (outcome === 'dead') dead.push(row.token);
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, worker));
      const { error } = await admin.rpc('push_finish', { p_secret: secret, p_done: done, p_dead_tokens: dead });
      if (error) throw error;
    };

    // Checks the secret too, so this comes before anything else is answered.
    const first = await claim();
    if (!platforms.length) {
      console.error('push-send: no service configured (APNS_KEY_ID / APNS_PRIVATE_KEY or FCM_SERVICE_ACCOUNT)');
      return reply({ error: 'VEYRA_PROVIDER_REQUIRED' }, 503);
    }
    const work = (async () => {
      for (let rows = first; rows.length; rows = await claim()) await deliver(rows);
    })().catch((err) => console.error('push-send failed', err));
    // The database does not wait for the phones.
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
    else await work;
    return reply({ claimed: first.length }, 202);
  } catch (err) {
    const code = String((err as { message?: unknown } | null)?.message ?? '').match(/VEYRA_[A-Z0-9_]+/)?.[0];
    if (code === 'VEYRA_FORBIDDEN') return reply({ error: code }, 403);
    console.error('push-send failed', err);
    return reply({ error: 'VEYRA_UNKNOWN' }, 500);
  }
});
