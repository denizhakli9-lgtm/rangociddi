// Mock Supabase backend for Playwright: REST (PostgREST-ish filters), RPC, auth, edge functions.
// E2E_PORT lets two runs share a machine (run_all.sh sets it; default 5199).
const BASE = `http://localhost:${process.env.E2E_PORT || 5199}`;
const SUPA = 'https://mock.supabase.co';
const STORAGE_KEY = 'sb-mock-auth-token';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS,HEAD',
  'access-control-expose-headers': 'content-range, x-supabase-api-version',
};

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

function makeSession(user) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: user.id, role: 'authenticated', aud: 'authenticated', exp, email: user.email, session_id: 'sess-1' })}.c2lnbmF0dXJl`;
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: 'refresh-token-mock',
    user: {
      id: user.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: user.email,
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: {},
      identities: [],
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  };
}

/** Minimal PostgREST filter support on in-memory rows. */
function applyFilters(rows, params) {
  let out = rows.slice();
  for (const [key, raw] of params.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key)) continue;
    if (key === 'or' || key === 'and') continue; // not modelled
    // A filter on an embedded resource ("services.is_active") narrows the embedded rows, not these.
    if (key.includes('.')) continue;
    const m = /^(not\.)?(eq|neq|is|in|gt|gte|lt|lte|like|ilike)\.(.*)$/s.exec(raw);
    if (!m) continue;
    const [, neg, op, val] = m;
    const test = (row) => {
      const v = row[key];
      switch (op) {
        case 'eq': return String(v) === val;
        case 'neq': return String(v) !== val;
        case 'is': return val === 'null' ? v == null : String(v) === val;
        case 'in': {
          const list = val.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, ''));
          return list.includes(String(v));
        }
        case 'gt': return v > val;
        case 'gte': return v >= val;
        case 'lt': return v < val;
        case 'lte': return v <= val;
        default: return true;
      }
    };
    out = out.filter((r) => (neg ? !test(r) : test(r)));
  }
  const limit = params.get('limit');
  if (limit) out = out.slice(0, Number(limit));
  return out;
}

/**
 * state = {
 *   db: { table: rows[] | (ctx) => rows[] },
 *   rpc: { name: (args, ctx) => body | {__status, __body} },
 *   functions: { name: (body, ctx) => {__status, __body} | body },
 *   user: {id,email} | null,
 * }
 * Records every call in state.calls.
 */
async function installMocks(page, state) {
  state.calls = [];
  state.unknown = [];
  await page.route(`${SUPA}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const path = url.pathname;
    let body = null;
    try {
      body = req.postData() ? JSON.parse(req.postData()) : null;
    } catch {
      body = req.postData();
    }
    const json = (status, data, extra = {}) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json', ...extra }, body: data === undefined ? '' : JSON.stringify(data) });
    const ctx = { url, method, path, body, headers: req.headers(), state };

    // ---- auth
    if (path.startsWith('/auth/v1/')) {
      state.calls.push({ kind: 'auth', method, path, body });
      if (path === '/auth/v1/user') return state.user ? json(200, makeSession(state.user).user) : json(401, { code: 401, msg: 'no user' });
      if (path === '/auth/v1/token') return state.user ? json(200, makeSession(state.user)) : json(400, { error: 'invalid_grant' });
      if (path === '/auth/v1/logout') return route.fulfill({ status: 204, headers: CORS });
      return json(200, {});
    }

    // ---- rpc
    if (path.startsWith('/rest/v1/rpc/')) {
      const name = path.slice('/rest/v1/rpc/'.length);
      state.calls.push({ kind: 'rpc', name, args: body ?? Object.fromEntries(url.searchParams) });
      const h = state.rpc?.[name];
      if (!h) {
        state.unknown.push(`rpc:${name}`);
        return json(404, { code: 'PGRST202', message: `Could not find the function public.${name} in the schema cache`, details: null, hint: null });
      }
      const res = await h(body ?? {}, ctx);
      if (res && typeof res === 'object' && '__status' in res) return json(res.__status, res.__body);
      return json(200, res === undefined ? null : res);
    }

    // ---- rest tables
    if (path.startsWith('/rest/v1/')) {
      const table = path.slice('/rest/v1/'.length);
      state.calls.push({ kind: 'rest', method, table, query: url.search, body });
      const src = state.db?.[table];
      if (method === 'GET' || method === 'HEAD') {
        if (src === undefined) state.unknown.push(`table:${table}`);
        const all = typeof src === 'function' ? src(ctx) : src ?? [];
        if (all && all.__status) return json(all.__status, all.__body);
        const rows = applyFilters(all, url.searchParams);
        const accept = req.headers()['accept'] ?? '';
        const range = { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : `*/0` };
        if (method === 'HEAD') return route.fulfill({ status: 200, headers: { ...CORS, ...range } });
        if (accept.includes('vnd.pgrst.object')) {
          if (rows.length !== 1) return json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows`, hint: null });
          return json(200, rows[0], range);
        }
        return json(200, rows, range);
      }
      // writes
      const h = state.writes?.[table];
      if (h) {
        const res = await h(ctx);
        if (res && res.__status) return json(res.__status, res.__body);
        return json(200, res ?? []);
      }
      state.unknown.push(`write:${method}:${table}`);
      return json(200, []);
    }

    // ---- edge functions
    if (path.startsWith('/functions/v1/')) {
      const name = path.slice('/functions/v1/'.length);
      state.calls.push({ kind: 'fn', name, body });
      const h = state.functions?.[name];
      if (!h) {
        state.unknown.push(`fn:${name}`);
        return json(404, { error: 'not found' });
      }
      const res = await h(body, ctx);
      if (res && typeof res === 'object' && '__status' in res) return json(res.__status, res.__body);
      return json(200, res);
    }

    // storage, realtime http, etc.
    state.unknown.push(`other:${method}:${path}`);
    return route.fulfill({ status: 404, headers: CORS, body: '' });
  });
  // Never let the iframe or anything else leave the machine.
  await page.route(/^https:\/\/(?!mock\.supabase\.co)/, (route) => route.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: '<html><body>external stub</body></html>' }));
}

async function signIn(context, user) {
  if (!user) return;
  const session = makeSession(user);
  await context.addInitScript(([key, value]) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  }, [STORAGE_KEY, JSON.stringify(session)]);
}

function rpcCalls(state, name) {
  return state.calls.filter((c) => c.kind === 'rpc' && c.name === name);
}

module.exports = { BASE, SUPA, installMocks, signIn, makeSession, rpcCalls, applyFilters };
