/**
 * site-header.ts — the ONE header for every server-rendered page (News via
 * news.ts, the marketplace via pages.ts).
 *
 * The main site's header is a React component (src/layouts/parts/Header.tsx).
 * These pages are rendered by Cloud Functions and cannot use it, so each kept
 * its own hand-written copy — and both drifted: News lost the Home link, said
 * "About" instead of "About Us" and "Get Free Quotes" instead of "Get Started";
 * the marketplace showed a different link set entirely. Neither loaded the DM
 * Sans font the React site uses, so both rendered in the OS fallback font.
 *
 * This file mirrors Header.tsx: same links in the same order, same labels,
 * same metrics (84px bar, 1200px max width, 56px logo, 14px/500 links with 6px
 * rounded hover/active wash, brand CTA), and the same phone behaviour (≤820px:
 * links collapse into a ☰ menu with a full-width Free Quotes button).
 *
 * IF YOU CHANGE THE NAV IN Header.tsx, CHANGE NAV_LINKS / CTA HERE TOO.
 *
 * No JavaScript: the phone menu is a native <details> element, so it works on
 * these lightweight SSR pages without shipping a script.
 */

// Must match `navLinks` + the News anchor + the CTA in src/layouts/parts/Header.tsx.
const NAV_LINKS: Array<{ label: string; to: string }> = [
  { label: 'Home', to: '/' },
  { label: 'How It Works', to: '/how-it-works' },
  { label: 'FAQ', to: '/faq' },
  { label: 'About Us', to: '/about' },
  { label: 'News', to: '/news' },
];
const CTA = { label: 'Free Quotes', to: '/contact' };

/**
 * <head> additions: the DM Sans font the React site uses (plus 700/800, which
 * the article and marketplace headings on these pages ask for — without them
 * the browser fakes bold), and the header's own CSS.
 *
 * Every selector is namespaced under .rb-hdr so it can't collide with the
 * page styles around it, and colours are literal so it doesn't depend on the
 * host page defining the same CSS variables. Values are the live theme's
 * (v1: brand #c0392b, accent #e74c3c — src/styles/tokens.css).
 */
export const SITE_HEADER_HEAD = `
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700;800&display=swap">
<style>
  .rb-hdr{position:sticky;top:0;z-index:100;background:#fff;border-bottom:1px solid #f0e0e0;font-family:'DM Sans',-apple-system,BlinkMacSystemFont,sans-serif;}
  .rb-hdr *{box-sizing:border-box;}
  .rb-hdr__bar{max-width:1200px;margin:0 auto;padding:0 32px;height:84px;display:flex;align-items:center;justify-content:space-between;}
  .rb-hdr__logo{display:flex;align-items:center;text-decoration:none;}
  .rb-hdr__logo img{height:56px;width:auto;object-fit:contain;display:block;}
  .rb-hdr__nav{display:flex;align-items:center;gap:4px;}
  .rb-hdr__nav a,.rb-hdr__panel a{text-decoration:none;font-family:inherit;transition:all .18s;}
  .rb-hdr__link{color:rgba(26,10,10,.7);font-size:14px;font-weight:500;padding:7px 14px;border-radius:6px;background:transparent;}
  .rb-hdr__link:hover{color:#c0392b;background:rgba(192,57,43,.06);}
  .rb-hdr__link.is-active{color:#c0392b;background:rgba(192,57,43,.08);}
  .rb-hdr__cta{background:#c0392b;color:#fff;font-size:14px;font-weight:600;padding:9px 20px;border-radius:8px;margin-left:8px;}
  .rb-hdr__cta:hover{background:#e74c3c;color:#fff;}

  /* Phone menu — hidden on desktop. */
  .rb-hdr__menu{display:none;}
  .rb-hdr__menu > summary{list-style:none;cursor:pointer;font-size:24px;line-height:1;color:#1a0a0a;padding:4px 8px;user-select:none;}
  .rb-hdr__menu > summary::-webkit-details-marker{display:none;}
  .rb-hdr__menu .rb-hdr__close{display:none;}
  .rb-hdr__menu[open] .rb-hdr__close{display:inline;}
  .rb-hdr__menu[open] .rb-hdr__open{display:none;}
  .rb-hdr__panel{position:absolute;left:0;right:0;top:100%;background:#fff;border-bottom:1px solid #f0e0e0;padding:12px 16px 20px;}
  .rb-hdr__panel .rb-hdr__link{display:block;font-size:15px;padding:12px 16px;}
  .rb-hdr__panel .rb-hdr__cta{display:block;margin:8px 0 0;font-size:15px;padding:12px 16px;text-align:center;}

  @media (max-width:820px){
    .rb-hdr__nav{display:none;}
    .rb-hdr__menu{display:block;}
  }
  @media (max-width:560px){
    .rb-hdr__bar{padding:0 16px;}
    .rb-hdr__logo img{height:42px;}
  }
</style>`;

function escAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/**
 * The header markup. `activePath` highlights the matching nav link, exactly as
 * the React header does for the current route (e.g. '/news' on News pages).
 * News is also active on /news/<article>. Pass null when no link matches.
 */
export function siteHeader(activePath: string | null, logoAlt = 'Red Brush'): string {
  const isActive = (to: string) =>
    !!activePath && (activePath === to || (to !== '/' && activePath.startsWith(to + '/')));
  const link = (l: { label: string; to: string }) =>
    `<a class="rb-hdr__link${isActive(l.to) ? ' is-active' : ''}" href="${l.to}"${isActive(l.to) ? ' aria-current="page"' : ''}>${l.label}</a>`;
  const links = NAV_LINKS.map(link).join('');
  const cta = `<a class="rb-hdr__cta" href="${CTA.to}">${CTA.label}</a>`;

  return `<header class="rb-hdr">
  <div class="rb-hdr__bar">
    <a class="rb-hdr__logo" href="/"><img src="/assets/red-brush-logo-2026.png" alt="${escAttr(logoAlt)}"></a>
    <nav class="rb-hdr__nav" aria-label="Main">${links}${cta}</nav>
    <details class="rb-hdr__menu">
      <summary aria-label="Toggle menu"><span class="rb-hdr__open">&#9776;</span><span class="rb-hdr__close">&#10005;</span></summary>
      <nav class="rb-hdr__panel" aria-label="Main">${links}${cta}</nav>
    </details>
  </div>
</header>`;
}
