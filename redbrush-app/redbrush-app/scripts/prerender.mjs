/**
 * Build-time prerender (requirement G-02, A-FND-01).
 *
 * Runs after `vite build` (client) + `vite build --ssr` (server bundle):
 * renders every route in src/lib/seo-routes.ts to static HTML into
 * dist/client/<route>/index.html, and generates robots.txt + sitemap.xml.
 * Firebase Hosting serves dist/client directly — no runtime SSR server.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const clientDir = join(root, 'dist/client');
const serverEntry = join(root, 'dist/server/entry-server.js');

const SITE_URL = process.env.PUBLIC_URL || 'https://redbrushpainting.com';

const template = readFileSync(join(clientDir, 'index.html'), 'utf-8');
if (!template.includes('<!--app-head-->') || !template.includes('<!--app-html-->')) {
  console.error('prerender: template markers missing from dist/client/index.html');
  process.exit(1);
}

const { render } = await import(pathToFileURL(serverEntry).href);
const { seoRoutes } = await import(pathToFileURL(join(root, 'dist/server/seo-routes.js')).href)
  .catch(() => ({ seoRoutes: null }));

// seo-routes is bundled into the server entry; fall back to re-exported list.
const routesMod = seoRoutes
  ? { seoRoutes }
  : await import(pathToFileURL(serverEntry).href);
const routes = routesMod.seoRoutes ?? [];
if (!routes.length) {
  console.error('prerender: no routes exported — ensure entry-server re-exports seoRoutes');
  process.exit(1);
}

let failures = 0;
for (const route of routes) {
  try {
    const result = await render(route.path);
    if (!result?.html) throw new Error(`empty render (status ${result?.status})`);
    const out = template
      .replace('<!--app-head-->', () => result.head ?? '')
      .replace('<!--app-html-->', () => result.html);
    const outPath =
      route.path === '/'
        ? join(clientDir, 'index.html')
        : join(clientDir, route.path.slice(1), 'index.html');
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, out);
    console.log(`prerendered ${route.path} -> ${outPath.replace(root + '/', '')}`);
  } catch (err) {
    failures++;
    console.error(`prerender FAILED for ${route.path}:`, err instanceof Error ? err.message : err);
  }
}

// robots.txt + sitemap.xml (requirement C-SEO-01; generated from day one)
const escapeXml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

writeFileSync(
  join(clientDir, 'robots.txt'),
  `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\nSitemap: ${SITE_URL}/news-sitemap.xml\nSitemap: ${SITE_URL}/painters-sitemap.xml\n`,
);

const urls = routes
  .filter((r) => r.sitemap !== false)
  .map((r) => {
    const parts = [`    <loc>${escapeXml(SITE_URL + r.path)}</loc>`];
    if (r.lastmod) parts.push(`    <lastmod>${escapeXml(r.lastmod)}</lastmod>`);
    if (r.changefreq) parts.push(`    <changefreq>${r.changefreq}</changefreq>`);
    if (r.priority !== undefined) parts.push(`    <priority>${r.priority.toFixed(1)}</priority>`);
    return `  <url>\n${parts.join('\n')}\n  </url>`;
  })
  .join('\n');
writeFileSync(
  join(clientDir, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
);

console.log(`prerender complete: ${routes.length - failures}/${routes.length} routes, sitemap + robots written`);
process.exit(failures ? 1 : 0);
