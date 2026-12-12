import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { CityPicker, type CityPick } from './CityPicker';
import { cityLocation, useUserLocation } from '@/contexts/LocationContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { useDeviceArea } from '@/lib/useDeviceArea';
import { tx } from '@/i18n/locale';

/** The pages that list businesses: the ones whose content depends on the city. */
const LISTING_PATHS = new Set(['/', '/kesfet', '/ara', '/kategoriler']);
const DISMISSED_KEY = 'rango.cityPromptDismissed';
/** Search engines and link previews get the page itself, never a dialog over it. */
const BOT = /bot|crawl|spider|slurp|preview|lighthouse|headless|facebookexternalhit|whatsapp|telegram/i;

function dismissedThisVisit(): boolean {
  try {
    return sessionStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Asks a first-time visitor which city they live in, so every list shows that city's businesses.
 * Shown once, on the pages that list businesses, until a city is chosen; closing it keeps the
 * default city for this visit and asks again on the next one. The choice can be changed at any
 * time from the location button (/konum).
 */
export function CityPrompt() {
  const { pathname } = useLocation();
  const { hasChosen, location, setLocation } = useUserLocation();
  const { loading: authLoading } = useAuth();
  const { toast } = useToast();
  const { locate, locating } = useDeviceArea();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const wanted = !hasChosen && !authLoading && LISTING_PATHS.has(pathname);

  useEffect(() => {
    if (!wanted || dismissedThisVisit() || BOT.test(navigator.userAgent)) {
      if (!wanted) setOpen(false);
      return;
    }
    // A moment after the page appears, and only if the account's saved location did not arrive meanwhile.
    const timer = window.setTimeout(() => setOpen(true), 450);
    return () => window.clearTimeout(timer);
  }, [wanted]);

  const close = useCallback(() => {
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      /* storage blocked: closes for now all the same */
    }
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, close]);

  if (!open) return null;

  const pick = async ({ city, district }: CityPick) => {
    setOpen(false);
    await setLocation(district ? { label: district.name, city: city.name, lat: district.lat, lng: district.lng, precise: true } : cityLocation(city.name));
    toast(tx(`Şehriniz ${city.name} olarak ayarlandı`, `Your city is set to ${city.name}`), 'success');
  };

  const useDevice = async () => {
    setMessage(null);
    const result = await locate();
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    setOpen(false);
    await setLocation(result.location);
    toast(tx(`Şehriniz ${result.location.city} olarak ayarlandı`, `Your city is set to ${result.location.city}`), 'success');
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center sm:p-6">
      <div className="absolute inset-0 animate-fade-in bg-black/55" onClick={close} aria-hidden="true" />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="city-prompt-title"
        className="relative flex max-h-[calc(100dvh-env(safe-area-inset-top)-1.5rem)] w-full animate-slide-up flex-col overflow-hidden rounded-t-[28px] bg-coal shadow-pop !outline-none sm:max-h-[min(88dvh,820px)] sm:max-w-[680px] sm:animate-scale-in sm:rounded-[28px]"
      >
        <div className="relative shrink-0 px-6 pb-5 pt-7 sm:px-9 sm:pt-9">
          <span className="mx-auto mb-5 block h-1 w-10 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
          <button
            type="button"
            onClick={close}
            className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full text-mist-2 transition-colors hover:bg-soft hover:text-white sm:right-5 sm:top-5"
            aria-label={tx('Şimdilik geç', 'Not now')}
          >
            <X className="h-5 w-5" />
          </button>
          <p className="text-[13px] font-semibold text-mist">{tx('Hoş geldiniz', 'Welcome')}</p>
          <h2 id="city-prompt-title" className="mt-1.5 pr-10 font-display text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] text-white sm:text-[34px]">
            {tx('Hangi şehirde yaşıyorsunuz?', 'Which city do you live in?')}
          </h2>
          <p className="mt-2.5 max-w-md text-[15px] leading-relaxed text-mist">
            {tx('Size şehrinizdeki işletmeleri ve boş saatleri gösterelim. Türkiye’nin 81 ilinden birini seçin.', 'We’ll show you businesses and free times in your city. Pick one of Türkiye’s 81 provinces.')}
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-line px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-9 sm:pb-8">
          {message && <p role="alert" className="mb-3 rounded-xl bg-soft px-4 py-3 text-sm leading-relaxed text-white">{message}</p>}
          <CityPicker current={hasChosen ? location.city : undefined} onPick={pick} onUseDevice={useDevice} locating={locating} />
          <p className="mt-5 text-xs leading-relaxed text-mist-2">
            {tx('Şehrinizi daha sonra üstteki konum düğmesinden değiştirebilirsiniz. Konumunuzu kullanırsanız tam konumunuz saklanmaz, yalnızca en yakın semt kaydedilir.', 'You can change your city later from the location button at the top. If you use your location, your exact position is never stored, only the nearest area.')}
          </p>
        </div>
      </div>
    </div>
  );
}
