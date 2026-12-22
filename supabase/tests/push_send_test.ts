// push-send Edge Function'ı taklit Supabase, Apple ve Google ile dener; dışarıya istek gitmez.
// Kullanım (proje klasöründe): npx deno run -A --no-lock supabase/tests/push_send_test.ts
const assert = (ok: unknown, message: string) => {
  if (!ok) throw new Error(`BAŞARISIZ: ${message}`);
  console.log(`ok: ${message}`);
};

const pem = (der: ArrayBuffer) => `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(der)))}\n-----END PRIVATE KEY-----\n`;
const ec = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const rsa = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify'],
);
Deno.env.set('SUPABASE_URL', 'https://mock.supabase.co');
Deno.env.set('SUPABASE_SECRET_KEYS', JSON.stringify({ default: 'sb_secret_test' }));

const row = (queue_id: number, platform: string, token: string, extra = {}) => ({
  queue_id, platform, token, notification_id: `n-${queue_id}`, title: `Başlık ${queue_id}`, body: 'Metin', link: '/isletme', ...extra,
});
let queue: ReturnType<typeof row>[] = [];
let finished: { p_done: number[]; p_dead_tokens: string[] }[] = [];
let sent: { url: string; headers: Headers; body: Record<string, never> }[] = [];
let googleDown = false;
let platformsAsked: string[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const text = await request.text();
  if (url.host === 'mock.supabase.co') {
    const args = JSON.parse(text);
    if (args.p_secret !== 'dogru') return json({ message: 'VEYRA_FORBIDDEN', code: 'P0001' }, 400);
    if (url.pathname.endsWith('/push_claim')) {
      platformsAsked = args.p_platforms;
      return json(queue.splice(0, args.p_limit).filter((r) => args.p_platforms.includes(r.platform)));
    }
    finished.push(args);
    return json(null);
  }
  if (url.host === 'oauth2.googleapis.com') {
    if (googleDown) return json({ error: 'invalid_grant' }, 400);
    const [h, p, s] = new URLSearchParams(text).get('assertion')!.split('.');
    const signature = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    assert(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', rsa.publicKey, signature, new TextEncoder().encode(`${h}.${p}`)), 'Google imzası geçerli');
    return json({ access_token: 'google-token', expires_in: 3600 });
  }
  const body = JSON.parse(text);
  sent.push({ url: request.url, headers: request.headers, body });
  if (url.host === 'fcm.googleapis.com') {
    if (body.message.token === 'silinmis') return json({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }, 404);
    if (body.message.token === 'mesgul') return json({ error: { status: 'UNAVAILABLE' } }, 503);
    return json({ name: 'x' });
  }
  const token = url.pathname.split('/').pop();
  if (token === 'gelistirme' && url.host === 'api.push.apple.com') return json({ reason: 'BadDeviceToken' }, 400);
  if (token === 'kaldirilmis') return json({ reason: 'Unregistered' }, 410);
  if (token === 'bozuk') return json({ reason: 'BadDeviceToken' }, 400);
  return new Response(null, { status: 200 });
};

let handler!: (req: Request) => Promise<Response>;
(Deno as unknown as { serve: unknown }).serve = (h: typeof handler) => void (handler = h);
let background: Promise<unknown> = Promise.resolve();
(globalThis as Record<string, unknown>).EdgeRuntime = { waitUntil: (p: Promise<unknown>) => void (background = p) };
await import('../functions/push-send/index.ts');
const call = async (secret?: string) => {
  finished = [];
  sent = [];
  const response = await handler(new Request('https://x/push-send', { method: 'POST', headers: secret ? { 'X-Push-Secret': secret } : {} }));
  await background;
  return response.status;
};
const errors: unknown[] = [];
console.error = (...args: unknown[]) => void errors.push(args);

assert((await call()) === 403, 'gizli anahtarsız çağrı reddedilir');
assert((await call('dogru')) === 503, 'hiçbir servis ayarlı değilse 503');
Deno.env.set('APPLE_TEAM_ID', 'TEAM123456');
Deno.env.set('APNS_KEY_ID', 'KEY1234567');
Deno.env.set('APNS_PRIVATE_KEY', pem(await crypto.subtle.exportKey('pkcs8', ec.privateKey)));
await call('dogru');
assert(platformsAsked.join() === 'ios', 'yalnızca Apple ayarlıysa Android satırları alınmaz');
Deno.env.set('FCM_SERVICE_ACCOUNT', JSON.stringify({ project_id: 'rango-test', client_email: 'a@b.c', private_key: pem(await crypto.subtle.exportKey('pkcs8', rsa.privateKey)) }));
assert((await call('yanlis')) === 403, 'yanlış gizli anahtar reddedilir');

googleDown = true;
queue = [row(8, 'android', 'iyi'), row(9, 'ios', 'iyi')];
await call('dogru');
assert(finished[0].p_done.join() === '9', 'Google girişi başarısızsa Android satırı kuyrukta kalır, iPhone etkilenmez');
googleDown = false;

queue = [
  row(1, 'ios', 'iyi'), row(2, 'ios', 'gelistirme'), row(3, 'ios', 'kaldirilmis'), row(4, 'ios', 'bozuk'),
  row(5, 'android', 'iyi', { body: '', link: null }), row(6, 'android', 'silinmis'), row(7, 'android', 'mesgul'),
];
assert((await call('dogru')) === 202, 'gönderim başlar');
assert(finished.length === 1 && [...finished[0].p_done].sort().join() === '1,2,3,4,5,6', 'meşgul olan dışında hepsi tamamlanır, o yeniden denenir');
assert([...finished[0].p_dead_tokens].sort().join() === 'bozuk,kaldirilmis,silinmis', 'uygulamanın silindiği telefonlar bildirilir');
const apple = sent.find((s) => s.url === 'https://api.push.apple.com/3/device/iyi')!;
const [h, p, s] = apple.headers.get('authorization')!.replace('bearer ', '').split('.');
const signature = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
assert(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, ec.publicKey, signature, new TextEncoder().encode(`${h}.${p}`)), 'Apple imzası geçerli');
assert(apple.headers.get('apns-topic') === 'tr.com.rango.app', 'Apple konusu uygulama kimliği');
assert(JSON.stringify(apple.body) === JSON.stringify({ aps: { alert: { title: 'Başlık 1', body: 'Metin' }, sound: 'default' }, notification_id: 'n-1', link: '/isletme' }), 'Apple içeriği');
assert(sent.some((x) => x.url === 'https://api.sandbox.push.apple.com/3/device/gelistirme'), 'Xcode derlemesi için deneme sunucusu denenir');
const google = sent.find((x) => (x.body as { message?: { token: string } }).message?.token === 'iyi')!;
assert(google.url.includes('/projects/rango-test/') && google.headers.get('authorization') === 'Bearer google-token', 'Google adresi ve yetkisi');
assert(JSON.stringify((google.body as { message: unknown }).message) === JSON.stringify({
  token: 'iyi', notification: { title: 'Başlık 5' }, data: { notification_id: 'n-5', link: '' },
  android: { priority: 'HIGH', ttl: '86400s', notification: { channel_id: 'rango', tag: 'n-5' } },
}), 'Google içeriği');

queue = Array.from({ length: 450 }, (_, i) => row(100 + i, 'ios', `t${i}`));
await call('dogru');
assert(sent.length === 450 && finished.map((f) => f.p_done.length).join() === '200,200,50', 'büyük duyuru parça parça gönderilir');
console.log('TÜM TESTLER GEÇTİ');
Deno.exit(0);
