import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

/**
 * Sign in with Apple, App Store guideline 5.1.1(v): keeps the signed-in user's Apple refresh token so that
 * apple-revoke can revoke it at Apple when the account is deleted.
 *
 * Body, one of:
 *   { code, client_id? }  authorization code from the app's native Sign in with Apple sheet. Exchanged at
 *                         https://appleid.apple.com/auth/token for a refresh token.
 *   { refresh_token }     Apple refresh token that Supabase returned after the website's Apple sign-in
 *                         (session.provider_refresh_token). Checked at the same endpoint, not exchanged.
 * The token is stored only when Apple's ID token names the caller's own Apple account (`sub`).
 *
 * Secrets: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY (contents of the Sign in with Apple .p8 key) and
 * APPLE_CLIENT_IDS (comma-separated: the app's bundle id tr.com.rango.app and the website's Services ID).
 * Supabase provides SUPABASE_URL, SUPABASE_PUBLISHABLE_KEYS and SUPABASE_SECRET_KEYS itself.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const APPLE_TOKEN_URL = 'https://appleid.apple.com/auth/token';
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

/** Claims of an ID token received directly from Apple over TLS (so not verified again here). */
function idTokenClaims(token: unknown): Record<string, unknown> | null {
  if (typeof token !== 'string') return null;
  try {
    const part = token.split('.')[1] ?? '';
    const json = new TextDecoder().decode(Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'VEYRA_INVALID_INPUT' }, 405);

  try {
    const config = appleConfig();
    if (!config) {
      console.error('apple-token: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY or APPLE_CLIENT_IDS is missing');
      return reply({ error: 'VEYRA_PROVIDER_REQUIRED' }, 503);
    }

    const client = createClient(Deno.env.get('SUPABASE_URL')!, supabaseKey('SUPABASE_PUBLISHABLE_KEYS'), {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user || auth.user.is_anonymous) return reply({ error: 'VEYRA_AUTH_REQUIRED' }, 401);

    // The caller's Sign in with Apple account; its `sub` must match the token Apple answers with.
    const identity = auth.user.identities?.find((i) => i.provider === 'apple');
    const appleSub = String(identity?.identity_data?.sub ?? identity?.id ?? '');
    if (!appleSub) return reply({ error: 'VEYRA_NOT_FOUND' }, 404);

    const body = (await req.json().catch(() => null)) as { code?: unknown; refresh_token?: unknown; client_id?: unknown } | null;
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    const refreshToken = typeof body?.refresh_token === 'string' ? body.refresh_token.trim() : '';
    if ((!code && !refreshToken) || code.length > 2000 || refreshToken.length > 2000) return reply({ error: 'VEYRA_INVALID_INPUT' }, 400);

    // Only allow-listed client ids; the one the app names first. Apple answers invalid_client / invalid_grant
    // for a code or token issued to another client id, so the others are tried in turn.
    const hint = typeof body?.client_id === 'string' ? body.client_id : '';
    const candidates = config.clientIds.includes(hint) ? [hint, ...config.clientIds.filter((c) => c !== hint)] : config.clientIds;

    for (const clientId of candidates) {
      const form = new URLSearchParams({ client_id: clientId, client_secret: await clientSecret(config, clientId) });
      if (code) {
        form.set('grant_type', 'authorization_code');
        form.set('code', code);
      } else {
        form.set('grant_type', 'refresh_token');
        form.set('refresh_token', refreshToken);
      }
      const response = await fetch(APPLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
        signal: AbortSignal.timeout(15000),
      }).catch(() => null);
      if (!response) return reply({ error: 'VEYRA_APPLE_UNAVAILABLE' }, 502);
      const result = (await response.json().catch(() => null)) as { refresh_token?: unknown; id_token?: unknown; error?: unknown } | null;
      if (!response.ok) {
        if (result?.error === 'invalid_client' || result?.error === 'invalid_grant') continue;
        console.error('apple-token: Apple answered', response.status, result?.error);
        return reply({ error: 'VEYRA_APPLE_UNAVAILABLE' }, 502);
      }

      const claims = idTokenClaims(result?.id_token);
      if (claims && String(claims.sub ?? '') !== appleSub) return reply({ error: 'VEYRA_FORBIDDEN' }, 403);
      // A code exchange must return both; a refresh-token check proves the token through Apple's answer.
      if (code && (!claims || typeof result?.refresh_token !== 'string')) return reply({ error: 'VEYRA_APPLE_UNAVAILABLE' }, 502);
      const token = code ? (result!.refresh_token as string) : refreshToken;

      const admin = createClient(Deno.env.get('SUPABASE_URL')!, supabaseKey('SUPABASE_SECRET_KEYS'));
      const { error: storeError } = await admin.rpc('apple_store_refresh_token', { p_user: auth.user.id, p_client_id: clientId, p_token: token });
      if (storeError) {
        const errorCode = storeError.message?.match(/VEYRA_[A-Z0-9_]+/)?.[0];
        if (!errorCode) console.error('apple-token: store failed', storeError);
        return reply({ error: errorCode ?? 'VEYRA_UNKNOWN' }, errorCode ? 400 : 500);
      }
      return reply({ stored: true });
    }
    // No allow-listed client id accepted the code / token (expired, used, or issued to another app).
    return reply({ error: 'VEYRA_INVALID_INPUT' }, 400);
  } catch (err) {
    console.error('apple-token failed', err);
    return reply({ error: 'VEYRA_UNKNOWN' }, 500);
  }
});
