import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '@/components/ui/Brand';
import { LegalFooter } from '@/components/legal/LegalFooter';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { LanguageToggle } from '@/components/ui/LanguageToggle';
import { useT } from '@/i18n/I18nProvider';
import { tx } from '@/i18n/locale';
import { useHomePath } from '@/lib/homePath';
import { isNative } from '@/lib/platform';

/** One of the site's own cover photographs (see GORSEL-KAYNAKLARI.md); nothing is loaded from a third party. */
const IMAGE = `${import.meta.env.BASE_URL}sector-hair-5.webp`;

/** The header switches in the app: 44px touch targets (Apple's minimum), as in CustomerLayout's header. */
const appTarget = isNative ? 'min-h-11 min-w-11' : '';

/** `eyebrow` is accepted for older callers but not shown: the title already says where the visitor is. */
export function AuthShell({ title, subtitle, children }: { eyebrow?: string; title: string; subtitle: string; children: ReactNode }) {
  const t = useT();
  const homePath = useHomePath();
  return (
    <div className="grid min-h-screen grid-cols-1 bg-ink lg:grid-cols-[1fr_1.1fr]">
      {/*
        The apps draw the status bar over the page (iOS contentInset 'never', Android edge to edge) and these
        screens have no sticky header to pad it, so a strip in the page's own colour keeps a scrolled form from
        running under the clock; unscrolled it cannot be told from the page. It is as tall as the inset: 0px on
        the website. From lg it covers only the form column (the photo's 1fr of 2.1fr): the photo may run
        under the status bar.
      */}
      <div aria-hidden="true" data-status-strip className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[env(safe-area-inset-top)] bg-ink lg:left-[calc(100%/2.1)]" />
      <div className="relative hidden overflow-hidden lg:block">
        <img src={IMAGE} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-12 pb-12 pt-40">
          <p className="max-w-sm font-display text-[40px] leading-[1.08] tracking-[-0.02em] text-[#fff]">{t.brand.tagline}</p>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#fff]/80">{tx('Türkiye genelinde kuaför, berber ve güzellik işletmeleri için online randevu.', 'Online booking for hair, barber and beauty businesses across Türkiye.')}</p>
        </div>
      </div>
      <div className="flex flex-col px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] sm:px-12 lg:px-20">
        <div className="mb-10 flex items-center justify-between gap-4 sm:mb-14">
          {/* In the app the logo link is a 44px tall target as well; the website keeps its 40px row. */}
          <Link to={homePath} aria-label={tx('Rango ana sayfa', 'Rango home')} className={isNative ? 'flex min-h-11 items-center' : undefined}>
            <Logo size="sm" />
          </Link>
          <div className="flex items-center gap-1">
            <LanguageToggle className={appTarget} />
            <ThemeToggle className={appTarget} />
          </div>
        </div>
        <div className="mx-auto w-full max-w-md flex-1">
          <h1 className="font-display text-4xl leading-[1.08] tracking-[-0.02em] text-white sm:text-[44px]">{title}</h1>
          <p className="mb-8 mt-3 text-[15px] leading-relaxed text-mist">{subtitle}</p>
          {children}
        </div>
        <LegalFooter className="mt-14" />
      </div>
    </div>
  );
}
