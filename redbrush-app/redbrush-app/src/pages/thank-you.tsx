import { Helmet } from '@dr.pogodin/react-helmet';
import HeroSection from '@/components/rb/HeroSection';
import ThemeImage from '@/theme/ThemeImage';
import { SectionHeader, ProcessVisual, BtnSecondary, AnimCard } from '@/components/rb/shared';

const nextSteps = [
  'We review and qualify your request — usually within the hour',
  'Your project is matched to up to 3–4 vetted local painters',
  'Each painter reaches out directly with a quote or questions',
  'You compare, ask anything, and pick the right fit — or none',
];

export default function ThankYouPage() {
  return (
    <>
      <Helmet>
        <title>Request Received — Red Brush</title>
        <meta name="robots" content="noindex" />
      </Helmet>

      <HeroSection
        backgroundImage="/stock/interior_2.jpg"
        badge="Request Received"
        title={<>You're All Set.<br /><em style={{ fontStyle: 'italic' }}>Here's What Happens Next.</em></>}
        subtitle="Your project details are in. A confirmation email is on its way — here's the play-by-play from this moment on."
      />

      {/* Image beneath the header on the "what happens next" view */}
      <div style={{ height: 40 }} />
      <ThemeImage slot="thankyou" />

      <section style={{ padding: '88px 32px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SectionHeader label="What Happens Next" title="From request to quotes, step by step" />
          <ProcessVisual steps={nextSteps} />
        </div>
      </section>

      <section style={{ padding: '0 32px 88px' }}>
        <div style={{ maxWidth: 860, margin: '0 auto' }}>
          <AnimCard>
            <h3 style={{ fontSize: 20, color: '#1a0a0a', marginBottom: 10, fontFamily: 'var(--font-heading)' }}>A few tips while you wait</h3>
            <p style={{ fontSize: 15, color: '#3a2020', lineHeight: 1.7, fontFamily: 'var(--font-sans)' }}>
              Painters typically reach out within a few hours during business hours, by phone or email — numbers you don't
              recognize from your area code may well be your quotes arriving. There's no obligation to accept any offer, and
              you'll never receive calls from anyone beyond the 3–4 painters matched to this request. Questions in the
              meantime? Reach us at info@redbrushpainting.com.
            </p>
            <div style={{ marginTop: 24 }}>
              <BtnSecondary to="/faq">Read Common Questions</BtnSecondary>
            </div>
          </AnimCard>
        </div>
      </section>
    </>
  );
}
