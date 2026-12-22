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
 * 6. Writes MainActivity.java, which locks phones to portrait while tablets, foldables and Chromebooks
 *    rotate freely (like the iOS app), and caps the WebView's text zoom at 130% of normal
 *    (MOBIL-REHBERI.md, "Ekran yönü" and "Yazı boyutu").
 * 7. Phone notifications (src/lib/push.ts): copies google-services.json (Firebase) from the project folder into the
 *    Android project, and adds the status bar icon and the notification channel. Without the file the app is built
 *    without phone notifications. The file must already be there when `npm run build` runs (vite.config.ts).
 * Every step can run again on an existing android/ folder and gives the same result.
 */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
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
// The orientation is not set in the manifest: android:screenOrientation="portrait" would also lock
// tablets, foldables and Chromebooks on Android 15 and older. MainActivity (below) locks phones only.
// An attribute written there by an earlier version of this script is removed.
let hasActivity = false;
manifest = manifest.replace(/<activity\b[^>]*>/g, (tag) => {
  if (!/android:name="(\.|tr\.com\.rango\.app\.)MainActivity"/.test(tag)) return tag;
  hasActivity = true;
  return tag.replace(/\s*android:screenOrientation="[^"]*"/, '');
});
if (!hasActivity) throw new Error(`[android] ${manifestPath} içinde MainActivity bulunamadı.`);

// Phone notifications. Android draws the status bar icon as a white silhouette, so the full-colour app icon
// would show as a white square: the "R" of the logo (src/components/ui/Brand.tsx) is drawn on its own.
mkdirSync('android/app/src/main/res/drawable', { recursive: true });
writeFileSync(
  'android/app/src/main/res/drawable/ic_stat_rango.xml',
  `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by scripts/android-prepare.mjs. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="40" android:viewportHeight="40">
    <group android:translateX="-12.5" android:translateY="-12">
        <path android:pathData="M22,47V17h11.5a8.5,8.5 0,0 1,0 17H22m11,0l10,13" android:strokeColor="#FFFFFFFF" android:strokeWidth="4.5" android:strokeLineCap="round" android:strokeLineJoin="round" />
    </group>
</vector>
`,
);
for (const [name, value] of [
  ['com.google.firebase.messaging.default_notification_icon', 'android:resource="@drawable/ic_stat_rango"'],
  ['com.google.firebase.messaging.default_notification_channel_id', 'android:value="rango"'],
]) {
  if (!manifest.includes(name)) manifest = manifest.replace('</application>', `    <meta-data android:name="${name}" ${value} />\n    </application>`);
}
const servicesTarget = 'android/app/google-services.json';
if (existsSync('google-services.json')) {
  const services = readFileSync('google-services.json', 'utf8');
  const packages = (JSON.parse(services).client ?? []).map((c) => c.client_info?.android_client_info?.package_name);
  if (!packages.includes('tr.com.rango.app')) throw new Error('[android] google-services.json tr.com.rango.app uygulamasına ait değil (MOBIL-REHBERI.md 3g).');
  writeFileSync(servicesTarget, services);
} else {
  rmSync(servicesTarget, { force: true });
  console.warn('[android] google-services.json yok: uygulama telefon bildirimleri olmadan derlenir (MOBIL-REHBERI.md 3g).');
}
writeFileSync(manifestPath, manifest);

// Orientation: portrait only on phones (shortest side under 600dp), as on iPhone (ios/App/App/Info.plist).
// In landscape a phone gets the tablet layout with the camera cutout and the navigation bar over its
// edges. Tablets, unfolded foldables and Chromebooks rotate freely. The activity handles screen size
// changes itself (configChanges), so folding/unfolding calls onConfigurationChanged and the lock follows.
// Android 16 ignores orientation requests on screens 600dp and wider anyway.
// Navigation bar: on Android 14 and older the page is not drawn under it and it is opaque, black
// unless the app sets a colour. It gets the page colour of the phone's light/dark setting (the launch
// screen's colours), and src/lib/native.ts gives its icons that setting too (SystemBarsStyle.Default),
// so they never end up dark on a dark bar. Android 15+ draws the page under a transparent bar instead.
// Text size: Android WebView scales every font by the phone's font size setting (text zoom = 100 x
// fontScale), while boxes sized in px stay the same, so above about 130% tab bars and buttons overflow.
// The zoom is capped at 130%; any setting up to that, small fonts included, is kept as it is. fontScale
// is not in the activity's configChanges, so a new font size recreates the activity and this runs again.
const activityPath = 'android/app/src/main/java/tr/com/rango/app/MainActivity.java';
mkdirSync(dirname(activityPath), { recursive: true });
writeFileSync(
  activityPath,
  `package tr.com.rango.app;

import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

// Written by scripts/android-prepare.mjs on every build: change it there, not here.
public class MainActivity extends BridgeActivity {

    // Highest system font scale the page's text follows (1.3 = 130%), see MOBIL-REHBERI.md.
    private static final float MAX_FONT_SCALE = 1.3f;
    // Screens whose shortest side is narrower than this (dp) are phones: portrait only.
    private static final int TABLET_MIN_WIDTH_DP = 600;
    // Navigation bar on Android 14 and older: the page colours of the light and dark theme.
    private static final int NAV_BAR_LIGHT = 0xFFFFFFFF;
    private static final int NAV_BAR_DARK = 0xFF0E1013;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        lockPhonesToPortrait(getResources().getConfiguration());
        colorNavigationBar(getResources().getConfiguration());
        // No bridge when the phone has no usable WebView: BridgeActivity shows its own error screen then.
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        float fontScale = getResources().getConfiguration().fontScale;
        webView.getSettings().setTextZoom(Math.round(Math.min(fontScale, MAX_FONT_SCALE) * 100));
    }

    // Folding/unfolding, moving to another display or switching light/dark mode does not recreate the activity.
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        lockPhonesToPortrait(newConfig);
        colorNavigationBar(newConfig);
    }

    @SuppressWarnings("deprecation")
    private void colorNavigationBar(Configuration config) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) return;
        boolean night = (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        getWindow().setNavigationBarColor(night ? NAV_BAR_DARK : NAV_BAR_LIGHT);
    }

    private void lockPhonesToPortrait(Configuration config) {
        // In split screen or a desktop window the size is the window's, not the screen's, and Android
        // ignores orientation requests there anyway; it is decided again when the app is full screen.
        if (isInMultiWindowMode()) return;
        int wanted = config.smallestScreenWidthDp < TABLET_MIN_WIDTH_DP
            ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
        if (getRequestedOrientation() != wanted) setRequestedOrientation(wanted);
    }
}
`,
);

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
