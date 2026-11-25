import { Helmet } from '@dr.pogodin/react-helmet';
import HeroSection from '@/components/rb/HeroSection';
import { BtnPrimary, SectionHeader, FAQ, CTABanner, BtnSecondary } from '@/components/rb/shared';

const faqItems = [
  { q: 'Is this service really free for homeowners?', a: 'Yes, completely free. Homeowners never pay anything to use Red Brush. Painters pay a per-lead fee, which is how we keep the platform free for you.' },
  { q: 'How many painters will contact me?', a: 'We match your request with a maximum of 3–4 qualified painters in your area. We intentionally keep this number low so you get real attention from each contractor, not a flood of calls.' },
  { q: 'What types of painting projects does this cover?', a: 'Interior painting, exterior painting, cabinet painting, deck and fence staining, commercial painting, and specialty finishes. If it involves paint, we can connect you with someone.' },
  { q: 'Am I obligated to hire one of the painters you send?', a: "Not at all. There's zero obligation. You receive quotes, ask questions, and choose whoever is the right fit — or nobody. It's entirely your decision." },
  { q: 'How quickly will painters respond?', a: 'Painters in our network receive your request in real time and are expected to follow up promptly. Most homeowners hear from at least one painter within a few hours of submitting their request.' },
  { q: 'Will my contact information be sold or shared?', a: 'Never. Your details go only to the 3–4 painters matched to your specific request — not to aggregators, brokers, or marketing lists. That limit is contractual on our side.' },
  { q: 'How are the painters screened?', a: 'Before a contractor joins our network we review licensing, insurance, and their track record of completed work. Contractors who generate complaints or fail to honor quotes are removed.' },
  { q: 'What happens after I submit my request?', a: "We review and match your request to local painters — usually within the hour during business hours. You'll get a confirmation email describing exactly what happens next, and painters reach out directly with quotes." },
  { q: 'What if I only want a quote for a small job?', a: 'Small jobs are welcome. Cabinet refinishing, a single room, touch-up work — describe the project and we\'ll match painters who take on jobs that size.' },
  { q: 'Can I choose when painters contact me?', a: 'Your request includes your preferred timeline, and painters see it before reaching out. If you mark a project as flexible or planning-stage, that expectation is set from the start.' },
];

export default function FAQPage() {
  return (
    <>
      <Helmet>
        <title>FAQ — Red Brush | Homeowner Questions Answered</title>
        <meta name="description" content="Answers to common homeowner questions about Red Brush: how free quotes work, how painters are screened, how your information is protected, and what happens after you submit a request." />
        <link rel="canonical" href="https://redbrushpainting.com/faq" />
        <meta property="og:title" content="FAQ — Red Brush | Homeowner Questions Answered" />
        <meta property="og:description" content="How free painter quotes work, how contractors are screened, and what happens after you submit a request." />
        <meta property="og:url" content="https://redbrushpainting.com/faq" />
        <meta property="og:type" content="website" />
        <script type="application/ld+json">{JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqItems.map((f) => ({
            '@type': 'Question',
            name: f.q,
            acceptedAnswer: { '@type': 'Answer', text: f.a },
          })),
        })}</script>
      </Helmet>

      <HeroSection
        backgroundImage="/stock/clients_1.jpg"
        badge="Questions & Answers"
        title={<>Everything Homeowners<br /><em style={{ fontStyle: 'italic' }}>Want to Know.</em></>}
        subtitle="Straight answers about how Red Brush works, what it costs (nothing), and what happens with your information."
        actions={<BtnPrimary to="/contact">Get My Free Quotes</BtnPrimary>}
      />

      <section style={{ padding: '88px 32px' }}>
        <div style={{ maxWidth: 860, margin: '0 auto' }}>
          <SectionHeader label="FAQ" title="Common questions" />
          <div style={{ marginTop: 40 }}>
            <FAQ items={faqItems} />
          </div>
        </div>
      </section>

      <section style={{ padding: '0 32px 88px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <CTABanner
            title="Still have a question?"
            subtitle="Email us at info@redbrushpainting.com and a real person will get back to you — or just start your free request and see how it works."
            actions={
              <>
                <BtnPrimary to="/contact" style={{ background: '#fff', color: 'var(--rb-brand)', boxShadow: 'none' }} hoverBackground="#f0f0f0" hoverColor="var(--rb-brand)">Start My Request</BtnPrimary>
                <BtnSecondary to="/how-it-works">How It Works</BtnSecondary>
              </>
            }
          />
        </div>
      </section>
    </>
  );
}
