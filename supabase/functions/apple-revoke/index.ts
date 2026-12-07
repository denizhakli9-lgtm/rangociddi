import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

/**
 * Sign in with Apple, App Store guideline 5.1.1(v): before a customer account is deleted, revokes the
 * caller's Apple refresh token (stored by apple-token) at https://appleid.apple.com/auth/revoke, so the app
 * no longer appears under the person's "Sign in with Apple" apps. The stored token is removed in the same
 * step (apple_take_refresh_token). Called best-effort by the account deletion screen; deletion never waits
 * for Apple. Answers { revoked: false } when there is nothing to revoke.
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

Deno.serve(async (req: Request) => {
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'VEYRA_INVALID_INPUT' }, 405);

  try {
    const client = createClient(Deno.env.get('SUPABASE_URL')!, supabaseKey('SUPABASE_PUBLISHABLE_KEYS'), {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user || auth.user.is_anonymous) return reply({ error: 'VEYRA_AUTH_REQUIRED' }, 401);

    const config = appleConfig();
    if (!config) {
      console.error('apple-revoke: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY or APPLE_CLIENT_IDS is missing');
      return reply({ error: 'VEYRA_PROVIDER_REQUIRED' }, 503);
    }

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, supabaseKey('SUPABASE_SECRET_KEYS'));
    const { data: rows, error: takeError } = await admin.rpc('apple_take_refresh_token', { p_user: auth.user.id });
    if (takeError) {
      console.error('apple-revoke: take failed', takeError);
      return reply({ error: 'VEYRA_UNKNOWN' }, 500);
    }
    const stored = ((rows ?? []) as { client_id: string; refresh_token: string }[])[0];
    if (!stored) return reply({ revoked: false });

    // Puts the token back when Apple could not be reached, so a later attempt can still revoke it.
    const restore = async () => {
      const { error } = await admin.rpc('apple_store_refresh_token', { p_user: auth.user.id, p_client_id: stored.client_id, p_token: stored.refresh_token });
      if (error) console.error('apple-revoke: restore failed', error);
    };

    const response = await fetch(APPLE_REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: stored.client_id,
        client_secret: await clientSecret(config, stored.client_id),
        token: stored.refresh_token,
        token_type_hint: 'refresh_token',
      }),
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (!response) {
      await restore();
      return reply({ error: 'VEYRA_APPLE_UNAVAILABLE' }, 502);
    }
    if (!response.ok) {
      const result = (await response.json().catch(() => null)) as { error?: unknown } | null;
      console.error('apple-revoke: Apple answered', response.status, result?.error);
      // invalid_grant: already revoked or expired at Apple; nothing left to keep.
      if (result?.error !== 'invalid_grant') await restore();
      return reply({ error: 'VEYRA_APPLE_UNAVAILABLE' }, 502);
    }
    return reply({ revoked: true });
  } catch (err) {
    console.error('apple-revoke failed', err);
    return reply({ error: 'VEYRA_UNKNOWN' }, 500);
  }
});
