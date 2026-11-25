import { Helmet } from '@dr.pogodin/react-helmet';
import { motion } from 'motion/react';
import { useTheme } from '@/theme/theme';
import ThemeImage from '@/theme/ThemeImage';
import HeroSection from '@/components/rb/HeroSection';
import {
  BtnPrimary, BtnSecondary, HeroStat, TrustBar, SectionHeader,
  AnimCard, CardIcon, CTABanner, ProcessVisual, Checklist,
  IconLock, IconClock, IconCreditCard, IconClipboard,
  IconSearch, IconPhoneCall, IconDollar, IconNoSpam,
} from '@/components/rb/shared';

const trustItems = [
  { icon: <IconCreditCard />, text: 'Free for Homeowners' },
  { icon: <IconNoSpam />, text: 'No Spam or Unwanted Calls' },
  { icon: <IconClock />, text: 'Quotes Within Hours' },
  { icon: <IconClipboard />, text: 'Only Painting Contractors' },
  { icon: <IconLock />, text: 'Your Info Is Never Sold' },
];

const benefitCards = [
  { icon: <IconSearch />, title: 'Pre-Screened Painters', body: 'Every contractor in our network is reviewed before being accepted. We check for licensing, insurance, and a track record of completing real jobs.' },
  { icon: <IconPhoneCall />, title: 'They Call You', body: "You don't have to chase anyone down. Once we match your request, painters reach out directly so you can compare and choose on your own timeline." },
  { icon: <IconDollar />, title: 'Compare Multiple Quotes', body: "Receiving quotes from 3–4 painters lets you compare pricing, availability, and approach. Getting a second opinion has always been smart — now it's effortless." },
  { icon: <IconNoSpam />, title: 'No Spam Guarantee', body: 'We limit every request to a maximum of 3–4 contractors. Your contact information is never sold to lead aggregators, brokers, or third-party marketers.' },
];

const processSteps = [
  'Tell us about your project — type, zip code, timeline',
  'We qualify your request and match local painters',
  'Up to 3–4 vetted painters reach out with quotes',
  'You compare quotes and choose the right fit',
];

// Homeowner-first comparison. Rows lead with what matters to a homeowner
// (privacy, cost, vetting, no flood); real-time matching — the lead-generation
// mechanic — appears last as a secondary feature.
const compareRows = [
  { feature: 'Painting Specialists Only', rb: { text: '✓ Yes', cls: 'yes' }, other: { text: '✗ Every trade at once', cls: 'no' } },
  { feature: 'Painters Who Contact You', rb: { text: '✓ Capped at 3–4', cls: 'yes' }, other: { text: '✗ Unlimited callers', cls: 'no' } },
  { feature: 'Vetted, Licensed Painters', rb: { text: '✓ Screened first', cls: 'yes' }, other: { text: '~ Often unverified', cls: 'partial' } },
  { feature: 'Your Contact Info', rb: { text: '✓ Never resold', cls: 'yes' }, other: { text: '✗ Sold to many', cls: 'no' } },
  { feature: 'Cost to You', rb: { text: '✓ Always free', cls: 'yes' }, other: { text: '~ "Free," with strings', cls: 'partial' } },
  { feature: 'Real-Time Matching', rb: { text: '✓ SMS + email', cls: 'yes' }, other: { text: '✓ Varies', cls: 'yes' } },
];

const testimonials = [
  { stars: 5, quote: '"I described my project online and had three painters calling me within a few hours. I didn\'t have to chase anyone down — they came to me. Ended up with a great price and the job was done in two days."', name: 'Marcus T.', role: 'Sacramento, CA' },
  { stars: 5, quote: '"I\'ve used other sites before and always felt bombarded with calls from people who clearly hadn\'t read what I needed. Red Brush was different — every painter who reached out actually knew what the job was."', name: 'Diana R.', role: 'Folsom, CA' },
  { stars: 5, quote: '"What I appreciated most was that it was completely free and I wasn\'t locked into anything. I got three quotes, picked the one I trusted most, and my living room looks incredible."', name: 'James L.', role: 'Roseville, CA' },
];

export default function HomePage() {
  const { palette } = useTheme();
  return (
    <>
      <Helmet>
        <title>House Painting Quotes in Greater Sacramento | Red Brush</title>
        <meta name="description" content="Get free quotes from 3–4 vetted local painting contractors across Greater Sacramento — Folsom, Roseville, Elk Grove & nearby. One request, no spam, no obligation." />
        <link rel="canonical" href="https://redbrushpainting.com/" />
        <meta property="og:title" content="House Painting Quotes in Greater Sacramento | Red Brush" />
        <meta property="og:description" content="Free quotes from 3–4 vetted local painting contractors across Greater Sacramento — Folsom, Roseville, Elk Grove & nearby. No spam, no obligation." />
        <meta property="og:url" content="https://redbrushpainting.com/" />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="House Painting Quotes in Greater Sacramento | Red Brush" />
        <meta name="twitter:description" content="Free quotes from 3–4 vetted local painting contractors across Greater Sacramento. No spam, no obligation." />
        <meta name="twitter:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
        <script type="application/ld+json">{JSON.stringify({
          '@context': 'https://schema.org',
          '@graph': [
            { '@type': 'WebSite', '@id': 'https://redbrushpainting.com/#website', name: 'Red Brush', url: 'https://redbrushpainting.com/' },
            {
              '@type': 'LocalBusiness',
              '@id': 'https://redbrushpainting.com/#organization',
              name: 'Red Brush',
              url: 'https://redbrushpainting.com/',
              // telephone: '(839) 888-2388', // commented out pending automated Twilio call service
              email: 'info@redbrushpainting.com',
              address: { '@type': 'PostalAddress', addressLocality: 'Sacramento', addressRegion: 'CA', addressCountry: 'US' },
              areaServed: [
                { '@type': 'City', name: 'Sacramento' },
                { '@type': 'City', name: 'Folsom' },
                { '@type': 'City', name: 'Roseville' },
                { '@type': 'City', name: 'Elk Grove' },
                { '@type': 'City', name: 'El Dorado Hills' },
                { '@type': 'City', name: 'Rocklin' },
                { '@type': 'City', name: 'Citrus Heights' },
              ],
              description: 'Red Brush connects Greater Sacramento homeowners — including Folsom, Roseville, Elk Grove and nearby — with vetted local painting contractors. Free quotes from up to 3–4 painters per request.',
            },
            {
              '@type': 'WebPage',
              '@id': 'https://redbrushpainting.com/#webpage',
              url: 'https://redbrushpainting.com/',
              name: 'House Painting Quotes in Greater Sacramento | Red Brush',
              isPartOf: { '@id': 'https://redbrushpainting.com/#website' },
              about: { '@id': 'https://redbrushpainting.com/#organization' },
              datePublished: '2025-01-01',
            },
          ],
        })}</script>
      </Helmet>

      <HeroSection
        backgroundImage="/stock/exterior_1.jpg"
        badge="Serving Greater Sacramento Area"
        title={<>Fast, Affordable <em style={{ fontStyle: 'italic' }}>Pro Painters</em></>}
        subtitle="Get quotes from vetted local painting contractors today. No spam. No commitment. No payment required."
        mobileCards
        actions={
          <>
            <BtnPrimary to="/contact">Free Quotes</BtnPrimary>
            <BtnSecondary to="/how-it-works">How It Works →</BtnSecondary>
          </>
        }
        stats={
          <>
            <HeroStat number="3–4" label="Vetted painters per request — never a flood" />
            <HeroStat number="$0" label="Always free for homeowners" />
            <HeroStat number="Hours" label="Typical time to your first quote" />
          </>
        }
      />

      <TrustBar items={trustItems} />

      <div style={{ height: 36 }} />
      <ThemeImage slot="homeShowcase" />

      {/* V1: banner above the Homeowner Experience section (footer-banner layout, different image) */}
      <ThemeImage slot="homeTopBanner" />
      <div style={{ height: 36 }} />

      {/* The Homeowner Experience — Three steps (restored from legacy For Homeowners page) */}
      <section style={{ padding: '88px 32px', background: 'var(--rb-tint)' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 64, alignItems: 'center' }} className="two-col-responsive">
            <div>
              <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '1.4px', textTransform: 'uppercase', color: 'hsl(var(--primary))', marginBottom: 12, display: 'block', fontFamily: 'var(--font-sans)' }}>The Homeowner Experience</span>
              <h2 style={{ fontSize: 'clamp(28px, 3.5vw, 42px)', color: '#1a0a0a', marginBottom: 16, fontFamily: 'var(--font-heading)' }}>Three steps to your perfect paint job.</h2>
              <p style={{ color: '#3a2020', marginBottom: 32, fontFamily: 'var(--font-sans)', fontSize: 16 }}>No searching, no uncertainty. We match you with painters who are ready for your project.</p>
              <Checklist items={[
                'Describe your project in under 2 minutes',
                'We match you with 3–4 qualified local painters',
                'Painters contact you — you choose who to hire',
                'Zero obligation, zero cost to you',
              ]} />
              <div style={{ marginTop: 32 }}>
                <BtnPrimary to="/contact">Get My Free Quotes</BtnPrimary>
              </div>
            </div>
            <ProcessVisual steps={processSteps} />
          </div>
        </div>
      </section>

      {/* V3: full-bleed content band beneath the Homeowner Experience section (no red filter) */}
      <ThemeImage slot="homeBand" />

      {/* Why homeowners choose Red Brush */}
      <section style={{ padding: '88px 32px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SectionHeader label="Why Red Brush" title="Built to protect your time — and your number." subtitle="We designed the entire platform around one principle: homeowners should stay in control." />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 24, marginTop: 52 }}>
            {benefitCards.map((card, i) => (
              <AnimCard key={i} delay={i * 0.07}>
                <CardIcon>{card.icon}</CardIcon>
                <h3 style={{ fontSize: 20, color: '#1a0a0a', marginBottom: 10, fontFamily: 'var(--font-heading)' }}>{card.title}</h3>
                <p style={{ fontSize: 15, color: '#3a2020', lineHeight: 1.6, fontFamily: 'var(--font-sans)' }}>{card.body}</p>
              </AnimCard>
            ))}
          </div>
        </div>
      </section>

      <ThemeImage slot="homeMid" />

      {/* Comparison table — homeowner-focused (restored & adapted from the original) */}
      <section style={{ padding: '88px 32px', background: 'var(--rb-tint)' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto' }}>
          <SectionHeader label="The Difference Is Clear" title="Red Brush vs. the typical quote site." subtitle="Most lead sites work for whoever pays them. See how a painting-only, homeowner-first platform compares." />
          <motion.div initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.5 }} style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 520, borderCollapse: 'collapse', marginTop: 40, borderRadius: 14, overflow: 'hidden', boxShadow: '0 4px 24px rgba(100,20,20,0.10)' }}>
              <thead>
                <tr>
                  <th style={{ background: palette.band.bg, color: palette.band.text, padding: '16px 20px', textAlign: 'left', fontFamily: 'var(--font-sans)', fontWeight: 600, fontSize: 14 }}>What Matters to You</th>
                  <th style={{ background: 'hsl(var(--primary))', color: '#fff', padding: '16px 20px', textAlign: 'left', fontFamily: 'var(--font-sans)', fontWeight: 600, fontSize: 14 }}>Red Brush</th>
                  <th style={{ background: palette.band.bg, color: palette.band.text, padding: '16px 20px', textAlign: 'left', fontFamily: 'var(--font-sans)', fontWeight: 600, fontSize: 14 }}>Other Quote Sites</th>
                </tr>
              </thead>
              <tbody>
                {compareRows.map((row, i) => (
                  <tr key={i}>
                    <td style={{ padding: '14px 20px', fontSize: 14, color: '#4a2f2f', borderBottom: '1px solid #f5eaea', background: i % 2 === 1 ? 'var(--rb-tint)' : '#fff', fontFamily: 'var(--font-sans)' }}>{row.feature}</td>
                    <td style={{ padding: '14px 20px', fontSize: 14, borderBottom: '1px solid #f5eaea', background: i % 2 === 1 ? 'var(--rb-tint)' : '#fff', fontFamily: 'var(--font-sans)', color: row.rb.cls === 'yes' ? '#1a8c4e' : 'var(--rb-brand)', fontWeight: row.rb.cls === 'yes' ? 600 : 400 }}>{row.rb.text}</td>
                    <td style={{ padding: '14px 20px', fontSize: 14, borderBottom: '1px solid #f5eaea', background: i % 2 === 1 ? 'var(--rb-tint)' : '#fff', fontFamily: 'var(--font-sans)', color: row.other.cls === 'yes' ? '#1a8c4e' : row.other.cls === 'no' ? 'var(--rb-brand)' : '#a06a2f', fontWeight: 400 }}>{row.other.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </motion.div>
        </div>
      </section>

      {/* Testimonials */}
      <section style={{ padding: '88px 32px', ...(palette.band.image ? { backgroundImage: `${palette.band.overlay ? palette.band.overlay + ', ' : ''}url('${palette.band.image}')`, backgroundSize: 'cover', backgroundPosition: 'center' } : { background: palette.band.bg }) }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SectionHeader dark label="What Homeowners Are Saying" title="Real projects. Real quotes. Real results." />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 24, marginTop: 52 }}>
            {testimonials.map((t, i) => (
              <AnimCard key={i} delay={i * 0.1} dark>
                <div style={{ color: 'var(--rb-accent)', fontSize: 16, marginBottom: 14, letterSpacing: 2 }}>{'★'.repeat(t.stars)}</div>
                <p style={{ fontSize: 15, color: palette.band.sub, fontStyle: 'italic', lineHeight: 1.7, marginBottom: 20, fontFamily: 'var(--font-sans)' }}>{t.quote}</p>
                <div style={{ fontWeight: 600, fontSize: 14, color: palette.band.text, fontFamily: 'var(--font-sans)' }}>{t.name}</div>
                <div style={{ fontSize: 13, color: palette.band.faint, fontFamily: 'var(--font-sans)' }}>{t.role}</div>
              </AnimCard>
            ))}
          </div>
        </div>
      </section>

      {/* Guarantee + CTA */}
      <section style={{ padding: '88px 32px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <CTABanner
            title="Your Next Paint Job Starts Here."
            subtitle="Tell us about your project — it takes about two minutes. Up to four vetted local painters will reach out with quotes, and the decision stays 100% yours."
            actions={
              <>
                <BtnPrimary to="/contact" style={{ background: '#fff', color: 'var(--rb-brand)', boxShadow: 'none' }} hoverBackground="#f0f0f0" hoverColor="var(--rb-brand)">Get My Free Quotes</BtnPrimary>
                <BtnSecondary to="/faq">Common Questions</BtnSecondary>
              </>
            }
          />
        </div>
      </section>

      <style>{`
        @media (max-width: 768px) { .two-col-responsive { grid-template-columns: 1fr !important; gap: 40px !important; } }
      `}</style>
    </>
  );
}
