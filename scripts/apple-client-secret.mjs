#!/usr/bin/env node
/**
 * Supabase → Authentication → Sign In / Providers → Apple → "Secret Key (for OAuth)" alanı için istemci gizli anahtarı (JWT) üretir.
 * Apple bu anahtarın en fazla 6 ay geçerli olmasına izin verir; süre dolmadan yeniden üretip Supabase'e yapıştırın.
 *
 * Kullanım (proje klasöründen; .p8 dosyası yalnızca kendi bilgisayarınızda kalır; depoya EKLEMEYİN).
 * Adım adım anlatım: APPLE-GIRIS-REHBERI.md bölüm 5.
 *   node scripts/apple-client-secret.mjs --team RB4H4UYU2R --key ABC123DEFG --client tr.com.rango.web --p8 ~/AuthKey_ABC123DEFG.p8
 *
 * --client: Apple Developer'da oluşturduğunuz Services ID (web girişi için). Çıktı yalnızca ekrana yazılır.
 */
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, i, all) => {
    if (value.startsWith('--')) pairs.push([value.slice(2), all[i + 1]]);
    return pairs;
  }, []),
);
const { team, key, client } = args;
const p8 = args.p8?.replace(/^~(?=\/)/, homedir());
if (!team || !key || !client || !p8) {
  console.error('Eksik parametre. Örnek: node scripts/apple-client-secret.mjs --team TEAMID --key KEYID --client tr.com.rango.web --p8 ./AuthKey_KEYID.p8');
  process.exit(1);
}

const b64url = (input) => Buffer.from(input).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const days = 180;
const header = { alg: 'ES256', kid: key, typ: 'JWT' };
const payload = { iss: team, iat: now, exp: now + days * 86400, aud: 'https://appleid.apple.com', sub: client };
const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
const signature = sign('sha256', Buffer.from(input), { key: createPrivateKey(readFileSync(p8, 'utf8')), dsaEncoding: 'ieee-p1363' });

console.log(`${input}.${signature.toString('base64url')}`);
console.error(`\nGeçerlilik: ${new Date((now + days * 86400) * 1000).toISOString().slice(0, 10)} tarihine kadar. Bu tarihten önce yeniden üretin.`);
