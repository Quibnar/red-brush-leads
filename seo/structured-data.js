/**
 * JSON-LD structured data builders for redbrushpainting.com
 * ---------------------------------------------------------
 * Each function returns a plain JS object. Serialize it and inject into the
 * page <head> using the SAME server-side mechanism you already use for the
 * per-page <meta> tags:
 *
 *   `<script type="application/ld+json">${JSON.stringify(obj)}</script>`
 *
 * WHICH SCHEMA GOES WHERE
 *   • organization()      → every page (site-wide, in the shared <head>)
 *   • faqPage(FAQS)       → /faq only
 *   • article(...)        → each /news/<slug> page
 *   • breadcrumb(items)   → each page that shows a breadcrumb trail
 *   • locationService(..) → each /<city> location page
 *
 * ACCURACY NOTES (worth knowing so expectations are right):
 *   - We use "Organization", NOT "LocalBusiness". A LocalBusiness implies a
 *     storefront serving customers at an address; as a lead-gen platform that
 *     isn't you, and it's the same reason Google won't grant a Business
 *     Profile. Organization is correct and safe.
 *   - FAQPage markup is valid and worth having, but since 2023 Google only
 *     shows FAQ *rich results* for authoritative gov/health sites — so don't
 *     expect FAQ snippets to appear. It still helps Google understand the page.
 *   - Breadcrumb markup DOES produce a visible breadcrumb in results — good ROI.
 *   - Do NOT add Review/AggregateRating markup for your own on-site
 *     testimonials (the "Marcus T." quotes). Google disallows self-serving
 *     review markup on Organization, and first-name, unverifiable quotes risk
 *     a manual action. Only mark up reviews that are genuinely on the page,
 *     verifiable, and about a specific reviewed item — never invented ratings.
 */

const BASE_URL = 'https://redbrushpainting.com';
const ORG_NAME = 'Red Brush Painting';
const LOGO = `${BASE_URL}/assets/red-brush-logo.png`;

// --- site-wide -------------------------------------------------------------
function organization() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${BASE_URL}/#organization`,
    name: ORG_NAME,
    url: BASE_URL,
    logo: LOGO,
    description:
      'Red Brush connects Sacramento-area homeowners with up to 3–4 vetted, ' +
      'licensed local painting contractors — free, with no spam and no obligation.',
    email: 'info@redbrushpainting.com',
    telephone: '+1-307-900-4858',
    areaServed: [
      { '@type': 'City', name: 'Sacramento', containedInPlace: { '@type': 'State', name: 'California' } },
      { '@type': 'City', name: 'Elk Grove' },
      { '@type': 'City', name: 'El Dorado Hills' },
      { '@type': 'City', name: 'Granite Bay' },
      { '@type': 'City', name: 'Rancho Cordova' },
    ],
    // Add profile URLs here as you create them (Nextdoor, Facebook, etc.).
    sameAs: [],
  };
}

// --- /faq ------------------------------------------------------------------
// Pre-filled with the live FAQ copy. Keep this array as the single source and
// render both the visible accordion and this schema from it, so they never
// diverge (Google requires the markup to match on-page text).
const FAQS = [
  { q: 'Is this service really free for homeowners?',
    a: 'Yes, completely free. Homeowners never pay anything to use Red Brush. Painters pay a per-lead fee, which is how we keep the platform free for you.' },
  { q: 'How many painters will contact me?',
    a: 'We match your request with a maximum of 3–4 qualified painters in your area. We intentionally keep this number low so you get real attention from each contractor, not a flood of calls.' },
  { q: 'What types of painting projects does this cover?',
    a: 'Interior painting, exterior painting, cabinet painting, deck and fence staining, commercial painting, and specialty finishes. If it involves paint, we can connect you with someone.' },
  { q: 'Am I obligated to hire one of the painters you send?',
    a: 'Not at all. There is zero obligation. You receive quotes, ask questions, and choose whoever is the right fit — or nobody. It is entirely your decision.' },
  { q: 'How quickly will painters respond?',
    a: 'Painters in our network receive your request in real time and are expected to follow up promptly. Most homeowners hear from at least one painter within a few hours of submitting their request.' },
  { q: 'Will my contact information be sold or shared?',
    a: 'Never. Your details go only to the 3–4 painters matched to your specific request — not to aggregators, brokers, or marketing lists. That limit is contractual on our side.' },
  { q: 'How are the painters screened?',
    a: 'Before a contractor joins our network we review licensing, insurance, and their track record of completed work. Contractors who generate complaints or fail to honor quotes are removed.' },
  { q: 'What happens after I submit my request?',
    a: 'We review and match your request to local painters — usually within the hour during business hours. You will get a confirmation email describing exactly what happens next, and painters reach out directly with quotes.' },
  { q: 'What if I only want a quote for a small job?',
    a: 'Small jobs are welcome. Cabinet refinishing, a single room, touch-up work — describe the project and we will match painters who take on jobs that size.' },
  { q: 'Can I choose when painters contact me?',
    a: 'Your request includes your preferred timeline, and painters see it before reaching out. If you mark a project as flexible or planning-stage, that expectation is set from the start.' },
];

function faqPage(faqs = FAQS) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(({ q, a }) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: { '@type': 'Answer', text: a },
    })),
  };
}

// --- /news/<slug> ----------------------------------------------------------
// Pass the article's real fields. dateModified defaults to datePublished.
function article({ title, description, slug, image, datePublished, dateModified }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: title,
    description,
    image: image ? [image] : [LOGO],
    datePublished,
    dateModified: dateModified || datePublished,
    author: { '@type': 'Organization', name: ORG_NAME, url: BASE_URL },
    publisher: {
      '@type': 'Organization',
      name: ORG_NAME,
      logo: { '@type': 'ImageObject', url: LOGO },
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': `${BASE_URL}/news/${slug}` },
  };
}

// --- breadcrumbs (any page with a trail) -----------------------------------
// items: [{ name, path }, ...] in order, e.g.
//   [{name:'Home',path:'/'},{name:'News',path:'/news'},{name:'The Complete Guide...',path:'/news/the-complete-guide-...'}]
function breadcrumb(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: BASE_URL + it.path,
    })),
  };
}

// --- /<city> location pages ------------------------------------------------
// A Service offered in a given city. Legitimate for these pages and helps
// Google connect the page to the locality + service intent.
function locationService({ city, slug }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    serviceType: 'House painting contractor matching',
    provider: { '@id': `${BASE_URL}/#organization` },
    areaServed: { '@type': 'City', name: city, containedInPlace: { '@type': 'State', name: 'California' } },
    url: `${BASE_URL}/${slug}`,
    description: `Get free quotes from up to 3–4 vetted, licensed ${city} painters — interior, exterior, and cabinet refinishing. No spam, no obligation.`,
  };
}

module.exports = { organization, faqPage, article, breadcrumb, locationService, FAQS };
