import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { isIOS, isNative } from '@/lib/platform';
import { safeInternalPath } from '@/lib/safeRedirect';
import { supabase } from '@/lib/supabase';

/**
 * Phone notifications (Android / iOS app only). The app gives this phone's address (its APNs / FCM token) to the
 * signed-in account; every new `notifications` row is then also sent to it by the push-send Edge Function
 * (supabase/migrations/20261222090000_push_notifications.sql).
 *
 * Android builds made without google-services.json have VITE_PUSH_ANDROID empty (vite.config.ts): asking Firebase for
 * a token there would crash the app, so nothing on this page runs.
 */
export const pushSupported = isNative && Capacitor.isPluginAvailable('PushNotifications') && (isIOS || import.meta.env.VITE_PUSH_ANDROID === '1');

/** 'ask': the system question can still be shown. 'denied': only the phone's settings can turn it on. */
export type PushPermission = 'granted' | 'ask' | 'denied';

const TOKEN_KEY = 'rango.push-token';
/** Same id as ANDROID_CHANNEL in supabase/functions/push-send and the manifest entry of scripts/android-prepare.mjs. */
const ANDROID_CHANNEL = 'rango';
const UUID = /^[0-9a-f-]{36}$/i;

/** The account this phone should belong to; null while signed out. */
let account: string | null = null;
let registered = false;
// Registering and unregistering run one after the other, so a quick sign-out and sign-in ends on the last account.
let queue: Promise<void> = Promise.resolve();

function storedToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function storeToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage blocked: the token is asked for again at the next start */
  }
}

/** Brings the server in line with `account` for the token this phone holds. */
function syncToken() {
  queue = queue.then(async () => {
    const token = storedToken();
    if (!token) return;
    if (account) {
      const { error } = await supabase.rpc('register_push_device', { p_token: token, p_platform: isIOS ? 'ios' : 'android' });
      if (error) console.error('push registration failed', error);
      registered = !error;
    } else {
      registered = false;
      // Kept when this fails (offline), so the next start tries again.
      const { error } = await supabase.rpc('unregister_push_device', { p_token: token });
      if (error) console.error('push sign-out failed', error);
      else if (!account) storeToken(null);
    }
  }).catch((err) => console.error('push sync failed', err));
}

/** True while new notifications also arrive as a phone alert, so the app need not point them out itself. */
export function pushActive(): boolean {
  return registered;
}

export async function pushPermission(): Promise<PushPermission> {
  const { receive } = await PushNotifications.checkPermissions();
  return receive === 'granted' ? 'granted' : receive === 'denied' ? 'denied' : 'ask';
}

/** Gets the phone's token; it arrives through the 'registration' listener below. */
async function register() {
  if (!isIOS) {
    // Importance 4: the alert slides in over other apps, as people expect for bookings.
    await PushNotifications.createChannel({ id: ANDROID_CHANNEL, name: 'Rango bildirimleri', importance: 4, visibility: 0 });
  }
  await PushNotifications.register();
}

/** Shows the system question (if it can still be shown) and turns phone notifications on when allowed. */
export async function enablePush(): Promise<PushPermission> {
  let permission = await pushPermission();
  if (permission === 'ask') {
    await PushNotifications.requestPermissions();
    permission = await pushPermission();
  }
  if (permission === 'granted') await register();
  return permission;
}

/**
 * Called with the signed-in user's id (null after sign-out) whenever it changes. Asks for permission the first time
 * someone is signed in; a person who said no is not asked again here (the notifications page offers it).
 */
export async function setPushAccount(userId: string | null): Promise<void> {
  if (!pushSupported) return;
  account = userId;
  syncToken();
  if (!userId) return;
  try {
    const { receive } = await PushNotifications.checkPermissions();
    if (receive === 'granted' || receive === 'prompt') await enablePush();
  } catch (err) {
    console.error('push setup failed', err);
  }
}

/** Listeners, set once at app start (initNative). `open` moves the in-app router to a path. */
export function initPush(open: (path: string) => void) {
  if (!pushSupported) return;
  void PushNotifications.addListener('registration', ({ value }) => {
    storeToken(value);
    if (account) syncToken();
  });
  void PushNotifications.addListener('registrationError', ({ error }) => console.error('push token failed', error));
  // A tapped alert, also when the tap started the app (the plugin keeps the event until this listener exists).
  void PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const data = (notification.data ?? {}) as { link?: unknown; notification_id?: unknown };
    if (typeof data.notification_id === 'string' && UUID.test(data.notification_id)) {
      void supabase.from('notifications').update({ is_read: true }).eq('id', data.notification_id).then(({ error }) => {
        if (error) console.error('push read mark failed', error);
      });
    }
    open(safeInternalPath(typeof data.link === 'string' ? data.link : null) ?? '/bildirimler');
  });
}
