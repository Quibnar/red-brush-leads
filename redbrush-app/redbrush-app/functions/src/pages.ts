import express, { type Request, type Response } from 'express';
import { SITE_HEADER_HEAD, siteHeader } from './site-header';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

/**
 * Red Brush — marketplace SSR function (`pages`).
 *
 *   GET  /painters                    → crawlable index of vetted painters
 *   GET  /painters/:slug              → painter profile (city slugs 301 -> /:city)
 *   GET  /painters/:service/:city     → city × service matrix page
 *   GET  /services/:service           → service hub
 *   GET  /painters-sitemap.xml        → programmatic sitemap (profiles + hubs + matrix)
 *   GET  /review/:jobId  POST         → verified-job review-capture form
 *
 * Reads use the Admin SDK (bypass security rules). Thin-content guardrails are
 * enforced at render time: a matrix page needs >=1 vetted painter for that
 * service+city (else 302 to the service hub) AND local reviews or a >=3-quote
 * range to be indexable (else noindex + self canonical); profiles need
 * vetted+active (else noindex); price lines need >=3 quotes; the sitemap lists
 * only eligible pages. City hubs were retired in favour of the canonical
 * /:city pages served by the React app. Review markup lives ONLY on painter profiles (third-party), never on
 * matrix/hub/brand pages (self-serving-markup guardrail).
 */

const SITE = process.env.PUBLIC_URL || 'https://redbrushpainting.com';
const PUBLISHER = 'Red Brush Painting';
const LOGO = `${SITE}/assets/red-brush-logo-2026.png`;
const CACHE = 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400';
const NOCACHE = 'private, no-store';
const MAX_CARDS = 6;

const db = () => getFirestore();

interface Painter {
  id: string; name?: string; slug?: string; bio?: string; photos?: string[];
  status?: string; active?: boolean; onboarding?: { stage?: string };
  badges?: { licenseNo?: string; insurance?: boolean; backgroundCheck?: boolean; vettingDate?: string };
  services?: string[]; serviceAreas?: string[]; reviewCount?: number; avgRating?: number;
}
interface Review {
  rating?: number; text?: string; displayText?: string; customerDisplayName?: string;
  jobCitySlug?: string; jobServiceSlug?: string; datePublished?: string; status?: string;
}
interface Job { painterId?: string; serviceSlug?: string; citySlug?: string; scope?: string; status?: string; completedAt?: string; }
interface CityDoc { slug: string; name: string; county?: string; neighbors?: string[]; active?: boolean; }
interface SvcDoc { slug: string; name: string; shortName?: string; faqSeed?: { q: string; a: string }[]; active?: boolean; }
interface Quote { amountMin?: number; amountMax?: number; serviceSlug?: string; citySlug?: string; }

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function esx(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] as string));
}
function starHtml(rating: number): string {
  const r = Math.round(Number(rating) || 0);
  return `<span class="stars" aria-label="${r} out of 5 stars">${'★'.repeat(r)}<span class="off">${'★'.repeat(5 - r)}</span></span>`;
}
function fmtDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}
function money(n: number): string { return '$' + Math.round(n).toLocaleString('en-US'); }

// ── Taxonomy cache (full docs) ───────────────────────────────────────────────
let taxoCache: { at: number; cities: Record<string, CityDoc>; services: Record<string, SvcDoc> } | null = null;
async function taxonomies() {
  if (taxoCache && Date.now() - taxoCache.at < 5 * 60 * 1000) return taxoCache;
  const [cs, ss] = await Promise.all([db().collection('cities').get(), db().collection('services').get()]);
  const cities: Record<string, CityDoc> = {}; const services: Record<string, SvcDoc> = {};
  cs.docs.forEach((d) => { cities[d.id] = { slug: d.id, ...(d.data() as Omit<CityDoc, 'slug'>) }; });
  ss.docs.forEach((d) => { services[d.id] = { slug: d.id, ...(d.data() as Omit<SvcDoc, 'slug'>) }; });
  taxoCache = { at: Date.now(), cities, services };
  return taxoCache;
}
const cityName = (t: { cities: Record<string, CityDoc> }, s?: string) => (s && t.cities[s]?.name) || s || '';
const svcName = (t: { services: Record<string, SvcDoc> }, s?: string) => (s && t.services[s]?.name) || s || '';

const TRACKING_SNIPPET = `
<script>
(function(){try{var SID='rb_sid',ATTR='rb_attr',SEQ='rb_seq';
function uuid(){try{if(crypto&&crypto.randomUUID)return crypto.randomUUID();}catch(e){}
return 'xxxxxxxxxxxx4xxxyxxx'.replace(/[xy]/g,function(c){var r=Math.random()*16|0;return (c==='x'?r:(r&0x3|0x8)).toString(16);});}
var sid=sessionStorage.getItem(SID),fresh=false;if(!sid){sid=uuid();sessionStorage.setItem(SID,sid);fresh=true;}
var attr;try{attr=JSON.parse(sessionStorage.getItem(ATTR)||'null');}catch(e){attr=null;}
if(!attr){var p=new URLSearchParams(location.search),utm={};['utm_source','utm_medium','utm_campaign','utm_term','utm_content'].forEach(function(k){var v=p.get(k);if(v)utm[k.replace('utm_','')]=v.slice(0,200);});
attr={landingPage:location.pathname,referrer:document.referrer||'',gclid:(p.get('gclid')||'').slice(0,200)||undefined,utm:Object.keys(utm).length?utm:undefined,viewport:innerWidth+'x'+innerHeight,lang:navigator.language||'',tz:(Intl.DateTimeFormat().resolvedOptions().timeZone||'')};sessionStorage.setItem(ATTR,JSON.stringify(attr));}
var seq=parseInt(sessionStorage.getItem(SEQ)||'0',10)||0;var events=[];
if(fresh){events.push({type:'session_start',ts:Date.now(),seq:seq++,path:location.pathname});}
events.push({type:'page_view',ts:Date.now(),seq:seq++,path:location.pathname});sessionStorage.setItem(SEQ,String(seq));
var body=JSON.stringify({sessionId:sid,consent:false,meta:attr,events:events});
if(navigator.sendBeacon){navigator.sendBeacon('/api/events',new Blob([body],{type:'application/json'}));}
else{fetch('/api/events',{method:'POST',headers:{'Content-Type':'application/json'},body:body,keepalive:true});}
}catch(e){}})();
</script>`;

function layout(opts: { title: string; description: string; canonical: string; ogImage?: string; jsonLd?: object[]; body: string; noindex?: boolean }): string {
  const jsonLd = (opts.jsonLd || []).map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n');
  const og = opts.ogImage || LOGO;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title)}</title>
<meta name="description" content="${esc(opts.description)}">
${opts.noindex ? '<meta name="robots" content="noindex, follow">' : ''}
<link rel="canonical" href="${esc(opts.canonical)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(opts.title)}">
<meta property="og:description" content="${esc(opts.description)}">
<meta property="og:url" content="${esc(opts.canonical)}">
<meta property="og:image" content="${esc(og)}">
<meta property="og:site_name" content="${esc(PUBLISHER)}">
<meta name="twitter:card" content="summary_large_image">
${jsonLd}
${SITE_HEADER_HEAD}
<style>
  :root{--rb-brand:#c0392b;--rb-accent:#7d1712;--ink:#1a0a0a;--muted:#6b5b5b;--line:#efe4e4;--tint:#faf6f4;}
  *{box-sizing:border-box;margin:0;padding:0;}
  body{font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:var(--ink);line-height:1.65;background:#fff;}
  a{color:var(--rb-brand);}
  .wrap{max-width:860px;margin:0 auto;padding:0 24px;}
  main{padding:40px 0 64px;}
  .crumbs{font-size:13px;color:var(--muted);margin-bottom:18px;}
  .crumbs a{color:var(--muted);text-decoration:none;} .crumbs a:hover{text-decoration:underline;}
  .stars{color:#d69a2d;letter-spacing:1px;} .stars .off{color:#e2d7c7;}
  h1.headline{font-size:34px;line-height:1.2;font-weight:800;letter-spacing:-.5px;margin-bottom:8px;}
  .sub{color:var(--muted);margin-bottom:18px;font-size:15px;}
  .lede{font-size:18px;margin:14px 0 26px;}
  .chips{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0;}
  .chip{display:inline-block;background:var(--tint);border:1px solid var(--line);border-radius:999px;padding:6px 13px;font-size:13px;text-decoration:none;color:var(--ink);}
  a.chip:hover{border-color:var(--rb-brand);color:var(--rb-brand);}
  .badges{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0;}
  .badge{display:inline-flex;align-items:center;gap:6px;background:#eef6f0;color:#2f7a3d;border-radius:8px;padding:6px 12px;font-size:13px;font-weight:600;}
  .priceline{background:var(--tint);border:1px solid var(--line);border-left:3px solid var(--rb-brand);border-radius:10px;padding:14px 18px;margin:20px 0;font-size:15px;}
  .gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin:20px 0;}
  .gallery img{width:100%;height:180px;object-fit:cover;border-radius:10px;display:block;background:var(--tint);}
  .section{margin:30px 0;} .section h2{font-size:22px;font-weight:800;margin-bottom:12px;letter-spacing:-.3px;}
  .pcard{border:1px solid var(--line);border-radius:12px;padding:18px 20px;margin-bottom:14px;text-decoration:none;color:var(--ink);display:block;transition:box-shadow .18s,border-color .18s;}
  .pcard:hover{border-color:var(--rb-brand);box-shadow:0 8px 28px rgba(0,0,0,.06);}
  .pcard .top{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center;}
  .pcard .nm{font-size:19px;font-weight:800;}
  .pcard .snip{color:var(--muted);font-size:14px;margin-top:8px;font-style:italic;}
  .review{border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin-bottom:14px;}
  .review .rhead{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:6px;}
  .review .who{font-weight:700;} .review .meta{font-size:13px;color:var(--muted);}
  .faq{margin:10px 0;} .faq details{border:1px solid var(--line);border-radius:10px;padding:12px 16px;margin-bottom:10px;}
  .faq summary{font-weight:700;cursor:pointer;} .faq p{margin-top:8px;color:var(--muted);}
  .cta-btn{display:inline-block;background:var(--rb-brand);color:#fff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:10px;}
  .cta-btn:hover{background:var(--rb-accent);}
  .card{border:1px solid var(--line);border-radius:14px;padding:20px 22px;text-decoration:none;color:var(--ink);display:block;margin-bottom:16px;transition:box-shadow .18s,border-color .18s;}
  .card:hover{border-color:var(--rb-brand);box-shadow:0 8px 28px rgba(0,0,0,.06);}
  .page-title{font-size:36px;font-weight:800;letter-spacing:-.6px;margin-bottom:8px;}
  .page-sub{color:var(--muted);margin-bottom:30px;}
  .fld{display:flex;flex-direction:column;gap:6px;margin-bottom:16px;}
  .fld label{font-weight:700;font-size:14px;} .fld .hint{font-weight:400;color:var(--muted);}
  .fld input[type=text],.fld textarea,.fld select{font:inherit;font-size:15px;padding:11px 13px;border:1px solid var(--line);border-radius:9px;width:100%;}
  .fld textarea{resize:vertical;}
  .hp{position:absolute;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden;}
  .notice{background:var(--tint);border:1px solid var(--line);border-radius:12px;padding:22px;}
  footer.site{border-top:1px solid var(--line);padding:30px 0;color:var(--muted);font-size:13px;text-align:center;margin-top:40px;}
  footer.site a{color:var(--muted);}
  @media(max-width:640px){h1.headline{font-size:27px;}.page-title{font-size:28px;}}
</style>
</head>
<body>
${siteHeader(null, PUBLISHER)}
<main><div class="wrap">
${opts.body}
</div></main>
<footer class="site"><div class="wrap">&copy; ${new Date().getFullYear()} ${esc(PUBLISHER)} · <a href="/">Home</a> · <a href="/painters">Painters</a> · <a href="/contact">Get a Free Quote</a></div></footer>
${TRACKING_SNIPPET}
</body>
</html>`;
}

// ── Data helpers ─────────────────────────────────────────────────────────────
async function painterBySlug(slug: string): Promise<Painter | null> {
  const snap = await db().collection('painters').where('slug', '==', slug).limit(1).get();
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...(d.data() as Omit<Painter, 'id'>) };
}
async function vettedPainters(): Promise<Painter[]> {
  const snap = await db().collection('painters').where('status', '==', 'vetted').limit(500).get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Painter, 'id'>) }))
    .filter((p) => p.active !== false && p.slug);
}
async function paintersForService(serviceSlug: string): Promise<Painter[]> {
  const snap = await db().collection('painters')
    .where('status', '==', 'vetted').where('services', 'array-contains', serviceSlug)
    .orderBy('avgRating', 'desc').limit(200).get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Painter, 'id'>) })).filter((p) => p.active !== false && p.slug);
}
async function publishedReviews(painterId: string, limit = 50): Promise<Review[]> {
  try {
    const snap = await db().collection('reviews')
      .where('painterId', '==', painterId).where('status', '==', 'published')
      .orderBy('datePublished', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data() as Review);
  } catch (err) { console.error('pages.reviews.error', err); return []; }
}
async function quoteRange(serviceSlug: string, citySlug: string): Promise<{ n: number; min: number; max: number } | null> {
  try {
    const snap = await db().collection('quotes')
      .where('serviceSlug', '==', serviceSlug).where('citySlug', '==', citySlug).limit(200).get();
    const qs = snap.docs.map((d) => d.data() as Quote);
    if (qs.length < 3) return null;
    const mins = qs.map((q) => Number(q.amountMin)).filter((n) => !isNaN(n) && n > 0);
    const maxs = qs.map((q) => Number(q.amountMax ?? q.amountMin)).filter((n) => !isNaN(n) && n > 0);
    if (!mins.length || !maxs.length) return null;
    return { n: qs.length, min: Math.min(...mins), max: Math.max(...maxs) };
  } catch (err) { console.error('pages.quotes.error', err); return null; }
}
function neighborSlugs(city: CityDoc, taxo: { cities: Record<string, CityDoc> }): string[] {
  const explicit = (city.neighbors || []).filter((s) => taxo.cities[s]?.active !== false && taxo.cities[s]);
  if (explicit.length) return explicit.slice(0, 5);
  return Object.values(taxo.cities)
    .filter((c) => c.slug !== city.slug && c.active !== false && c.county && c.county === city.county)
    .map((c) => c.slug).slice(0, 5);
}

// ── Painter profile / city hub (shared 1-seg route) ──────────────────────────
async function slugHandler(req: Request, res: Response): Promise<void> {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  let painter: Painter | null = null;
  try { painter = await painterBySlug(slug); } catch (err) { console.error('pages.slug.error', { slug, err }); }
  if (painter) { await renderProfile(painter, res); return; }
  // Not a painter → maybe a city hub.
  const taxo = await taxonomies().catch(() => null);
  // Canonical city pages live in the React app at /:city. The old /painters/:city
  // hub targeted the same intent, so it is permanently redirected rather than
  // competing with it (content cannibalisation).
  if (taxo && taxo.cities[slug] && taxo.cities[slug].active !== false) { res.redirect(301, `/${slug}`); return; }
  res.status(404).set('Cache-Control', 'public, max-age=60').send(layout({
    title: 'Not found | Red Brush Painting', description: 'Page not found.', canonical: `${SITE}/painters`, noindex: true,
    body: `<h1 class="page-title">Not found</h1><p class="page-sub"><a href="/painters">← Browse vetted painters</a></p>`,
  }));
}

async function renderProfile(painter: Painter, res: Response): Promise<void> {
  // Portal applicants are private until an admin approves them — not even a
  // noindex page may leak an applicant's details.
  if (painter.onboarding && painter.onboarding.stage !== 'approved') {
    res.status(404).set('Cache-Control', 'public, max-age=60').send(layout({
      title: 'Not found | Red Brush Painting', description: 'Page not found.', canonical: `${SITE}/painters`, noindex: true,
      body: `<h1 class="page-title">Not found</h1><p class="page-sub"><a href="/painters">← Browse vetted painters</a></p>`,
    }));
    return;
  }
  const indexable = painter.status === 'vetted' && painter.active !== false;
  const [reviews, taxo] = await Promise.all([publishedReviews(painter.id), taxonomies()]);
  const url = `${SITE}/painters/${painter.slug}`;
  const name = painter.name || 'Painter';
  const areas = (painter.serviceAreas || []).map((s) => ({ slug: s, name: cityName(taxo, s) }));
  const svcs = (painter.services || []).map((s) => ({ slug: s, name: svcName(taxo, s) }));
  const count = reviews.length;
  const avg = count ? Math.round((reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / count) * 10) / 10 : 0;

  const badges: string[] = [];
  if (painter.badges?.licenseNo) badges.push(`<span class="badge">✓ CSLB #${esc(painter.badges.licenseNo)}</span>`);
  if (painter.badges?.insurance) badges.push('<span class="badge">✓ Insured</span>');
  if (painter.badges?.backgroundCheck) badges.push('<span class="badge">✓ Background checked</span>');
  badges.push('<span class="badge">✓ Vetted by Red Brush</span>');

  const gallery = (painter.photos || []).length
    ? `<div class="gallery">${painter.photos!.slice(0, 6).map((p) => `<img src="${esc(p)}" alt="${esc(name)} painting work" loading="lazy">`).join('')}</div>` : '';
  const reviewHtml = count
    ? reviews.map((r) => `<div class="review"><div class="rhead"><span class="who">${esc(r.customerDisplayName || 'Verified customer')}</span> ${starHtml(r.rating || 0)}</div>
        <div class="meta">${esc(svcName(taxo, r.jobServiceSlug))}${r.jobCitySlug ? ' · ' + esc(cityName(taxo, r.jobCitySlug)) : ''}${r.datePublished ? ' · ' + esc(fmtDate(r.datePublished)) : ''}</div>
        <p style="margin-top:8px;">${esc(r.displayText || r.text || '')}</p></div>`).join('')
    : '<p style="color:var(--muted)">No reviews yet.</p>';
  const ratingLine = count ? `${starHtml(avg)} <strong>${avg.toFixed(1)}</strong> <span class="meta">(${count} verified review${count === 1 ? '' : 's'})</span>` : '<span class="meta">Newly listed — reviews coming soon</span>';

  const body = `
    <div class="crumbs"><a href="/">Home</a> › <a href="/painters">Painters</a> › ${esc(name)}</div>
    <h1 class="headline">${esc(name)}</h1>
    <div class="sub">${ratingLine}</div>
    <div class="badges">${badges.join('')}</div>
    ${gallery}
    ${painter.bio ? `<div class="section"><p>${esc(painter.bio)}</p></div>` : ''}
    ${svcs.length ? `<div class="section"><h2>Services</h2><div class="chips">${svcs.map((s) => `<a class="chip" href="/services/${esc(s.slug)}">${esc(s.name)}</a>`).join('')}</div></div>` : ''}
    ${areas.length ? `<div class="section"><h2>Service area</h2><div class="chips">${areas.map((a) => `<a class="chip" href="/painters/${esc(a.slug)}">${esc(a.name)}</a>`).join('')}</div></div>` : ''}
    <div class="section"><a class="cta-btn" href="/contact?painter=${esc(painter.slug || '')}">Request ${esc(name)} → free quote</a></div>
    <div class="section"><h2>Reviews</h2>${reviewHtml}</div>`;

  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org', '@type': 'HomeAndConstructionBusiness',
    name, url, image: (painter.photos || [])[0] || LOGO,
    areaServed: areas.map((a) => a.name), knowsAbout: svcs.map((s) => s.name),
  };
  if (count) {
    ld.aggregateRating = { '@type': 'AggregateRating', ratingValue: avg, reviewCount: count, bestRating: 5, worstRating: 1 };
    ld.review = reviews.slice(0, 20).map((r) => ({
      '@type': 'Review', author: { '@type': 'Person', name: r.customerDisplayName || 'Verified customer' },
      reviewRating: { '@type': 'Rating', ratingValue: Number(r.rating) || 0, bestRating: 5, worstRating: 1 },
      datePublished: r.datePublished || undefined, reviewBody: r.displayText || r.text || '',
    }));
  }
  const breadcrumbLd = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE },
    { '@type': 'ListItem', position: 2, name: 'Painters', item: `${SITE}/painters` },
    { '@type': 'ListItem', position: 3, name, item: url },
  ] };
  const desc = `${name} — ${count ? `${avg.toFixed(1)}★ from ${count} verified reviews. ` : ''}Vetted local painter${areas.length ? ' serving ' + areas.slice(0, 3).map((a) => a.name).join(', ') : ''}. Get a free quote through Red Brush.`;
  res.set('Cache-Control', indexable ? CACHE : NOCACHE);
  res.status(200).send(layout({
    title: `${name}${areas[0] ? ' — ' + areas[0].name + ' Painter' : ''} | Red Brush`,
    description: desc, canonical: url, ogImage: (painter.photos || [])[0],
    jsonLd: [ld, breadcrumbLd], body, noindex: !indexable,
  }));
}

// ── City × service matrix ────────────────────────────────────────────────────
function painterCard(p: Painter, snippet: Review | null, taxo: { cities: Record<string, CityDoc>; services: Record<string, SvcDoc> }): string {
  const rt = p.reviewCount ? `${starHtml(p.avgRating || 0)} ${(p.avgRating || 0).toFixed(1)} <span class="meta">(${p.reviewCount})</span>` : '<span class="meta">Newly listed</span>';
  const snip = snippet ? `<div class="snip">“${esc((snippet.displayText || snippet.text || '').slice(0, 160))}${(snippet.displayText || snippet.text || '').length > 160 ? '…' : ''}” — ${esc(snippet.customerDisplayName || 'verified customer')}${snippet.jobCitySlug ? ', ' + esc(cityName(taxo, snippet.jobCitySlug)) : ''}</div>` : '';
  return `<a class="pcard" href="/painters/${esc(p.slug)}"><div class="top"><span class="nm">${esc(p.name || '')}</span><span>${rt}</span></div>${snip}</a>`;
}

async function matrixHandler(req: Request, res: Response): Promise<void> {
  const serviceSlug = String(req.params.service || '').trim().toLowerCase();
  const citySlug = String(req.params.city || '').trim().toLowerCase();
  const taxo = await taxonomies().catch(() => null);
  const service = taxo?.services[serviceSlug];
  const city = taxo?.cities[citySlug];
  if (!taxo || !service || service.active === false || !city || city.active === false) {
    res.status(404).set('Cache-Control', 'public, max-age=60').send(layout({
      title: 'Page not found | Red Brush Painting', description: 'Page not found.', canonical: `${SITE}/painters`, noindex: true,
      body: `<h1 class="page-title">Not found</h1><p class="page-sub"><a href="/painters">← Browse painters</a></p>`,
    }));
    return;
  }

  const serving = (await paintersForService(serviceSlug).catch(() => []))
    .filter((p) => (p.serviceAreas || []).includes(citySlug));
  // Thin-content guardrail: no vetted painter here → redirect to the service hub.
  if (!serving.length) { res.redirect(302, `/services/${serviceSlug}`); return; }

  const url = `${SITE}/painters/${serviceSlug}/${citySlug}`;
  const cName = city.name; const sName = service.name;
  let cityReviewCount = 0;
  const cards = await Promise.all(serving.slice(0, MAX_CARDS).map(async (p) => {
    const rs = await publishedReviews(p.id, 10);
    const cityReviews = rs.filter((r) => r.jobCitySlug === citySlug);
    cityReviewCount += cityReviews.length;
    const snippet = cityReviews[0] || rs[0] || null;
    return painterCard(p, snippet, taxo);
  }));

  const range = await quoteRange(serviceSlug, citySlug);
  const priceLine = range
    ? `<div class="priceline"><strong>Recent ${esc(sName.toLowerCase())} quotes in ${esc(cName)}:</strong> ${esc(money(range.min))}–${esc(money(range.max))} <span class="meta">(based on ${range.n} quotes)</span></div>`
    : '';

  const faqs = (service.faqSeed || []).map((f) => {
    const q = f.q.replace(/\?+\s*$/, '') + ` in ${cName}?`;
    return { q, a: f.a };
  });
  const faqHtml = faqs.length
    ? `<div class="section"><h2>${esc(sName)} in ${esc(cName)} — FAQs</h2><div class="faq">${faqs.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div></div>` : '';

  const neighbors = neighborSlugs(city, taxo)
    .map((s) => `<a class="chip" href="/painters/${esc(serviceSlug)}/${esc(s)}">${esc(cityName(taxo, s))}</a>`).join('');

  const body = `
    <div class="crumbs"><a href="/">Home</a> › <a href="/services/${esc(serviceSlug)}">${esc(sName)}</a> › ${esc(cName)}</div>
    <h1 class="headline">${esc(sName)} in ${esc(cName)}</h1>
    <p class="lede">Get free quotes from vetted, background-checked ${esc(sName.toLowerCase())} painters serving ${esc(cName)}. Compare reviews and choose with confidence — Red Brush matches you with local pros, no obligation.</p>
    ${priceLine}
    <div class="section"><a class="cta-btn" href="/contact?service=${esc(serviceSlug)}&city=${esc(citySlug)}">Get my free ${esc(cName)} quotes →</a></div>
    <div class="section"><h2>Vetted ${esc(sName.toLowerCase())} pros serving ${esc(cName)}</h2>${cards.join('')}</div>
    ${faqHtml}
    ${neighbors ? `<div class="section"><h2>Nearby areas</h2><div class="chips">${neighbors}</div></div>` : ''}
    <div class="section"><a href="/services/${esc(serviceSlug)}">← All ${esc(sName)} areas</a></div>`;

  const serviceLd = {
    '@context': 'https://schema.org', '@type': 'Service',
    serviceType: sName, provider: { '@type': 'Organization', name: PUBLISHER, url: SITE },
    areaServed: { '@type': 'City', name: cName }, url,
    description: `Free quotes from vetted ${sName.toLowerCase()} painters in ${cName}.`,
  };
  const faqLd = faqs.length ? {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  } : null;
  const breadcrumbLd = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE },
    { '@type': 'ListItem', position: 2, name: sName, item: `${SITE}/services/${serviceSlug}` },
    { '@type': 'ListItem', position: 3, name: cName, item: url },
  ] };
  const jsonLd = faqLd ? [serviceLd, faqLd, breadcrumbLd] : [serviceLd, breadcrumbLd];

  // Thin-content guardrail: a service x city page earns indexing only when it has
  // something of its own to say — local reviews or a real quote range. Otherwise it
  // renders (useful to visitors and to paid traffic) but stays out of the index.
  // noindex is paired with a SELF canonical on purpose: pointing a noindex page at
  // another URL sends Google contradictory signals.
  const indexable = !!range || cityReviewCount > 0;
  res.set('Cache-Control', indexable ? CACHE : NOCACHE);
  res.status(200).send(layout({
    title: `${sName} in ${cName} | Free Quotes from Vetted Painters`,
    description: `Compare vetted ${sName.toLowerCase()} painters in ${cName}. Verified reviews, free no-obligation quotes through Red Brush.`,
    canonical: url, jsonLd, body, noindex: !indexable,
  }));
}

// ── Service hub ──────────────────────────────────────────────────────────────
async function serviceHubHandler(req: Request, res: Response): Promise<void> {
  const serviceSlug = String(req.params.service || '').trim().toLowerCase();
  const taxo = await taxonomies().catch(() => null);
  const service = taxo?.services[serviceSlug];
  if (!taxo || !service || service.active === false) {
    res.status(404).set('Cache-Control', 'public, max-age=60').send(layout({
      title: 'Service not found | Red Brush Painting', description: 'Service not found.', canonical: `${SITE}/painters`, noindex: true,
      body: `<h1 class="page-title">Not found</h1><p class="page-sub"><a href="/painters">← Browse painters</a></p>`,
    }));
    return;
  }
  const painters = await paintersForService(serviceSlug).catch(() => []);
  const cities = [...new Set(painters.flatMap((p) => p.serviceAreas || []))]
    .filter((c) => taxo.cities[c] && taxo.cities[c].active !== false)
    .sort((a, b) => cityName(taxo, a).localeCompare(cityName(taxo, b)));
  const url = `${SITE}/services/${serviceSlug}`; const sName = service.name;
  const indexable = cities.length > 0;

  const cityLinks = cities.length
    ? `<div class="chips">${cities.map((c) => `<a class="chip" href="/painters/${esc(serviceSlug)}/${esc(c)}">${esc(cityName(taxo, c))}</a>`).join('')}</div>`
    : '<p style="color:var(--muted)">We’re onboarding painters for this service — check back soon, or get a free quote and we’ll match you.</p>';
  const painterLinks = painters.length
    ? `<div class="section"><h2>Vetted ${esc(sName.toLowerCase())} painters</h2>${painters.slice(0, MAX_CARDS).map((p) => painterCard(p, null, taxo)).join('')}</div>` : '';

  const body = `
    <div class="crumbs"><a href="/">Home</a> › <a href="/painters">Painters</a> › ${esc(sName)}</div>
    <h1 class="headline">${esc(sName)} in the Sacramento Area</h1>
    <p class="lede">Vetted, background-checked ${esc(sName.toLowerCase())} painters serving communities across greater Sacramento. Pick your city for local pros and free quotes.</p>
    <div class="section"><h2>Areas we serve</h2>${cityLinks}</div>
    ${painterLinks}
    <div class="section"><a class="cta-btn" href="/contact?service=${esc(serviceSlug)}">Get free ${esc(sName.toLowerCase())} quotes →</a></div>`;

  const serviceLd = { '@context': 'https://schema.org', '@type': 'Service', serviceType: sName,
    provider: { '@type': 'Organization', name: PUBLISHER, url: SITE }, url,
    areaServed: cities.map((c) => ({ '@type': 'City', name: cityName(taxo, c) })) };
  const breadcrumbLd = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE },
    { '@type': 'ListItem', position: 2, name: 'Painters', item: `${SITE}/painters` },
    { '@type': 'ListItem', position: 3, name: sName, item: url },
  ] };
  res.set('Cache-Control', indexable ? CACHE : NOCACHE);
  res.status(200).send(layout({
    title: `${sName} — Vetted Painters Across Sacramento | Red Brush`,
    description: `Find vetted ${sName.toLowerCase()} painters across the Sacramento metro. Free quotes, verified reviews, no obligation.`,
    canonical: url, jsonLd: [serviceLd, breadcrumbLd], body, noindex: !indexable,
  }));
}

// ── City hub ─────────────────────────────────────────────────────────────────
// ── Painters index ───────────────────────────────────────────────────────────
async function indexHandler(_req: Request, res: Response): Promise<void> {
  let painters: Painter[] = [];
  try { painters = await vettedPainters(); } catch (err) { console.error('pages.index.error', err); }
  const taxo = await taxonomies().catch(() => ({ cities: {} as Record<string, CityDoc>, services: {} as Record<string, SvcDoc> }));
  painters.sort((a, b) => (b.avgRating || 0) - (a.avgRating || 0) || String(a.name).localeCompare(String(b.name)));
  const cards = painters.length ? painters.map((p) => {
    const areas = (p.serviceAreas || []).slice(0, 4).map((s) => cityName(taxo, s)).join(', ');
    const rt = p.reviewCount ? `${starHtml(p.avgRating || 0)} ${(p.avgRating || 0).toFixed(1)} (${p.reviewCount})` : 'Newly listed';
    return `<a class="card" href="/painters/${esc(p.slug)}"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;"><strong style="font-size:19px;">${esc(p.name || '')}</strong><span>${rt}</span></div>${areas ? `<div class="meta" style="color:var(--muted);font-size:14px;margin-top:6px;">Serving ${esc(areas)}</div>` : ''}</a>`;
  }).join('') : '<p style="color:var(--muted)">No painters listed yet — check back soon.</p>';
  res.set('Cache-Control', CACHE);
  res.status(200).send(layout({
    title: 'Vetted Painters in the Sacramento Area | Red Brush',
    description: 'Browse background-checked, vetted local painters serving the greater Sacramento area. Compare reviews and get free quotes through Red Brush.',
    canonical: `${SITE}/painters`,
    body: `<h1 class="page-title">Vetted Painters</h1><p class="page-sub">Background-checked local pros serving the greater Sacramento area. Compare and get free quotes.</p>${cards}`,
  }));
}

// ── Programmatic sitemap (profiles + hubs + matrix) ──────────────────────────
/**
 * Service x city pairs with >=3 quotes, in a single read. Mirrors the >=3 rule
 * used for on-page price lines so the sitemap and the pages agree.
 */
async function quoteBackedPairs(): Promise<Set<string>> {
  const out = new Set<string>();
  try {
    const snap = await db().collection('quotes').limit(5000).get();
    const counts = new Map<string, number>();
    snap.docs.forEach((d) => {
      const q = d.data() as Quote;
      if (!q.serviceSlug || !q.citySlug) return;
      const k = `${q.serviceSlug}|${q.citySlug}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    counts.forEach((n, k) => { if (n >= 3) out.add(k); });
  } catch (err) { console.error('pages.quoteBackedPairs.error', err); }
  return out;
}

async function sitemapHandler(_req: Request, res: Response): Promise<void> {
  let painters: Painter[] = [];
  try { painters = await vettedPainters(); } catch (err) { console.error('pages.sitemap.error', err); }
  const taxo = await taxonomies().catch(() => ({ cities: {} as Record<string, CityDoc>, services: {} as Record<string, SvcDoc> }));
  const services = new Set<string>(); const pairs = new Set<string>();
  for (const p of painters) {
    for (const s of p.services || []) if (taxo.services[s]) services.add(s);
    for (const s of p.services || []) for (const c of p.serviceAreas || []) if (taxo.services[s] && taxo.cities[c]) pairs.add(`${s}|${c}`);
  }
  const locs = [`${SITE}/painters`];
  painters.forEach((p) => locs.push(`${SITE}/painters/${p.slug}`));
  services.forEach((s) => locs.push(`${SITE}/services/${s}`));
  // City hubs are gone (301 -> /:city, which the React app's sitemap owns).
  // Matrix pages are listed only where a real quote range backs them, matching the
  // render-time indexing rule in matrixHandler.
  const backed = await quoteBackedPairs();
  pairs.forEach((k) => { if (!backed.has(k)) return; const [s, c] = k.split('|'); locs.push(`${SITE}/painters/${s}/${c}`); });
  const urls = locs.map((l) => `  <url><loc>${esx(l)}</loc><changefreq>weekly</changefreq></url>`);
  res.set('Content-Type', 'application/xml');
  res.set('Cache-Control', CACHE);
  res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
}

// ── Review capture (verified-job gate) ───────────────────────────────────────
async function loadJob(jobId: string): Promise<Job | null> {
  const snap = await db().collection('jobs').doc(jobId).get();
  return snap.exists ? (snap.data() as Job) : null;
}
async function reviewExists(jobId: string): Promise<boolean> {
  const snap = await db().collection('reviews').where('jobId', '==', jobId).limit(1).get();
  return !snap.empty;
}
function reviewNotice(title: string, msg: string, res: Response): void {
  res.set('Cache-Control', NOCACHE).status(200).send(layout({
    title: `${title} | Red Brush Painting`, description: msg, canonical: `${SITE}/`, noindex: true,
    body: `<div class="notice"><h1 class="page-title" style="font-size:26px;">${esc(title)}</h1><p>${esc(msg)}</p><p style="margin-top:14px;"><a href="/">← Back to Red Brush</a></p></div>`,
  }));
}
async function reviewFormHandler(req: Request, res: Response): Promise<void> {
  const jobId = String(req.params.jobId || '').trim();
  let job: Job | null = null;
  try { job = await loadJob(jobId); } catch (err) { console.error('pages.reviewform.error', err); }
  if (!job || job.status !== 'completed') { reviewNotice('Review link not available', 'This review link is invalid or has expired. If you believe this is an error, please contact Red Brush.', res); return; }
  if (await reviewExists(jobId).catch(() => false)) { reviewNotice('Thanks — already received', 'A review for this job has already been submitted. We appreciate it!', res); return; }
  const taxo = await taxonomies().catch(() => ({ cities: {} as Record<string, CityDoc>, services: {} as Record<string, SvcDoc> }));
  let painterName = 'your painter';
  try { if (job.painterId) { const p = await db().collection('painters').doc(job.painterId).get(); if (p.exists) painterName = (p.data()!.name as string) || painterName; } } catch { /* ignore */ }
  const ctx = `${svcName(taxo, job.serviceSlug)}${job.citySlug ? ' in ' + cityName(taxo, job.citySlug) : ''}`;
  res.set('Cache-Control', NOCACHE).status(200).send(layout({
    title: 'Leave a review | Red Brush Painting', description: 'Share your experience with your Red Brush painter.', canonical: `${SITE}/`, noindex: true,
    body: `<h1 class="headline">How did it go?</h1>
      <p class="sub">Tell us about your ${esc(ctx)} project with <strong>${esc(painterName)}</strong>. Your review helps other homeowners choose with confidence.</p>
      <form method="POST" action="/review/${esc(jobId)}">
        <div class="hp"><label>Leave this blank <input type="text" name="rb_hp" tabindex="-1" autocomplete="off"></label></div>
        <div class="fld"><label>Your rating</label><select name="rating" required><option value="5">★★★★★ Excellent</option><option value="4">★★★★ Good</option><option value="3">★★★ Okay</option><option value="2">★★ Poor</option><option value="1">★ Bad</option></select></div>
        <div class="fld"><label>Your name <span class="hint">(shown with your review, e.g. "Sarah M.")</span></label><input type="text" name="name" maxlength="60" required></div>
        <div class="fld"><label>Your review</label><textarea name="text" rows="6" maxlength="2000" required placeholder="What was the work, and how did it go?"></textarea></div>
        <button class="cta-btn" type="submit">Submit review</button>
      </form>`,
  }));
}
async function reviewSubmitHandler(req: Request, res: Response): Promise<void> {
  const jobId = String(req.params.jobId || '').trim();
  const b = (req.body || {}) as Record<string, string>;
  if (typeof b.rb_hp === 'string' && b.rb_hp.trim() !== '') { reviewNotice('Thank you', 'Your review has been submitted.', res); return; }
  let job: Job | null = null;
  try { job = await loadJob(jobId); } catch (err) { console.error('pages.reviewsubmit.error', err); }
  if (!job || job.status !== 'completed') { reviewNotice('Review link not available', 'This review link is invalid or has expired.', res); return; }
  if (await reviewExists(jobId).catch(() => false)) { reviewNotice('Thanks — already received', 'A review for this job has already been submitted.', res); return; }
  const rating = Math.max(1, Math.min(5, parseInt(b.rating, 10) || 0));
  const name = String(b.name || '').trim().slice(0, 60);
  const text = String(b.text || '').trim().slice(0, 2000);
  if (!rating || !name || !text) { reviewNotice('Something was missing', 'Please go back and complete the rating, your name, and your review.', res); return; }
  try {
    await db().collection('reviews').add({
      jobId, painterId: job.painterId || null, rating, text, customerDisplayName: name,
      jobCitySlug: job.citySlug || null, jobServiceSlug: job.serviceSlug || null, scope: job.scope || null,
      datePublished: new Date().toISOString(), workPerformedOn: job.completedAt || null,
      status: 'pending', source: 'customer', createdAt: FieldValue.serverTimestamp(), createdAtISO: new Date().toISOString(),
    });
  } catch (err) { console.error('pages.review.persist.error', err); reviewNotice('Could not save your review', 'Something went wrong on our end. Please try again in a moment.', res); return; }
  reviewNotice('Thank you!', 'Your review has been submitted and will appear once it is approved. We appreciate you helping other homeowners.', res);
}

// ── App ──────────────────────────────────────────────────────────────────────
const app = express();
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false }));

app.get('/painters-sitemap.xml', sitemapHandler);
app.get('/painters', indexHandler);
app.get('/painters/:service/:city', matrixHandler);
app.get('/painters/:slug', slugHandler);       // painter profile OR city hub
app.get('/services/:service', serviceHubHandler);
app.get('/services', (_req, res) => res.redirect(302, '/painters'));
app.get('/review/:jobId', reviewFormHandler);
app.post('/review/:jobId', reviewSubmitHandler);
app.get('*', indexHandler);

export const pagesApp = app;
