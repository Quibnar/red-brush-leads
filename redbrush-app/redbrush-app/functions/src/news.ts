import express, { type Request, type Response } from 'express';
import { SITE_HEADER_HEAD, siteHeader } from './site-header';
import { getFirestore, type Timestamp } from 'firebase-admin/firestore';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';

/**
 * Red Brush — News (blog) SSR function.
 *
 * Serves /news, /news/<slug>, and /news-sitemap.xml as fully server-rendered,
 * crawlable HTML from the Firestore `articles` collection. This is deliberately
 * separate from the `api` (lead-intake) function so a news request can never
 * affect lead capture. Reads use the Admin SDK (bypass security rules), so drafts
 * stay private — only status === 'published' is ever rendered publicly.
 *
 * SEO: every page carries a unique <title>, meta description, canonical, OG/Twitter
 * tags, and (on articles) Article + BreadcrumbList JSON-LD. Responses set a short
 * CDN cache so pages are edge-fast yet go live within minutes of publishing.
 */

const SITE = process.env.PUBLIC_URL || 'https://redbrushpainting.com';
const PUBLISHER = 'Red Brush Painting';
const LOGO = `${SITE}/assets/red-brush-logo-2026.png`;
const CACHE = 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400';

interface Article {
  slug: string;
  title: string;
  metaDescription?: string;
  body?: string;
  heroImage?: string;
  heroAlt?: string;
  ogImage?: string;
  author?: string;
  category?: string;
  tags?: string[];
  status?: string;
  publishedAtISO?: string;
  updatedAtISO?: string;
  publishedAt?: Timestamp;
}

const db = () => getFirestore();

// ── Helpers ──────────────────────────────────────────────────────────────────

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function publishedDate(a: Article): Date | null {
  if (a.publishedAtISO) { const d = new Date(a.publishedAtISO); if (!isNaN(d.getTime())) return d; }
  if (a.publishedAt && typeof a.publishedAt.toDate === 'function') return a.publishedAt.toDate();
  return null;
}

function fmtDate(d: Date | null): string {
  return d ? d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : '';
}

function readingTime(md: string): number {
  const words = (md || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

function renderMarkdown(md: string): string {
  const raw = marked.parse(md || '', { async: false }) as string;
  return sanitizeHtml(raw, {
    allowedTags: [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'a', 'ul', 'ol', 'li', 'blockquote',
      'strong', 'em', 'del', 'code', 'pre', 'hr', 'br', 'img', 'figure', 'figcaption',
      'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span',
    ],
    allowedAttributes: {
      a: ['href', 'name', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
      '*': [],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href || '';
        const external = /^https?:\/\//i.test(href) && !href.includes('redbrushpainting.com');
        return {
          tagName: 'a',
          attribs: external
            ? { ...attribs, target: '_blank', rel: 'noopener nofollow' }
            : attribs,
        };
      },
      img: (tagName, attribs) => ({ tagName: 'img', attribs: { ...attribs, loading: 'lazy' } }),
    },
  });
}

// First-party journey tracking (always-on tier), consistent with the SPA's
// sessionStorage keys so a visit that crosses from /news into the app stays one
// session. Posts a page_view (+ session_start on first hit) to /api/events.
const TRACKING_SNIPPET = `
<script>
(function(){
  try{
    var SID='rb_sid',ATTR='rb_attr',SEQ='rb_seq';
    function uuid(){try{if(crypto&&crypto.randomUUID)return crypto.randomUUID();}catch(e){}
      return 'xxxxxxxxxxxx4xxxyxxx'.replace(/[xy]/g,function(c){var r=Math.random()*16|0;return (c==='x'?r:(r&0x3|0x8)).toString(16);});}
    var sid=sessionStorage.getItem(SID),fresh=false;
    if(!sid){sid=uuid();sessionStorage.setItem(SID,sid);fresh=true;}
    var attr;try{attr=JSON.parse(sessionStorage.getItem(ATTR)||'null');}catch(e){attr=null;}
    if(!attr){
      var p=new URLSearchParams(location.search),utm={};
      ['utm_source','utm_medium','utm_campaign','utm_term','utm_content'].forEach(function(k){var v=p.get(k);if(v)utm[k.replace('utm_','')]=v.slice(0,200);});
      attr={landingPage:location.pathname,referrer:document.referrer||'',gclid:(p.get('gclid')||'').slice(0,200)||undefined,utm:Object.keys(utm).length?utm:undefined,viewport:innerWidth+'x'+innerHeight,lang:navigator.language||'',tz:(Intl.DateTimeFormat().resolvedOptions().timeZone||'')};
      sessionStorage.setItem(ATTR,JSON.stringify(attr));
    }
    var seq=parseInt(sessionStorage.getItem(SEQ)||'0',10)||0;
    var events=[];
    if(fresh){events.push({type:'session_start',ts:Date.now(),seq:seq++,path:location.pathname});}
    events.push({type:'page_view',ts:Date.now(),seq:seq++,path:location.pathname});
    sessionStorage.setItem(SEQ,String(seq));
    var body=JSON.stringify({sessionId:sid,consent:false,meta:attr,events:events});
    if(navigator.sendBeacon){navigator.sendBeacon('/api/events',new Blob([body],{type:'application/json'}));}
    else{fetch('/api/events',{method:'POST',headers:{'Content-Type':'application/json'},body:body,keepalive:true});}
  }catch(e){}
})();
</script>`;

function layout(opts: {
  title: string;
  description: string;
  canonical: string;
  ogImage?: string;
  jsonLd?: object[];
  body: string;
}): string {
  const jsonLd = (opts.jsonLd || [])
    .map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`)
    .join('\n');
  const og = opts.ogImage || LOGO;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title)}</title>
<meta name="description" content="${esc(opts.description)}">
<link rel="canonical" href="${esc(opts.canonical)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(opts.title)}">
<meta property="og:description" content="${esc(opts.description)}">
<meta property="og:url" content="${esc(opts.canonical)}">
<meta property="og:image" content="${esc(og)}">
<meta property="og:site_name" content="${esc(PUBLISHER)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(opts.title)}">
<meta name="twitter:description" content="${esc(opts.description)}">
<meta name="twitter:image" content="${esc(og)}">
${jsonLd}
${SITE_HEADER_HEAD}
<style>
  :root{--rb-brand:#c0392b;--rb-accent:#7d1712;--ink:#1a0a0a;--muted:#6b5b5b;--line:#efe4e4;--tint:#faf6f4;}
  *{box-sizing:border-box;margin:0;padding:0;}
  body{font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:var(--ink);line-height:1.65;background:#fff;}
  a{color:var(--rb-brand);}
  .wrap{max-width:760px;margin:0 auto;padding:0 24px;}
  main{padding:44px 0 64px;}
  .crumbs{font-size:13px;color:var(--muted);margin-bottom:18px;}
  .crumbs a{color:var(--muted);text-decoration:none;}
  .crumbs a:hover{text-decoration:underline;}
  .cat{display:inline-block;background:var(--tint);color:var(--rb-brand);font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;padding:4px 10px;border-radius:999px;margin-bottom:14px;}
  h1.headline{font-size:38px;line-height:1.2;font-weight:800;letter-spacing:-.5px;margin-bottom:14px;}
  .byline{font-size:14px;color:var(--muted);margin-bottom:26px;}
  .hero{width:100%;border-radius:14px;margin:0 0 30px;display:block;}
  article.body{font-size:17px;}
  article.body h2{font-size:26px;font-weight:800;margin:34px 0 12px;letter-spacing:-.3px;}
  article.body h3{font-size:20px;font-weight:700;margin:26px 0 10px;}
  article.body p{margin:0 0 18px;}
  article.body ul,article.body ol{margin:0 0 18px 22px;}
  article.body li{margin:6px 0;}
  article.body img{max-width:100%;height:auto;border-radius:10px;margin:20px 0;}
  article.body blockquote{border-left:3px solid var(--rb-brand);padding:4px 0 4px 18px;color:var(--muted);font-style:italic;margin:0 0 18px;}
  article.body a{color:var(--rb-brand);}
  .related{margin-top:44px;padding:26px;background:var(--tint);border:1px solid var(--line);border-radius:14px;}
  .related h3{font-size:17px;margin-bottom:12px;}
  .related ul{list-style:none;display:flex;flex-wrap:wrap;gap:10px;margin:0 0 18px;}
  .related li a{display:inline-block;background:#fff;border:1px solid var(--line);border-radius:999px;padding:7px 14px;font-size:14px;text-decoration:none;color:var(--ink);}
  .related li a:hover{border-color:var(--rb-brand);color:var(--rb-brand);}
  .cta-btn{display:inline-block;background:var(--rb-brand);color:#fff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:10px;}
  .cta-btn:hover{background:var(--rb-accent);}
  .news-list{display:grid;gap:22px;}
  .card{border:1px solid var(--line);border-radius:14px;overflow:hidden;text-decoration:none;color:var(--ink);display:block;transition:box-shadow .18s,border-color .18s;}
  .card:hover{border-color:var(--rb-brand);box-shadow:0 8px 28px rgba(0,0,0,.06);}
  .card .thumb{width:100%;height:200px;object-fit:cover;display:block;background:var(--tint);}
  .card .pad{padding:20px 22px;}
  .card h2{font-size:22px;font-weight:800;margin:8px 0;letter-spacing:-.3px;}
  .card p{color:var(--muted);font-size:15px;}
  .page-title{font-size:40px;font-weight:800;letter-spacing:-.6px;margin-bottom:8px;}
  .page-sub{color:var(--muted);margin-bottom:34px;}
  footer.site{border-top:1px solid var(--line);padding:30px 0;color:var(--muted);font-size:13px;text-align:center;margin-top:40px;}
  footer.site a{color:var(--muted);}
  @media(max-width:640px){h1.headline{font-size:30px;}.page-title{font-size:30px;}}
</style>
</head>
<body>
${siteHeader('/news', PUBLISHER)}
<main><div class="wrap">
${opts.body}
</div></main>
<footer class="site">
  <div class="wrap">&copy; ${new Date().getFullYear()} ${esc(PUBLISHER)} · <a href="/">Home</a> · <a href="/news">News</a> · <a href="/contact">Get a Free Quote</a></div>
</footer>
${TRACKING_SNIPPET}
</body>
</html>`;
}

// Related internal-link module — pushes equity to the money pages.
const RELATED_SERVICES = [
  { label: 'Interior Painting', to: '/contact' },
  { label: 'Exterior Painting', to: '/contact' },
  { label: 'Cabinet Refinishing', to: '/contact' },
  { label: 'How It Works', to: '/how-it-works' },
];
// Every indexable city page (those with a hand-written content block in
// src/data/cities.json). Keep in sync when a city becomes indexable: each entry
// here sends an internal link from every article to that city page, so link
// equity reaches all nine money pages — not just a handful.
const RELATED_AREAS = [
  { label: 'Sacramento', to: '/sacramento' },
  { label: 'Elk Grove', to: '/elk-grove' },
  { label: 'Roseville', to: '/roseville' },
  { label: 'Folsom', to: '/folsom' },
  { label: 'Citrus Heights', to: '/citrus-heights' },
  { label: 'Rancho Cordova', to: '/rancho-cordova' },
  { label: 'Rocklin', to: '/rocklin' },
  { label: 'El Dorado Hills', to: '/el-dorado-hills' },
  { label: 'Granite Bay', to: '/granite-bay' },
];

function relatedModule(): string {
  const chip = (x: { label: string; to: string }) => `<li><a href="${x.to}">${esc(x.label)}</a></li>`;
  return `<div class="related">
    <h3>Get free quotes from vetted local painters</h3>
    <ul>${RELATED_SERVICES.map(chip).join('')}</ul>
    <h3>Serving your area</h3>
    <ul>${RELATED_AREAS.map(chip).join('')}</ul>
    <a class="cta-btn" href="/contact">Get My Free Quotes →</a>
  </div>`;
}

// ── Handlers ─────────────────────────────────────────────────────────────────

async function publishedArticles(): Promise<Article[]> {
  // Order by the ISO string (sorts chronologically, needs only a single-field
  // index and no Timestamp type — simpler to seed and query).
  const snap = await db().collection('articles').orderBy('publishedAtISO', 'desc').limit(100).get();
  return snap.docs
    .map((d) => d.data() as Article)
    .filter((a) => a.status === 'published' && a.slug);
}

async function indexHandler(_req: Request, res: Response): Promise<void> {
  let articles: Article[] = [];
  try { articles = await publishedArticles(); } catch (err) { console.error('news.index.error', err); }

  const cards = articles.length
    ? articles.map((a) => {
        const d = fmtDate(publishedDate(a));
        const thumb = a.heroImage ? `<img class="thumb" src="${esc(a.heroImage)}" alt="${esc(a.heroAlt || a.title)}" loading="lazy">` : '';
        return `<a class="card" href="/news/${esc(a.slug)}">
          ${thumb}
          <div class="pad">
            ${a.category ? `<span class="cat">${esc(a.category)}</span>` : ''}
            <h2>${esc(a.title)}</h2>
            <p>${esc(a.metaDescription || '')}</p>
            ${d ? `<p style="margin-top:10px;font-size:13px;">${esc(d)}</p>` : ''}
          </div>
        </a>`;
      }).join('')
    : '<p style="color:var(--muted)">No articles published yet — check back soon.</p>';

  const body = `
    <h1 class="page-title">Red Brush News</h1>
    <p class="page-sub">Painting guides, color trends, and project stories for Sacramento-area homeowners.</p>
    <div class="news-list">${cards}</div>`;

  res.set('Cache-Control', CACHE);
  res.status(200).send(layout({
    title: 'News & Painting Guides | Red Brush Painting',
    description: 'Painting guides, color trends, and project stories for homeowners across the greater Sacramento area — from Red Brush Painting.',
    canonical: `${SITE}/news`,
    body,
  }));
}

async function articleHandler(req: Request, res: Response): Promise<void> {
  const slug = String(req.params.slug || '').trim();
  let article: Article | null = null;
  try {
    const snap = await db().collection('articles').where('slug', '==', slug).limit(1).get();
    if (!snap.empty) {
      const a = snap.docs[0].data() as Article;
      if (a.status === 'published') article = a;
    }
  } catch (err) {
    console.error('news.article.error', { slug, err });
  }

  if (!article) {
    res.status(404).set('Cache-Control', 'public, max-age=60').send(layout({
      title: 'Article not found | Red Brush Painting',
      description: 'This article could not be found.',
      canonical: `${SITE}/news`,
      body: `<h1 class="page-title">Article not found</h1><p class="page-sub">It may have been moved. <a href="/news">Back to all news →</a></p>`,
    }));
    return;
  }

  const d = publishedDate(article);
  const url = `${SITE}/news/${article.slug}`;
  const bodyHtml = renderMarkdown(article.body || '');
  const mins = readingTime(article.body || '');
  const author = article.author || PUBLISHER;

  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: article.title,
    description: article.metaDescription || '',
    image: article.heroImage || article.ogImage || LOGO,
    datePublished: article.publishedAtISO || (d ? d.toISOString() : undefined),
    dateModified: article.updatedAtISO || article.publishedAtISO || (d ? d.toISOString() : undefined),
    author: { '@type': 'Organization', name: author },
    publisher: {
      '@type': 'Organization',
      name: PUBLISHER,
      logo: { '@type': 'ImageObject', url: LOGO },
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
  };
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE },
      { '@type': 'ListItem', position: 2, name: 'News', item: `${SITE}/news` },
      { '@type': 'ListItem', position: 3, name: article.title, item: url },
    ],
  };

  const hero = article.heroImage
    ? `<img class="hero" src="${esc(article.heroImage)}" alt="${esc(article.heroAlt || article.title)}">`
    : '';

  const body = `
    <div class="crumbs"><a href="/">Home</a> › <a href="/news">News</a> › ${esc(article.title)}</div>
    ${article.category ? `<span class="cat">${esc(article.category)}</span>` : ''}
    <h1 class="headline">${esc(article.title)}</h1>
    <div class="byline">By ${esc(author)}${d ? ` · ${esc(fmtDate(d))}` : ''} · ${mins} min read</div>
    ${hero}
    <article class="body">${bodyHtml}</article>
    ${relatedModule()}
    <p style="margin-top:30px;"><a href="/news">← Back to all news</a></p>`;

  res.set('Cache-Control', CACHE);
  res.status(200).send(layout({
    title: `${article.title} | Red Brush Painting`,
    description: article.metaDescription || article.title,
    canonical: url,
    ogImage: article.ogImage || article.heroImage,
    jsonLd: [articleLd, breadcrumbLd],
    body,
  }));
}

async function sitemapHandler(_req: Request, res: Response): Promise<void> {
  let articles: Article[] = [];
  try { articles = await publishedArticles(); } catch (err) { console.error('news.sitemap.error', err); }
  const esx = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] as string));
  const urls = [`  <url><loc>${esx(SITE + '/news')}</loc><changefreq>daily</changefreq></url>`]
    .concat(articles.map((a) => {
      const d = publishedDate(a);
      const lm = a.updatedAtISO || a.publishedAtISO || (d ? d.toISOString() : '');
      return `  <url><loc>${esx(SITE + '/news/' + a.slug)}</loc>${lm ? `<lastmod>${esx(lm)}</lastmod>` : ''}<changefreq>monthly</changefreq></url>`;
    }));
  res.set('Content-Type', 'application/xml');
  res.set('Cache-Control', CACHE);
  res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
}

const app = express();
app.disable('x-powered-by');
app.get('/news-sitemap.xml', sitemapHandler);
app.get('/news', indexHandler);
app.get('/news/:slug', articleHandler);
// Anything else under the rewrite falls back to the news index.
app.get('*', indexHandler);

export const newsApp = app;
