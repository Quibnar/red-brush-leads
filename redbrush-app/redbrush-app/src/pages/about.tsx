import { Helmet } from '@dr.pogodin/react-helmet';
import { motion } from 'motion/react';
import HeroSection from '@/components/rb/HeroSection';
import ThemeImage from '@/theme/ThemeImage';
import {
  BtnPrimary, BtnSecondary, SectionHeader, AnimCard, CardIcon, CTABanner, Checklist,
  IconHeart, IconMonitor, IconTrendUp,
} from '@/components/rb/shared';

// "Our Approach" — carried over from the original, adapted to a homeowner audience.
const approachCards = [
  { icon: <IconMonitor />, title: 'Industry-First Design', body: 'Every feature of our platform was designed around one job: helping homeowners find the right painter. Nothing generic, no borrowed playbooks from other industries.' },
  { icon: <IconTrendUp />, title: 'Data-Driven Quality', body: 'We learn from thousands of completed projects to keep improving how we match. The more requests we handle, the better we get at connecting you with painters genuinely suited to your job.' },
  { icon: <IconHeart />, title: 'Homeowner-First Mindset', body: "We succeed when your project succeeds. Our incentives are aligned with a great outcome for you — not with selling your details to as many people as possible." },
];

export default function AboutPage() {
  return (
    <>
      <Helmet>
        <title>About Us — Red Brush | Built Around Your Project</title>
        <meta name="description" content="Red Brush was built by people from the trades who watched homeowners get flooded with calls and painters get burned by lead resellers — so we built a better way to connect them." />
        <link rel="canonical" href="https://redbrushpainting.com/about" />
        <meta property="og:title" content="About Us — Red Brush | Built Around Your Project" />
        <meta property="og:description" content="Why we built a painting-only platform that protects homeowners' time and information." />
        <meta property="og:url" content="https://redbrushpainting.com/about" />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="About Us — Red Brush | Built Around Your Project" />
        <meta name="twitter:description" content="Why we built a painting-only platform that protects homeowners' time and information." />
      </Helmet>

      <HeroSection
        backgroundImage="/stock/exterior_2.jpg"
        badge="Our Story"
        title={<>Built Around<br /><em style={{ fontStyle: 'italic' }}>Your Project.</em></>}
        subtitle="We come from the trades. We watched homeowners get buried in calls from strangers who never read their request — and decided the whole model deserved a rebuild."
      />

      {/* Image directly below the hero, fit to the content width beneath it */}
      <div style={{ height: 36 }} />
      <ThemeImage slot="aboutHero" />

      {/* Origin story — two columns: prose + Core Principle / Core Beliefs (restored) */}
      <section style={{ padding: '88px 32px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 64, alignItems: 'start' }} className="two-col-responsive">
            <div>
              <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '1.4px', textTransform: 'uppercase', color: 'hsl(var(--primary))', marginBottom: 12, display: 'block', fontFamily: 'var(--font-sans)' }}>Why We Exist</span>
              <h2 style={{ fontSize: 'clamp(28px, 3.5vw, 42px)', color: '#1a0a0a', marginBottom: 20, fontFamily: 'var(--font-heading)' }}>A new hope for the painting industry.</h2>
              <p style={{ color: '#3a2020', marginBottom: 20, fontFamily: 'var(--font-sans)', fontSize: 16, lineHeight: 1.7 }}>
                If you've ever filled out a "get quotes" form and spent the next week dodging calls from a dozen companies —
                half of whom clearly never read what you wrote — you already understand why Red Brush exists. The standard
                model sells your request to as many contractors as possible, because that's how those platforms make money.
                Your time and your phone number are the product.
              </p>
              <p style={{ color: '#3a2020', marginBottom: 20, fontFamily: 'var(--font-sans)', fontSize: 16, lineHeight: 1.7 }}>
                We built the opposite. Every request on Red Brush goes to a hard maximum of 3–4 painting contractors —
                professionals we've screened for licensing, insurance, and a track record of real completed work. They know
                your project details before they call, and you compare quotes on your own schedule and owe nobody anything.
              </p>
              <p style={{ color: '#3a2020', fontFamily: 'var(--font-sans)', fontSize: 16, lineHeight: 1.7 }}>
                That restraint is also why good painters want to be here — which means the professionals you hear from are the
                ones who actually want your job. When both sides of the match are treated well, the work gets done better.
              </p>
            </div>

            <div>
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.45, ease: 'easeOut' as const }}
                style={{ background: '#fff', border: '1px solid hsl(var(--border))', borderLeft: '4px solid hsl(var(--primary))', borderRadius: '0 14px 14px 0', padding: 32, marginBottom: 20, boxShadow: 'var(--shadow-lg)' }}
              >
                <p style={{ fontSize: 17, fontStyle: 'italic', color: '#4a2f2f', lineHeight: 1.7, fontFamily: 'var(--font-sans)' }}>Every great paint job is really two things: a homeowner with a vision, and a painter who can bring it to life. We connect them.</p>
                <div style={{ marginTop: 12, fontSize: 13, fontWeight: 600, color: '#1a0a0a', fontFamily: 'var(--font-sans)' }}>— Red Brush, Core Principle</div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.45, delay: 0.1, ease: 'easeOut' as const }}
                style={{ background: '#fff', border: '1px solid hsl(var(--border))', borderRadius: 14, padding: 32, boxShadow: 'var(--shadow-lg)' }}
              >
                <h3 style={{ marginBottom: 16, fontFamily: 'var(--font-heading)', fontSize: 20, color: '#1a0a0a' }}>Our Core Beliefs</h3>
                <Checklist items={[
                  'Every homeowner deserves vetted painters, not just clicks',
                  'Your project should get real attention — never a flood of calls',
                  'You deserve professional, licensed, insured contractors',
                  'Transparency builds trust and better decisions',
                  'A platform that works for homeowners works for painters too',
                ]} />
              </motion.div>
            </div>
          </div>
        </div>
      </section>

      {/* V3: full-bleed content band beneath the "Why We Exist" section (no red filter) */}
      <ThemeImage slot="aboutBand" />

      {/* Our Approach — restored from the original, homeowner-adapted */}
      <section style={{ padding: '88px 32px', background: 'var(--rb-tint)' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SectionHeader label="Our Approach" title="Painting-specific. Homeowner-focused." subtitle="We don't try to be everything to everyone. Painting is what we know, and matching you with the right painter is all we do." />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 24, marginTop: 52 }}>
            {approachCards.map((card, i) => (
              <AnimCard key={i} delay={i * 0.1}>
                <CardIcon>{card.icon}</CardIcon>
                <h3 style={{ fontSize: 20, color: '#1a0a0a', marginBottom: 10, fontFamily: 'var(--font-heading)' }}>{card.title}</h3>
                <p style={{ fontSize: 15, color: '#3a2020', lineHeight: 1.6, fontFamily: 'var(--font-sans)' }}>{card.body}</p>
              </AnimCard>
            ))}
          </div>
        </div>
      </section>

      <section style={{ padding: '88px 32px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <CTABanner
            title="Put us to work on your project."
            subtitle="Two minutes to describe it. Free quotes from vetted local painters. Zero obligation."
            actions={
              <>
                <BtnPrimary to="/contact" style={{ background: '#fff', color: 'var(--rb-brand)', boxShadow: 'none' }} hoverBackground="#f0f0f0" hoverColor="var(--rb-brand)">Get My Free Quotes</BtnPrimary>
                <BtnSecondary to="/how-it-works">How It Works</BtnSecondary>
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
