import { Helmet } from '@dr.pogodin/react-helmet';
import { motion } from 'motion/react';
import HeroSection from '@/components/rb/HeroSection';
import ThemeImage from '@/theme/ThemeImage';
import {
  BtnPrimary, BtnSecondary, SectionHeader, AnimCard, CardIcon, CTABanner,
  IconSearch, IconLock, IconNoSpam, IconClock,
} from '@/components/rb/shared';

const steps = [
  { num: 1, title: 'You Describe Your Project', body: 'Answer a short set of questions — project type, ZIP code, timeline, and anything painters should know. It takes about two minutes and costs nothing.' },
  { num: 2, title: 'We Qualify Your Request', body: 'A real review confirms the project details are complete and routable, so painters take your request seriously the moment they see it.' },
  { num: 3, title: 'Matched to 3–4 Vetted Painters', body: 'Your request goes to qualified local contractors based on service area, specialization, and capacity — never more than 3–4, contractually.' },
  { num: 4, title: 'Painters Reach Out With Quotes', body: 'Matched painters contact you directly, usually within hours. Each one has seen your project details, so conversations start informed.' },
  { num: 5, title: 'You Compare and Decide', body: 'Weigh price, availability, and fit on your own timeline. Hire the painter you trust — or none at all. The decision is always yours.' },
];

const commitments = [
  { icon: <IconNoSpam />, title: 'Hard Cap on Contacts', body: 'A maximum of 3–4 painters ever receive your request. Your phone number is never resold to aggregators, brokers, or marketing lists.' },
  { icon: <IconSearch />, title: 'Vetted Contractors Only', body: 'Painters join our network after a review of licensing, insurance, and completed-work history — and are removed if they generate complaints.' },
  { icon: <IconClock />, title: 'Real-Time Matching', body: 'Requests route to painters the moment they qualify, which is why most homeowners hear back within hours, not days.' },
  { icon: <IconLock />, title: 'Your Data, Protected', body: 'Your information is used for one thing: getting your project quoted. Nothing else, no exceptions.' },
];

export default function HowItWorksPage() {
  return (
    <>
      <Helmet>
        <title>How It Works — Red Brush | From Request to Quotes</title>
        <meta name="description" content="See exactly how Red Brush turns one two-minute request into competing quotes from 3–4 vetted local painters — and the commitments we make to every homeowner." />
        <link rel="canonical" href="https://redbrushpainting.com/how-it-works" />
        <meta property="og:title" content="How It Works — Red Brush | From Request to Quotes" />
        <meta property="og:description" content="How one two-minute request becomes competing quotes from 3–4 vetted local painters." />
        <meta property="og:url" content="https://redbrushpainting.com/how-it-works" />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="How It Works — Red Brush | From Request to Quotes" />
        <meta name="twitter:description" content="How one two-minute request becomes competing quotes from 3–4 vetted local painters." />
      </Helmet>

      <HeroSection
        backgroundImage="/stock/interior_1.jpg"
        badge="Transparent by Design"
        title={<>From One Request to<br /><em style={{ fontStyle: 'italic' }}>Competing Quotes.</em></>}
        subtitle="Here's exactly what happens after you tell us about your project — every step, no surprises."
        actions={<BtnPrimary to="/contact">Start My Request</BtnPrimary>}
      />

      <section style={{ padding: '88px 32px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SectionHeader label="The Full Process" title="Five steps, about two minutes of your time." subtitle="Every request goes through the same quality process before painters ever see it." />
          {/* Horizontal-stacking cards with divider rules, matching the original layout */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 0, marginTop: 52 }}>
            {steps.map((step, i) => (
              <motion.div
                key={step.num}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: i * 0.08, ease: 'easeOut' as const }}
                style={{ padding: '32px 28px', borderLeft: i > 0 ? '1px solid hsl(var(--border))' : 'none' }}
              >
                <div style={{ width: 40, height: 40, background: 'hsl(var(--primary))', color: '#fff', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 15, marginBottom: 18, fontFamily: 'var(--font-sans)' }}>
                  {step.num}
                </div>
                <h3 style={{ fontSize: 19, color: '#1a0a0a', marginBottom: 10, fontFamily: 'var(--font-heading)' }}>{step.title}</h3>
                <p style={{ fontSize: 15, color: '#3a2020', fontFamily: 'var(--font-sans)', lineHeight: 1.6 }}>{step.body}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* V3: full-bleed content band beneath the Full Process section (no red filter) */}
      <ThemeImage slot="hiwBand" />

      <section style={{ padding: '88px 32px', background: 'var(--rb-tint)' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SectionHeader label="Our Commitments" title="Promises we make to every homeowner." subtitle="These aren't policies buried in fine print — they're how the platform is built." />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 24, marginTop: 52 }}>
            {commitments.map((c, i) => (
              <AnimCard key={i} delay={i * 0.07}>
                <CardIcon>{c.icon}</CardIcon>
                <h3 style={{ fontSize: 20, color: '#1a0a0a', marginBottom: 10, fontFamily: 'var(--font-heading)' }}>{c.title}</h3>
                <p style={{ fontSize: 15, color: '#3a2020', lineHeight: 1.6, fontFamily: 'var(--font-sans)' }}>{c.body}</p>
              </AnimCard>
            ))}
          </div>
        </div>
      </section>

      <section style={{ padding: '88px 32px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <CTABanner
            title="Ready to see it work for your project?"
            subtitle="Two minutes from now your request can be on its way to vetted local painters."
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
