/**
 * Dynamic sitemap generator for redbrushpainting.com
 * -----------------------------------------------------
 * Fixes the stale, incomplete sitemap by enumerating EVERY real route:
 * static pages + the location-page matrix + all news articles.
 *
 * Two ways to use it:
 *   A) BUILD TIME  — run `node sitemap-generator.js` in your build/deploy
 *      step; it writes public/sitemap.xml (or dist/). Simplest, and fine
 *      because articles/cities change infrequently.
 *   B) ON REQUEST  — import buildSitemapXml() into a serverless function /
 *      Express route that serves GET /sitemap.xml. Always current, no rebuild.
 *
 * Requires Node 18+. The Firestore article fetch uses firebase-admin;
 * if your articles live somewhere else, replace getArticles() only.
 */

const fs = require('fs');
const path = require('path');

const BASE_URL = 'https://redbrushpainting.com';

// 1) Static pages that always exist ----------------------------------------
const STATIC_ROUTES = [
  { path: '/',                        changefreq: 'weekly',  priority: 1.0 },
  { path: '/how-it-works',            changefreq: 'monthly', priority: 0.8 },
  { path: '/faq',                     changefreq: 'monthly', priority: 0.7 },
  { path: '/about',                   changefreq: 'monthly', priority: 0.6 },
  { path: '/news',                    changefreq: 'weekly',  priority: 0.7 },
  { path: '/contact',                 changefreq: 'monthly', priority: 0.9 },
  { path: '/legal/privacy-policy',    changefreq: 'yearly',  priority: 0.3 },
  { path: '/legal/terms-of-service',  changefreq: 'yearly',  priority: 0.3 },
];

// 2) Location-page matrix — SINGLE SOURCE OF TRUTH -------------------------
// Add a city here (and build its page) and it appears in the sitemap
// automatically. This is also the list your footer "Service Areas" links
// and your page router should read from, so the three never drift apart.
const LOCATION_SLUGS = [
  'elk-grove',
  'el-dorado-hills',
  'granite-bay',
  'rancho-cordova',
  // 'roseville', 'folsom', 'citrus-heights', 'rocklin', ... add as you expand
];

// 3) Articles — pulled from your data source at generation time ------------
// Each article must yield: { slug, lastmod }  (lastmod = last updated date).
async function getArticles() {
  // --- Firestore implementation (most likely, given your Firebase setup) ---
  // Uncomment and adjust collection/field names to match your schema.
  //
  // const admin = require('firebase-admin');
  // if (!admin.apps.length) admin.initializeApp();
  // const snap = await admin.firestore()
  //   .collection('articles')
  //   .where('published', '==', true)
  //   .get();
  // return snap.docs.map((doc) => {
  //   const d = doc.data();
  //   return {
  //     slug: d.slug,
  //     lastmod: (d.updatedAt || d.publishedAt).toDate().toISOString().slice(0, 10),
  //   };
  // });

  // --- Fallback: hard-coded list (replace with the above once wired) -------
  return [
    { slug: 'the-complete-guide-to-hiring-a-painter-in-sacramento', lastmod: '2026-09-24' },
    // new articles appear here automatically once getArticles() reads your DB
  ];
}

// --- helpers ---------------------------------------------------------------
const today = () => new Date().toISOString().slice(0, 10);

// XML-escape URLs (ampersands in query strings etc. must be encoded)
const esc = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
   .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function urlEntry({ loc, lastmod, changefreq, priority }) {
  return [
    '  <url>',
    `    <loc>${esc(BASE_URL + loc)}</loc>`,
    lastmod    ? `    <lastmod>${lastmod}</lastmod>` : '',
    changefreq ? `    <changefreq>${changefreq}</changefreq>` : '',
    (priority != null) ? `    <priority>${priority.toFixed(1)}</priority>` : '',
    '  </url>',
  ].filter(Boolean).join('\n');
}

// --- main builder ----------------------------------------------------------
async function buildSitemapXml() {
  const entries = [];

  // static
  for (const r of STATIC_ROUTES) {
    entries.push(urlEntry({ loc: r.path, lastmod: today(), changefreq: r.changefreq, priority: r.priority }));
  }

  // location matrix
  for (const slug of LOCATION_SLUGS) {
    entries.push(urlEntry({ loc: `/${slug}`, lastmod: today(), changefreq: 'monthly', priority: 0.8 }));
  }

  // articles
  const articles = await getArticles();
  for (const a of articles) {
    entries.push(urlEntry({ loc: `/news/${a.slug}`, lastmod: a.lastmod || today(), changefreq: 'monthly', priority: 0.6 }));
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    entries.join('\n'),
    '</urlset>',
    '',
  ].join('\n');
}

// --- build-time entrypoint -------------------------------------------------
async function writeToFile() {
  const xml = await buildSitemapXml();
  const outDir = path.resolve(process.cwd(), 'public'); // change to 'dist' if needed
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'sitemap.xml');
  fs.writeFileSync(outPath, xml, 'utf8');
  console.log(`✓ sitemap.xml written to ${outPath} (${xml.match(/<url>/g).length} URLs)`);
}

module.exports = { buildSitemapXml, getArticles, LOCATION_SLUGS, STATIC_ROUTES };

// Run directly → write the file.
if (require.main === module) {
  writeToFile().catch((err) => { console.error(err); process.exit(1); });
}
