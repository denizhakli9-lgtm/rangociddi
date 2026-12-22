import { useEffect, useState } from 'react';
import { App } from '@capacitor/app';
import { BellOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { canOpenAppSettings, openAppSettings } from '@/lib/platform';
import { enablePush, pushPermission, pushSupported, type PushPermission } from '@/lib/push';
import { tx } from '@/i18n/locale';

/** On the notifications page of the app: tells people whose phone notifications are off how to turn them on. */
export function PushPrompt() {
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pushSupported) return;
    let active = true;
    const check = async (returned: boolean) => {
      const now = await pushPermission();
      if (!active) return;
      setPermission(now);
      // Back from the phone's settings with the permission on: register this phone.
      if (returned && now === 'granted') await enablePush();
    };
    const fail = (err: unknown) => console.error('push check failed', err);
    check(false).catch(fail);
    const resumed = App.addListener('resume', () => void check(true).catch(fail));
    return () => {
      active = false;
      void resumed.then((l) => l.remove());
    };
  }, []);

  if (permission === null || permission === 'granted') return null;

  const turnOn = async () => {
    setBusy(true);
    try {
      setPermission(await enablePush());
    } catch (err) {
      console.error('push enable failed', err);
    }
    setBusy(false);
  };

  return (
    <section className="card mb-6 flex flex-wrap items-center gap-4 p-4">
      <BellOff className="h-5 w-5 shrink-0 text-mist" />
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm font-semibold text-white">{tx('Telefon bildirimleri kapalı', 'Phone notifications are off')}</p>
        <p className="mt-0.5 text-sm text-mist">
          {permission === 'ask' || canOpenAppSettings
            ? tx('Açarsanız randevu ve mesaj bildirimleri uygulama kapalıyken de telefonunuza gelir.', 'Turn them on to get booking and message alerts even when the app is closed.')
            : tx('Telefonunuzun Ayarlar > Uygulamalar > Rango > Bildirimler bölümünden açabilirsiniz.', 'You can turn them on in your phone under Settings > Apps > Rango > Notifications.')}
        </p>
      </div>
      {permission === 'ask' ? (
        <Button size="sm" loading={busy} onClick={turnOn}>{tx('Aç', 'Turn on')}</Button>
      ) : canOpenAppSettings ? (
        <Button size="sm" onClick={openAppSettings}>{tx('Ayarları aç', 'Open settings')}</Button>
      ) : null}
    </section>
  );
}
