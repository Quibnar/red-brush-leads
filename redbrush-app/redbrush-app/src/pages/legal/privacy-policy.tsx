import { Helmet } from '@dr.pogodin/react-helmet';
import LegalLayout from '@/components/rb/LegalLayout';

const sections = [
  {
    title: '1. Information We Collect',
    content: (
      <>
        <p style={{ marginBottom: 16 }}>Red Brush collects personal information from two categories of users: homeowners seeking painting services and painting contractors seeking leads. The types of information collected vary by user type.</p>
        <p style={{ marginBottom: 8 }}><strong>From Homeowners, we collect:</strong></p>
        <ul style={{ paddingLeft: 20, marginBottom: 16 }}>
          <li>Full name, email address, and phone number</li>
          <li>Property address and zip code</li>
          <li>Project details including type of painting work, estimated scope, timeline, and budget range</li>
          <li>Any additional information voluntarily provided in project description fields</li>
        </ul>
        <p style={{ marginBottom: 8 }}><strong>From Painting Contractors, we collect:</strong></p>
        <ul style={{ paddingLeft: 20, marginBottom: 16 }}>
          <li>Full name and business name</li>
          <li>Business address, service area zip codes, and contact information</li>
          <li>Licensing and insurance information where required for verification</li>
          <li>Years in business, team size, and services offered</li>
          <li>Payment and billing information for lead purchases</li>
          <li>Lead response and outcome data used to evaluate platform performance</li>
        </ul>
        <p>Automatically collected information includes IP address, browser type, device identifiers, pages visited, time spent on the platform, and referring URLs. This data is collected through standard web technologies including cookies and analytics tools.</p>
      </>
    ),
  },
  {
    title: '2. How We Use Your Information',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush uses collected information for the following purposes:</p>
        <ul style={{ paddingLeft: 20 }}>
          <li style={{ marginBottom: 10 }}><strong>Lead matching and delivery:</strong> Homeowner contact details and project information are used to identify and notify qualified local painting contractors who match the project requirements.</li>
          <li style={{ marginBottom: 10 }}><strong>Platform operations:</strong> We use your information to manage accounts, process payments, send notifications, and provide customer and contractor support.</li>
          <li style={{ marginBottom: 10 }}><strong>Quality improvement:</strong> Contractor feedback and outcome data are used to refine our lead scoring models, improve matching accuracy, and enhance the overall quality of leads distributed through the platform.</li>
          <li style={{ marginBottom: 10 }}><strong>Communications:</strong> We may contact you regarding your account, submitted requests, lead activity, platform updates, or changes to our policies.</li>
          <li><strong>Legal compliance:</strong> We may use your information as necessary to comply with applicable laws, respond to legal process, or enforce our terms and agreements.</li>
        </ul>
        <p style={{ marginTop: 16 }}>We do not use your personal information to serve third-party advertising or sell access to your data for marketing purposes unrelated to the Red Brush platform.</p>
      </>
    ),
  },
  {
    title: '3. How We Share Your Information',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush shares homeowner contact information only with painting contractors who have been matched to a specific lead request. This sharing is subject to the following limitations and conditions:</p>
        <p style={{ marginBottom: 12 }}><strong>Contractor Cap:</strong> Homeowner contact information is shared with a maximum of four (4) painting contractors per lead request. This cap is contractually enforced and is not subject to override, exception, or paid upgrade.</p>
        <p style={{ marginBottom: 12 }}>Contractors who receive homeowner information are bound by our Contractor Terms, which prohibit use of that information for any purpose other than responding to the specific lead for which it was provided.</p>
        <p style={{ marginBottom: 8 }}>We do not:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 16 }}>
          <li>Sell personal information to third-party data brokers, advertisers, or lead resellers</li>
          <li>Share homeowner contact information with parties outside the matched contractor pool</li>
          <li>Redistribute or repackage lead data after initial delivery</li>
        </ul>
        <p>We may share information with third-party service providers who assist in operating our platform — such as payment processors, SMS delivery services, and analytics providers — under strict contractual data protection obligations. We may also disclose information when required by law or to protect the rights and safety of Red Brush, our users, or the public.</p>
      </>
    ),
  },
  {
    title: '4. Text Messaging (SMS)',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush (RED BRUSH LLC) does not send text messages to homeowners; quote requests are confirmed by email. Red Brush sends text messages only to its own team members who opt in to internal alerts about new quote requests. For those team members, we collect their mobile number and opt-in record and use them only to deliver those alerts.</p>
        <p style={{ marginBottom: 12 }}><strong>We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes.</strong> No mobile information will be shared with third parties or affiliates for marketing or promotional purposes. Text messaging originator opt-in data and consent will not be shared with any third parties.</p>
        <p>Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help at any time.</p>
      </>
    ),
  },
  {
    title: '5. Data Retention',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush retains personal information for as long as necessary to fulfill the purposes described in this policy, maintain accurate business records, and comply with legal obligations.</p>
        <ul style={{ paddingLeft: 20, marginBottom: 16 }}>
          <li style={{ marginBottom: 10 }}>Homeowner data is retained for a period of twenty-four (24) months following submission, after which it is deleted or anonymized unless a legal hold or ongoing dispute requires extended retention.</li>
          <li style={{ marginBottom: 10 }}>Contractor account data is retained for the duration of the contractor's active relationship with Red Brush and for a period of thirty-six (36) months following account closure for financial recordkeeping and dispute resolution purposes.</li>
          <li>Lead records including delivery logs, timestamps, and outcome data are retained for a minimum of thirty-six (36) months to support dispute resolution and platform quality analysis.</li>
        </ul>
        <p>To request deletion of your personal information, please contact us at <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a>. We will process deletion requests within thirty (30) days, subject to any legal obligations that require us to retain certain records.</p>
      </>
    ),
  },
  {
    title: '6. Cookies and Tracking',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush uses cookies and similar tracking technologies to operate and improve the platform. Cookies are small text files stored on your device that help us recognize returning users, maintain session state, and analyze platform usage.</p>
        <p style={{ marginBottom: 8 }}>We use the following categories of cookies:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 16 }}>
          <li style={{ marginBottom: 10 }}><strong>Essential cookies:</strong> Required for the platform to function. These cannot be disabled without affecting core functionality.</li>
          <li style={{ marginBottom: 10 }}><strong>Analytics cookies:</strong> Used to understand how users interact with the platform, which pages are visited most frequently, and where users encounter difficulty. Data collected is aggregated and does not identify individual users.</li>
          <li style={{ marginBottom: 10 }}><strong>Advertising measurement cookies:</strong> Used only to measure the performance of our own advertising — for example, to tell whether a visit that began with one of our ads resulted in a quote request. These cookies do not build advertising profiles, are not used for behavioral targeting or remarketing, and are never used to share your personal information with any third party.</li>
          <li><strong>Functional cookies:</strong> Used to remember your preferences and improve your experience on return visits.</li>
        </ul>
        <p>You may disable cookies through your browser settings. Note that disabling essential cookies may affect the functionality of the Red Brush platform. We use advertising cookies only to measure the performance of our own ads; we do not use behavioral targeting or remarketing cookies, we do not build advertising profiles, and we never sell or share your personal information with third parties for their own marketing.</p>
      </>
    ),
  },
  {
    title: '7. Your Rights and Choices',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Depending on your location, you may have certain rights regarding your personal information. Red Brush respects and honors these rights as follows:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 16 }}>
          <li style={{ marginBottom: 10 }}><strong>Access:</strong> You may request a copy of the personal information Red Brush holds about you.</li>
          <li style={{ marginBottom: 10 }}><strong>Correction:</strong> You may request that inaccurate or incomplete information be corrected.</li>
          <li style={{ marginBottom: 10 }}><strong>Deletion:</strong> You may request deletion of your personal information, subject to legal retention requirements.</li>
          <li><strong>Opt-out of communications:</strong> You may opt out of non-essential communications at any time by contacting us or using the unsubscribe link in any email we send.</li>
        </ul>
        <p><strong>California Residents:</strong> If you are a California resident, you have additional rights under the California Consumer Privacy Act (CCPA), including the right to know what personal information is collected, the right to opt out of the sale of personal information (note: Red Brush does not sell personal information), and the right to non-discrimination for exercising your privacy rights. To exercise your CCPA rights, contact us at <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a>.</p>
      </>
    ),
  },
  {
    title: '8. Security',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush implements reasonable technical and organizational measures to protect personal information from unauthorized access, disclosure, alteration, or destruction. These measures include:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 16 }}>
          <li>Encryption of data in transit using industry-standard TLS protocols</li>
          <li>Access controls limiting employee access to personal data on a need-to-know basis</li>
          <li>Regular review of data handling practices and security procedures</li>
          <li>Contractual data protection obligations imposed on all third-party service providers</li>
        </ul>
        <p>No method of transmission over the internet or electronic storage is completely secure. While we take reasonable precautions, Red Brush cannot guarantee absolute security of your personal information. In the event of a data breach that affects your rights or freedoms, we will notify affected users and relevant authorities as required by applicable law.</p>
      </>
    ),
  },
  {
    title: '9. Contact Us',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>If you have questions, concerns, or requests regarding this Privacy Policy or the handling of your personal information, please contact us:</p>
        <ul style={{ listStyle: 'none', paddingLeft: 0 }}>
          <li style={{ marginBottom: 8 }}><strong>Email:</strong> <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a></li>
          <li style={{ marginBottom: 8 }}><strong>General Inquiries:</strong> <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a></li>
          {/* <li style={{ marginBottom: 8 }}><strong>Phone:</strong> (839) 888-2388</li> commented out pending automated Twilio call service */}
          <li><strong>Mailing Address:</strong> Red Brush Painting Leads, Sacramento, CA</li>
        </ul>
        <p style={{ marginTop: 16 }}>We will respond to all privacy-related inquiries within ten (10) business days.</p>
      </>
    ),
  },
];

export default function PrivacyPolicyPage() {
  return (
    <>
      <Helmet>
        <title>Privacy Policy — Red Brush</title>
        <meta name="description" content="Red Brush Privacy Policy — how we collect, use, and protect your personal information." />
        <link rel="canonical" href="https://redbrushpainting.com/legal/privacy-policy" />
        <meta property="og:title" content="Privacy Policy — Red Brush" />
        <meta property="og:description" content="Red Brush Privacy Policy — how we collect, use, and protect your personal information." />
        <meta property="og:url" content="https://redbrushpainting.com/legal/privacy-policy" />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
      </Helmet>
      <LegalLayout
        title="Privacy Policy"
        subtitle="How Red Brush collects, uses, and protects your personal information."
        lastUpdated="January 1, 2025"
        sections={sections}
      />
    </>
  );
}
