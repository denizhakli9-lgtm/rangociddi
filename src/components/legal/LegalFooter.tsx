import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '@/components/ui/Brand';
import { WhatsAppIcon } from '@/components/WhatsAppSupport';
import { APP_LEGAL_LINKS, COMPANY, LEGAL_LINKS, PAYMENT_PROVIDER, isPlaceholder, legalPath, type LegalSlug } from '@/lib/legal';
import { locale, tx } from '@/i18n/locale';
import { BUSINESS_SIGNUP_PATH, FOR_BUSINESS_PATH, sectorAnchorPath, siteLinks } from '@/lib/seo/pages/common';
import { SECTORS } from '@/lib/sectors';
import { isNative, newTabClick, openedFromApp } from '@/lib/platform';
import { whatsAppLinkProps } from '@/lib/whatsapp';

/**
 * The legal links every list shows (both footers and the legal pages' own menu): in the app, and on site
 * pages opened from it, without the cookie policy (APP_LEGAL_LINKS explains why).
 */
export const SHOWN_LEGAL_LINKS = isNative || openedFromApp ? APP_LEGAL_LINKS : LEGAL_LINKS;

/**
 * A legal page opened "in a new tab", for links inside a form the visitor is filling in (booking summary,
 * payment): following a plain link would unmount the form and lose what was typed or ticked. In the app
 * it opens in the in-app browser sheet over the page (newTabClick).
 */
export function LegalTabLink({ slug, className, children }: { slug: LegalSlug; className: string; children: ReactNode }) {
  return (
    <Link to={legalPath(slug)} target="_blank" rel="noopener noreferrer" onClick={newTabClick(legalPath(slug))} className={className}>
      {children}
    </Link>
  );
}

function ownerName(): string {
  return isPlaceholder(COMPANY.legalName) ? COMPANY.brand : COMPANY.legalName;
}

/** PAYTR Çerçeve Ödeme Hizmeti Sözleşmesi md. 10.3: provider sentence (binding Turkish wording) and a link to its website. */
function PaymentDisclosure({ className = '' }: { className?: string }) {
  return (
    <p lang="tr" className={`leading-relaxed ${className}`}>
      {PAYMENT_PROVIDER.disclosure}{' '}
      <a href={PAYMENT_PROVIDER.website} target="_blank" rel="noopener noreferrer" onClick={newTabClick(PAYMENT_PROVIDER.website)} className="underline underline-offset-2 transition-colors hover:text-white">
        {PAYMENT_PROVIDER.website.replace('https://', '')}
      </a>
    </p>
  );
}

// On phones each small link is a 40px tall touch target (the rows then need no gap); sm+ keeps the dense rows.
const compactRow = 'flex flex-wrap gap-x-5 sm:gap-y-2';
const compactLink = 'inline-flex min-h-10 items-center transition-colors hover:text-white sm:min-h-0';

/**
 * Compact footer for narrow screens such as sign-in: the links in two short rows. In the app only
 * the legal row is shown: the site links (city and service pages) are website content.
 */
export function LegalFooter({ className = '' }: { className?: string }) {
  return (
    <footer className={`border-t border-line-soft pt-6 text-xs text-mist-2 ${className}`}>
      {!isNative && (
        <nav aria-label={tx('Site bağlantıları', 'Site links')} className={`mb-3 text-mist ${compactRow}`}>
          {siteLinks(locale()).map((l) => (
            <Link key={l.path} to={l.path} className={compactLink}>
              {l.label}
            </Link>
          ))}
        </nav>
      )}
      <nav aria-label={tx('Yasal bağlantılar', 'Legal links')} className={compactRow}>
        {SHOWN_LEGAL_LINKS.map((l) => (
          <Link key={l.slug} to={legalPath(l.slug)} className={compactLink}>
            {tx(l.label, l.labelEn)}
          </Link>
        ))}
      </nav>
      <PaymentDisclosure className="mt-4" />
      <p className="mt-2 text-mist-3">© {new Date().getFullYear()} {ownerName()}. {tx('Tüm hakları saklıdır.', 'All rights reserved.')}</p>
    </footer>
  );
}

const columnTitle = 'mb-2 text-sm font-bold leading-5 text-white';
const columnLink = 'block py-[7px] text-sm leading-5 text-mist transition-colors hover:text-white';

/**
 * The website footer of the customer pages. The static pages carry the same footer
 * (`shell` in seo/prerender.ts); change both together.
 */
export function SiteFooter() {
  const lang = locale();
  // "For businesses" has a column of its own.
  const links = siteLinks(lang).filter((l) => l.path !== FOR_BUSINESS_PATH);
  return (
    <footer className="bg-soft pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid grid-cols-2 gap-x-8 gap-y-9 pb-10 pt-12 sm:pt-14 md:grid-cols-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1.25fr]">
          <div className="col-span-2 md:col-span-3 lg:col-span-1">
            <Logo size="sm" />
            <p className="mt-3 max-w-[260px] text-sm leading-[1.55] text-mist">
              {tx('Türkiye genelinde kuaför, berber ve güzellik işletmeleri için online randevu.', 'Online booking for hair, barber and beauty businesses across Türkiye.')}
            </p>
            <a {...whatsAppLinkProps()} className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-white underline-offset-4 hover:underline">
              <WhatsAppIcon className="h-[18px] w-[18px] text-[#1fa855]" />
              {tx('WhatsApp destek', 'WhatsApp support')}
            </a>
          </div>
          <nav aria-label={tx('Site bağlantıları', 'Site links')}>
            <p className={columnTitle}>{tx('Keşfet', 'Explore')}</p>
            <ul>
              {links.map((l) => (
                <li key={l.path}>
                  <Link to={l.path} className={columnLink}>{l.label}</Link>
                </li>
              ))}
              <li><Link to="/ara" className={columnLink}>{tx('İşletme ara', 'Search businesses')}</Link></li>
            </ul>
          </nav>
          <nav aria-label={tx('Sektörler', 'Sectors')}>
            <p className={columnTitle}>{tx('Sektörler', 'Sectors')}</p>
            <ul>
              {SECTORS.map((s) => (
                <li key={s.id}>
                  <Link to={sectorAnchorPath(s.id)} className={columnLink}>{s.name[lang]}</Link>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label={tx('İşletme bağlantıları', 'Business links')}>
            <p className={columnTitle}>{tx('İşletmeler için', 'For businesses')}</p>
            <ul>
              <li><Link to={FOR_BUSINESS_PATH} className={columnLink}>{tx('Rango’ya katılın', 'Join Rango')}</Link></li>
              <li><Link to={BUSINESS_SIGNUP_PATH} className={columnLink}>{tx('İşletme hesabı oluştur', 'Create a business account')}</Link></li>
              <li><Link to="/giris" className={columnLink}>{tx('İşletme girişi', 'Business sign-in')}</Link></li>
            </ul>
          </nav>
          <nav aria-label={tx('Yasal bağlantılar', 'Legal links')} className="col-span-2 md:col-span-1">
            <p className={columnTitle}>{tx('Yasal', 'Legal')}</p>
            <ul className="grid grid-cols-2 gap-x-8 md:block">
              {SHOWN_LEGAL_LINKS.map((l) => (
                <li key={l.slug}>
                  <Link to={legalPath(l.slug)} className={columnLink}>{tx(l.label, l.labelEn)}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="flex flex-col gap-3 border-t border-line-strong py-6 text-[13px] leading-5 text-mist-2 md:flex-row md:items-start md:justify-between md:gap-10">
          <p className="shrink-0">© {new Date().getFullYear()} {ownerName()} · {tx('İzmir, Türkiye', 'İzmir, Türkiye')}</p>
          <PaymentDisclosure className="md:max-w-2xl md:text-right" />
        </div>
      </div>
    </footer>
  );
}
