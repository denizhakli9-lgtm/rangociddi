import { useCallback, useState } from 'react';
import { areaAt } from '@/lib/cities';
import { getDevicePosition, isIOS, type PositionError } from '@/lib/platform';
import type { UserLocation } from '@/contexts/LocationContext';
import { tx } from '@/i18n/locale';

/** About 1 km: the device position is never kept more exactly than this. */
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * The location for a device position: the nearest known district of the city it lies in, or, in
 * a city whose districts have no known positions, the position rounded to about 1 km. Undefined
 * outside Turkey. The exact fix is never kept, so a home address is never stored.
 */
export function locationForPosition(latitude: number, longitude: number): UserLocation | undefined {
  const area = areaAt(latitude, longitude);
  if (!area) return undefined;
  const mine = tx('Konumum', 'My location');
  if (area.district) return { label: `${area.district.name} (${mine})`, city: area.city.name, lat: area.district.lat, lng: area.district.lng, precise: true };
  return { label: `${area.city.name} (${mine})`, city: area.city.name, lat: round(latitude), lng: round(longitude), precise: true };
}

/** What to tell the person when the device position could not be read. */
export function positionErrorText(err: PositionError): string {
  switch (err) {
    case 'unsupported':
      return tx('Tarayıcınız konum özelliğini desteklemiyor. Lütfen listeden şehrinizi seçin.', 'Your browser does not support location. Please choose your city from the list.');
    case 'denied':
      return isIOS
        ? tx('Konum izni kapalı. Ayarlar > Rango > Konum’dan izin verebilir ya da listeden şehrinizi seçebilirsiniz.', 'Location access is off. You can allow it in Settings > Rango > Location, or choose your city from the list.')
        : tx('Konum izni alınamadı. Lütfen listeden şehrinizi seçin.', 'Location permission was not granted. Please choose your city from the list.');
    case 'off':
      return isIOS
        ? tx('Telefonunuzun konum servisleri kapalı. Ayarlar > Gizlilik ve Güvenlik > Konum Servisleri’nden açabilir ya da listeden şehrinizi seçebilirsiniz.', 'Location Services are off on your phone. You can turn them on in Settings > Privacy & Security > Location Services, or choose your city from the list.')
        : tx('Telefonunuzun konum özelliği kapalı. Hızlı ayarlardan Konum’u açabilir ya da listeden şehrinizi seçebilirsiniz.', 'Location is turned off on your phone. You can turn it on in quick settings, or choose your city from the list.');
    default:
      return tx('Konumunuz şu an alınamadı. Lütfen listeden şehrinizi seçin.', 'Your location could not be found right now. Please choose your city from the list.');
  }
}

export type DeviceAreaResult = { ok: true; location: UserLocation } | { ok: false; message: string; denied?: boolean };

/** Reads the device position once and turns it into a location (see locationForPosition). */
export function useDeviceArea() {
  const [locating, setLocating] = useState(false);
  const locate = useCallback(async (): Promise<DeviceAreaResult> => {
    setLocating(true);
    try {
      const { latitude, longitude } = await getDevicePosition({ highAccuracy: false, timeout: 10000 });
      const location = locationForPosition(latitude, longitude);
      return location
        ? { ok: true, location }
        : { ok: false, message: tx('Konumunuz Türkiye dışında görünüyor. Lütfen listeden şehrinizi seçin.', 'You seem to be outside Türkiye. Please choose your city from the list.') };
    } catch (err) {
      const e = (typeof err === 'string' ? err : 'unavailable') as PositionError;
      return { ok: false, message: positionErrorText(e), denied: e === 'denied' };
    } finally {
      setLocating(false);
    }
  }, []);
  return { locate, locating };
}
