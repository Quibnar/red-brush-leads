/**
 * City registry — the single source of truth for service-area pages.
 *
 * `src/data/cities.json` is consumed by three things and must not fork:
 *   1. this module (the React city page template),
 *   2. `seo-routes.ts` (prerender + sitemap generation),
 *   3. `scripts/seo-seed/seed-taxonomy.mjs` (seeds Firestore for the SSR
 *      marketplace pages in functions/src/pages.ts).
 *
 * INDEXABILITY RULE: a city is indexable only when it has a `content` block —
 * i.e. genuinely unique, hand-written local copy. Cities without one still
 * render (so they work as ad landing pages) but are noindex and stay out of the
 * sitemap. Adding a city to organic search is therefore a content task: write
 * its `content` block. Nothing else to change.
 */
import raw from '@/data/cities.json';

export interface CityServiceCard { icon: string; title: string; body: string }
export interface CityTrustCard { icon: string; t: string; b: string }
export interface CityFaq { q: string; a: string }

export interface CityContent {
  seo: { title: string; description: string; ogDescription: string; twitterDescription: string };
  schema: { areaServedCity: string; containedInPlace: string; description: string };
  hero: { backgroundImage: string; badge: string; titleLead: string; titleEmphasis: string; subtitle: string };
  services: CityServiceCard[];
  servicesHeader: { title: string; subtitle: string };
  whyHeader: { label: string; title: string; subtitle: string };
  trustCards: CityTrustCard[];
  cta: { title: string; subtitle: string };
  /**
   * Genuinely unique, hand-written local prose — the substance that lets a city
   * page rank (and gives AI answers something citable). Rendered as a titled
   * "Painting in <City>" section. Optional so existing cities keep working; add
   * it to deepen a page. Each string is one paragraph.
   */
  localHeading?: string;
  localIntro?: string[];
  /**
   * City-specific Q&A. Rendered as an FAQ section AND emitted as FAQPage
   * structured data (rich-result eligible) when present.
   */
  faqs?: CityFaq[];
}

export interface City {
  slug: string;
  name: string;
  county?: string;
  neighbors?: string[];
  active?: boolean;
  lastmod?: string;
  content?: CityContent;
}

export const cities: City[] = raw as City[];

/** Every active city — including content-less ones (valid ad landing pages). */
export const activeCities: City[] = cities.filter((c) => c.active !== false);

/** Active cities with unique local copy: the only ones Google should index. */
export const indexableCities: City[] = activeCities.filter((c) => !!c.content);

export function getCity(slug?: string): City | undefined {
  if (!slug) return undefined;
  const s = slug.trim().toLowerCase();
  return cities.find((c) => c.slug === s && c.active !== false);
}

export function isIndexable(city: City | undefined): boolean {
  return !!city?.content;
}

/**
 * Reasons are identical for every city, so they live here rather than being
 * duplicated 30 times in the data.
 */
export const SHARED_REASONS: string[] = [
  'Up to 3–4 competing quotes — never a flood of calls',
  'Every painter licensed, insured, and vetted before joining',
  'Your phone number is never resold to aggregators',
  'Most homeowners hear back within hours, not days',
  'Completely free — no obligation, ever',
];
