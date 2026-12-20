/**
 * İçerik bloklarının Tailwind sınıfları. React işleyicisi (`components/seo/Blocks.tsx`) ve
 * statik HTML işleyicisi (`seo/renderBlocks.ts`) aynı sınıfları buradan alır; ikisi her zaman
 * aynı görünür. Sınıflar tam yazılır (birleştirilerek üretilmez) ki Tailwind bu dosyadan bulsun.
 *
 * Sektör rengi taşıyan sınıflar (`text-sector`, `bg-sector-tint`, `text-sector-sub`) en yakın
 * `data-sector` kapsayıcısından renk alır; kapsayıcı yoksa nötr kalırlar (src/index.css).
 */
export const BLOCK_STYLES = {
  page: 'space-y-14 sm:space-y-20',

  breadcrumbList: 'flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-mist-2',
  breadcrumbLink: 'transition hover:text-white',
  breadcrumbCurrent: 'text-mist',
  breadcrumbSeparator: 'text-mist-3',

  heroEyebrow: 'eyebrow mb-3',
  heroTitle: 'font-display text-4xl font-extrabold leading-[1.06] tracking-[-0.04em] text-white sm:text-[52px]',
  heroLead: 'mt-4 max-w-2xl text-base leading-relaxed text-mist sm:text-lg',
  actions: 'mt-7 flex flex-wrap gap-3',
  actionPrimary: 'inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 text-[15px] font-bold text-primary-fg transition-colors hover:bg-primary/90',
  actionSecondary: 'inline-flex min-h-12 items-center justify-center rounded-xl border border-line-strong bg-coal px-6 text-[15px] font-semibold text-white transition-colors hover:border-white/50',

  // Sayfayı açan şerit: sektörün açık tonunda (sektör yoksa nötr) ve sayfa genişliğinde.
  band: 'bleed -mt-6 bg-sector-tint pb-10 pt-4 sm:pb-14',
  bandGrid: 'grid grid-cols-1 items-center gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)]',
  bandCrumbList: 'flex flex-wrap items-center gap-x-2 text-sm text-sector-sub',
  bandCrumbLink: 'inline-flex min-h-11 items-center underline-offset-4 hover:underline',
  bandCrumbCurrent: 'inline-flex min-h-11 items-center font-semibold text-sector',
  bandTitle: 'mt-3 font-display text-4xl font-extrabold leading-[1.04] tracking-[-0.04em] text-white sm:text-[52px]',
  bandLead: 'mt-4 max-w-xl text-base leading-relaxed text-sector-sub sm:text-lg',
  bandSearch: 'mt-7 flex max-w-[480px] items-center rounded-2xl bg-coal p-1.5 shadow-tile',
  bandSearchField: 'flex h-12 min-w-0 flex-1 items-center gap-2.5 pl-3.5 pr-2.5 text-mist-2',
  bandSearchInput: 'h-11 min-w-0 flex-1 bg-transparent text-[15px] text-white placeholder:text-mist-2 focus:outline-none',
  bandSearchButton: 'h-12 shrink-0 rounded-xl bg-primary px-[22px] text-[15px] font-bold text-primary-fg transition-colors hover:bg-primary/90',
  bandMedia: 'hidden lg:block',
  bandImage: 'aspect-[26/19] w-full rounded-3xl object-cover',

  sectionHead: 'flex flex-wrap items-end justify-between gap-x-6 gap-y-1',
  sectionTitle: 'font-display text-[26px] leading-[1.12] text-white sm:text-[34px]',
  sectionText: 'mt-2 max-w-2xl text-[15px] leading-relaxed text-mist',
  sectionAction: 'inline-flex min-h-11 shrink-0 items-center gap-1.5 text-[15px] font-semibold text-white underline-offset-4 hover:underline',

  // Sakin zeminli, sayfa genişliğindeki bölüm (ana sayfadaki işletme listesi).
  softBand: 'bleed bg-soft py-14 sm:py-[72px]',

  // grid-cols-1 (minmax(0, 1fr)) on phones too: an implicit column would grow to the longest truncated name.
  businessGrid: 'mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3',
  // relative: keeps the card's screen-reader-only labels (absolute) inside the card. Without it they
  // are placed against the page and escape the sideways card list, widening the phone page.
  businessCard: 'tile group relative',
  businessMedia: 'relative aspect-[4/3] overflow-hidden bg-coal-2',
  businessImage: 'h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]',
  businessImageNote: 'pointer-events-none absolute bottom-2.5 left-2.5 rounded-md bg-black/70 px-2 py-1 text-[10px] font-medium text-[#fff]',
  businessTags: 'absolute left-2.5 top-2.5 flex flex-wrap gap-1.5 pr-12',
  businessTag: 'inline-flex h-[26px] items-center gap-1.5 rounded-full bg-ink px-2.5 text-xs font-semibold leading-none text-white',
  businessTagDot: 'h-[7px] w-[7px] shrink-0 rounded-full bg-sector',
  businessBadge: 'inline-flex h-[26px] items-center rounded-full bg-black/70 px-2.5 text-xs font-medium leading-none text-[#fff]',
  businessBody: 'flex flex-1 flex-col px-4 pb-4 pt-3.5',
  businessHead: 'flex items-baseline justify-between gap-2.5',
  businessName: 'min-w-0 truncate text-base font-bold leading-[22px] tracking-[-0.01em] text-white',
  businessRating: 'inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-sm font-semibold tabular-nums text-white',
  businessRatingCount: 'font-normal text-mist-2',
  businessPlace: 'mt-0.5 truncate text-sm leading-5 text-mist',
  businessText: 'mt-2 line-clamp-2 text-[13px] leading-relaxed text-mist-2',
  // Bugünün boş saatleri: yalnızca uygulamadaki canlı kartta (components/BusinessCard.tsx).
  businessSlots: 'mt-3 flex flex-wrap items-center gap-1.5',
  businessSlotsLabel: 'mr-0.5 text-[13px] font-semibold text-mist',
  businessSlot: 'inline-flex h-[34px] items-center rounded-full border border-line-strong px-3 text-[13px] font-semibold tabular-nums text-white',
  businessFoot: 'mt-auto pt-3.5',
  businessFootRow: 'flex items-baseline justify-between gap-2.5 border-t border-line pt-3 text-sm leading-5',
  businessFootLabel: 'min-w-0 truncate text-mist',
  businessFootValue: 'shrink-0 font-bold tabular-nums text-white',

  chipList: 'no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0',
  chip: 'inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line-strong px-4 text-sm font-medium text-white transition-colors hover:border-white/60',
  chipCurrent: 'inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-sector px-[18px] text-sm font-bold text-ink',
  chipDetail: 'text-xs font-normal text-mist-2',

  // Sektör kartları. Telefonda beşi yan yana, sektör renginde halkalı küçük görsellerdir;
  // geniş ekranda fotoğraflı, renkli kartlara dönüşürler (tek işaretleme, iki görünüm).
  sectorGrid: 'mt-5 grid grid-cols-5 gap-1.5 sm:mt-6 sm:gap-3 lg:gap-4',
  sectorCell: 'min-w-0',
  sectorCard: 'group flex h-full flex-col items-center text-center sm:items-stretch sm:rounded-[22px] sm:bg-sector-tint sm:p-2 sm:pb-[18px] sm:text-left',
  sectorMedia: 'block w-full max-w-[62px] rounded-[22px] border-2 border-sector p-0.5 sm:max-w-none sm:rounded-none sm:border-0 sm:p-0',
  sectorImage: 'block aspect-square w-full rounded-[17px] object-cover sm:aspect-[3/2] sm:rounded-[15px]',
  sectorName: 'mt-[7px] block text-xs font-semibold leading-[15px] text-white sm:mx-2 sm:mt-3 sm:text-[15px] sm:font-bold sm:leading-5 sm:tracking-[-0.01em] sm:text-sector lg:mt-3.5 lg:text-lg lg:leading-[23px] lg:tracking-[-0.02em]',
  sectorNameShort: 'lg:hidden',
  sectorNameFull: 'hidden lg:inline',
  sectorText: 'hidden lg:mx-2 lg:mt-1 lg:block lg:text-[13px] lg:leading-[19px] lg:text-sector-sub',
  sectorMore: 'hidden sm:mx-2 sm:mt-auto sm:inline-flex sm:items-center sm:gap-1.5 sm:pt-3 sm:text-[13px] sm:font-bold sm:text-sector',
  sectorNote: 'mt-0.5 block text-[11px] leading-[14px] text-mist-2 sm:mx-2 sm:mt-auto sm:pt-3',
  sectorNoteLabel: 'sm:inline-flex sm:h-6 sm:items-center sm:rounded-full sm:bg-ink sm:px-2.5 sm:text-xs sm:font-semibold sm:text-sector-sub',
  // Ana sayfanın ince görünümü (`soonLabel`): açık sektörler, kartla aynı işaretlemeyle, yatay ve
  // renkli satırlardır (telefonda küçük görsel ve kısa ad); açılmayanlar altta tek satırda anılır:
  // "Yakında: ● Sağlık ● Spor ve Hareket ● Evcil Hayvan" (telefonda kısa adlarla).
  sectorSlimGrid: 'mt-5 grid grid-cols-2 gap-2 sm:mt-6 sm:gap-3 lg:grid-cols-[repeat(auto-fit,minmax(300px,1fr))] lg:gap-4',
  sectorSlimCard: 'group grid h-full grid-cols-[48px_minmax(0,1fr)] items-center gap-x-3 rounded-2xl bg-sector-tint p-2 pr-3 sm:grid-cols-[64px_minmax(0,1fr)_auto] sm:grid-rows-[auto_auto] sm:gap-x-3.5 sm:py-2.5 sm:pl-2.5 sm:pr-4',
  sectorSlimMedia: 'block w-full sm:row-span-2',
  sectorSlimImage: 'block aspect-square w-full rounded-xl object-cover',
  sectorSlimName: 'block truncate text-[15px] font-bold leading-5 tracking-[-0.01em] text-sector sm:self-end sm:text-base sm:leading-[21px]',
  sectorSlimText: 'hidden sm:col-start-2 sm:row-start-2 sm:block sm:self-start sm:truncate sm:pt-0.5 sm:text-[13px] sm:leading-[18px] sm:text-sector-sub',
  sectorSlimMore: 'hidden sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:inline-flex sm:items-center sm:gap-1.5 sm:text-[13px] sm:font-bold sm:text-sector',
  sectorSoonLine: 'mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm leading-5 text-mist sm:mt-4',
  sectorSoonLabel: 'font-semibold text-white',
  sectorSoonItem: 'inline-flex items-center gap-1.5',
  sectorSoonDot: 'h-2 w-2 shrink-0 rounded-full bg-sector',
  sectorSoonShort: 'sm:hidden',
  sectorSoonFull: 'hidden sm:inline',
  sectorRowGrid: 'mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4',
  sectorRow: 'group flex h-full items-center gap-3.5 rounded-2xl bg-sector-tint py-2.5 pl-2.5 pr-4',
  sectorRowImage: 'h-16 w-16 shrink-0 rounded-xl object-cover',
  sectorRowBody: 'min-w-0 flex-1',
  sectorRowName: 'block text-base font-bold leading-[21px] tracking-[-0.01em] text-sector',
  sectorRowNote: 'mt-0.5 block text-xs font-semibold leading-4 text-sector-sub',
  sectorRowMore: 'shrink-0 text-sector',

  tableWrap: 'mt-6 overflow-x-auto rounded-2xl border border-line bg-coal',
  table: 'w-full text-left text-sm',
  tableHead: 'border-b border-line text-xs text-mist-2',
  tableHeadCell: 'px-4 py-3 font-medium',
  tableBody: 'divide-y divide-line',
  tableCellFirst: 'px-4 py-3 font-medium text-white',
  tableCell: 'px-4 py-3 text-mist',
  note: 'mt-2 text-xs leading-relaxed text-mist-2',

  linkList: 'mt-5 flex flex-wrap gap-2',
  linkChip: 'inline-flex min-h-10 items-center gap-2 rounded-full border border-line-strong px-4 py-2 text-sm font-medium text-white transition-colors hover:border-white/60',
  linkDetail: 'text-xs font-normal text-mist-2',

  cardGrid3: 'mt-7 grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-3',
  cardGrid: 'mt-7 grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3',
  stepCard: 'border-t border-line pt-5',
  stepNumber: 'flex h-9 w-9 items-center justify-center rounded-full bg-soft text-[15px] font-bold tabular-nums text-white',
  cardTitle: 'mt-4 text-[17px] font-bold tracking-[-0.01em] text-white',
  featureTitle: 'text-[17px] font-bold tracking-[-0.01em] text-white',
  cardText: 'mt-1.5 text-[15px] leading-relaxed text-mist',

  faqList: 'mt-6 divide-y divide-line border-y border-line',
  // The row's padding sits on the <summary>, so the whole 60px row opens and closes the item (padding on
  // <details> would not toggle it). Open, the summary keeps 10px under the question and <details> takes
  // the bottom padding, so both states measure as before.
  faqItem: 'group open:pb-[18px]',
  faqQuestion: 'flex cursor-pointer list-none items-start justify-between gap-4 py-[18px] text-base font-semibold text-white group-open:pb-2.5 [&::-webkit-details-marker]:hidden',
  faqIcon: 'mt-0.5 shrink-0 text-xl font-light leading-none text-mist-2 transition-transform group-open:rotate-45',
  faqAnswer: 'max-w-3xl text-[15px] leading-relaxed text-mist',
  faqLink: 'mt-2 inline-block text-sm font-semibold text-white underline underline-offset-4',

  prose: 'mt-4 max-w-3xl space-y-3 text-[15px] leading-relaxed text-mist',
  proseUntitled: 'max-w-3xl space-y-3 text-[15px] leading-relaxed text-mist',

  // İşletme sahiplerine çağrı: ters panel.
  cta: 'rounded-3xl bg-band px-6 py-10 text-band-fg sm:px-12 sm:py-14',
  ctaGrid: 'grid grid-cols-1 items-center gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]',
  ctaTitle: 'font-display text-[28px] leading-[1.12] text-band-fg sm:text-[40px]',
  ctaText: 'mt-4 max-w-[480px] text-base leading-relaxed text-band-sub sm:text-[17px]',
  ctaFacts: 'mt-6 flex flex-col gap-3',
  ctaFact: 'flex items-start gap-3 text-[15px] leading-6 text-band-fg sm:text-base',
  ctaFactIcon: 'mt-px flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-band-line',
  ctaActions: 'mt-8 flex flex-wrap items-center gap-x-6 gap-y-3',
  ctaPrimary: 'inline-flex min-h-[52px] items-center justify-center rounded-xl bg-band-fg px-6 text-base font-bold text-band transition-opacity hover:opacity-90',
  ctaSecondary: 'inline-flex min-h-11 items-center text-[15px] font-semibold text-band-fg underline underline-offset-4',
  ctaArt: 'min-w-0',

  notice: 'text-[15px] leading-relaxed text-mist',
  noticeLink: 'ml-1 font-semibold text-white underline underline-offset-4',
} as const;

/** The classes of a sector card: the full card, or the slim one of the home page (the markup is the same). */
export function sectorCardStyles(slim: boolean) {
  const S = BLOCK_STYLES;
  return slim
    ? { grid: S.sectorSlimGrid, card: S.sectorSlimCard, media: S.sectorSlimMedia, image: S.sectorSlimImage, name: S.sectorSlimName, text: S.sectorSlimText, more: S.sectorSlimMore }
    : { grid: S.sectorGrid, card: S.sectorCard, media: S.sectorMedia, image: S.sectorImage, name: S.sectorName, text: S.sectorText, more: S.sectorMore };
}

/** The star drawn before a rating and the arrow after "Keşfet": the same marks in the app and in the static pages. */
export const STAR_PATH = 'M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.6L12 17.4 6.1 20.7l1.3-6.6L2.5 9.5l6.6-.8Z';
export const ARROW_PATHS = ['M5 12h14', 'm13 6 6 6-6 6'];
export const CHECK_PATH = 'm5 12.5 4.5 4.5L19 7.5';
export const SEARCH_PATHS = { circle: { cx: 11, cy: 11, r: 7 }, line: 'm20 20-3.5-3.5' };
