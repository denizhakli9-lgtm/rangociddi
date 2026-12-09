#!/usr/bin/env node
/**
 * Prepares the Android project for a build, the same way on any computer and on GitHub Actions
 * (.github/workflows/android.yml). Run after `npm run build`:
 *
 *   node scripts/android-prepare.mjs
 *
 * 1. Creates android/ with Capacitor if it does not exist yet (it is not kept in git), then syncs dist/.
 * 2. Generates the launcher icons and splash screens from assets/ (icon.png, splash.png, splash-dark.png).
 * 3. Adds the location permissions the "Konumumu kullan" button needs (MOBIL-REHBERI.md, section 2).
 * 4. Sets versionCode / versionName when ANDROID_VERSION_CODE / ANDROID_VERSION_NAME are given.
 *    Google Play only accepts a versionCode higher than every one uploaded before.
 * 5. Google sign-in (src/lib/socialAuth.ts, Credential Manager) needs no manifest entry; it only needs
 *    VITE_GOOGLE_WEB_CLIENT_ID when `npm run build` runs. Warns when it is missing (no Google button).
 *    The app offers no Sign in with Apple on Android (see socialAuth.ts).
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnv } from 'vite';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

if (!existsSync('dist/index.html')) {
  console.error('[android] dist/ yok: önce "npm run build" çalıştırın.');
  process.exit(1);
}

if (!existsSync('android')) run('npx cap add android');
run('npx cap sync android');

run(
  "npx --yes @capacitor/assets@3 generate --android --assetPath assets --iconBackgroundColor '#131519' --iconBackgroundColorDark '#131519' --splashBackgroundColor '#ffffff' --splashBackgroundColorDark '#0e1013'",
);

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
let manifest = readFileSync(manifestPath, 'utf8');
for (const perm of ['android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_FINE_LOCATION']) {
  if (!manifest.includes(perm)) manifest = manifest.replace('</manifest>', `    <uses-permission android:name="${perm}" />\n</manifest>`);
}
writeFileSync(manifestPath, manifest);

const gradlePath = 'android/app/build.gradle';
let gradle = readFileSync(gradlePath, 'utf8');
const code = process.env.ANDROID_VERSION_CODE;
const name = process.env.ANDROID_VERSION_NAME;
if (code) {
  if (!/^\d+$/.test(code) || Number(code) > 2100000000) throw new Error(`Geçersiz ANDROID_VERSION_CODE: ${code}`);
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${code}`);
}
if (name) gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${name.replace(/"/g, '')}"`);
writeFileSync(gradlePath, gradle);

const v = gradle.match(/versionCode\s+(\d+)/)?.[1];
const vn = gradle.match(/versionName\s+"([^"]*)"/)?.[1];
if (!(loadEnv('production', process.cwd(), 'VITE_').VITE_GOOGLE_WEB_CLIENT_ID ?? '').trim()) {
  console.warn('[android] VITE_GOOGLE_WEB_CLIENT_ID yok: uygulamada "Google ile devam et" gösterilmez.');
}
console.log(`[android] Hazır: tr.com.rango.app, versionCode ${v}, versionName ${vn}`);
