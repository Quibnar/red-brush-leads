import { Helmet } from '@dr.pogodin/react-helmet';
import type { JSX } from 'react';
import { Link } from 'react-router-dom';
import HeroSection from '@/components/rb/HeroSection';
import QuoteForm from '@/components/rb/QuoteForm';
import {
  BtnPrimary, BtnSecondary, SectionHeader, AnimCard, CardIcon, CTABanner, Checklist,
  IconRefresh, IconGrid, IconHeart, IconSearch, IconLock, IconClock, IconPin, IconNoSpam,
} from '@/components/rb/shared';
import { getCity, isIndexable, SHARED_REASONS, type City, type CityContent } from '@/lib/cities';
import { HOMEOWNER_GUIDES } from '@/lib/guides';

const SITE = 'https://redbrushpainting.com';

const ICONS: Record<string, JSX.Element> = {
  Refresh: <IconRefresh />, Grid: <IconGrid />, Heart: <IconHeart />, Search: <IconSearch />,
  Lock: <IconLock />, Clock: <IconClock />, Pin: <IconPin />, NoSpam: <IconNoSpam />,
};
const icon = (k: string) => ICONS[k] ?? <IconRefresh />;

/**
 * Cities without a hand-written `content` block still need to render — they are
 * valid paid-traffic landing pages — but they are noindex (see lib/cities.ts),
 * so this generic copy never competes in organic search.
 */
function fallbackContent(city: City): CityContent {
  const n = city.name;
  return {
    seo: {
      title: `House Painters in ${n}, CA | Free Quotes — Red Brush`,
      description: `Get free quotes from vetted, licensed ${n} painters for exterior repainting, interior painting, and cabinet refinishing. No spam, no obligation.`,
      ogDescription: `Free quotes from vetted local painters for your ${n} repaint — exterior, interior, and cabinet refinishing.`,
      twitterDescription: `Free quotes from vetted local painters for your ${n} repaint project.`,
    },
    schema: {
      areaServedCity: n,
      containedInPlace: city.county ? `${city.county}, CA` : 'California',
      description: `Red Brush matches ${n} homeowners with vetted, licensed local painters for exterior repainting, interior painting, and cabinet refinishing. Free quotes, no obligation.`,
    },
    hero: {
      backgroundImage: '/stock/exterior_1.jpg',
      badge: `Premium Repainting in ${n}`,
      titleLead: `${n}’s`,
      titleEmphasis: 'Trusted House Painters.',
      subtitle: `One request, up to four competing quotes from vetted, licensed ${n} painters. Exterior repaints, interiors, and cabinet refinishing — no spam, no obligation.`,
    },
    services: [
      { icon: 'Refresh', title: 'Exterior Repainting', body: 'Faded stucco, sun-worn siding, or tired trim — get competing quotes to bring your home’s exterior back to life with premium, long-lasting finishes.' },
      { icon: 'Grid', title: 'Cabinet Refinishing', body: 'Kitchen and bath cabinet refinishing that transforms a room without a full remodel. Matched to painters who specialize in fine finish work.' },
      { icon: 'Heart', title: 'Custom Homes', body: 'Larger, detail-heavy projects matched to crews equipped for them.' },
      { icon: 'Search', title: 'Interior Repainting', body: 'Whole-home refreshes, accent walls, and color changes — quoted by vetted local painters who show up on time and protect your home.' },
    ],
    servicesHeader: { title: `Built for ${n} homes.`, subtitle: 'Matched to painters equipped for the job.' },
    whyHeader: {
      label: `Why ${n} Homeowners Choose Us`,
      title: 'Fewer calls. Better painters.',
      subtitle: 'Red Brush isn’t a call center. It’s a vetted, capped, homeowner-first way to get your repaint quoted.',
    },
    trustCards: [
      { icon: 'Lock', t: 'Licensed & Insured', b: 'Every matched painter is verified before they can receive your request.' },
      { icon: 'Clock', t: 'Fast Estimates', b: `Most ${n} homeowners hear back the same day.` },
      { icon: 'NoSpam', t: 'No Spam, Ever', b: 'A hard cap of 3–4 painters. Your info is never resold.' },
      { icon: 'Pin', t: 'Local Focus', b: `Painters who know ${n} homes, HOAs, and finishes.` },
    ],
    cta: {
      title: `Ready to repaint your ${n} home?`,
      subtitle: 'Tell us about your project and get matched with up to four vetted local painters — in about two minutes.',
    },
  };
}

export default function CityPage({ slug }: { slug: string }) {
  const city = getCity(slug);
  if (!city) return null; // routing resolves known slugs only; see routes.tsx
  const c = city.content ?? fallbackContent(city);
  const indexable = isIndexable(city);
  const url = `${SITE}/${city.slug}`;

  return (
    <>
      <Helmet>
        <title>{c.seo.title}</title>
        <meta name="description" content={c.seo.description} />
        <link rel="canonical" href={url} />
        {!indexable && <meta name="robots" content="noindex, follow" />}
        <meta property="og:title" content={c.seo.title} />
        <meta property="og:description" content={c.seo.ogDescription} />
        <meta property="og:url" content={url} />
        <meta property="og:type" content="website" />
        <meta property="og:image" content={`${SITE}/assets/Red%20Brush%20Original-1.png`} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={c.seo.title} />
        <meta name="twitter:description" content={c.seo.twitterDescription} />
        <script type="application/ld+json">{JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Service',
          serviceType: 'House Painting & Repainting',
          areaServed: { '@type': 'City', name: c.schema.areaServedCity, containedInPlace: { '@type': 'AdministrativeArea', name: c.schema.containedInPlace } },
          provider: {
            '@type': 'LocalBusiness',
            name: 'Red Brush',
            url: `${SITE}/`,
            email: 'info@redbrushpainting.com',
          },
          url,
          description: c.schema.description,
        })}</script>
        {indexable && c.faqs && c.faqs.length > 0 && (
          <script type="application/ld+json">{JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: c.faqs.map((f) => ({
              '@type': 'Question',
              name: f.q,
              acceptedAnswer: { '@type': 'Answer', text: f.a },
            })),
          })}</script>
        )}
      </Helmet>

      <HeroSection
        backgroundImage={c.hero.backgroundImage}
        badge={c.hero.badge}
        title={<>{c.hero.titleLead}<br /><em style={{ fontStyle: 'italic' }}>{c.hero.titleEmphasis}</em></>}
        subtitle={c.hero.subtitle}
        actions={
          <>
            <BtnPrimary to="/contact">Get My Free Quotes</BtnPrimary>
            <BtnSecondary to="/how-it-works">How It Works →</BtnSecondary>
          </>
        }
      />

      <QuoteForm citySlug={city.slug} cityName={city.name} />

      <section style={{ padding: '88px 32px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SectionHeader label="What Our Painters Handle" title={c.servicesHeader.title} subtitle={c.servicesHeader.subtitle} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 24, marginTop: 52 }}>
            {c.services.map((s, i) => (
              <AnimCard key={s.title} delay={i * 0.07}>
                <CardIcon>{icon(s.icon)}</CardIcon>
                <h3 style={{ fontSize: 20, color: '#1a0a0a', marginBottom: 10, fontFamily: 'var(--font-heading)' }}>{s.title}</h3>
                <p style={{ fontSize: 15, color: '#3a2020', lineHeight: 1.6, fontFamily: 'var(--font-sans)' }}>{s.body}</p>
              </AnimCard>
            ))}
          </div>
        </div>
      </section>

      {indexable && c.localIntro && c.localIntro.length > 0 && (
        <section style={{ padding: '72px 32px', borderTop: '1px solid var(--line, #e8e0d6)' }}>
          <div style={{ maxWidth: 820, margin: '0 auto' }}>
            <h2 style={{ fontSize: 26, color: '#1a0a0a', marginBottom: 20, fontFamily: 'var(--font-heading)' }}>
              {c.localHeading ?? `Painting in ${city.name}`}
            </h2>
            {c.localIntro.map((p, i) => (
              <p key={i} style={{ fontSize: 16, color: '#3a2020', lineHeight: 1.75, margin: '0 0 16px', fontFamily: 'var(--font-sans)' }}>{p}</p>
            ))}
          </div>
        </section>
      )}

      <section style={{ padding: '88px 32px', background: 'var(--rb-tint)' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 48, alignItems: 'center' }}>
          <div>
            <SectionHeader center={false} label={c.whyHeader.label} title={c.whyHeader.title} subtitle={c.whyHeader.subtitle} />
            <div style={{ marginTop: 28 }}>
              <Checklist items={SHARED_REASONS} />
            </div>
          </div>
          <div style={{ display: 'grid', gap: 20 }}>
            {c.trustCards.map((x, i) => (
              <AnimCard key={x.t} delay={i * 0.06}>
                <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                  <CardIcon>{icon(x.icon)}</CardIcon>
                  <div>
                    <h3 style={{ fontSize: 17, color: '#1a0a0a', marginBottom: 4, fontFamily: 'var(--font-heading)' }}>{x.t}</h3>
                    <p style={{ fontSize: 14, color: '#3a2020', lineHeight: 1.55, fontFamily: 'var(--font-sans)' }}>{x.b}</p>
                  </div>
                </div>
              </AnimCard>
            ))}
          </div>
        </div>
      </section>

      {(() => {
        const nbrs = (city.neighbors ?? []).map((s) => getCity(s)).filter((x): x is City => !!x && isIndexable(x));
        if (!nbrs.length) return null;
        return (
          <section style={{ padding: '56px 32px', borderTop: '1px solid var(--line, #e8e0d6)' }}>
            <div style={{ maxWidth: 1200, margin: '0 auto', textAlign: 'center' }}>
              <h2 style={{ fontSize: 22, color: '#1a0a0a', marginBottom: 18, fontFamily: 'var(--font-heading)' }}>Nearby areas we serve</h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 14px', justifyContent: 'center' }}>
                {nbrs.map((nb) => (
                  <Link key={nb.slug} to={`/${nb.slug}`} style={{ fontSize: 15, color: 'var(--rb-brand, #b3261e)', textDecoration: 'none', border: '1px solid var(--line, #e8e0d6)', borderRadius: 100, padding: '8px 16px', fontFamily: 'var(--font-sans)' }}>
                    {nb.name} Painters
                  </Link>
                ))}
              </div>
            </div>
          </section>
        );
      })()}

      {indexable && c.faqs && c.faqs.length > 0 && (
        <section style={{ padding: '72px 32px', background: 'var(--rb-tint)' }}>
          <div style={{ maxWidth: 820, margin: '0 auto' }}>
            <h2 style={{ fontSize: 26, color: '#1a0a0a', marginBottom: 28, textAlign: 'center', fontFamily: 'var(--font-heading)' }}>
              {city.name} painting — common questions
            </h2>
            <div style={{ display: 'grid', gap: 16 }}>
              {c.faqs.map((f, i) => (
                <div key={i} style={{ background: '#fff', border: '1px solid var(--line, #e8e0d6)', borderRadius: 12, padding: '20px 22px' }}>
                  <h3 style={{ fontSize: 17, color: '#1a0a0a', marginBottom: 8, fontFamily: 'var(--font-heading)' }}>{f.q}</h3>
                  <p style={{ fontSize: 15, color: '#3a2020', lineHeight: 1.65, margin: 0, fontFamily: 'var(--font-sans)' }}>{f.a}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section style={{ padding: '72px 32px', borderTop: '1px solid var(--line, #e8e0d6)' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto' }}>
          <h2 style={{ fontSize: 24, color: '#1a0a0a', marginBottom: 8, textAlign: 'center', fontFamily: 'var(--font-heading)' }}>
            Painting guides for {city.name} homeowners
          </h2>
          <p style={{ fontSize: 15, color: '#6a5550', textAlign: 'center', margin: '0 0 32px', fontFamily: 'var(--font-sans)' }}>
            Free, no-nonsense guides from the Red Brush team.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 20 }}>
            {HOMEOWNER_GUIDES.slice(0, 4).map((g) => (
              <a key={g.slug} href={`/news/${g.slug}`} style={{ display: 'block', textDecoration: 'none', background: '#fff', border: '1px solid var(--line, #e8e0d6)', borderRadius: 12, padding: '20px 22px' }}>
                <h3 style={{ fontSize: 16, color: '#1a0a0a', marginBottom: 8, lineHeight: 1.35, fontFamily: 'var(--font-heading)' }}>{g.title}</h3>
                <p style={{ fontSize: 14, color: '#3a2020', lineHeight: 1.55, margin: 0, fontFamily: 'var(--font-sans)' }}>{g.blurb}</p>
                <span style={{ display: 'inline-block', marginTop: 12, fontSize: 14, fontWeight: 600, color: 'var(--rb-brand, #b3261e)', fontFamily: 'var(--font-sans)' }}>Read the guide →</span>
              </a>
            ))}
          </div>
          <div style={{ textAlign: 'center', marginTop: 28 }}>
            <a href="/news" style={{ fontSize: 15, fontWeight: 600, color: 'var(--rb-brand, #b3261e)', textDecoration: 'none', fontFamily: 'var(--font-sans)' }}>Browse all painting guides →</a>
          </div>
        </div>
      </section>

      <section style={{ padding: '88px 32px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <CTABanner
            title={c.cta.title}
            subtitle={c.cta.subtitle}
            actions={
              <>
                <BtnPrimary to="/contact" style={{ background: '#fff', color: 'var(--rb-brand)', boxShadow: 'none' }} hoverBackground="#f0f0f0" hoverColor="var(--rb-brand)">Get My Free Quotes</BtnPrimary>
                <BtnSecondary to="/faq">Common Questions</BtnSecondary>
              </>
            }
          />
        </div>
      </section>
    </>
  );
}
