/**
 * Ana sayfanın iki süs öğesi: fotoğraf kolajı ve işletme panelini anlatan örnek takvim.
 *
 * İkisi de bilgi taşımaz (ekran okuyuculardan gizlenir) ve içlerinde kullanıcı verisi yoktur;
 * yalnızca bu dosyadaki sabit metinlerden oluşan HTML üretirler. Uygulama (`Home.tsx`,
 * `Blocks.tsx`) ve derleme sırasındaki statik sayfa (`seo/prerender.ts`, `seo/renderBlocks.ts`)
 * aynı dizgiyi kullanır; böylece iki yerde ayrı ayrı yazılıp zamanla ayrışmaz.
 *
 * Saf dosyadır: tarayıcıya ya da `@/` takma adına bağlı değildir. Sınıflar tam yazılır ki
 * Tailwind bu dosyadan bulsun.
 */
import { sectorById, sectorPhoto, type SectorId } from '../sectors';
import type { SeoLang } from './meta';

const pick = (lang: SeoLang, tr: string, en: string) => (lang === 'en' ? en : tr);

const CHECK = (size: number, stroke: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>`;

/** Where each photograph leads: the same address as the sector's card further down the page. */
export type CollageLinks = Partial<Record<SectorId, string>>;

const escapeAttr = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function collagePhoto(base: string, file: string, sector: SectorId, lang: SeoLang, shape: string, width: number, height: number, href?: string): string {
  // The collage is hidden from screen readers and the keyboard: the sector cards below lead to the
  // same pages. The link is there for the pointer, so a click on a photograph opens its sector.
  const open = href
    ? `<a href="${escapeAttr(href)}" tabindex="-1" data-collage-link="${sector}" class="relative block rounded-2xl transition-opacity hover:opacity-90" data-sector="${sector}">`
    : `<div class="relative" data-sector="${sector}">`;
  return `${open}<img src="${base}${file}" alt="" width="${width}" height="${height}" loading="lazy" decoding="async" class="block w-full rounded-2xl object-cover ${shape}" /><span class="absolute bottom-3 left-3 inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-[11px] text-xs font-semibold leading-none text-white"><span class="h-[7px] w-[7px] shrink-0 rounded-full bg-sector"></span>${sectorById(sector).name[lang]}</span>${href ? '</a>' : '</div>'}`;
}

/**
 * Four photographs in two staggered columns, each labelled with its sector, and a small
 * "booking confirmed" card over the corner. `base` is the site root the photographs are
 * served from ("/" on the website, the app's own base inside the mobile app).
 */
export function heroCollageHtml(lang: SeoLang, base = '/', links: CollageLinks = {}): string {
  return (
    `<div class="grid grid-cols-2 items-start gap-4">` +
    `<div class="flex flex-col gap-4">` +
    collagePhoto(base, sectorPhoto('spor'), 'spor', lang, 'aspect-[14/17] object-[38%_50%]', 1200, 800, links.spor) +
    collagePhoto(base, sectorPhoto('egitim'), 'egitim', lang, 'aspect-[14/9]', 1200, 800, links.egitim) +
    `</div>` +
    `<div class="flex flex-col gap-4 pt-11">` +
    collagePhoto(base, 'sector-hair-5.webp', 'guzellik', lang, 'aspect-[7/5]', 1600, 1000, links.guzellik) +
    collagePhoto(base, sectorPhoto('evcil'), 'evcil', lang, 'aspect-[7/8] object-[24%_50%]', 1200, 800, links.evcil) +
    `</div>` +
    `</div>` +
    `<div class="absolute right-4 top-1 flex items-center gap-3 rounded-2xl bg-coal py-3 pl-3 pr-4 shadow-float">` +
    `<span data-sector="saglik" class="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-sector-tint text-sector">${CHECK(20, 2.25)}</span>` +
    `<span class="block"><span class="block text-sm font-bold leading-5 text-white">${pick(lang, 'Randevunuz onaylandı', 'Booking confirmed')}</span>` +
    `<span class="block text-[13px] leading-[18px] text-mist">${pick(lang, 'Saç kesimi · Yarın 10:30', 'Haircut · Tomorrow 10:30')}</span></span>` +
    `</div>`
  );
}

interface MockRow {
  time: string;
  service: [string, string];
  detail: [string, string];
  /** The staff member's colour (a sector colour is borrowed for it). */
  tone: SectorId;
  pending?: boolean;
}

const MOCK_ROWS: MockRow[] = [
  { time: '09:30', service: ['Saç kesimi', 'Haircut'], detail: ['Ayşe K. · 45 dk · Derya', 'Ayşe K. · 45 min · Derya'], tone: 'guzellik' },
  { time: '10:15', service: ['Saç ve sakal', 'Hair and beard'], detail: ['Emre T. · 40 dk · Mert', 'Emre T. · 40 min · Mert'], tone: 'egitim' },
  { time: '11:00', service: ['Boya ve bakım', 'Colour and care'], detail: ['Selin A. · 90 dk · Derya', 'Selin A. · 90 min · Derya'], tone: 'guzellik' },
  { time: '13:30', service: ['Manikür', 'Manicure'], detail: ['Merve Y. · 50 dk · Ece', 'Merve Y. · 50 min · Ece'], tone: 'evcil', pending: true },
];

const MOCK_STAFF: [string, SectorId][] = [
  ['Derya', 'guzellik'],
  ['Mert', 'egitim'],
  ['Ece', 'evcil'],
];

/** A sample day from the owner panel's calendar, drawn next to the call to business owners. */
export function calendarMockHtml(lang: SeoLang): string {
  const i = lang === 'en' ? 1 : 0;
  const staff = MOCK_STAFF.map(
    ([name, tone]) => `<span data-sector="${tone}" class="inline-flex items-center gap-1.5"><span class="h-2 w-2 shrink-0 rounded-full bg-sector"></span>${name}</span>`,
  ).join('');
  const rows = MOCK_ROWS.map(
    (row) =>
      `<div class="flex items-center gap-3"><span class="w-11 shrink-0 text-[13px] font-semibold tabular-nums text-mist">${row.time}</span>` +
      `<div data-sector="${row.tone}" class="flex min-w-0 flex-1 items-center justify-between gap-2.5 rounded-xl bg-sector-tint py-2.5 pl-3.5 pr-3">` +
      `<div class="min-w-0"><div class="truncate text-sm font-bold leading-5 text-sector">${row.service[i]}</div><div class="truncate text-[13px] leading-[18px] text-sector-sub">${row.detail[i]}</div></div>` +
      (row.pending
        ? `<span class="inline-flex h-6 shrink-0 items-center rounded-full bg-white px-[9px] text-xs font-semibold text-ink">${pick(lang, 'Onay bekliyor', 'Awaiting approval')}</span>`
        : `<span class="inline-flex h-6 shrink-0 items-center text-xs font-semibold text-sector">${pick(lang, 'Onaylandı', 'Confirmed')}</span>`) +
      `</div></div>`,
  ).join('');
  return (
    `<div class="rounded-2xl bg-ink p-5 text-white">` +
    `<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line pb-4">` +
    `<div><div class="text-base font-bold leading-[22px]">${pick(lang, 'Bugünün takvimi', 'Today’s calendar')}</div><div class="text-[13px] leading-[18px] text-mist">${pick(lang, '4 randevu', '4 bookings')}</div></div>` +
    `<div class="flex items-center gap-3 text-[13px] font-medium text-mist">${staff}</div>` +
    `</div>` +
    `<div class="mt-4 flex flex-col gap-2.5">${rows}</div>` +
    `</div>`
  );
}
