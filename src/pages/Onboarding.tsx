import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Logo } from '@/components/ui/Brand';
import { Button } from '@/components/ui/Button';
import { markOnboarded } from '@/pages/Splash';
import { LanguageToggle } from '@/components/ui/LanguageToggle';
import { tx } from '@/i18n/locale';
import { setLightStatusBar } from '@/lib/native';

/** The site's own cover photographs (GORSEL-KAYNAKLARI.md); nothing is loaded from a third party. */
const photo = (name: string) => `${import.meta.env.BASE_URL}sector-${name}.webp`;

const slides = [
  {
    image: photo('hair-5'),
    title: ['Şehrinizdeki işletmeler tek yerde', 'Your city’s businesses in one place'],
    text: ['Kuaförden spaya, berberden cilt bakımına: hizmetleri, fiyatları ve çalışma saatlerini karşılaştırın.', 'From hair salons to spas, barbers to skin care: compare services, prices and opening hours.'],
  },
  {
    image: photo('barber-3'),
    title: ['Size uyan saati seçin', 'Pick the time that suits you'],
    text: ['Hizmetinizi, uzmanınızı ve saatinizi seçin. Yalnızca gerçekten boş olan saatler gösterilir.', 'Choose your service, specialist and time. Only times that are really free are shown.'],
  },
  {
    image: photo('beauty-3'),
    title: ['Kapora ile yerinizi ayırın', 'Secure your spot with a deposit'],
    text: ['İşletme kapora istiyorsa tutarı ödeme öncesinde görürsünüz; kalan tutarı işletmede ödersiniz.', 'If the business asks for a deposit you see the amount before paying; you pay the rest at the business.'],
  },
] as const;

export default function Onboarding() {
  const [index, setIndex] = useState(0);
  const navigate = useNavigate();
  const slide = slides[index];
  const last = index === slides.length - 1;

  // Onboarding replaces itself with where the visitor goes next, as Splash does: it is never shown again,
  // so it must not stay in the history for the iOS edge swipe or Android Back (which leaves the app on the
  // first entry) to return to. That holds for the sign-in and sign-up screens too: they finish with a
  // replace of their own, so a pushed onboarding entry would end up right under the first tab.
  const finish = (to: string) => {
    markOnboarded();
    navigate(to, { replace: true });
  };

  // The photo and its dark top gradient sit under the transparent status bar: light icons there.
  useEffect(() => {
    setLightStatusBar(true);
    return () => setLightStatusBar(false);
  }, []);

  return (
    // Below lg the photo gives way first (flex-1 down to a minimum), so every slide's buttons, the
    // guest option included (App Review 5.1.1), fit a short phone with large system text.
    // min-h-screen (100vh) is the fallback where dvh is unknown (iOS before 15.4, Android WebView before 108).
    <div className="flex min-h-screen flex-col bg-ink supports-[height:100dvh]:min-h-dvh lg:grid lg:min-h-screen lg:grid-cols-2">
      <div className="relative min-h-[calc(8.5rem+env(safe-area-inset-top))] flex-1 overflow-hidden lg:min-h-0">
        {slides.map((s, i) => (
          <img
            key={s.image}
            src={s.image}
            alt=""
            className={`absolute inset-0 h-full w-full object-cover transition-all duration-1000 ${i === index ? 'scale-100 opacity-100' : 'scale-105 opacity-0'}`}
          />
        ))}
        <div className="absolute inset-x-0 bottom-0 h-[min(10rem,55%)] bg-gradient-to-t from-ink to-transparent lg:hidden" />
        <div className="absolute inset-x-0 top-0 h-[calc(7rem+env(safe-area-inset-top))] bg-gradient-to-b from-black/60 to-transparent" />
        <div className="absolute left-6 top-[calc(1.5rem+env(safe-area-inset-top))] [&_span]:text-[#fff]">
          <Logo size="sm" />
        </div>
        {/* 48px touch targets, centred on the logo's line. */}
        <div className="absolute right-4 top-[calc(0.75rem+env(safe-area-inset-top))] flex items-center gap-2">
          <LanguageToggle className="!h-12 !w-12 !text-[#fff]" />
          <button
            type="button"
            onClick={() => finish('/kesfet')}
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-full px-3 text-[13px] font-medium text-[#fff] transition-opacity hover:opacity-80 active:opacity-60"
          >
            {tx('Atla', 'Skip')}
          </button>
        </div>
      </div>

      <div className="relative -mt-16 flex shrink-0 flex-col px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-12 sm:pb-[calc(2.5rem+env(safe-area-inset-bottom))] lg:mt-0 lg:justify-center lg:px-20">
        <div key={index} className="animate-fade-up">
          <p className="mb-3 text-[13px] font-medium text-mist-2">{index + 1} / {slides.length}</p>
          <h1 className="max-w-md font-display text-3xl leading-[1.1] tracking-[-0.02em] text-white min-[380px]:text-4xl sm:text-5xl">{tx(slide.title[0], slide.title[1])}</h1>
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-mist sm:mt-4">{tx(slide.text[0], slide.text[1])}</p>
        </div>

        <div className="mt-6 sm:mt-10">
          <div className="-mx-1.5 mb-5 flex sm:mb-8">
            {slides.map((_, i) => (
              // The bar stays 4px tall; the button around it is a 44px tall touch target that
              // takes no extra room (negative margins).
              <button
                key={i}
                type="button"
                onClick={() => setIndex(i)}
                aria-label={tx(`Slayt ${i + 1}`, `Slide ${i + 1}`)}
                aria-current={i === index ? 'step' : undefined}
                className="-my-5 px-1.5 py-5"
              >
                <span className={`block h-1 rounded-full transition-all duration-500 ${i === index ? 'w-10 bg-gold-500' : 'w-4 bg-line'}`} />
              </button>
            ))}
          </div>
          {last ? (
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button size="lg" full onClick={() => finish('/kayit')}>
                {tx('Hesap oluştur', 'Create account')}
              </Button>
              <Button size="lg" variant="outline" full onClick={() => finish('/giris')}>
                {tx('Giriş yap', 'Sign in')}
              </Button>
              {/* Browsing salons needs no account (App Review 5.1.1): say so on the last slide too, not only via "Atla". */}
              <Button size="lg" variant="ghost" full onClick={() => finish('/kesfet')}>
                {tx('Üye olmadan göz at', 'Browse without an account')}
              </Button>
            </div>
          ) : (
            <Button size="lg" full icon={<ArrowRight className="h-4 w-4" />} className="flex-row-reverse sm:w-auto" onClick={() => setIndex(index + 1)}>
              {tx('Devam et', 'Continue')}
            </Button>
          )}
          <p className="mt-4 text-center text-xs text-mist-2 sm:mt-6 sm:text-left">
            {tx('İşletme sahibi misiniz?', 'Own a business?')}{' '}
            {/* Taller touch target without a taller line (negative margins). */}
            <Link to="/kayit?tip=isletme" replace onClick={markOnboarded} className="-my-3 inline-block py-3 text-gold-400 hover:text-gold-300">
              {tx('İşletmenizi Rango’ya ekleyin', 'Add your business to Rango')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
