import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ARROW_PATHS, BLOCK_STYLES as S, CHECK_PATH, SEARCH_PATHS, STAR_PATH, sectorCardStyles } from '@/lib/seo/blockStyles';
import { businessRatingText, isExternalPath, splitSectors, type Block, type BlockAction, type BlockLink, type BusinessSummary, type HeroBand } from '@/lib/seo/blocks';
import { calendarMockHtml } from '@/lib/seo/homeArt';
import { newTabClick, systemLinkClick } from '@/lib/platform';
import { useHomePath } from '@/lib/homePath';

/** Site-internal paths navigate inside the app; web addresses open in a new tab (in-app browser on mobile). */
function Anchor({ link, className, children, current }: { link: BlockLink; className?: string; children: ReactNode; current?: boolean }) {
  const home = useHomePath();
  if (!isExternalPath(link.path)) {
    // Page models name the home page "/"; inside the app that can be "/kesfet" (see useHomePath).
    return <Link to={link.path === '/' ? home : link.path} className={className} aria-current={current ? 'page' : undefined}>{children}</Link>;
  }
  if (/^https?:\/\//i.test(link.path)) {
    // In the mobile app a WhatsApp link is handed to the system (opens WhatsApp); other sites open in the in-app browser.
    const onClick = /^https:\/\/wa\.me\//i.test(link.path) ? systemLinkClick(link.path) : newTabClick(link.path);
    return <a href={link.path} target="_blank" rel="noopener noreferrer" onClick={onClick} className={className}>{children}</a>;
  }
  return <a href={link.path} className={className}>{children}</a>;
}

/** The marks below are drawn from the same paths as in the static pages (seo/renderBlocks.ts). */
function Stroke({ size, width = 2, children }: { size: number; width?: number; children: ReactNode }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      {children}
    </svg>
  );
}

function Arrow({ size = 15 }: { size?: number }) {
  return <Stroke size={size}>{ARROW_PATHS.map((d) => <path key={d} d={d} />)}</Stroke>;
}

function Actions({ actions }: { actions?: BlockAction[] }) {
  if (!actions?.length) return null;
  return (
    <div className={S.actions}>
      {actions.map((action) => (
        <Anchor key={action.path + action.label} link={action} className={action.primary ? S.actionPrimary : S.actionSecondary}>{action.label}</Anchor>
      ))}
    </div>
  );
}

function Heading({ title, text, action }: { title?: string; text?: string; action?: BlockLink }) {
  if (!action) {
    return (
      <>
        {title && <h2 className={S.sectionTitle}>{title}</h2>}
        {text && <p className={S.sectionText}>{text}</p>}
      </>
    );
  }
  return (
    <>
      <div className={S.sectionHead}>
        {title && <h2 className={S.sectionTitle}>{title}</h2>}
        <Anchor link={action} className={S.sectionAction}>{action.label}<Arrow size={16} /></Anchor>
      </div>
      {text && <p className={S.sectionText}>{text}</p>}
    </>
  );
}

/** The first cards are usually on screen when the page opens; the rest load as they scroll in. */
const EAGER_IMAGES = 3;

function DefaultBusinessCard({ item, index }: { item: BusinessSummary; index: number }) {
  const rating = businessRatingText(item);
  return (
    <Link to={item.path} className={S.businessCard} data-sector={item.sector}>
      {item.image && (
        <div className={S.businessMedia}>
          <img src={item.image.src} alt={item.image.alt} loading={index < EAGER_IMAGES ? 'eager' : 'lazy'} decoding="async" className={S.businessImage} />
          {(item.category || item.badge) && (
            <div className={S.businessTags}>
              {item.category && <span className={S.businessTag}><span className={S.businessTagDot} />{item.category}</span>}
              {item.badge && <span className={S.businessBadge}>{item.badge}</span>}
            </div>
          )}
          {item.image.note && <span className={S.businessImageNote}>{item.image.note}</span>}
        </div>
      )}
      <div className={S.businessBody}>
        <div className={S.businessHead}>
          <h3 className={S.businessName}>{item.name}</h3>
          {rating && (
            <span className={S.businessRating}>
              <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" className="shrink-0"><path d={STAR_PATH} /></svg>
              {item.rating}
              {item.reviewCount ? <span className={S.businessRatingCount}>({item.reviewCount})</span> : null}
            </span>
          )}
        </div>
        {item.district && <p className={S.businessPlace}>{item.district}</p>}
        {item.description && <p className={S.businessText}>{item.description}</p>}
        {(item.serviceCount || item.priceFrom) && (
          <div className={S.businessFoot}>
            <div className={S.businessFootRow}>
              <span className={S.businessFootLabel}>{item.serviceCount}</span>
              <span className={S.businessFootValue}>{item.priceFrom}</span>
            </div>
          </div>
        )}
      </div>
    </Link>
  );
}

/** The search box of a landing page's opening band: it opens /ara with what was typed and the page's own filters. */
function BandSearch({ search }: { search: NonNullable<HeroBand['search']> }) {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const params = new URLSearchParams(search.params);
    if (text.trim()) params.set('q', text.trim());
    const query = params.toString();
    navigate(`/ara${query ? `?${query}` : ''}`);
  };
  return (
    <form action="/ara" method="get" role="search" onSubmit={submit} className={S.bandSearch}>
      <label className={S.bandSearchField}>
        <Stroke size={19} width={1.75}><circle {...SEARCH_PATHS.circle} /><path d={SEARCH_PATHS.line} /></Stroke>
        <input type="search" name="q" value={text} onChange={(e) => setText(e.target.value)} aria-label={search.label} placeholder={search.label} enterKeyHint="search" className={S.bandSearchInput} />
      </label>
      <button type="submit" className={S.bandSearchButton}>{search.submit}</button>
    </form>
  );
}

interface Props {
  blocks: Block[];
  /** Lets a page show its own, richer card for a listed business; return null to keep the default card. */
  renderBusiness?: (item: BusinessSummary) => ReactNode;
}

function BlockView({ block, renderBusiness }: { block: Block; renderBusiness?: Props['renderBusiness'] }) {
  switch (block.kind) {
    case 'breadcrumb':
      return (
        <nav aria-label="Breadcrumb">
          <ol className={S.breadcrumbList}>
            {block.items.map((item, i) => (
              <li key={item.name + i} className="flex items-center gap-2">
                {i > 0 && <span aria-hidden="true" className={S.breadcrumbSeparator}>/</span>}
                {item.path && i < block.items.length - 1 ? (
                  <Anchor link={{ label: item.name, path: item.path }} className={S.breadcrumbLink}>{item.name}</Anchor>
                ) : (
                  <span aria-current={i === block.items.length - 1 ? 'page' : undefined} className={S.breadcrumbCurrent}>{item.name}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      );
    case 'hero': {
      const band = block.band;
      if (!band) {
        return (
          <header>
            {block.eyebrow && <p className={S.heroEyebrow}>{block.eyebrow}</p>}
            <h1 className={S.heroTitle}>{block.title}</h1>
            {block.lead && <p className={S.heroLead}>{block.lead}</p>}
            <Actions actions={block.actions} />
          </header>
        );
      }
      const crumbs = band.crumbs ?? [];
      return (
        <header className={S.band} data-sector={band.sector}>
          <div className={band.image ? S.bandGrid : undefined}>
            <div className="min-w-0">
              {crumbs.length > 0 && (
                <nav aria-label="Breadcrumb">
                  <ol className={S.bandCrumbList}>
                    {crumbs.map((item, i) => (
                      <li key={item.name + i} className="flex items-center gap-2">
                        {i > 0 && <span aria-hidden="true">/</span>}
                        {item.path && i < crumbs.length - 1 ? (
                          <Anchor link={{ label: item.name, path: item.path }} className={S.bandCrumbLink}>{item.name}</Anchor>
                        ) : (
                          <span aria-current={i === crumbs.length - 1 ? 'page' : undefined} className={S.bandCrumbCurrent}>{item.name}</span>
                        )}
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
              <h1 className={S.bandTitle}>{block.title}</h1>
              {block.lead && <p className={S.bandLead}>{block.lead}</p>}
              {band.search && <BandSearch search={band.search} />}
              <Actions actions={block.actions} />
            </div>
            {band.image && (
              <div className={S.bandMedia}>
                <img src={band.image.src} alt={band.image.alt} width={1200} height={800} decoding="async" className={S.bandImage} />
              </div>
            )}
          </div>
        </header>
      );
    }
    case 'businesses': {
      const list = (
        <>
          <Heading title={block.title} text={block.text} action={block.action} />
          <ul className={S.businessGrid}>
            {block.items.map((item, i) => (
              <li key={item.slug}>{renderBusiness?.(item) ?? <DefaultBusinessCard item={item} index={i} />}</li>
            ))}
          </ul>
        </>
      );
      return block.tone === 'soft' ? <section className={S.softBand}>{list}</section> : <section>{list}</section>;
    }
    case 'chips':
      return (
        <nav aria-label={block.label} data-sector={block.sector}>
          <ul className={S.chipList}>
            {block.items.map((item) => (
              <li key={item.path} className="shrink-0">
                <Anchor link={item} className={item.current ? S.chipCurrent : S.chip} current={item.current}>
                  {item.label}
                  {item.detail && !item.current && <span className={S.chipDetail}>{item.detail}</span>}
                </Anchor>
              </li>
            ))}
          </ul>
        </nav>
      );
    case 'sectors': {
      // On the home page the open sectors are slim cards and the others one line under them.
      const split = splitSectors(block);
      const C = sectorCardStyles(!!split);
      return (
        <section id={block.id}>
          <Heading title={block.title} text={block.text} />
          {block.compact ? (
            <ul className={S.sectorRowGrid}>
              {block.items.map((item) => {
                const inner = (
                  <>
                    <img src={item.image.src} alt="" width={640} height={427} loading="lazy" decoding="async" className={S.sectorRowImage} />
                    <span className={S.sectorRowBody}>
                      <span className={S.sectorRowName}>{item.name}</span>
                      {!item.path && item.note && <span className={S.sectorRowNote}>{item.note}</span>}
                    </span>
                    {item.path && <span className={S.sectorRowMore}><Arrow size={18} /></span>}
                  </>
                );
                return (
                  <li key={item.id} data-sector={item.id}>
                    {item.path ? <Anchor link={{ label: item.name, path: item.path }} className={S.sectorRow}>{inner}</Anchor> : <div className={S.sectorRow}>{inner}</div>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className={C.grid}>
              {(split?.open ?? block.items).map((item) => {
                const inner = (
                  <>
                    <span className={C.media}><img src={item.image.src} alt={item.image.alt} width={640} height={427} loading="lazy" decoding="async" className={C.image} /></span>
                    <span className={C.name}>
                      <span className={S.sectorNameShort}>{item.short ?? item.name}</span>
                      <span className={S.sectorNameFull}>{item.name}</span>
                    </span>
                    {item.text && <span className={C.text}>{item.text}</span>}
                    {item.path ? (
                      <span className={C.more}>{item.more}<Arrow /></span>
                    ) : (
                      item.note && <span className={S.sectorNote}><span className={S.sectorNoteLabel}>{item.note}</span></span>
                    )}
                  </>
                );
                return (
                  <li key={item.id} className={S.sectorCell} data-sector={item.id}>
                    {item.path ? <Anchor link={{ label: item.name, path: item.path }} className={C.card}>{inner}</Anchor> : <div className={C.card}>{inner}</div>}
                  </li>
                );
              })}
            </ul>
          )}
          {split && (
            <p className={S.sectorSoonLine}>
              <span className={S.sectorSoonLabel}>{`${block.soonLabel}:`}</span>
              {split.soon.map((item) => (
                <span key={item.id} className={S.sectorSoonItem} data-sector={item.id}>
                  <span aria-hidden="true" className={S.sectorSoonDot} />
                  <span className={S.sectorSoonShort}>{item.short ?? item.name}</span>
                  <span className={S.sectorSoonFull}>{item.name}</span>
                </span>
              ))}
            </p>
          )}
        </section>
      );
    }
    case 'table':
      return (
        <section>
          <Heading title={block.title} text={block.text} />
          <div className={S.tableWrap}>
            <table className={S.table}>
              <thead className={S.tableHead}>
                <tr>
                  {block.head.map((cell) => (
                    <th key={cell} scope="col" className={S.tableHeadCell}>{cell}</th>
                  ))}
                </tr>
              </thead>
              <tbody className={S.tableBody}>
                {block.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td key={c} className={c === 0 ? S.tableCellFirst : S.tableCell}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {block.note && <p className={S.note}>{block.note}</p>}
        </section>
      );
    case 'links':
      return (
        <section>
          <Heading title={block.title} text={block.text} />
          <ul className={S.linkList}>
            {block.items.map((item) => (
              <li key={item.path}>
                <Anchor link={item} className={S.linkChip}>
                  {item.label}
                  {item.detail && <span className={S.linkDetail}>{item.detail}</span>}
                </Anchor>
              </li>
            ))}
          </ul>
        </section>
      );
    case 'steps':
      return (
        <section>
          <Heading title={block.title} text={block.text} />
          <ol className={S.cardGrid3}>
            {block.items.map((item, i) => (
              <li key={item.title} className={S.stepCard}>
                <span aria-hidden="true" className={S.stepNumber}>{i + 1}</span>
                <h3 className={S.cardTitle}>{item.title}</h3>
                <p className={S.cardText}>{item.text}</p>
              </li>
            ))}
          </ol>
        </section>
      );
    case 'features':
      return (
        <section>
          <Heading title={block.title} text={block.text} />
          <ul className={S.cardGrid}>
            {block.items.map((item) => (
              <li key={item.title} className={S.stepCard}>
                <h3 className={S.featureTitle}>{item.title}</h3>
                <p className={S.cardText}>{item.text}</p>
              </li>
            ))}
          </ul>
        </section>
      );
    case 'faq':
      return (
        <section>
          <Heading title={block.title} text={block.text} />
          <div className={S.faqList}>
            {block.items.map((item) => (
              <details key={item.q} className={S.faqItem}>
                <summary className={S.faqQuestion}>
                  <span>{item.q}</span>
                  <span aria-hidden="true" className={S.faqIcon}>+</span>
                </summary>
                <p className={S.faqAnswer}>{item.a}</p>
                {item.link && <Anchor link={item.link} className={S.faqLink}>{item.link.label}</Anchor>}
              </details>
            ))}
          </div>
        </section>
      );
    case 'prose':
      return (
        <section>
          <Heading title={block.title} />
          <div className={block.title ? S.prose : S.proseUntitled}>
            {block.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        </section>
      );
    case 'cta': {
      const copy = (
        <div className="min-w-0">
          <h2 className={S.ctaTitle}>{block.title}</h2>
          {block.text && <p className={S.ctaText}>{block.text}</p>}
          {block.facts && block.facts.length > 0 && (
            <ul className={S.ctaFacts}>
              {block.facts.map((fact) => (
                <li key={fact} className={S.ctaFact}>
                  <span aria-hidden="true" className={S.ctaFactIcon}><Stroke size={14} width={2.5}><path d={CHECK_PATH} /></Stroke></span>
                  {fact}
                </li>
              ))}
            </ul>
          )}
          <div className={S.ctaActions}>
            {block.actions.map((action) => (
              <Anchor key={action.path + action.label} link={action} className={action.primary ? S.ctaPrimary : S.ctaSecondary}>{action.label}</Anchor>
            ))}
          </div>
        </div>
      );
      return (
        <section className={S.cta}>
          {block.art === 'calendar' ? (
            <div className={S.ctaGrid}>
              {copy}
              {/* A fixed illustration built from constants (src/lib/seo/homeArt.ts); it carries no user data. */}
              <div aria-hidden="true" className={S.ctaArt} dangerouslySetInnerHTML={{ __html: calendarMockHtml(block.lang ?? 'tr') }} />
            </div>
          ) : (
            copy
          )}
        </section>
      );
    }
    case 'notice':
      return (
        <p className={S.notice}>
          {block.text}
          {block.link && <Anchor link={block.link} className={S.noticeLink}>{block.link.label}</Anchor>}
        </p>
      );
  }
}

/**
 * Renders a content page from its block list. The same list is rendered to static HTML at
 * build time by `seo/renderBlocks.ts`; keep the two in step when changing the markup.
 */
export function Blocks({ blocks, renderBusiness }: Props) {
  return (
    <div className={S.page}>
      {blocks.map((block, i) => (
        <BlockView key={`${block.kind}-${i}`} block={block} renderBusiness={renderBusiness} />
      ))}
    </div>
  );
}
