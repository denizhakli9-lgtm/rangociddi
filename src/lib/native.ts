import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { isTextField } from '@/lib/keyboard';
import { isNative } from '@/lib/platform';
import { initPush } from '@/lib/push';
import { pageColor } from '@/lib/theme';

const SITE_HOSTS = ['rango.com.tr', 'www.rango.com.tr'];

/** Set while a screen draws a dark photo under the status bar (onboarding): light icons there. */
let lightStatusBar = false;

/**
 * Android: whether the page itself is drawn under the navigation bar, so the bar shows the app's
 * page colour. Only then may the bar's icons follow the app's theme. SystemBars draws the page
 * edge to edge only on WebView 140+ (then env(safe-area-inset-bottom) is the bar's height); on
 * older WebViews it pads the page off the bars instead (the insets are 0 there) and the bar shows
 * the window background, which follows the phone's light/dark setting, as does the opaque bar of
 * Android 14 and older (MainActivity, scripts/android-prepare.mjs). The bar's icons then follow
 * the phone's setting too (SystemBarsStyle.Default), or they could end up dark on a dark bar.
 */
let pageUnderNavBar = false;
/** Hidden element as tall as env(safe-area-inset-bottom), created by initNative on Android. */
let navBarProbe: HTMLElement | null = null;

function measurePageUnderNavBar(): boolean {
  // While the keyboard is up SystemBars reports no bottom inset (the keyboard covers the bar), so
  // the last answer stands until it closes.
  if (!navBarProbe || document.documentElement.classList.contains('kb-open') || isTextField(document.activeElement)) return pageUnderNavBar;
  return navBarProbe.getBoundingClientRect().height > 0;
}

/**
 * The system bars follow the app's light/dark theme. 'Dark' styles mean light icons for a dark
 * background, 'Light' styles dark icons for a light one.
 * - iOS: the StatusBar plugin.
 * - Android: Capacitor's SystemBars drives both the status and the navigation bar, and re-applies
 *   its stored style on every configuration change (system dark mode...), so it must hold the app's
 *   style, not the launch one. StatusBar does the same for the status bar, so it is kept in step.
 *   The navigation bar follows the app's theme only over the page (see pageUnderNavBar).
 * All calls are sent at once, in order, so the last sync always wins.
 */
async function syncStatusBar() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const lightIcons = dark || lightStatusBar;
  const calls: Promise<unknown>[] = [StatusBar.setStyle({ style: lightIcons ? Style.Dark : Style.Light })];
  if (Capacitor.getPlatform() === 'android') {
    pageUnderNavBar = measurePageUnderNavBar();
    const navStyle = !pageUnderNavBar ? SystemBarsStyle.Default : dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
    calls.push(
      SystemBars.setStyle({ style: lightIcons ? SystemBarsStyle.Dark : SystemBarsStyle.Light, bar: SystemBarType.StatusBar }),
      SystemBars.setStyle({ style: navStyle, bar: SystemBarType.NavigationBar }),
    );
  }
  // Only Android 14 and below paint this behind the status bar (Android 15+ ignores it; on iOS it
  // only shows when overlaysWebView is false, and it is true here). Transparent over a photo.
  calls.push(StatusBar.setBackgroundColor({ color: lightStatusBar ? '#00000000' : pageColor() }));
  // A plugin missing on this platform rejects; the others still apply.
  await Promise.allSettled(calls);
}

/**
 * Light status bar icons while a screen with a dark photo under the transparent status bar is
 * shown (onboarding); `false` returns to the theme's style. App only.
 */
export function setLightStatusBar(on: boolean) {
  if (!isNative || lightStatusBar === on) return;
  lightStatusBar = on;
  void syncStatusBar();
}

/**
 * iOS resets the status bar to its default style whenever the app's screen re-appears after a
 * full-screen sheet (in-app browser, PayTR, camera), which can make the clock unreadable on the
 * light theme. JS gets no event for that moment, so the style is applied again once the closing
 * animation is over (twice, in case the animation runs long).
 */
export function resyncStatusBarSoon() {
  if (!isNative) return;
  // Right away too, so a dark-theme user sees the light-text bar again as early as possible.
  void syncStatusBar();
  setTimeout(() => void syncStatusBar(), 400);
  setTimeout(() => void syncStatusBar(), 1000);
}

/** Closes the in-app browser sheet, if one is open, and restores the status bar afterwards. */
export async function closeInAppBrowser(): Promise<void> {
  if (!isNative) return;
  try {
    await Browser.close();
  } catch {
    /* no sheet was open */
  }
  resyncStatusBarSoon();
}

/** Moves the in-app router to `path` without reloading the app. */
function goTo(path: string) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/**
 * Native glue for the Android / iOS app. Does nothing on the website.
 * Called once from main.tsx before React renders.
 */
export function initNative() {
  if (!isNative) return;

  if (Capacitor.getPlatform() === 'android') {
    navBarProbe = document.createElement('div');
    navBarProbe.setAttribute('aria-hidden', 'true');
    navBarProbe.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none';
    document.body.appendChild(navBarProbe);
    // The insets can arrive after the first frame (and change with the navigation mode or the keyboard).
    // ResizeObserver needs WebView 64; older ones keep the answer from the theme syncs.
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => {
        if (measurePageUnderNavBar() !== pageUnderNavBar) void syncStatusBar();
      }).observe(navBarProbe);
    }
    // Insets that arrive while a text field has focus are not taken then (measurePageUnderNavBar),
    // and nothing else would look again, so the answer is checked once the field has lost focus and
    // kb-open is gone (src/lib/keyboard.ts clears it 80ms after focusout).
    let recheck: number | undefined;
    document.addEventListener('focusout', () => {
      window.clearTimeout(recheck);
      recheck = window.setTimeout(() => {
        if (measurePageUnderNavBar() !== pageUnderNavBar) void syncStatusBar();
      }, 300);
    });
    // SystemBars stores Default as the light/dark style it meant at that moment, so a navigation bar
    // that follows the phone's setting is set again when the phone switches between light and dark.
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (!pageUnderNavBar) void syncStatusBar();
    });
  }
  void syncStatusBar();
  window.addEventListener('rango:theme', () => void syncStatusBar());
  // The native screen re-appears: in-app browser closed by the user ("Bitti" / swipe down), app back
  // from the background, photo/camera picker closed (a picked file or a cancel).
  void Browser.addListener('browserFinished', resyncStatusBarSoon);
  void App.addListener('resume', resyncStatusBarSoon);
  const onFilePicker = (e: Event) => {
    if (e.target instanceof HTMLInputElement && e.target.type === 'file') resyncStatusBarSoon();
  };
  document.addEventListener('change', onFilePicker, true);
  document.addEventListener('cancel', onFilePicker, true);

  // Android hardware/gesture back: go back inside the app, leave it only from the first screen.
  void App.addListener('backButton', ({ canGoBack }) => {
    // An open modal closes first (Modal listens for Escape).
    const modal = document.querySelector('[role="dialog"]');
    if (modal) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return;
    }
    if (canGoBack && (window.history.state?.idx ?? 0) > 0) window.history.back();
    else void App.exitApp();
  });

  // Links to rango.com.tr opened from e-mail, WhatsApp etc. (App Links / Universal Links,
  // see MOBIL-REHBERI.md) open the matching page inside the app.
  void App.addListener('appUrlOpen', ({ url }) => {
    try {
      const u = new URL(url);
      if (!SITE_HOSTS.includes(u.hostname)) return;
      // PayTR's return page (see paytr-token): close the payment sheet and show the booking's payment screen.
      if (u.pathname === '/odeme-sonuc.html') {
        const id = u.searchParams.get('randevu') ?? '';
        void closeInAppBrowser();
        if (/^[0-9a-f-]{36}$/i.test(id)) goTo(`/odeme/${id}?paytr=${u.searchParams.get('durum') === 'ok' ? 'ok' : 'hata'}`);
        return;
      }
      const path = u.pathname + u.search + u.hash;
      // Auth links (password reset, e-mail confirmation) carry tokens that Supabase only reads
      // when the app starts, so those reload the app at that address; others just navigate.
      if (/access_token=|refresh_token=|type=recovery|error_code=/.test(u.hash) || /[?&](code|token_hash)=/.test(u.search)) {
        window.location.replace(path);
      } else {
        goTo(path);
      }
    } catch {
      /* not a URL we handle */
    }
  });

  // A tapped phone notification opens the page it is about.
  initPush(goTo);

  // Hide the launch screen once the first frame is drawn.
  requestAnimationFrame(() => void SplashScreen.hide({ fadeOutDuration: 200 }));
}
