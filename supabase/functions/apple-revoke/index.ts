import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

/**
 * Customer account deletion for Sign in with Apple accounts, App Store guideline 5.1.1(v).
 * Body: { delete_account: true }.
 *
 * 1. Takes the caller's stored Apple refresh token (stored by apple-token) out of the database first, because
 *    deleting the account erases it (trigger profiles_erase_apple_token).
 * 2. Runs delete_my_account AS THE USER (their JWT, same checks as when the app calls it). If it refuses
 *    (VEYRA_ACTIVE_APPOINTMENTS, VEYRA_OPEN_REFUND …) the token is put back and the code is returned (400):
 *    nothing is revoked for an account that stays.
 * 3. Only after a successful deletion: revokes the token at https://appleid.apple.com/auth/revoke so the app
 *    disappears from the person's "Sign in with Apple" apps. Apple being unreachable or the APPLE_* secrets
 *    missing never stops the deletion (logged only).
 * The app falls back to calling delete_my_account itself when this function cannot be reached.
 *
 * Secrets: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY, APPLE_CLIENT_IDS (see apple-token).
 * Supabase provides SUPABASE_URL, SUPABASE_PUBLISHABLE_KEYS and SUPABASE_SECRET_KEYS itself.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const APPLE_REVOKE_URL = 'https://appleid.apple.com/auth/revoke';
const encoder = new TextEncoder();

/**
 * The project's `default` publishable or secret API key. Supabase gives every Edge Function its API keys as JSON
 * objects keyed by key name (SUPABASE_PUBLISHABLE_KEYS, SUPABASE_SECRET_KEYS). The legacy JWT-based SUPABASE_ANON_KEY
 * and SUPABASE_SERVICE_ROLE_KEY are deliberately not used, not even as a fallback: they stop working once the legacy
 * API keys are disabled, and a fallback would hide a missing key until then.
 */
function supabaseKey(variable: 'SUPABASE_PUBLISHABLE_KEYS' | 'SUPABASE_SECRET_KEYS'): string {
  const prefix = variable === 'SUPABASE_SECRET_KEYS' ? 'sb_secret_' : 'sb_publishable_';
  let key: unknown;
  try {
    key = JSON.parse(Deno.env.get(variable) ?? 'null')?.default;
  } catch {
    // Reported below.
  }
  if (typeof key !== 'string' || !key.startsWith(prefix)) throw new Error(`${variable} has no "default" ${prefix} key`);
  return key;
}

interface AppleConfig {
  teamId: string;
  keyId: string;
  privateKey: string;
  clientIds: string[];
}

function appleConfig(): AppleConfig | null {
  const teamId = Deno.env.get('APPLE_TEAM_ID')?.trim() ?? '';
  const keyId = Deno.env.get('APPLE_KEY_ID')?.trim() ?? '';
  const privateKey = Deno.env.get('APPLE_PRIVATE_KEY')?.trim() ?? '';
  const clientIds = (Deno.env.get('APPLE_CLIENT_IDS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!teamId || !keyId || !privateKey || !clientIds.length) return null;
  return { teamId, keyId, privateKey, clientIds };
}

function base64url(data: Uint8Array | string): string {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Apple's client secret: a short-lived ES256 JWT signed with the .p8 key (Apple allows up to 6 months). */
async function clientSecret(config: AppleConfig, clientId: string): Promise<string> {
  // The .p8 file as pasted into the secret; "\n" escapes are accepted too.
  const body = config.privateKey
    .replace(/\\n/g, '\n')
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const input = `${base64url(JSON.stringify({ alg: 'ES256', kid: config.keyId, typ: 'JWT' }))}.${base64url(
    JSON.stringify({ iss: config.teamId, iat: now, exp: now + 300, aud: 'https://appleid.apple.com', sub: clientId }),
  )}`;
  // WebCrypto returns the raw r||s signature JWS expects for ES256.
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(input)));
  return `${input}.${base64url(signature)}`;
}

/** Revokes an Apple refresh token. Returns false (and logs) when Apple or the secrets are not available. */
async function revokeAtApple(clientId: string, token: string): Promise<boolean> {
  const config = appleConfig();
  if (!config) {
    console.error('apple-revoke: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY or APPLE_CLIENT_IDS is missing; token not revoked');
    return false;
  }
  const response = await fetch(APPLE_REVOKE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: await clientSecret(config, clientId),
      token,
      token_type_hint: 'refresh_token',
    }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!response?.ok) {
    const result = (await response?.json().catch(() => null)) as { error?: unknown } | null;
    console.error('apple-revoke: Apple did not revoke the token', response?.status ?? 'unreachable', result?.error);
    return false;
  }
  return true;
}

Deno.serve(async (req: Request) => {
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'VEYRA_INVALID_INPUT' }, 405);

  try {
    const body = (await req.json().catch(() => null)) as { delete_account?: unknown } | null;
    if (body?.delete_account !== true) return reply({ error: 'VEYRA_INVALID_INPUT' }, 400);

    // Everything the user does here runs with their own JWT, exactly like the app's direct RPC call.
    const client = createClient(Deno.env.get('SUPABASE_URL')!, supabaseKey('SUPABASE_PUBLISHABLE_KEYS'), {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user || auth.user.is_anonymous) return reply({ error: 'VEYRA_AUTH_REQUIRED' }, 401);
    const userId = auth.user.id;

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, supabaseKey('SUPABASE_SECRET_KEYS'));

    // 1. Take the token out before the deletion erases it.
    const { data: rows, error: takeError } = await admin.rpc('apple_take_refresh_token', { p_user: userId });
    if (takeError) console.error('apple-revoke: take failed; deleting without revocation', takeError);
    const stored = ((rows ?? []) as { client_id: string; refresh_token: string }[])[0] ?? null;

    // 2. The deletion itself, as the user.
    const { error: deleteError } = await client.rpc('delete_my_account');
    if (deleteError) {
      if (stored) {
        // The account stays: keep its token for a later deletion.
        const { error } = await admin.rpc('apple_store_refresh_token', { p_user: userId, p_client_id: stored.client_id, p_token: stored.refresh_token });
        if (error) console.error('apple-revoke: restore failed', error);
      }
      const code = deleteError.message?.match(/VEYRA_[A-Z0-9_]+/)?.[0];
      if (!code) console.error('apple-revoke: delete_my_account failed', deleteError);
      return reply({ error: code ?? 'VEYRA_UNKNOWN', ...(code ? {} : { detail: deleteError.message ?? null }) }, code ? 400 : 500);
    }

    // 3. Deleted: revoke at Apple. Best-effort; the answer is a success either way.
    let revoked = false;
    if (stored) {
      try {
        revoked = await revokeAtApple(stored.client_id, stored.refresh_token);
      } catch (err) {
        console.error('apple-revoke: revoke failed', err);
      }
    }
    return reply({ deleted: true, revoked });
  } catch (err) {
    console.error('apple-revoke failed', err);
    return reply({ error: 'VEYRA_UNKNOWN' }, 500);
  }
});
