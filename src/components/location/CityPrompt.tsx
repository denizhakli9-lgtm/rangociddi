import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { CityPicker, type CityPick } from './CityPicker';
import { cityLocation, useUserLocation } from '@/contexts/LocationContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { useDeviceArea } from '@/lib/useDeviceArea';
import { lockBodyScroll } from '@/lib/scroll';
import { keyboardVisibleHeight, subscribeKeyboardVisibleHeight } from '@/lib/keyboard';
import { tx } from '@/i18n/locale';

/** The pages that list businesses: the ones whose content depends on the city. */
const LISTING_PATHS = new Set(['/', '/kesfet', '/ara', '/kategoriler']);
const DISMISSED_KEY = 'rango.cityPromptDismissed';
/** Search engines and link previews get the page itself, never a dialog over it. */
const BOT = /bot|crawl|spider|slurp|preview|lighthouse|headless|facebookexternalhit|whatsapp|telegram/i;

/**
 * A short screen: the on-screen keyboard is up (the Android app's WebView shrinks to the space above
 * it), a phone held sideways, or a small phone. The iOS app's WebView keeps its height under the
 * keyboard, so there the height left above the keyboard is compared with SHORT_PX as well.
 */
const SHORT_SCREEN = '(max-height: 600px)';
const SHORT_PX = 600;
const PHONE = '(max-width: 639px)';

/** Whether a media query matches, kept up to date (opening the keyboard changes the height). */
function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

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
  const listRef = useRef<HTMLDivElement>(null);
  // Something is typed in the city search.
  const [searching, setSearching] = useState(false);
  const aboveKeyboard = useSyncExternalStore(subscribeKeyboardVisibleHeight, keyboardVisibleHeight, () => null);
  const short = useMedia(SHORT_SCREEN) || (aboveKeyboard !== null && aboveKeyboard <= SHORT_PX);
  const phone = useMedia(PHONE);
  // A compact heading leaves the height to the results: on a short screen (keyboard up), and on a phone
  // while a search is typed (on the mobile website the keyboard covers the lower half of the sheet).
  // It depends on the text typed, not on focus: tapping a result takes focus from the field, and the
  // heading growing back at that moment would move the result away from under the finger.
  const compact = short || (searching && phone);

  const wanted = !hasChosen && !authLoading && LISTING_PATHS.has(pathname);

  useEffect(() => {
    if (!wanted || dismissedThisVisit() || BOT.test(navigator.userAgent)) {
      if (!wanted) setOpen(false);
      return;
    }
    // A moment after the page appears, and only if the account's saved location did not arrive meanwhile.
    const timer = window.setTimeout(() => {
      setSearching(false);
      setOpen(true);
    }, 450);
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
    const unlock = lockBodyScroll();
    dialogRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      unlock();
    };
  }, [open, close]);

  // Once a search is typed in the compact sheet, the field moves to the top of the list area
  // ("Konumumu kullan" scrolls away) so the results get the space above the keyboard.
  useLayoutEffect(() => {
    const area = listRef.current;
    const input = area?.querySelector('input');
    if (!searching || !compact || !area || !input) return;
    area.scrollTop += input.getBoundingClientRect().top - area.getBoundingClientRect().top - 12;
  }, [searching, compact]);

  if (!open) return null;

  // The city search field (in CityPicker) reports its text here as its change event bubbles up.
  const onSearchChange = (event: ChangeEvent<HTMLDivElement>) => {
    const field: EventTarget = event.target;
    if (field instanceof HTMLInputElement && field.type === 'search') setSearching(field.value.trim() !== '');
  };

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

  // data-vv-fit: with the iOS keyboard up the prompt covers only the part of the screen above it
  // (src/index.css), and the sheet's height and the list's bottom padding follow ([.kb-fit_&] classes).
  return (
    <div data-vv-fit="" className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center sm:p-6">
      <div className="absolute inset-0 animate-fade-in bg-black/55" onClick={close} aria-hidden="true" />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="city-prompt-title"
        className="relative flex max-h-[calc(100vh-env(safe-area-inset-top)-1.5rem)] w-full animate-slide-up flex-col overflow-hidden rounded-t-[28px] bg-coal shadow-pop !outline-none supports-[height:100dvh]:max-h-[calc(100dvh-env(safe-area-inset-top)-1.5rem)] sm:max-h-[min(88vh,820px)] sm:max-w-[680px] sm:animate-scale-in sm:rounded-[28px] sm:supports-[height:100dvh]:max-h-[min(88dvh,820px)] [.kb-fit_&]:max-h-[calc(var(--vvh)-env(safe-area-inset-top)-0.5rem)] sm:[.kb-fit_&]:max-h-[calc(var(--vvh)-3rem)]"
      >
        <div className={`relative shrink-0 px-6 sm:px-9 ${compact ? 'pb-3 pt-4' : 'pb-5 pt-7 sm:pt-9'}`}>
          <span className={`mx-auto block h-1 w-10 rounded-full bg-line-strong sm:hidden ${compact ? 'mb-3' : 'mb-5'}`} aria-hidden="true" />
          <button
            type="button"
            onClick={close}
            className={`absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full text-mist-2 transition-colors hover:bg-soft hover:text-white sm:right-5 ${compact ? 'sm:top-2' : 'sm:top-5'}`}
            aria-label={tx('Şimdilik geç', 'Not now')}
          >
            <X className="h-5 w-5" />
          </button>
          {!compact && <p className="text-[13px] font-semibold text-mist">{tx('Hoş geldiniz', 'Welcome')}</p>}
          <h2
            id="city-prompt-title"
            className={`pr-10 font-display font-semibold leading-[1.1] tracking-[-0.02em] text-white ${compact ? 'text-[22px]' : 'mt-1.5 text-[28px] sm:text-[34px]'}`}
          >
            {tx('Hangi şehirde yaşıyorsunuz?', 'Which city do you live in?')}
          </h2>
          {!compact && (
            <p className="mt-2.5 max-w-md text-[15px] leading-relaxed text-mist">
              {tx('Size şehrinizdeki işletmeleri ve boş saatleri gösterelim. Türkiye’nin 81 ilinden birini seçin.', 'We’ll show you businesses and free times in your city. Pick one of Türkiye’s 81 provinces.')}
            </p>
          )}
        </div>

        <div
          ref={listRef}
          onChange={onSearchChange}
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-line px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-9 sm:pb-8 [.kb-fit_&]:pb-6 ${compact ? 'pt-4' : 'pt-5'}`}
        >
          {message && <p role="alert" className="mb-3 rounded-xl bg-soft px-4 py-3 text-sm leading-relaxed text-white">{message}</p>}
          <CityPicker current={hasChosen ? location.city : undefined} onPick={pick} onUseDevice={useDevice} locating={locating} />
          <p className="mt-5 text-xs leading-relaxed text-mist-2">
            {/* The header's location button is there from lg up; below that, the location link sits by the search on Keşfet and Ara. */}
            <span className="lg:hidden">
              {tx('Şehrinizi daha sonra Keşfet ve Ara sayfalarındaki konum bağlantısından değiştirebilirsiniz.', 'You can change your city later from the location link on the Discover and Search pages.')}
            </span>
            <span className="hidden lg:inline">{tx('Şehrinizi daha sonra üstteki konum düğmesinden değiştirebilirsiniz.', 'You can change your city later from the location button at the top.')}</span>{' '}
            {tx('Konumunuzu kullanırsanız tam konumunuz saklanmaz, yalnızca en yakın semt kaydedilir.', 'If you use your location, your exact position is never stored, only the nearest area.')}
          </p>
        </div>
      </div>
    </div>
  );
}
