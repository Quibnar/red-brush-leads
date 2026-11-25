/**
 * Registry of prerendered routes. Consumed by scripts/prerender.mjs for
 * static HTML generation AND sitemap.xml.
 *
 * - Every entry is prerendered.
 * - `sitemap: false` -> prerendered but excluded from sitemap.xml
 *   (reachable-but-unlinked pages: contractor legal holdovers, thank-you).
 * - `lastmod` reflects the content change date of this rebuild.
 *
 * Service-area (city) routes are GENERATED from src/data/cities.json, not hand
 * listed. A city with a `content` block has unique local copy, so it is
 * prerendered AND listed in the sitemap; a city without one is prerendered so it
 * still works as a paid-traffic landing page, but is noindex (see pages/city.tsx)
 * and excluded from the sitemap. Publishing a new city to organic search is
 * therefore a pure content change: write its `content` block.
 */

export interface SeoRoute {
	path: string;
	changefreq?:
		| "always"
		| "hourly"
		| "daily"
		| "weekly"
		| "monthly"
		| "yearly"
		| "never";
	priority?: number;
	lastmod?: string;
	sitemap?: boolean;
}

import { activeCities } from './cities';

const cityRoutes: SeoRoute[] = activeCities.map((c) => ({
	path: `/${c.slug}`,
	changefreq: "monthly" as const,
	priority: 0.9,
	...(c.lastmod ? { lastmod: c.lastmod } : {}),
	sitemap: !!c.content,
}));

export const seoRoutes: SeoRoute[] = [
	{ path: "/", changefreq: "weekly", priority: 1.0, lastmod: "2026-07-25" },
	{ path: "/how-it-works", changefreq: "monthly", priority: 0.8, lastmod: "2026-07-25" },
	{ path: "/contact", changefreq: "monthly", priority: 0.9, lastmod: "2026-07-25" },
	{ path: "/faq", changefreq: "monthly", priority: 0.7, lastmod: "2026-07-25" },
	{ path: "/about", changefreq: "monthly", priority: 0.6, lastmod: "2026-07-25" },
	...cityRoutes,
	{ path: "/thank-you", sitemap: false },
	{ path: "/legal/privacy-policy", changefreq: "yearly", priority: 0.3, lastmod: "2026-07-25" },
	{ path: "/legal/terms-of-service", changefreq: "yearly", priority: 0.3, lastmod: "2026-07-25" },
	{ path: "/legal/contractor-terms", sitemap: false },
	{ path: "/legal/lead-quality-standards", sitemap: false },
	{ path: "/legal/sms-alerts", sitemap: false },
];
