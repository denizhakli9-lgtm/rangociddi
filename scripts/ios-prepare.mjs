#!/usr/bin/env node
/**
 * Prepares the iOS project for a build (MOBIL-REHBERI.md, iOS section). Run on the Mac after `npm run build`
 * (`npm run ios` does both and opens Xcode):
 *
 *   node scripts/ios-prepare.mjs
 *
 * Unlike android/, ios/ is kept in git: Xcode stores the signing team there. Every step below is
 * idempotent, so it is safe to run before each build, and it also repairs a freshly re-created ios/.
 *
 * 1. Creates ios/ with Capacitor if it does not exist yet, then syncs dist/ and the plugins.
 * 2. Generates the app icon and launch screen from assets/ (icon.png, splash.png, splash-dark.png).
 * 3. Writes the Info.plist keys App Review checks: permission texts (location, camera, photos),
 *    export compliance (HTTPS only), Turkish as the development language, portrait-only iPhone.
 *    Also turns on the iOS edge swipe for going back (SceneDelegate.swift).
 * 4. Adds the app's privacy manifest (PrivacyInfo.xcprivacy) to the Xcode project.
 * 5. Build settings: iPhone only, version / build number from IOS_VERSION / IOS_BUILD_NUMBER,
 *    signing team from IOS_TEAM_ID (all optional; Xcode keeps whatever was set there before).
 *    App Store Connect only accepts a build number higher than every one uploaded for that version.
 * 6. Google / Apple sign-in (src/lib/socialAuth.ts): the "Sign in with Apple" entitlement
 *    (App/App.entitlements, CODE_SIGN_ENTITLEMENTS) and Google Sign-In's URL scheme, the reversed
 *    VITE_GOOGLE_IOS_CLIENT_ID (read like Vite does: environment, then .env files). Without that
 *    variable the scheme stays a placeholder and the app shows no Google button.
 * 7. Phone notifications (src/lib/push.ts): the push entitlement and the two AppDelegate.swift methods that pass
 *    Apple's device token to @capacitor/push-notifications.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, copyFileSync, readdirSync, unlinkSync } from 'node:fs';
import { loadEnv } from 'vite';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });
const fail = (msg) => {
  console.error(`[ios] ${msg}`);
  process.exit(1);
};

if (!existsSync('dist/index.html')) fail('dist/ yok: önce "npm run build" çalıştırın.');

if (!existsSync('ios/App/App.xcodeproj')) run('npx cap add ios');
run('npx cap sync ios');

run(
  "npx --yes @capacitor/assets@3 generate --ios --assetPath assets --iconBackgroundColor '#131519' --iconBackgroundColorDark '#131519' --splashBackgroundColor '#ffffff' --splashBackgroundColorDark '#0e1013'",
);

// The Capacitor template's own splash images stay next to the generated ones; Xcode warns about
// files an asset catalog does not reference, so drop them.
for (const set of ['AppIcon.appiconset', 'Splash.imageset']) {
  const dir = `ios/App/App/Assets.xcassets/${set}`;
  const used = new Set(JSON.parse(readFileSync(`${dir}/Contents.json`, 'utf8')).images.map((i) => i.filename));
  for (const f of readdirSync(dir)) if (f.endsWith('.png') && !used.has(f)) unlinkSync(`${dir}/${f}`);
}

// ---------------------------------------------------------------- Info.plist
const plistPath = 'ios/App/App/Info.plist';
let plist = readFileSync(plistPath, 'utf8');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const str = (s) => `<string>${esc(s)}</string>`;
const arr = (items) => `<array>\n${items.map((i) => `\t\t${str(i)}`).join('\n')}\n\t</array>`;

/** Sets a top-level key (string, bool or string array) in Info.plist, replacing any existing value. */
function setKey(key, valueXml) {
  const existing = new RegExp(
    `(\\n[ \\t]*<key>${key}</key>\\s*)(<string>[^<]*</string>|<true/>|<false/>|<array>[\\s\\S]*?</array>)`,
  );
  if (existing.test(plist)) {
    plist = plist.replace(existing, (_, head) => `${head}${valueXml}`);
  } else {
    const end = plist.lastIndexOf('</dict>');
    plist = `${plist.slice(0, end)}\t<key>${key}</key>\n\t${valueXml}\n${plist.slice(end)}`;
  }
}

const LOCATION_TEXT =
  'Konumunuz yalnızca siz istediğinizde kullanılır: müşteriler için size en yakın kuaför, berber ve güzellik salonlarını listelemek, işletme sahipleri için salonun haritadaki yerini işaretlemek. Örnek: "Konumumu kullan" düğmesine bastığınızda yakınınızdaki salonlar mesafeye göre sıralanır.';

const PLIST = {
  // Turkish first: system texts (permission buttons, the in-app browser's "Done") follow the phone's
  // language, and the app ships Turkish and English.
  CFBundleDevelopmentRegion: str('tr'),
  CFBundleLocalizations: arr(['tr', 'en']),
  // Permission texts the user sees; App Review rejects vague ones (guideline 5.1.1).
  // Without the location text iOS silently ignores the request and "Konumumu kullan" never answers.
  NSLocationWhenInUseUsageDescription: str(LOCATION_TEXT),
  // Never shown (the app only asks "while using"), but @capacitor/geolocation links a library that can
  // track in the background, so Apple's upload check asks for it (plugin README; ITMS-90683).
  NSLocationAlwaysAndWhenInUseUsageDescription: str(LOCATION_TEXT),
  // Image inputs offer "Take Photo": without this text iOS closes the app.
  NSCameraUsageDescription: str(
    'İşletme sahipleri salon, logo ve çalışan fotoğrafını kamerayla çekip işletme sayfasına ekleyebilir. Örnek: "Fotoğraf Çek" ile salonunuzun iç mekânını çekip galeriye eklemek.',
  ),
  NSPhotoLibraryUsageDescription: str(
    'İşletme sahipleri salon, logo ve çalışan fotoğraflarını galeriden seçip işletme sayfasına ekleyebilir. Örnek: salonunuzun kapak fotoğrafını seçmek.',
  ),
  NSPhotoLibraryAddUsageDescription: str(
    'Uzun basıp "Fotoğraflara Ekle"yi seçtiğiniz görseller fotoğraf arşivinize kaydedilir. Örnek: beğendiğiniz bir saç modelinin fotoğrafını kaydetmek.',
  ),
  // The app only uses standard HTTPS (exempt encryption): no export compliance questions on every upload.
  ITSAppUsesNonExemptEncryption: '<false/>',
  // The layout is built for portrait phones.
  UISupportedInterfaceOrientations: arr(['UIInterfaceOrientationPortrait']),
  UIRequiredDeviceCapabilities: arr(['arm64']),
};
for (const [key, value] of Object.entries(PLIST)) setKey(key, value);

// Google Sign-In returns to the app through its reversed iOS client id as a URL scheme. The same build-time
// variable turns the Google button on in the web bundle (`vite build` reads it), so they always agree.
// Managed as its own entry in CFBundleURLTypes (setKey cannot handle nested arrays).
const GOOGLE_URL_NAME = 'google-sign-in';
const GOOGLE_SCHEME_PLACEHOLDER = 'com.googleusercontent.apps.REPLACE-WITH-GOOGLE-IOS-CLIENT-ID';
const viteEnv = loadEnv('production', process.cwd(), 'VITE_');
const googleIosClientId = (viteEnv.VITE_GOOGLE_IOS_CLIENT_ID ?? '').trim();
let googleScheme = GOOGLE_SCHEME_PLACEHOLDER;
if (googleIosClientId) {
  if (!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(googleIosClientId)) {
    fail(`Geçersiz VITE_GOOGLE_IOS_CLIENT_ID: ${googleIosClientId} (ör. 1234-abcd.apps.googleusercontent.com)`);
  }
  googleScheme = googleIosClientId.split('.').reverse().join('.');
} else {
  console.warn('[ios] VITE_GOOGLE_IOS_CLIENT_ID yok: uygulamada "Google ile devam et" gösterilmez (Apple ile giriş çalışır).');
}
const googleUrlType = [
  '\t\t<dict>',
  '\t\t\t<key>CFBundleURLName</key>',
  `\t\t\t<string>${GOOGLE_URL_NAME}</string>`,
  '\t\t\t<key>CFBundleURLSchemes</key>',
  '\t\t\t<array>',
  `\t\t\t\t${str(googleScheme)}`,
  '\t\t\t</array>',
  '\t\t</dict>',
].join('\n');
const ownUrlType = new RegExp(`[ \\t]*<dict>\\s*<key>CFBundleURLName</key>\\s*<string>${GOOGLE_URL_NAME}</string>[\\s\\S]*?</array>\\s*</dict>`);
if (ownUrlType.test(plist)) {
  plist = plist.replace(ownUrlType, googleUrlType);
} else if (/<key>CFBundleURLTypes<\/key>\s*<array>/.test(plist)) {
  plist = plist.replace(/(<key>CFBundleURLTypes<\/key>\s*<array>)/, `$1\n${googleUrlType}`);
} else {
  const end = plist.lastIndexOf('</dict>');
  plist = `${plist.slice(0, end)}\t<key>CFBundleURLTypes</key>\n\t<array>\n${googleUrlType}\n\t</array>\n${plist.slice(end)}`;
}
writeFileSync(plistPath, plist);

// ---------------------------------------------------------------- Swipe back
// The edge swipe for going back (WKWebView turns it off) comes from a small CAPBridgeViewController
// subclass kept in SceneDelegate.swift, so no new file has to be added to the Xcode project.
// The Capacitor template creates SceneDelegate.swift without it.
const sceneDelegatePath = 'ios/App/App/SceneDelegate.swift';
if (existsSync(sceneDelegatePath)) {
  let scene = readFileSync(sceneDelegatePath, 'utf8');
  if (!scene.includes('class RangoBridgeViewController')) {
    const rootLine = 'window?.rootViewController = CAPBridgeViewController()';
    if (!scene.includes(rootLine) || !scene.includes('class SceneDelegate')) {
      console.warn('[ios] SceneDelegate.swift beklenen biçimde değil: geri kaydırma hareketi eklenmedi.');
    } else {
      const subclass = [
        '/// Capacitor\'s view controller with the iOS edge swipe for going back (WKWebView turns it off by default).',
        '/// Added by scripts/ios-prepare.mjs.',
        'class RangoBridgeViewController: CAPBridgeViewController {',
        '    override func capacitorDidLoad() {',
        '        super.capacitorDidLoad()',
        '        webView?.allowsBackForwardNavigationGestures = true',
        '    }',
        '}',
        '',
        '',
      ].join('\n');
      scene = scene
        .replace(rootLine, 'window?.rootViewController = RangoBridgeViewController()')
        .replace('class SceneDelegate', `${subclass}class SceneDelegate`);
      writeFileSync(sceneDelegatePath, scene);
    }
  }
} else {
  console.warn('[ios] SceneDelegate.swift yok: geri kaydırma hareketi eklenmedi.');
}

// ---------------------------------------------------------------- Phone notifications
// Without these two methods Apple's device token never reaches the plugin. A fresh Capacitor template lacks them.
const appDelegatePath = 'ios/App/App/AppDelegate.swift';
const appDelegate = existsSync(appDelegatePath) ? readFileSync(appDelegatePath, 'utf8') : '';
if (!appDelegate.includes('capacitorDidRegisterForRemoteNotifications')) {
  const marker = '    func applicationWillResignActive(';
  if (!appDelegate.includes(marker)) {
    console.warn('[ios] AppDelegate.swift beklenen biçimde değil: telefon bildirimleri çalışmaz.');
  } else {
    const hooks = [
      "    // Phone notifications: hands Apple's answer to @capacitor/push-notifications (src/lib/push.ts).",
      '    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {',
      '        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)',
      '    }',
      '',
      '    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {',
      '        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)',
      '    }',
      '',
      '',
    ].join('\n');
    writeFileSync(appDelegatePath, appDelegate.replace(marker, hooks + marker));
  }
}

// ---------------------------------------------------------------- Privacy manifest
const pbxPath = 'ios/App/App.xcodeproj/project.pbxproj';
let pbx = readFileSync(pbxPath, 'utf8');

const manifestTarget = 'ios/App/App/PrivacyInfo.xcprivacy';
copyFileSync('scripts/ios/PrivacyInfo.xcprivacy', manifestTarget);

// Fixed ids so re-running never adds the file twice (Xcode only needs them unique in this project).
const FILE_REF = 'A1B2C3D40000000000000001';
const BUILD_FILE = 'A1B2C3D40000000000000002';
if (!pbx.includes('PrivacyInfo.xcprivacy')) {
  const insertAfter = (marker, line) => {
    const i = pbx.indexOf(marker);
    if (i < 0) fail(`project.pbxproj beklenen biçimde değil (${marker} yok).`);
    pbx = `${pbx.slice(0, i + marker.length)}\n${line}${pbx.slice(i + marker.length)}`;
  };
  insertAfter(
    '/* Begin PBXBuildFile section */',
    `\t\t${BUILD_FILE} /* PrivacyInfo.xcprivacy in Resources */ = {isa = PBXBuildFile; fileRef = ${FILE_REF} /* PrivacyInfo.xcprivacy */; };`,
  );
  insertAfter(
    '/* Begin PBXFileReference section */',
    `\t\t${FILE_REF} /* PrivacyInfo.xcprivacy */ = {isa = PBXFileReference; lastKnownFileType = text.xml; path = PrivacyInfo.xcprivacy; sourceTree = "<group>"; };`,
  );
  // App group (the one holding Info.plist) and the Resources build phase.
  const group = pbx.match(/\/\* App \*\/ = \{\s*isa = PBXGroup;\s*children = \(/);
  if (!group) fail('project.pbxproj: App grubu bulunamadı.');
  insertAfter(group[0], `\t\t\t\t${FILE_REF} /* PrivacyInfo.xcprivacy */,`);
  const resources = pbx.match(/\/\* Resources \*\/ = \{\s*isa = PBXResourcesBuildPhase;\s*buildActionMask = \d+;\s*files = \(/);
  if (!resources) fail('project.pbxproj: Resources aşaması bulunamadı.');
  insertAfter(resources[0], `\t\t\t\t${BUILD_FILE} /* PrivacyInfo.xcprivacy in Resources */,`);
}

// ---------------------------------------------------------------- Entitlements: Sign in with Apple, push
// Automatic signing turns the capabilities on for the App ID from this file at the next build / archive, and
// switches aps-environment to production for App Store and TestFlight builds.
const entitlementsPath = 'ios/App/App/App.entitlements';
const ENTITLEMENTS = {
  'com.apple.developer.applesignin': '\t<key>com.apple.developer.applesignin</key>\n\t<array>\n\t\t<string>Default</string>\n\t</array>\n',
  'aps-environment': '\t<key>aps-environment</key>\n\t<string>development</string>\n',
};
if (!existsSync(entitlementsPath)) {
  writeFileSync(
    entitlementsPath,
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n${Object.values(ENTITLEMENTS).join('')}</dict>\n</plist>\n`,
  );
} else {
  let entitlements = readFileSync(entitlementsPath, 'utf8');
  for (const [key, xml] of Object.entries(ENTITLEMENTS)) {
    if (entitlements.includes(`<key>${key}</key>`)) continue;
    const end = entitlements.lastIndexOf('</dict>');
    if (end < 0) fail(`${entitlementsPath} beklenen biçimde değil.`);
    entitlements = `${entitlements.slice(0, end)}${xml}${entitlements.slice(end)}`;
  }
  writeFileSync(entitlementsPath, entitlements);
}
// Listed in the App group so Xcode shows it (not a resource: it is only read by code signing).
const ENTITLEMENTS_REF = 'A1B2C3D40000000000000003';
if (!pbx.includes('App.entitlements */ = {isa = PBXFileReference')) {
  const ref = pbx.indexOf('/* Begin PBXFileReference section */');
  const group = pbx.match(/\/\* App \*\/ = \{\s*isa = PBXGroup;\s*children = \(/);
  if (ref < 0 || !group) fail('project.pbxproj beklenen biçimde değil (App.entitlements eklenemedi).');
  const refMarker = '/* Begin PBXFileReference section */';
  pbx = pbx.replace(
    refMarker,
    `${refMarker}\n\t\t${ENTITLEMENTS_REF} /* App.entitlements */ = {isa = PBXFileReference; lastKnownFileType = text.plist.entitlements; path = App.entitlements; sourceTree = "<group>"; };`,
  );
  pbx = pbx.replace(group[0], `${group[0]}\n\t\t\t\t${ENTITLEMENTS_REF} /* App.entitlements */,`);
}

// ---------------------------------------------------------------- Build settings
/** Sets a build setting in every build configuration of the app target (the ones with a bundle id). */
function setSetting(name, value) {
  pbx = pbx.replace(/buildSettings = \{([\s\S]*?)\n(\t+)\};/g, (block, body, indent) => {
    if (!body.includes('PRODUCT_BUNDLE_IDENTIFIER')) return block;
    const line = new RegExp(`\\n\\t+${name} = [^;]*;`);
    const entry = `\n${indent}\t${name} = ${value};`;
    return line.test(body)
      ? block.replace(line, entry)
      : `buildSettings = {${body}${entry}\n${indent}};`;
  });
}

setSetting('TARGETED_DEVICE_FAMILY', '1');
setSetting('SUPPORTS_MACCATALYST', 'NO');
setSetting('SUPPORTS_MAC_DESIGNED_FOR_IPHONE_IPAD', 'NO');
setSetting('SUPPORTS_XR_DESIGNED_FOR_IPHONE_IPAD', 'NO');
setSetting('CODE_SIGN_ENTITLEMENTS', 'App/App.entitlements');

const version = process.env.IOS_VERSION;
const build = process.env.IOS_BUILD_NUMBER;
const team = process.env.IOS_TEAM_ID;
if (version) {
  if (!/^\d+(\.\d+){0,2}$/.test(version)) fail(`Geçersiz IOS_VERSION: ${version} (ör. 1.0.1)`);
  setSetting('MARKETING_VERSION', version);
}
if (build) {
  if (!/^\d+(\.\d+){0,2}$/.test(build)) fail(`Geçersiz IOS_BUILD_NUMBER: ${build} (ör. 7)`);
  setSetting('CURRENT_PROJECT_VERSION', build);
}
if (team) {
  if (!/^[A-Z0-9]{10}$/.test(team)) fail(`Geçersiz IOS_TEAM_ID: ${team} (10 karakter, ör. AB12CD34EF)`);
  setSetting('DEVELOPMENT_TEAM', team);
}
writeFileSync(pbxPath, pbx);

const v = pbx.match(/MARKETING_VERSION = ([^;]*);/)?.[1];
const b = pbx.match(/CURRENT_PROJECT_VERSION = ([^;]*);/)?.[1];
const t = pbx.match(/DEVELOPMENT_TEAM = ([^;]*);/)?.[1];
console.log(`[ios] Hazır: tr.com.rango.app, sürüm ${v} (${b})${t ? `, ekip ${t}` : ', ekip: Xcode > Signing & Capabilities'}`);
