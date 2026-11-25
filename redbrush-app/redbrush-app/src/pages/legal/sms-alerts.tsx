import { Helmet } from '@dr.pogodin/react-helmet';
import LegalLayout from '@/components/rb/LegalLayout';
import SmsOptInForm from '@/components/rb/SmsOptInForm';

/**
 * Public description of the Red Brush SMS program (A2P 10DLC opt-in evidence).
 * The program is INTERNAL staff alerts only — homeowners are never texted.
 */
const sections = [
  {
    title: 'Red Brush Staff Alerts (SMS)',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush (RED BRUSH LLC) sends text message alerts to its own team members when a new painting quote request is submitted on redbrushpainting.com. Alerts include the request details and a link to the Red Brush admin dashboard.</p>
        <p style={{ marginBottom: 12 }}>Red Brush does not send text messages to homeowners. Homeowners receive their quote request confirmation by email.</p>
      </>
    ),
  },
  {
    title: 'How team members opt in',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush team members opt in on this page in one of two ways: complete the sign-up form below, or text START to (839) 888-2388 from their own phone. Either way they immediately receive a confirmation text.</p>
        <SmsOptInForm />
        <p style={{ margin: '4px 0 12px', fontWeight: 600 }}>Or opt in by text:</p>
        <div style={{ border: '2px solid #c0392b', borderRadius: 10, padding: '18px 20px', marginBottom: 16, background: '#fdf6f6' }}>
          <p style={{ margin: 0, fontWeight: 700 }}>Text START to (839) 888-2388 to receive Red Brush staff alerts about new quote requests.</p>
          <p style={{ margin: '8px 0 0' }}>By texting START, you agree to receive recurring automated alert texts from Red Brush. Msg frequency varies. Msg &amp; data rates may apply. Reply HELP for help, STOP to opt out. Consent is not a condition of any purchase or employment.</p>
        </div>
        <p style={{ marginBottom: 12 }}>After signing up with the form or texting START, the team member immediately receives this confirmation:</p>
        <p style={{ marginBottom: 12, fontStyle: 'italic' }}>"Red Brush staff alerts: You're subscribed to new quote request alerts. Msg frequency varies. Msg &amp; data rates may apply. Reply HELP for help, STOP to opt out."</p>
        <p style={{ marginBottom: 8 }}>Replying HELP returns:</p>
        <p style={{ marginBottom: 12, fontStyle: 'italic' }}>"Red Brush: For help, email info@redbrushleads.com or visit redbrushpainting.com. Msg &amp; data rates may apply. Reply STOP to opt out."</p>
        <p style={{ marginBottom: 8 }}>Replying STOP returns:</p>
        <p style={{ marginBottom: 12, fontStyle: 'italic' }}>"Red Brush: You're unsubscribed and will receive no further texts. Reply START to resubscribe."</p>
      </>
    ),
  },
  {
    title: 'Message frequency, cost, help and opt-out',
    content: (
      <ul style={{ paddingLeft: 20 }}>
        <li style={{ marginBottom: 8 }}>Message frequency varies with the number of quote requests received.</li>
        <li style={{ marginBottom: 8 }}>Message and data rates may apply.</li>
        <li style={{ marginBottom: 8 }}>Reply STOP at any time to stop receiving alerts. Reply HELP for help, or email info@redbrushleads.com.</li>
        <li style={{ marginBottom: 8 }}>We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes.</li>
        <li>See our <a href="/legal/privacy-policy">Privacy Policy</a> and <a href="/legal/terms-of-service">Terms of Service</a> (SMS Terms, section 5).</li>
      </ul>
    ),
  },
];

export default function SmsAlertsPage() {
  return (
    <>
      <Helmet>
        <title>SMS Staff Alerts — Red Brush</title>
        <meta name="description" content="How Red Brush team members opt in to text message alerts about new quote requests." />
        <link rel="canonical" href="https://redbrushpainting.com/legal/sms-alerts" />
      </Helmet>
      <LegalLayout
        title="SMS Staff Alerts"
        subtitle="Red Brush's internal text alert program for team members."
        lastUpdated="October 18, 2026"
        sections={sections}
      />
    </>
  );
}
