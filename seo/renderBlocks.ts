/**
 * İçerik bloklarını statik HTML'e çevirir. `src/components/seo/Blocks.tsx` ile aynı işaretlemeyi
 * ve aynı sınıfları (`BLOCK_STYLES`) üretir; birini değiştirince diğerini de güncelleyin.
 */
import { ARROW_PATHS, BLOCK_STYLES as S, CHECK_PATH, SEARCH_PATHS, STAR_PATH, sectorCardStyles } from '../src/lib/seo/blockStyles';
import { businessRatingText, isExternalPath, splitSectors, type Block, type BlockAction, type BlockLink } from '../src/lib/seo/blocks';
import { calendarMockHtml } from '../src/lib/seo/homeArt';
import { escapeHtml as e } from '../src/lib/seo/meta';

/** Same number as in Blocks.tsx: the first cards load their photo immediately. */
const EAGER_IMAGES = 3;

function anchor(link: BlockLink, className: string, inner: string, current = false): string {
  const external = isExternalPath(link.path) && /^https?:\/\//i.test(link.path) ? ' target="_blank" rel="noopener noreferrer"' : '';
  return `<a href="${e(link.path)}"${external}${current ? ' aria-current="page"' : ''} class="${className}">${inner}</a>`;
}

function stroke(size: number, width: number, inner: string): string {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" class="shrink-0">${inner}</svg>`;
}

const arrow = (size = 15) => stroke(size, 2, ARROW_PATHS.map((d) => `<path d="${d}"/>`).join(''));
const STAR = `<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" class="shrink-0"><path d="${STAR_PATH}"/></svg>`;
const sectorAttr = (sector?: string) => (sector ? ` data-sector="${e(sector)}"` : '');

function actions(list?: BlockAction[]): string {
  if (!list?.length) return '';
  return `<div class="${S.actions}">${list.map((a) => anchor(a, a.primary ? S.actionPrimary : S.actionSecondary, e(a.label))).join('')}</div>`;
}

function heading(title?: string, text?: string, action?: BlockLink): string {
  const h2 = title ? `<h2 class="${S.sectionTitle}">${e(title)}</h2>` : '';
  const p = text ? `<p class="${S.sectionText}">${e(text)}</p>` : '';
  if (!action) return `${h2}${p}`;
  return `<div class="${S.sectionHead}">${h2}${anchor(action, S.sectionAction, `${e(action.label)}${arrow(16)}`)}</div>${p}`;
}

function renderBlock(block: Block): string {
  switch (block.kind) {
    case 'breadcrumb': {
      const items = block.items
        .map((item, i) => {
          const last = i === block.items.length - 1;
          const separator = i > 0 ? `<span aria-hidden="true" class="${S.breadcrumbSeparator}">/</span>` : '';
          const body =
            item.path && !last
              ? `<a href="${e(item.path)}" class="${S.breadcrumbLink}">${e(item.name)}</a>`
              : `<span${last ? ' aria-current="page"' : ''} class="${S.breadcrumbCurrent}">${e(item.name)}</span>`;
          return `<li class="flex items-center gap-2">${separator}${body}</li>`;
        })
        .join('');
      return `<nav aria-label="Breadcrumb"><ol class="${S.breadcrumbList}">${items}</ol></nav>`;
    }
    case 'hero': {
      const band = block.band;
      if (!band) {
        return `<header>${block.eyebrow ? `<p class="${S.heroEyebrow}">${e(block.eyebrow)}</p>` : ''}<h1 class="${S.heroTitle}">${e(block.title)}</h1>${
          block.lead ? `<p class="${S.heroLead}">${e(block.lead)}</p>` : ''
        }${actions(block.actions)}</header>`;
      }
      const crumbs = band.crumbs ?? [];
      const trail = crumbs.length
        ? `<nav aria-label="Breadcrumb"><ol class="${S.bandCrumbList}">${crumbs
            .map((item, i) => {
              const last = i === crumbs.length - 1;
              const body =
                item.path && !last
                  ? `<a href="${e(item.path)}" class="${S.bandCrumbLink}">${e(item.name)}</a>`
                  : `<span${last ? ' aria-current="page"' : ''} class="${S.bandCrumbCurrent}">${e(item.name)}</span>`;
              return `<li class="flex items-center gap-2">${i > 0 ? '<span aria-hidden="true">/</span>' : ''}${body}</li>`;
            })
            .join('')}</ol></nav>`
        : '';
      const search = band.search
        ? `<form action="/ara" method="get" role="search" class="${S.bandSearch}"><label class="${S.bandSearchField}">${stroke(
            19,
            1.75,
            `<circle cx="${SEARCH_PATHS.circle.cx}" cy="${SEARCH_PATHS.circle.cy}" r="${SEARCH_PATHS.circle.r}"/><path d="${SEARCH_PATHS.line}"/>`,
          )}<input type="search" name="q" aria-label="${e(band.search.label)}" placeholder="${e(band.search.label)}" enterkeyhint="search" class="${S.bandSearchInput}" /></label>${Object.entries(
            band.search.params ?? {},
          )
            .map(([name, value]) => `<input type="hidden" name="${e(name)}" value="${e(value)}" />`)
            .join('')}<button type="submit" class="${S.bandSearchButton}">${e(band.search.submit)}</button></form>`
        : '';
      const media = band.image
        ? `<div class="${S.bandMedia}"><img src="${e(band.image.src)}" alt="${e(band.image.alt)}" width="1200" height="800" decoding="async" class="${S.bandImage}" /></div>`
        : '';
      return `<header class="${S.band}"${sectorAttr(band.sector)}><div${band.image ? ` class="${S.bandGrid}"` : ''}><div class="min-w-0">${trail}<h1 class="${S.bandTitle}">${e(block.title)}</h1>${
        block.lead ? `<p class="${S.bandLead}">${e(block.lead)}</p>` : ''
      }${search}${actions(block.actions)}</div>${media}</div></header>`;
    }
    case 'businesses': {
      const items = block.items
        .map((item, i) => {
          const rating = businessRatingText(item);
          const tags =
            item.category || item.badge
              ? `<div class="${S.businessTags}">${item.category ? `<span class="${S.businessTag}"><span class="${S.businessTagDot}"></span>${e(item.category)}</span>` : ''}${
                  item.badge ? `<span class="${S.businessBadge}">${e(item.badge)}</span>` : ''
                }</div>`
              : '';
          const media = item.image
            ? `<div class="${S.businessMedia}"><img src="${e(item.image.src)}" alt="${e(item.image.alt)}" loading="${i < EAGER_IMAGES ? 'eager' : 'lazy'}" decoding="async" class="${S.businessImage}" />${tags}${
                item.image.note ? `<span class="${S.businessImageNote}">${e(item.image.note)}</span>` : ''
              }</div>`
            : '';
          const head = `<div class="${S.businessHead}"><h3 class="${S.businessName}">${e(item.name)}</h3>${
            rating ? `<span class="${S.businessRating}">${STAR}${e(item.rating ?? '')}${item.reviewCount ? `<span class="${S.businessRatingCount}">(${item.reviewCount})</span>` : ''}</span>` : ''
          }</div>`;
          const foot =
            item.serviceCount || item.priceFrom
              ? `<div class="${S.businessFoot}"><div class="${S.businessFootRow}"><span class="${S.businessFootLabel}">${e(item.serviceCount ?? '')}</span><span class="${S.businessFootValue}">${e(
                  item.priceFrom ?? '',
                )}</span></div></div>`
              : '';
          return `<li><a href="${e(item.path)}" class="${S.businessCard}"${sectorAttr(item.sector)}>${media}<div class="${S.businessBody}">${head}${item.district ? `<p class="${S.businessPlace}">${e(item.district)}</p>` : ''}${
            item.description ? `<p class="${S.businessText}">${e(item.description)}</p>` : ''
          }${foot}</div></a></li>`;
        })
        .join('');
      return `<section${block.tone === 'soft' ? ` class="${S.softBand}"` : ''}>${heading(block.title, block.text, block.action)}<ul class="${S.businessGrid}">${items}</ul></section>`;
    }
    case 'chips': {
      const items = block.items
        .map(
          (item) =>
            `<li class="shrink-0">${anchor(item, item.current ? S.chipCurrent : S.chip, `${e(item.label)}${item.detail && !item.current ? `<span class="${S.chipDetail}">${e(item.detail)}</span>` : ''}`, item.current)}</li>`,
        )
        .join('');
      return `<nav aria-label="${e(block.label)}"${sectorAttr(block.sector)}><ul class="${S.chipList}">${items}</ul></nav>`;
    }
    case 'sectors': {
      const id = block.id ? ` id="${e(block.id)}"` : '';
      if (block.compact) {
        const rows = block.items
          .map((item) => {
            const inner = `<img src="${e(item.image.src)}" alt="" width="640" height="427" loading="lazy" decoding="async" class="${S.sectorRowImage}" /><span class="${S.sectorRowBody}"><span class="${S.sectorRowName}">${e(item.name)}</span>${
              !item.path && item.note ? `<span class="${S.sectorRowNote}">${e(item.note)}</span>` : ''
            }</span>${item.path ? `<span class="${S.sectorRowMore}">${arrow(18)}</span>` : ''}`;
            return `<li${sectorAttr(item.id)}>${item.path ? anchor({ label: item.name, path: item.path }, S.sectorRow, inner) : `<div class="${S.sectorRow}">${inner}</div>`}</li>`;
          })
          .join('');
        return `<section${id}>${heading(block.title, block.text)}<ul class="${S.sectorRowGrid}">${rows}</ul></section>`;
      }
      // On the home page the open sectors are slim cards and the others one line under them.
      const split = splitSectors(block);
      const C = sectorCardStyles(!!split);
      const cards = (split?.open ?? block.items)
        .map((item) => {
          const inner = `<span class="${C.media}"><img src="${e(item.image.src)}" alt="${e(item.image.alt)}" width="640" height="427" loading="lazy" decoding="async" class="${C.image}" /></span><span class="${
            C.name
          }"><span class="${S.sectorNameShort}">${e(item.short ?? item.name)}</span><span class="${S.sectorNameFull}">${e(item.name)}</span></span>${
            item.text ? `<span class="${C.text}">${e(item.text)}</span>` : ''
          }${
            item.path
              ? `<span class="${C.more}">${e(item.more ?? '')}${arrow()}</span>`
              : item.note
                ? `<span class="${S.sectorNote}"><span class="${S.sectorNoteLabel}">${e(item.note)}</span></span>`
                : ''
          }`;
          return `<li class="${S.sectorCell}"${sectorAttr(item.id)}>${item.path ? anchor({ label: item.name, path: item.path }, C.card, inner) : `<div class="${C.card}">${inner}</div>`}</li>`;
        })
        .join('');
      const soon = split
        ? `<p class="${S.sectorSoonLine}"><span class="${S.sectorSoonLabel}">${e(`${block.soonLabel}:`)}</span>${split.soon
            .map(
              (item) =>
                `<span class="${S.sectorSoonItem}"${sectorAttr(item.id)}><span aria-hidden="true" class="${S.sectorSoonDot}"></span><span class="${S.sectorSoonShort}">${e(
                  item.short ?? item.name,
                )}</span><span class="${S.sectorSoonFull}">${e(item.name)}</span></span>`,
            )
            .join('')}</p>`
        : '';
      return `<section${id}>${heading(block.title, block.text)}<ul class="${C.grid}">${cards}</ul>${soon}</section>`;
    }
    case 'table': {
      const head = block.head.map((cell) => `<th scope="col" class="${S.tableHeadCell}">${e(cell)}</th>`).join('');
      const rows = block.rows.map((row) => `<tr>${row.map((cell, c) => `<td class="${c === 0 ? S.tableCellFirst : S.tableCell}">${e(cell)}</td>`).join('')}</tr>`).join('');
      return `<section>${heading(block.title, block.text)}<div class="${S.tableWrap}"><table class="${S.table}"><thead class="${S.tableHead}"><tr>${head}</tr></thead><tbody class="${
        S.tableBody
      }">${rows}</tbody></table></div>${block.note ? `<p class="${S.note}">${e(block.note)}</p>` : ''}</section>`;
    }
    case 'links': {
      const items = block.items
        .map((item) => `<li>${anchor(item, S.linkChip, `${e(item.label)}${item.detail ? `<span class="${S.linkDetail}">${e(item.detail)}</span>` : ''}`)}</li>`)
        .join('');
      return `<section>${heading(block.title, block.text)}<ul class="${S.linkList}">${items}</ul></section>`;
    }
    case 'steps': {
      const items = block.items
        .map(
          (item, i) =>
            `<li class="${S.stepCard}"><span aria-hidden="true" class="${S.stepNumber}">${i + 1}</span><h3 class="${S.cardTitle}">${e(item.title)}</h3><p class="${S.cardText}">${e(item.text)}</p></li>`,
        )
        .join('');
      return `<section>${heading(block.title, block.text)}<ol class="${S.cardGrid3}">${items}</ol></section>`;
    }
    case 'features': {
      const items = block.items.map((item) => `<li class="${S.stepCard}"><h3 class="${S.featureTitle}">${e(item.title)}</h3><p class="${S.cardText}">${e(item.text)}</p></li>`).join('');
      return `<section>${heading(block.title, block.text)}<ul class="${S.cardGrid}">${items}</ul></section>`;
    }
    case 'faq': {
      const items = block.items
        .map(
          (item) =>
            `<details class="${S.faqItem}"><summary class="${S.faqQuestion}"><span>${e(item.q)}</span><span aria-hidden="true" class="${S.faqIcon}">+</span></summary><p class="${S.faqAnswer}">${e(
              item.a,
            )}</p>${item.link ? anchor(item.link, S.faqLink, e(item.link.label)) : ''}</details>`,
        )
        .join('');
      return `<section>${heading(block.title, block.text)}<div class="${S.faqList}">${items}</div></section>`;
    }
    case 'prose':
      return `<section>${heading(block.title)}<div class="${block.title ? S.prose : S.proseUntitled}">${block.paragraphs.map((p) => `<p>${e(p)}</p>`).join('')}</div></section>`;
    case 'cta': {
      const facts = block.facts?.length
        ? `<ul class="${S.ctaFacts}">${block.facts
            .map((fact) => `<li class="${S.ctaFact}"><span aria-hidden="true" class="${S.ctaFactIcon}">${stroke(14, 2.5, `<path d="${CHECK_PATH}"/>`)}</span>${e(fact)}</li>`)
            .join('')}</ul>`
        : '';
      const copy = `<div class="min-w-0"><h2 class="${S.ctaTitle}">${e(block.title)}</h2>${block.text ? `<p class="${S.ctaText}">${e(block.text)}</p>` : ''}${facts}<div class="${S.ctaActions}">${block.actions
        .map((a) => anchor(a, a.primary ? S.ctaPrimary : S.ctaSecondary, e(a.label)))
        .join('')}</div></div>`;
      return `<section class="${S.cta}">${
        block.art === 'calendar' ? `<div class="${S.ctaGrid}">${copy}<div aria-hidden="true" class="${S.ctaArt}">${calendarMockHtml(block.lang ?? 'tr')}</div></div>` : copy
      }</section>`;
    }
    case 'notice':
      return `<p class="${S.notice}">${e(block.text)}${block.link ? anchor(block.link, S.noticeLink, e(block.link.label)) : ''}</p>`;
  }
}

/** Static HTML for a content page; the markup mirrors `<Blocks>` in the app. */
export function renderBlocks(blocks: Block[]): string {
  return `<div class="${S.page}">${blocks.map(renderBlock).join('\n          ')}</div>`;
}
