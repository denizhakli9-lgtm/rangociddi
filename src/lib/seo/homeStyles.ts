/**
 * Elle yazılan iki sayfanın (ana sayfanın açılış bölümü ve kategoriler sayfası) Tailwind
 * sınıfları. Uygulama (`pages/customer/Home.tsx`, `Categories.tsx`) ve derleme sırasındaki statik
 * sayfalar (`seo/prerender.ts`) aynı sınıfları buradan alır; böylece uygulama statik sayfanın
 * yerini alırken hiçbir şey yerinden oynamaz. Sınıflar tam yazılır ki Tailwind bu dosyadan bulsun.
 */
export const HOME_STYLES = {
  // Aynı dikey ritim: BLOCK_STYLES.page.
  page: 'space-y-14 sm:space-y-20',

  hero: 'grid grid-cols-1 items-center gap-x-14 gap-y-10 pt-3 sm:pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)] lg:pt-10',
  greeting: 'mb-3 text-[15px] text-mist',
  title: 'font-display text-[44px] font-extrabold leading-none tracking-[-0.045em] text-white sm:text-6xl lg:text-[68px]',
  lead: 'mt-5 max-w-[480px] text-[17px] leading-[1.55] text-mist sm:text-lg',

  search: 'mt-7 flex max-w-[540px] items-center rounded-2xl border border-line-strong bg-coal p-1.5 shadow-float transition-colors focus-within:border-white/60',
  searchField: 'flex h-[52px] min-w-0 flex-1 items-center gap-2.5 pl-3.5 pr-2.5 text-mist-2',
  searchInput: 'h-11 min-w-0 flex-1 bg-transparent text-[15px] text-white placeholder:text-mist-2 focus:outline-none',
  searchPlace: 'hidden h-[52px] min-w-0 max-w-[168px] shrink-0 items-center gap-2 border-l border-line pl-3.5 pr-3 text-[15px] font-medium text-white sm:flex',
  searchButton: 'h-[52px] shrink-0 rounded-[13px] bg-primary px-6 text-[15px] font-bold text-primary-fg transition-colors hover:bg-primary/90',

  popular: 'mt-[18px] flex flex-wrap items-center gap-2',
  // The chip is drawn 36px tall; a transparent ::before reaches 4px past its border above and below (5px from the
  // padding box), so it is a 44px tall touch target. The rows' 8px gap leaves room for both, so they never overlap.
  popularChip: 'relative inline-flex h-9 items-center rounded-full border border-line-strong px-3.5 text-sm font-medium text-white transition-colors before:absolute before:inset-x-0 before:-inset-y-[5px] hover:border-white/60',

  collage: 'relative hidden lg:block',
} as const;

export const CATEGORIES_STYLES = {
  page: 'pt-2 sm:pt-6',
  title: 'font-display text-4xl font-extrabold leading-[1.06] tracking-[-0.04em] text-white sm:text-[52px]',
  lead: 'mt-4 max-w-xl text-base leading-relaxed text-mist sm:text-lg',
  groups: 'mt-10 space-y-12',
  // A sector is opened by its address (`#saglik`): it must land below the sticky header, which in the apps also
  // pads the status bar (the top inset). 6rem as before on the website, where the inset is 0.
  group: 'scroll-mt-[calc(6rem+env(safe-area-inset-top))]',
  sector: 'flex items-center gap-3.5 rounded-2xl bg-sector-tint py-2.5 pl-2.5 pr-4',
  sectorImage: 'h-14 w-14 shrink-0 rounded-xl object-cover sm:h-16 sm:w-16',
  sectorCopy: 'min-w-0 flex-1',
  sectorName: 'text-lg font-bold leading-6 tracking-[-0.02em] text-sector sm:text-xl',
  sectorText: 'mt-0.5 line-clamp-2 text-[13px] leading-[18px] text-sector-sub sm:line-clamp-1',
  sectorMore: 'inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-bold text-sector',
  sectorNote: 'inline-flex h-6 shrink-0 items-center rounded-full bg-ink px-2.5 text-xs font-semibold text-sector-sub',
  list: 'mt-2 grid grid-cols-1 gap-x-10 sm:grid-cols-2 lg:grid-cols-3',
  item: 'group flex h-full items-start justify-between gap-4 border-b border-line py-4',
  itemName: 'block text-base font-bold tracking-[-0.01em] text-white',
  itemText: 'mt-1 block text-sm leading-relaxed text-mist',
  // Sayılar yüklenirken satır yüksekliğini korur; liste zıplamaz.
  itemDetail: 'mt-1.5 block min-h-[18px] text-[13px] leading-[18px] text-mist-2',
  itemCount: 'font-semibold text-white',
  itemArrow: 'mt-1 h-4 w-4 shrink-0 text-mist-2 transition-transform group-hover:translate-x-0.5 group-hover:text-white',
} as const;

/**
 * "Mahallende neler var?" (src/components/home/NeighborhoodSection.tsx). The card that asks for the
 * location is also on the static home page (seo/prerender.ts): a first-time visitor has no location
 * yet, so the app takes the static page over without the blocks below moving.
 */
export const HOOD_STYLES = {
  section: 'relative overflow-hidden rounded-[28px] bg-soft px-4 pb-4 pt-6 sm:px-8 sm:pb-8 sm:pt-8',
  askSection: 'relative overflow-hidden rounded-[28px] bg-soft px-5 py-7 sm:px-10 sm:py-10',
  // A faint street grid behind the heading: the neighbourhood without a real map.
  grid: 'pointer-events-none absolute inset-x-0 top-0 h-48 opacity-[0.55] [background-image:linear-gradient(rgb(var(--line))_1px,transparent_1px),linear-gradient(90deg,rgb(var(--line))_1px,transparent_1px)] [background-size:28px_28px] [mask-image:linear-gradient(to_bottom,black,transparent)]',
  askGrid: 'pointer-events-none absolute inset-0 opacity-60 [background-image:linear-gradient(rgb(var(--line))_1px,transparent_1px),linear-gradient(90deg,rgb(var(--line))_1px,transparent_1px)] [background-size:28px_28px] [mask-image:radial-gradient(circle_at_85%_30%,black,transparent_65%)]',
  askBody: 'relative max-w-xl',
  askIcon: 'flex h-12 w-12 items-center justify-center rounded-2xl bg-ink shadow-sm',
  title: 'font-display text-[28px] font-extrabold leading-[1.1] tracking-[-0.03em] text-white sm:text-[36px]',
  text: 'mt-2 text-[15px] leading-relaxed text-mist',
  askActions: 'mt-6 flex flex-col gap-2.5 sm:flex-row',
  askPrimary: 'inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-6 text-[15px] font-semibold text-primary-fg transition-colors hover:bg-primary/90 disabled:opacity-60',
  askSecondary: 'inline-flex h-12 items-center justify-center gap-2 rounded-full border border-line-strong px-6 text-[15px] font-semibold text-white transition-colors hover:border-white/60',
  askNote: 'mt-3 text-xs text-mist-2',
} as const;
