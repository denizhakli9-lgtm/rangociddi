/**
 * SEO derleme eklentisi.
 *
 * Rango tek sayfalık bir uygulamadır: sunucu her adres için aynı boş index.html dosyasını
 * verir, içerik JavaScript ile sonradan gelir. Arama motorları ve bağlantı önizlemeleri
 * (WhatsApp, Instagram, X) bu yüzden her sayfada aynı başlığı görür ya da hiç içerik görmez.
 *
 * Bu eklenti `npm run build` sonunda:
 *  - dizine girmesi istenen her sayfa için `dist/_seo/` altına, kendi başlığı, açıklaması,
 *    canonical adresi, paylaşım etiketleri, yapısal verisi (schema.org) ve okunabilir metni
 *    olan bir HTML dosyası yazar. `.htaccess` bu dosyaları asıl adreslerinde sunar
 *    (`/izmir/berber` → `_seo/izmir/berber.html`); uygulama açılınca sayfanın yerini alır.
 *  - sayfanın verisini HTML'e gömer (`<script type="application/json" id="rango-data">`);
 *    uygulama ilk çiziminde bu veriyi kullanır, böylece statik sayfa bir "yükleniyor"
 *    ekranıyla değişmez. Veri her zaman arka planda Supabase'den yenilenir.
 *  - `dist/sitemap.xml` dosyasını üretir.
 *
 * Şehir / semt / kategori sayfaları, SSS ve "İşletmeler için" sayfaları uygulamadakiyle aynı
 * sayfa modelinden (`src/lib/seo/pages`) üretilir; statik sayfa ile uygulama birebir aynıdır.
 *
 * Kategoriler ve işletmeler derleme anında Supabase'den (herkese açık anahtarla, ziyaretçinin
 * gördüğü verinin aynısı) okunur. Supabase'e ulaşılamazsa derleme durmaz; yalnızca veri
 * gerektirmeyen sayfalar üretilir. Yeni bir işletmenin kendi statik sayfası ve sitemap kaydı
 * bir sonraki derlemede oluşur; o zamana kadar sayfa yine çalışır ve Google onu JavaScript'i
 * çalıştırarak okuyabilir.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { LEGAL_LINKS, PAYMENT_PROVIDER, COMPANY } from '../src/lib/legal';
import { ARROW_PATHS, BLOCK_STYLES as S, SEARCH_PATHS } from '../src/lib/seo/blockStyles';
import type { Block, PageModel } from '../src/lib/seo/blocks';
import { heroCollageHtml } from '../src/lib/seo/homeArt';
import { CATEGORIES_STYLES as C, HOME_STYLES as H, HOOD_STYLES as HOOD } from '../src/lib/seo/homeStyles';
import { buildFacets, formatPrice, isLandingIndexable, type ListingBusiness } from '../src/lib/seo/listing';
import {
  SITE_URL,
  absoluteUrl,
  businessMeta,
  businessPath,
  categoriesMeta,
  escapeHtml,
  homeMeta,
  isIndexableBusiness,
  jsonLdText,
  legalMeta,
  renderHead,
  type PageMeta,
  type SeoCategory,
  type SeoHours,
  type SeoReview,
  type SeoService,
} from '../src/lib/seo/meta';
import { categoriesPageModel } from '../src/lib/seo/pages/categories';
import { BUSINESS_SIGNUP_PATH, CATEGORIES_PATH, FAQ_PATH, FOR_BUSINESS_PATH, sectorAnchorPath, siteLinks } from '../src/lib/seo/pages/common';
import { faqPage } from '../src/lib/seo/pages/faq';
import { forBusinessPage } from '../src/lib/seo/pages/forBusiness';
import { homeExtraBlocks, homeLead, homeSchemas, popularCategories, type HomeExtrasInput } from '../src/lib/seo/pages/home';
import { buildLandingPage } from '../src/lib/seo/pages/landing';
import { collageLinks, sectorItems } from '../src/lib/seo/pages/sectorBlocks';
import { DEFAULT_CITY, cityCategoryPath, cityPath, pagesCityOf } from '../src/lib/seo/places';
import { LISTING_SELECT, MAX_EMBEDDED_LISTING, PUBLIC_BUSINESS_FIELDS, PUBLIC_REVIEW_FIELDS } from '../src/lib/seo/queries';
import { WHATSAPP_SUPPORT } from '../src/lib/contact';
import { coverChoice } from '../src/lib/sectorCovers';
import { SECTORS } from '../src/lib/sectors';
import { LEGAL_DOCUMENTS, type LegalBlock } from '../src/pages/legal/legalContent';
import { renderBlocks } from './renderBlocks';

type Row = Record<string, unknown>;

type CategoryRow = SeoCategory & Row;

/** A business with everything its own page shows (same columns as the app's queries). */
interface DetailRow extends ListingBusiness {
  gallery?: (string | null)[] | null;
  cancellation_hours?: number | null;
  services: (SeoService & { is_active: boolean; sort_order: number })[];
  employees: { full_name: string; title?: string | null }[];
  working_hours: SeoHours[];
  reviews: (SeoReview & { service_name?: string | null; owner_reply?: string | null })[];
}

interface SiteData {
  categories: CategoryRow[];
  /** The city's approved businesses exactly as the app's listing query returns them (embedded in pages). */
  listingRows: Row[];
  /** The same businesses with only their active services, as the page models expect them. */
  listing: ListingBusiness[];
  /** Businesses that get their own static page, by slug. */
  details: DetailRow[];
}

/** What a page hands to the app for its first render (see src/lib/prerenderData.ts). */
interface Embedded {
  categories?: Row[];
  listing?: { city: string; businesses: Row[] };
  business?: Row;
}

interface Page {
  /** File under dist/_seo, without ".html"; also the address it is served at. */
  file: string;
  meta: PageMeta;
  body: string;
  data?: Embedded;
}

const HEAD_START = '<!--seo:start-->';
const HEAD_END = '<!--seo:end-->';
const ROOT = '<div id="root"></div>';
const WEEKDAYS_TR = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const e = escapeHtml;

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

async function fetchRows<T>(rest: string, key: string, table: string, params: Record<string, string>): Promise<T[]> {
  const query = new URLSearchParams(params);
  const response = await fetch(`${rest}/${table}?${query.toString()}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${table}: ${response.status} ${response.statusText}`);
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) throw new Error(`${table}: beklenmeyen yanıt`);
  return rows as T[];
}

/** PostgREST does not accept the spaces the app's readable select strings contain. */
const compact = (select: string) => select.replace(/\s+/g, '');

async function loadSiteData(supabaseUrl: string, key: string): Promise<SiteData | null> {
  const rest = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1`;
  try {
    const [categories, listingRows, detailRows] = await Promise.all([
      fetchRows<CategoryRow>(rest, key, 'categories', { select: '*', is_active: 'eq.true', order: 'sort_order' }),
      fetchRows<ListingBusiness & Row>(rest, key, 'businesses', { select: compact(LISTING_SELECT), status: 'eq.approved', city: `eq.${DEFAULT_CITY.name}`, 'services.is_active': 'eq.true', order: 'name', limit: '1000' }),
      fetchRows<DetailRow>(rest, key, 'businesses', {
        select: compact(`${PUBLIC_BUSINESS_FIELDS}, services(*), employees(*, employee_services(service_id)), working_hours(*), reviews(${PUBLIC_REVIEW_FIELDS})`),
        status: 'eq.approved',
        owner_id: 'not.is.null',
        'services.is_active': 'eq.true',
        'services.order': 'sort_order',
        'employees.is_active': 'eq.true',
        'employees.order': 'sort_order',
        'working_hours.order': 'weekday',
        'reviews.is_hidden': 'eq.false',
        'reviews.order': 'created_at.desc',
        'reviews.limit': '20',
        order: 'name',
        limit: '1000',
      }),
    ]);
    const activeServices = <T extends { services?: (SeoService & { is_active?: boolean; sort_order?: number })[] }>(b: T) =>
      (b.services ?? []).filter((s) => s.is_active !== false).sort((a, z) => (a.sort_order ?? 0) - (z.sort_order ?? 0));
    return {
      categories,
      listingRows,
      listing: listingRows.map((b) => ({ ...b, services: activeServices(b) })),
      details: detailRows.filter((b) => isIndexableBusiness(b, b.services ?? [])),
    };
  } catch (error) {
    console.warn(`[rango] SEO: Supabase verisi okunamadı (${error instanceof Error ? error.message : String(error)}); yalnızca veri gerektirmeyen sayfalar üretiliyor.`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Static page bodies
// ---------------------------------------------------------------------------

/**
 * The "R" monogram and the word mark, as drawn by `BrandMark` and `WordMark` in
 * src/components/ui/Brand.tsx. The brand-* classes carry no style of their own: the look
 * recolours the mark through them (src/index.css).
 */
const BRAND_MARK =
  '<svg viewBox="0 0 64 64" aria-hidden="true" class="h-7 w-7 shrink-0"><rect class="brand-mark-bg" width="64" height="64" rx="15" fill="#0a0a0a"/><rect class="brand-mark-frame" x="4.5" y="4.5" width="55" height="55" rx="11" fill="none" stroke="#D4AF37" stroke-opacity="0.35" stroke-width="1.5"/><path class="brand-mark-r" d="M22 47V17h11.5a8.5 8.5 0 0 1 0 17H22m11 0l10 13" fill="none" stroke="#D4AF37" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const LOGO = `<span class="inline-flex items-center gap-2.5">${BRAND_MARK}<span class="brand-word whitespace-nowrap font-display text-[22px] font-semibold leading-none tracking-[-0.01em] text-white">Rango<span class="brand-word-dot text-gold-500">.</span></span></span>`;

/** Line icons, drawn like the lucide icons the app uses in the same places. */
const icon = (size: number, width: number, inner: string, className = 'shrink-0') =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" class="${className}">${inner}</svg>`;
const ARROW = (size = 16) => icon(size, 2, ARROW_PATHS.map((d) => `<path d="${d}"/>`).join(''));
const CHEVRON_DOWN = icon(15, 2, '<path d="m6 9 6 6 6-6"/>');
const SEARCH = icon(19, 1.75, `<circle cx="${SEARCH_PATHS.circle.cx}" cy="${SEARCH_PATHS.circle.cy}" r="${SEARCH_PATHS.circle.r}"/><path d="${SEARCH_PATHS.line}"/>`);
const CLOCK = icon(16, 2, '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>', 'h-4 w-4 shrink-0 text-success-300');
const PIN = (size: number, className = 'shrink-0') => icon(size, 1.75, '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>', className);
const PIN_HOUSE = (size: number, className: string) =>
  icon(size, 1.75, '<path d="M15 22a1 1 0 0 1-1-1v-4a1 1 0 0 1 .445-.832l3-2a1 1 0 0 1 1.11 0l3 2A1 1 0 0 1 22 17v4a1 1 0 0 1-1 1z"/><path d="M18 10a8 8 0 0 0-16 0c0 4.993 5.539 10.193 7.399 11.799a1 1 0 0 0 .601.2"/><path d="M18 22v-3"/><circle cx="10" cy="10" r="3"/>', className);
const LOCATE = icon(18, 2, '<line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/>', 'h-[18px] w-[18px]');

/**
 * "Mahallende neler var?" as a first-time visitor sees it (no location chosen yet): the card of
 * AskLocation in src/components/home/NeighborhoodSection.tsx. Without JavaScript both links lead to
 * the location page.
 */
function hoodAskHtml(): string {
  return `<section aria-labelledby="hood-ask" class="${HOOD.askSection}">
          <div aria-hidden="true" class="${HOOD.askGrid}"></div>
          <div class="${HOOD.askBody}">
            <span class="${HOOD.askIcon}">${PIN_HOUSE(24, 'h-6 w-6 text-primary')}</span>
            <h2 id="hood-ask" class="mt-4 ${HOOD.title}">Mahallende neler var?</h2>
            <p class="${HOOD.text}">Konumunu paylaş; yürüme mesafesindeki kuaför, berber, güzellik ve bakım yerlerini, bugün boş saati olanları gösterelim.</p>
            <div class="${HOOD.askActions}">
              <a href="/konum" class="${HOOD.askPrimary}">${LOCATE}Konumumu kullan</a>
              <a href="/konum" class="${HOOD.askSecondary}">${PIN(18, 'h-[18px] w-[18px]')}Semtimi seçeyim</a>
            </div>
            <p class="${HOOD.askNote}">Konumun yaklaşık 1 km hassasiyetle kullanılır, adresin kaydedilmez.</p>
          </div>
        </section>`;
}

/** The WhatsApp mark of `WhatsAppIcon` (src/components/WhatsAppSupport.tsx). */
const WHATSAPP_MARK =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" class="h-[18px] w-[18px] text-[#1fa855]"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/></svg>';

/**
 * The static page frame: the app's header and footer as a visitor who is not signed in sees them
 * (CustomerLayout, SiteFooter), with the page's content in between. Change them together.
 * "Sektörler" opens a list in the app; here it is a plain link to the page that lists every sector.
 */
function shell(content: string): string {
  const menuPill = 'inline-flex h-10 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[15px] font-medium text-white transition-colors hover:bg-soft';
  const columnTitle = 'mb-2 text-sm font-bold leading-5 text-white';
  const columnLink = 'block py-[7px] text-sm leading-5 text-mist transition-colors hover:text-white';
  const column = (label: string, title: string, links: { path: string; label: string }[], navClass = '', listClass = '') =>
    `<nav aria-label="${e(label)}"${navClass ? ` class="${navClass}"` : ''}><p class="${columnTitle}">${e(title)}</p><ul${listClass ? ` class="${listClass}"` : ''}>${links
      .map((l) => `<li><a href="${e(l.path)}" class="${columnLink}">${e(l.label)}</a></li>`)
      .join('')}</ul></nav>`;
  return `<div class="flex min-h-screen flex-col overflow-x-clip bg-ink">
      <header class="sticky top-0 z-40 border-b border-line bg-ink/95 backdrop-blur-md">
        <div class="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6 lg:gap-7">
          <a href="/" aria-label="Rango ana sayfa" class="shrink-0">${LOGO}</a>
          <nav aria-label="Ana menü" class="hidden items-center gap-0.5 md:flex">
            <a href="${CATEGORIES_PATH}" class="${menuPill}">Sektörler${CHEVRON_DOWN}</a>
            <a href="${FOR_BUSINESS_PATH}" class="${menuPill}">İşletmeler için</a>
            <a href="${FAQ_PATH}" class="${menuPill}">Yardım</a>
          </nav>
          <div class="ml-auto flex items-center gap-0.5 sm:gap-1">
            <a href="/giris" class="ml-1.5 inline-flex h-10 items-center whitespace-nowrap rounded-full bg-primary px-[18px] text-[15px] font-semibold text-primary-fg transition-colors hover:bg-primary/90">Giriş yap</a>
          </div>
        </div>
      </header>
      <main class="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-6 sm:px-6">
        ${content}
      </main>
      <footer class="bg-soft pb-24 md:pb-0">
        <div class="mx-auto max-w-6xl px-4 sm:px-6">
          <div class="grid grid-cols-2 gap-x-8 gap-y-9 pb-10 pt-12 sm:pt-14 md:grid-cols-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1.25fr]">
            <div class="col-span-2 md:col-span-3 lg:col-span-1">
              ${LOGO}
              <p class="mt-3 max-w-[260px] text-sm leading-[1.55] text-mist">İzmir’de kuaför, berber ve güzellik işletmeleri için online randevu.</p>
              <a href="${e(WHATSAPP_SUPPORT.url)}" target="_blank" rel="noopener noreferrer" class="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-white underline-offset-4 hover:underline">${WHATSAPP_MARK}WhatsApp destek</a>
            </div>
            ${column('Site bağlantıları', 'Keşfet', [...siteLinks('tr').filter((l) => l.path !== FOR_BUSINESS_PATH).map((l) => ({ path: l.path, label: l.label })), { path: '/ara', label: 'İşletme ara' }])}
            ${column('Sektörler', 'Sektörler', SECTORS.map((s) => ({ path: sectorAnchorPath(s.id), label: s.name.tr })))}
            ${column('İşletme bağlantıları', 'İşletmeler için', [
              { path: FOR_BUSINESS_PATH, label: 'Rango’ya katılın' },
              { path: BUSINESS_SIGNUP_PATH, label: 'İşletme hesabı oluştur' },
              { path: '/giris', label: 'İşletme girişi' },
            ])}
            ${column('Yasal bağlantılar', 'Yasal', LEGAL_LINKS.map((l) => ({ path: `/yasal/${l.slug}`, label: l.label })), 'col-span-2 md:col-span-1', 'grid grid-cols-2 gap-x-8 md:block')}
          </div>
          <div class="flex flex-col gap-3 border-t border-line-strong py-6 text-[13px] leading-5 text-mist-2 md:flex-row md:items-start md:justify-between md:gap-10">
            <p class="shrink-0">© ${new Date().getFullYear()} ${e(COMPANY.legalName)} · İzmir, Türkiye</p>
            <p lang="tr" class="leading-relaxed md:max-w-2xl md:text-right">${e(PAYMENT_PROVIDER.disclosure)} <a href="${e(PAYMENT_PROVIDER.website)}" target="_blank" rel="noopener noreferrer" class="underline underline-offset-2 transition-colors hover:text-white">${e(
              PAYMENT_PROVIDER.website.replace('https://', ''),
            )}</a></p>
          </div>
        </div>
      </footer>
    </div>`;
}

const blockPage = (blocks: Block[]) => shell(renderBlocks(blocks));

/** The home page: the opening section of pages/customer/Home.tsx, then the same blocks the app shows. */
function homeBody(input: HomeExtrasInput): string {
  const search = 'Hizmet veya işletme ara';
  const place = input.city.name;
  // The first chip is the same "free today" shortcut Home.tsx shows before the most searched services.
  const today = `<li><a href="/ara?gun=bugun" class="${H.popularChip} gap-1.5">${CLOCK}Bugün müsait olanlar</a></li>`;
  const popular = popularCategories(input)
    .map((link) => `<li><a href="${e(link.path)}" class="${H.popularChip}">${e(link.label)}</a></li>`)
    .join('');
  return shell(`<div class="${H.page}">
        <section class="${H.hero}">
          <div class="min-w-0">
            <h1 class="${H.title}">Randevunun<br />yeni yolu.</h1>
            <p class="${H.lead}">${e(homeLead('tr', place, input.businesses, input.categories))}</p>
            <form action="/ara" method="get" role="search" class="${H.search}">
              <label class="${H.searchField}">${SEARCH}<input type="search" name="q" aria-label="${search}" placeholder="${search}" enterkeyhint="search" class="${H.searchInput}" /></label>
              <a href="/konum" aria-label="Konum: ${e(place)}. Değiştir" class="${H.searchPlace}">${PIN(18, 'shrink-0 text-mist-2')}<span class="truncate">${e(place)}</span></a>
              <button type="submit" class="${H.searchButton}">Ara</button>
            </form>
            <a href="/konum" class="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm text-mist sm:hidden">${PIN(16, 'shrink-0 text-mist-2')}Yakınınızdaki işletmeler için konum seçin${ARROW(14)}</a>
            <ul class="${H.popular}" aria-label="Çok arananlar">${today}${popular}</ul>
          </div>
          <div class="${H.collage}" aria-hidden="true">${heroCollageHtml('tr', '/', collageLinks(sectorItems('tr', input.city, input.businesses, input.categories)))}</div>
        </section>
        ${hoodAskHtml()}
        ${renderBlocks(homeExtraBlocks(input))}
      </div>`);
}

/** /kategoriler: every category under its sector (pages/customer/Categories.tsx draws the same model). */
function categoriesBody(categories: SeoCategory[], businesses: ListingBusiness[] | null): string {
  const page = categoriesPageModel('tr', DEFAULT_CITY, categories, businesses);
  const groups = page.groups
    .map(({ sector, categories: entries }) => {
      const items = entries
        .map(
          (entry) => `<li><a href="${e(entry.path)}" class="${C.item}">
                <span class="min-w-0"><span class="${C.itemName}">${e(entry.name)}</span>${entry.description ? `<span class="${C.itemText}">${e(entry.description)}</span>` : ''}<span class="${C.itemDetail}">${
                  entry.count ? `<span class="${C.itemCount}">${e(entry.count)}</span>${entry.priceFrom ? ` · ${e(entry.priceFrom)}` : ''}` : e(entry.note ?? '')
                }</span></span>
                ${icon(16, 2, ARROW_PATHS.map((d) => `<path d="${d}"/>`).join(''), C.itemArrow)}
              </a></li>`,
        )
        .join('');
      const more = sector.path
        ? `<a href="${e(sector.path)}" aria-label="${e(`${sector.name}: ${sector.more ?? ''}`)}" class="${C.sectorMore}">${e(sector.more ?? '')}${ARROW()}</a>`
        : sector.note
          ? `<span class="${C.sectorNote}">${e(sector.note)}</span>`
          : '';
      return `<section id="${e(sector.id)}" data-sector="${e(sector.id)}" class="${C.group}" aria-label="${e(sector.name)}">
            <div class="${C.sector}">
              <img src="${e(sector.image.src)}" alt="" width="640" height="427" loading="lazy" decoding="async" class="${C.sectorImage}" />
              <div class="${C.sectorCopy}"><h2 class="${C.sectorName}">${e(sector.name)}</h2>${sector.text ? `<p class="${C.sectorText}">${e(sector.text)}</p>` : ''}</div>
              ${more}
            </div>
            ${items ? `<ul class="${C.list}">${items}</ul>` : ''}
          </section>`;
    })
    .join('');
  return shell(`<div class="${C.page}">
        <h1 class="${C.title}">${e(page.title)}</h1>
        <p class="${C.lead}">${e(page.lead)}</p>
        <div class="${C.groups}">${groups}</div>
      </div>`);
}

/** Mirrors the layout of pages/customer/BusinessDetail.tsx so the page does not jump when the app takes over. */
function businessBody(b: DetailRow, supabaseUrl: string, categories: SeoCategory[]): string {
  const photo = coverChoice(b, supabaseUrl);
  const category = b.categories?.name ?? '';
  const extraCategories = (b.extra_category_ids ?? [])
    .map((id) => categories.find((c) => c.id === id))
    .filter((c): c is SeoCategory => !!c);
  const photoAlt = [b.name, [b.district, category].filter(Boolean).join(' ')].filter(Boolean).join(' – ');
  // The street address often already ends with the district ("…, Karşıyaka"); do not repeat it.
  const address = [b.address, b.district, b.city].reduce<string[]>((parts, part) => (part && !parts.some((p) => p.includes(part)) ? [...parts, part] : parts), []).join(', ');
  // City and category links only while the business's city has its own pages (places.ts).
  const pageCity = pagesCityOf(b.city);
  const categoryHref = pageCity && b.categories?.slug ? cityCategoryPath(pageCity, b.categories.slug) : null;
  const crumbs: Block = {
    kind: 'breadcrumb',
    items: [
      { name: 'Rango', path: '/' },
      ...(pageCity ? [{ name: pageCity.name, path: cityPath(pageCity) }] : []),
      ...(categoryHref ? [{ name: category, path: categoryHref }] : []),
      { name: b.name },
    ],
  };
  const reviews = Number(b.review_count ?? 0);
  const services = b.services
    .map(
      (s) => `<div class="flex items-center gap-4 px-5 py-4">
                  <div class="min-w-0 flex-1">
                    <p class="text-[15px] font-medium text-white">${e(s.name)}</p>
                    ${s.description ? `<p class="mt-0.5 line-clamp-2 text-xs text-mist-2">${e(s.description)}</p>` : ''}
                    ${s.duration_minutes ? `<p class="mt-1.5 text-xs text-mist">${s.duration_minutes} dk</p>` : ''}
                  </div>
                  <p class="font-semibold text-white">${e(formatPrice(s.price))}</p>
                </div>`,
    )
    .join('');
  const team = b.employees
    .map((m) => `<li class="card p-4"><p class="font-medium text-white">${e(m.full_name)}</p>${m.title ? `<p class="text-xs text-mist-2">${e(m.title)}</p>` : ''}</li>`)
    .join('');
  const written = b.reviews
    .filter((r) => r.comment?.trim())
    .slice(0, 10)
    .map(
      (r) => `<li class="card p-5"><p class="text-sm font-medium text-white">${e(r.reviewer_name ?? '')} · ${'★'.repeat(Math.max(1, Math.min(5, Math.round(r.rating))))}</p>${
        r.service_name ? `<p class="text-xs text-mist-2">${e(r.service_name)}</p>` : ''
      }<p class="mt-3 text-sm leading-relaxed text-mist">${e(r.comment ?? '')}</p>${
        r.owner_reply ? `<div class="mt-4 rounded-xl bg-coal-2 px-4 py-3"><p class="text-xs font-semibold text-white">İşletme yanıtı</p><p class="mt-1 text-sm text-mist">${e(r.owner_reply)}</p></div>` : ''
      }</li>`,
    )
    .join('');
  const hours = [1, 2, 3, 4, 5, 6, 7]
    .map((weekday) => {
      const h = b.working_hours.find((x) => x.weekday === weekday);
      return `<li class="flex justify-between text-mist"><span>${WEEKDAYS_TR[weekday - 1]}</span><span>${!h || h.is_closed ? 'Kapalı' : `${h.open_time.slice(0, 5)} – ${h.close_time.slice(0, 5)}`}</span></li>`;
    })
    .join('');

  return shell(`<article>
          <div class="relative -mx-4 -mt-6 sm:mx-0 sm:mt-0">
            <div class="relative aspect-[4/3] overflow-hidden sm:aspect-[21/9] sm:rounded-3xl">
              <img src="${e(photo.placeholder ? `/${photo.src}` : photo.src)}" alt="${e(photoAlt)}" loading="eager" fetchpriority="high" decoding="async" class="absolute inset-0 h-full w-full object-cover" />
              <div class="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/35 to-transparent"></div>
              ${photo.placeholder ? '<span class="pointer-events-none absolute bottom-4 left-4 z-10 inline-flex items-center gap-1 rounded-md bg-black/70 px-2.5 py-1 text-[10px] font-medium text-[#fff]">Temsili görsel</span>' : ''}
            </div>
          </div>
          <div class="mt-6 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div class="min-w-0">
              <div class="mb-4">${renderBlocks([crumbs])}</div>
              ${category ? `<p class="text-[13px] text-mist">${[
                categoryHref ? `<a href="${e(categoryHref)}">${e(category)}</a>` : e(category),
                ...extraCategories.map((c) => (pageCity ? `<a href="${e(cityCategoryPath(pageCity, c.slug))}">${e(c.name)}</a>` : e(c.name))),
              ].join(' · ')}</p>` : ''}
              <h1 class="mt-2 font-display text-4xl leading-[1.08] tracking-[-0.02em] text-white sm:text-5xl">${e(b.name)}</h1>
              ${reviews > 0 ? `<p class="mt-3 text-sm text-mist"><span class="font-semibold text-white">★ ${Number(b.rating_avg ?? 0).toFixed(1)}</span> (${reviews} değerlendirme)</p>` : ''}
              ${address ? `<p class="mt-5 rounded-2xl border border-line bg-coal p-4 text-sm leading-relaxed text-white">${e(address)}</p>` : ''}
              ${b.description ? `<p class="mt-5 max-w-2xl text-[15px] leading-relaxed text-mist">${e(b.description)}</p>` : ''}
              <p class="mt-6"><a href="${e(businessPath(b.slug))}/randevu" class="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-fg">Randevu al</a></p>
              ${services ? `<section class="mt-8"><h2 class="${S.sectionTitle}">Hizmetler ve fiyatlar</h2><div class="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-coal">${services}</div></section>` : ''}
              ${team ? `<section class="mt-8"><h2 class="${S.sectionTitle}">Uzmanlar</h2><ul class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">${team}</ul></section>` : ''}
              ${written ? `<section class="mt-8"><h2 class="${S.sectionTitle}">Değerlendirmeler</h2><ul class="mt-4 space-y-3">${written}</ul></section>` : ''}
              <section class="mt-8 max-w-md"><h2 class="${S.sectionTitle}">Çalışma saatleri</h2><ul class="card mt-4 space-y-2 p-5 text-sm">${hours}</ul></section>
              ${b.cancellation_hours != null ? `<p class="mt-6 text-sm text-mist">Randevuya ${Number(b.cancellation_hours)} saat kalaya kadar ücretsiz iptal ve erteleme.</p>` : ''}
            </div>
          </div>
        </article>`);
}

function legalBlock(block: LegalBlock): string {
  if (block.kind === 'p') return `<p class="text-base leading-relaxed text-mist">${e(block.text)}</p>`;
  if (block.kind === 'ul') {
    return `<ul class="list-disc space-y-1.5 pl-5 text-base leading-relaxed text-mist marker:text-gold-500">${block.items.map((item) => `<li>${e(item)}</li>`).join('')}</ul>`;
  }
  const head = block.head.map((cell) => `<th scope="col" class="px-4 py-3 font-medium">${e(cell)}</th>`).join('');
  const rows = block.rows
    .map((row) => `<tr class="align-top">${row.map((cell, i) => `<td class="px-4 py-3 ${i === 0 ? 'font-medium text-white' : 'text-mist'}">${e(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="overflow-x-auto rounded-2xl border border-line"><table class="w-full min-w-[520px] text-left text-sm"><thead class="bg-white/[0.03] text-xs uppercase tracking-wide text-mist-2"><tr>${head}</tr></thead><tbody class="divide-y divide-line">${rows}</tbody></table></div>`;
}

/** The legal text itself (src/pages/legal/legalContent.ts), with the markup of pages/legal/LegalPage.tsx. */
function legalBody(slug: keyof typeof LEGAL_DOCUMENTS): string {
  const doc = LEGAL_DOCUMENTS[slug];
  const sections = doc.sections
    .map((section) => `<section lang="tr" class="space-y-3">${section.title ? `<h2 class="font-display text-2xl text-white">${e(section.title)}</h2>` : ''}${section.blocks.map(legalBlock).join('')}</section>`)
    .join('');
  return shell(`<article class="mx-auto max-w-5xl space-y-8">
          <header lang="tr">
            <p class="eyebrow mb-2">${e(doc.eyebrow)}</p>
            <h1 class="font-display text-3xl text-white sm:text-4xl">${e(doc.title)}</h1>
            <p class="mt-3 max-w-2xl text-sm leading-relaxed text-mist-2">${e(doc.summary)}</p>
          </header>
          ${sections}
        </article>`);
}

/** Sign-in and sign-up: nothing to index, but every page links to them, so they answer with their own "noindex" head. */
function accountBody(title: string): string {
  return shell(`<h1 class="font-display text-4xl text-white">${e(title)}</h1>`);
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

const REWRITE_MARKER = '# __SEO_STATIC_PAGES__';

/**
 * The rewrite rules that serve the static pages at their real addresses, one exact rule per
 * group of pages. Explicit rules need no file-existence test, so they do not depend on how the
 * host maps its document root.
 */
function rewriteRules(files: string[]): string {
  const lines: string[] = [];
  if (files.includes('index')) lines.push('  RewriteRule ^$ /_seo/index.html [L]');
  const rest = files.filter((file) => file !== 'index');
  // A few dozen addresses per rule keeps every line far below the web server's line-length limit.
  for (let i = 0; i < rest.length; i += 40) {
    lines.push(`  RewriteRule ^(${rest.slice(i, i + 40).join('|')})/?$ /_seo/$1.html [L]`);
  }
  return lines.join('\n');
}

function sitemap(paths: string[]): string {
  const urls = paths.map((path) => `  <url>\n    <loc>${e(absoluteUrl(path))}</loc>\n  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** The business page's data in the shape the app's own queries produce (see BusinessDetail.tsx). */
function businessPayload(b: DetailRow): Row {
  const { services, employees, working_hours, reviews, ...business } = b as DetailRow & Row;
  return { slug: b.slug, business, services, employees, hours: working_hours, reviews };
}

export function seoPrerender(supabase: { url: string; key: string }): Plugin {
  let root = process.cwd();
  let outDir = 'dist';
  return {
    name: 'rango-seo-prerender',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const templateFile = resolve(outDir, 'index.html');
      if (!existsSync(templateFile)) return;
      const template = readFileSync(templateFile, 'utf8');
      const start = template.indexOf(HEAD_START);
      const end = template.indexOf(HEAD_END);
      if (start < 0 || end < start || !template.includes(ROOT)) {
        throw new Error(`[rango] SEO: index.html içinde ${HEAD_START} … ${HEAD_END} işaretleri ya da ${ROOT} bulunamadı.`);
      }

      // Bakım modunda site her adreste bakım ekranını gösterir; yalnızca yasal metinler açıktır.
      const maintenance = /MAINTENANCE_ENABLED\s*=\s*true/.test(readFileSync(resolve(root, 'src/lib/maintenance.ts'), 'utf8'));
      const data = maintenance ? null : await loadSiteData(supabase.url, supabase.key);
      // The scheduled SEO refresh (.github/workflows/seo-refresh.yml) must never mistake a failed
      // read for "all businesses are gone"; there the build stops instead of degrading.
      if (!maintenance && !data && process.env.SEO_REQUIRE_DATA === '1') {
        throw new Error('[rango] SEO: Supabase verisi okunamadı ve SEO_REQUIRE_DATA=1; derleme durduruldu.');
      }
      const city = DEFAULT_CITY;
      const pages: Page[] = [];
      const model = (file: string, page: PageModel, embedded?: Embedded): Page => ({ file, meta: page.meta, body: blockPage(page.blocks), data: embedded });

      if (!maintenance) {
        const listing = data && data.listingRows.length <= MAX_EMBEDDED_LISTING ? { listing: { city: city.name, businesses: data.listingRows } } : {};
        const shared: Embedded | undefined = data ? { categories: data.categories, ...listing } : undefined;
        // Home ("/" and its in-app address "/kesfet", whose canonical is "/").
        const homeInput: HomeExtrasInput = { lang: 'tr', city, categories: data?.categories ?? [], businesses: data?.listing ?? null, supabaseUrl: supabase.url };
        const home = homeMeta('tr');
        home.jsonLd = [...(home.jsonLd ?? []), ...homeSchemas(homeInput)];
        const homeHtml = homeBody(homeInput);
        pages.push({ file: 'index', meta: home, body: homeHtml, data: shared });
        pages.push({ file: 'kesfet', meta: home, body: homeHtml, data: shared });

        // Categories: the structured list names only the categories whose page may be indexed.
        const facetsNow = data ? buildFacets(city, data.listing, data.categories) : null;
        const indexableCategories = (data?.categories ?? []).filter((c) => isLandingIndexable('cityCategory', facetsNow?.byCategory.get(c.slug) ?? 0));
        pages.push({ file: 'kategoriler', meta: categoriesMeta('tr', indexableCategories), body: categoriesBody(data?.categories ?? [], data?.listing ?? null), data: shared });

        const signIn: PageMeta = { title: 'Giriş Yap | Rango', description: home.description, path: '/giris', noindex: true };
        const signUp: PageMeta = { title: 'Ücretsiz Hesap Oluştur | Rango', description: home.description, path: '/kayit', noindex: true };
        pages.push({ file: 'giris', meta: signIn, body: accountBody('Giriş yap') });
        pages.push({ file: 'kayit', meta: signUp, body: accountBody('Hesap oluştur') });

        pages.push(model('sss', faqPage('tr')));
        pages.push(model('isletmeler-icin', forBusinessPage('tr')));

        if (data) {
          // City, sector, district and category pages: only the ones with enough bookable businesses (see INDEX_THRESHOLDS).
          const facets = buildFacets(city, data.listing, data.categories);
          const input = { lang: 'tr' as const, city, categories: data.categories, businesses: data.listing, supabaseUrl: supabase.url };
          const landings = [buildLandingPage(input)];
          // A sector's page is published once it lists something the city page does not repeat (`indexable`, checked below).
          for (const sector of SECTORS) landings.push(buildLandingPage({ ...input, sector }));
          for (const category of data.categories) {
            if (isLandingIndexable('cityCategory', facets.byCategory.get(category.slug) ?? 0)) landings.push(buildLandingPage({ ...input, category }));
          }
          for (const district of city.districts) {
            if (isLandingIndexable('district', facets.byDistrict.get(district.slug) ?? 0)) landings.push(buildLandingPage({ ...input, district }));
            for (const category of data.categories) {
              if (isLandingIndexable('districtCategory', facets.byDistrictCategory.get(`${district.slug}/${category.slug}`) ?? 0)) landings.push(buildLandingPage({ ...input, district, category }));
            }
          }
          for (const landing of landings) {
            if (landing.indexable) pages.push(model(landing.path.slice(1), landing, shared));
          }

          for (const b of data.details) {
            // A business address is one path segment (the database enforces the same format): a slug with a
            // slash could otherwise be written over another page, such as another business's /randevu address.
            if (!/^[a-z0-9]+(?:-+[a-z0-9]+)*$/.test(b.slug)) continue;
            // Only the business's own photo is shared as og:image / JSON-LD image, never a ready-made cover.
            const photo = coverChoice(b, supabase.url);
            pages.push({
              file: `i/${b.slug}`,
              meta: businessMeta('tr', b, b.services, b.working_hours, undefined, { photo: photo.placeholder ? undefined : photo.src, reviews: b.reviews }),
              body: businessBody(b, supabase.url, data.categories),
              data: { business: businessPayload(b) },
            });
          }
        }
      }
      for (const link of LEGAL_LINKS) {
        const meta = legalMeta('tr', link.slug)!;
        pages.push({ file: `yasal/${link.slug}`, meta, body: legalBody(link.slug) });
      }

      const written: Page[] = [];
      for (const page of pages) {
        // .htaccess yalnızca bu biçimdeki adresleri statik dosyalara eşler.
        if (!/^[a-z0-9]+(?:[/-][a-z0-9]+)*$/.test(page.file)) {
          console.warn(`[rango] SEO: "${page.file}" adresi statik sayfa olarak yazılamadı (yalnızca a-z, 0-9, "-" ve "/" desteklenir).`);
          continue;
        }
        const embedded = page.data ? `<script type="application/json" id="rango-data">${jsonLdText(page.data)}</script>` : '';
        const html =
          template.slice(0, start) +
          `${HEAD_START}\n    ${renderHead(page.meta)}\n    ` +
          template.slice(end).replace(ROOT, () => `<div id="root">${page.body}</div>${embedded}`);
        const file = resolve(outDir, '_seo', `${page.file}.html`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, html);
        written.push(page);
      }

      // Serve the pages at their real addresses (Hostinger / Apache / LiteSpeed). Read and written in
      // one step, without awaiting in between: another plugin edits the same file (vite.config.ts).
      const htaccess = resolve(outDir, '.htaccess');
      if (existsSync(htaccess)) {
        const rules = readFileSync(htaccess, 'utf8');
        if (rules.includes(REWRITE_MARKER)) {
          writeFileSync(htaccess, rules.replace(REWRITE_MARKER, () => `# Derlemede üretildi (seo/prerender.ts): ${written.length} statik sayfa\n${rewriteRules(written.map((page) => page.file))}`));
        } else {
          console.warn(`[rango] SEO: dist/.htaccess içinde "${REWRITE_MARKER}" satırı yok; statik sayfalar asıl adreslerinde sunulmayacak.`);
        }
      }

      // The sitemap lists every page that may be indexed, by its canonical address.
      const paths = [...new Set(written.filter((page) => !page.meta.noindex).map((page) => page.meta.path))];
      writeFileSync(resolve(outDir, 'sitemap.xml'), sitemap(maintenance ? ['/', ...paths] : paths));

      console.info(`[rango] SEO: ${written.length} statik sayfa ve ${paths.length} adresli sitemap.xml üretildi (${SITE_URL}).`);
    },
  };
}
