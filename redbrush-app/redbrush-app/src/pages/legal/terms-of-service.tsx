import { Helmet } from '@dr.pogodin/react-helmet';
import LegalLayout from '@/components/rb/LegalLayout';

const sections = [
  {
    title: '1. Acceptance of Terms',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>By accessing, browsing, or using the Red Brush platform in any capacity — whether as a homeowner submitting a project request, a painting contractor receiving leads, or a general visitor — you acknowledge that you have read, understood, and agree to be bound by these Terms of Service and our Privacy Policy, which is incorporated herein by reference.</p>
        <p style={{ marginBottom: 12 }}>If you do not agree to these Terms, you must not access or use the Red Brush platform. Your continued use of the platform following any updates to these Terms constitutes acceptance of the revised Terms.</p>
        <p>These Terms constitute a legally binding agreement between you and Red Brush Painting Leads. If you are using the platform on behalf of a business entity, you represent that you have the authority to bind that entity to these Terms.</p>
      </>
    ),
  },
  {
    title: '2. Description of Service',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush is a painting-specific lead generation platform that connects homeowners seeking painting services with qualified local painting contractors. Our platform provides the following core services:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 10 }}><strong>For Homeowners:</strong> A free service that allows homeowners to submit a painting project request and receive outreach from a limited number of pre-screened local painting contractors.</li>
          <li><strong>For Painting Contractors:</strong> A paid lead delivery service that provides real-time notifications of homeowner painting project requests matched to the contractor's service area and specializations.</li>
        </ul>
        <p>Red Brush acts solely as an intermediary. We facilitate connections between homeowners and contractors but are not a party to any agreement, contract, or transaction entered into between a homeowner and a painting contractor through or following use of our platform. We do not employ painting contractors, supervise their work, or guarantee the outcome of any painting project.</p>
      </>
    ),
  },
  {
    title: '3. User Accounts and Eligibility',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Use of the Red Brush platform is available to individuals who are at least eighteen (18) years of age and legally capable of entering into binding contracts under applicable law. By using our platform, you represent and warrant that you meet these eligibility requirements.</p>
        <p style={{ marginBottom: 12 }}>Painting contractors who create accounts with Red Brush are responsible for providing accurate, current, and complete information during registration and for maintaining the accuracy of that information throughout their use of the platform. Contractors are solely responsible for maintaining the confidentiality of their account credentials and for all activity that occurs under their account.</p>
        <p>Red Brush reserves the right to suspend or terminate accounts that contain inaccurate information, violate these Terms, or are used in a manner inconsistent with the intended purpose of the platform.</p>
      </>
    ),
  },
  {
    title: '4. Homeowner Terms',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Homeowners who submit project requests through the Red Brush platform agree to the following conditions:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 10 }}><strong>Accuracy of information:</strong> You represent that all information submitted in your project request — including contact details, property address, and project description — is accurate, complete, and reflects a genuine intent to hire a painting contractor.</li>
          <li style={{ marginBottom: 10 }}><strong>Consent to contact:</strong> By submitting a project request, you consent to Red Brush sharing your request with up to four (4) painting contractors matched to your project, who may contact you by phone or email about it.</li>
          <li style={{ marginBottom: 10 }}><strong>No obligation to hire:</strong> Submission of a project request does not obligate you to hire any contractor. You retain full discretion in selecting or declining any contractor who contacts you.</li>
          <li><strong>Single submission:</strong> Homeowners agree not to submit duplicate or substantially identical requests for the same project within any thirty (30) day period.</li>
        </ul>
        <p>The Red Brush service is provided to homeowners at no charge. Red Brush does not charge homeowners for submitting project requests or receiving contractor outreach.</p>
      </>
    ),
  },
  {
    title: '5. SMS Terms',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>These SMS Terms govern the Red Brush text messaging program operated by RED BRUSH LLC ("Red Brush").</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 10 }}><strong>Who receives texts:</strong> Red Brush sends text messages only to Red Brush team members who opt in to receive internal alerts about new quote requests. Red Brush does not send text messages to homeowners; we confirm quote requests by email.</li>
          <li style={{ marginBottom: 10 }}><strong>Opt-in:</strong> Team members opt in on the <a href="/legal/sms-alerts">SMS Staff Alerts</a> page, either by submitting the sign-up form there (with an unchecked consent box they must check) or by texting START to (839) 888-2388 from their own phone, and receive a confirmation text.</li>
          <li style={{ marginBottom: 10 }}><strong>Messages:</strong> Alerts describe new quote requests and link to the admin dashboard. Message frequency varies with request volume.</li>
          <li style={{ marginBottom: 10 }}><strong>Costs:</strong> Message and data rates may apply.</li>
          <li style={{ marginBottom: 10 }}><strong>Opt-out and help:</strong> Reply STOP at any time to stop receiving messages, or HELP for help. You can also email info@redbrushleads.com.</li>
          <li style={{ marginBottom: 10 }}><strong>Privacy:</strong> SMS opt-in data and mobile numbers are never shared with third parties. See our <a href="/legal/privacy-policy">Privacy Policy</a>.</li>
          <li>Carriers are not liable for delayed or undelivered messages.</li>
        </ul>
      </>
    ),
  },
  {
    title: '6. Prohibited Conduct',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Users of the Red Brush platform — whether homeowners or contractors — agree not to engage in any of the following prohibited conduct:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}>Submitting false, misleading, or fabricated project requests or account information</li>
          <li style={{ marginBottom: 8 }}>Using the platform for any purpose other than its intended use as a painting lead generation service</li>
          <li style={{ marginBottom: 8 }}>Harassing, threatening, or engaging in abusive communication with other platform users</li>
          <li style={{ marginBottom: 8 }}>Attempting to circumvent the platform by soliciting or accepting off-platform arrangements that bypass Red Brush's lead process in bad faith</li>
          <li style={{ marginBottom: 8 }}>Using automated tools, bots, or scripts to interact with the platform</li>
          <li style={{ marginBottom: 8 }}>Reverse engineering, copying, or reproducing any part of the Red Brush platform without written authorization</li>
          <li style={{ marginBottom: 8 }}>Using homeowner contact information obtained through the platform for any purpose other than responding to the specific lead for which it was provided</li>
          <li>Engaging in any conduct that could damage, disable, or impair the functionality or reputation of the Red Brush platform</li>
        </ul>
        <p>Violation of these prohibitions may result in immediate account suspension, termination, and legal action where warranted.</p>
      </>
    ),
  },
  {
    title: '7. Intellectual Property',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>All content on the Red Brush platform — including but not limited to text, graphics, logos, icons, images, and software — is the property of Red Brush Painting Leads or its licensors and is protected by applicable intellectual property laws.</p>
        <p style={{ marginBottom: 12 }}>Red Brush grants users a limited, non-exclusive, non-transferable license to access and use the platform solely for its intended purpose. This license does not include the right to reproduce, distribute, modify, create derivative works of, publicly display, or otherwise exploit any platform content without the prior written consent of Red Brush.</p>
        <p>The "Red Brush" name, logo, and associated marks are trademarks of Red Brush Painting Leads. Nothing in these Terms grants you the right to use our trademarks without express written permission.</p>
      </>
    ),
  },
  {
    title: '8. Disclaimers and Limitation of Liability',
    content: (
      <>
        <p style={{ marginBottom: 12 }}><strong>Important:</strong> Red Brush is a lead generation intermediary only. We do not perform painting services, employ contractors, or supervise any work performed. We make no representations or warranties regarding the quality, safety, legality, or reliability of any contractor accessible through our platform.</p>
        <p style={{ marginBottom: 12 }}>THE RED BRUSH PLATFORM IS PROVIDED "AS IS" AND "AS AVAILABLE" WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, OR NON-INFRINGEMENT.</p>
        <p style={{ marginBottom: 12 }}>TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, RED BRUSH SHALL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES ARISING FROM YOUR USE OF OR INABILITY TO USE THE PLATFORM, INCLUDING BUT NOT LIMITED TO DAMAGES FOR LOST PROFITS, LOST DATA, OR PROPERTY DAMAGE, EVEN IF RED BRUSH HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.</p>
        <p>Red Brush's total liability to you for any claim arising from or relating to use of the platform shall not exceed the total amount paid by you to Red Brush in the three (3) months preceding the claim.</p>
      </>
    ),
  },
  {
    title: '9. Dispute Resolution',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>In the event of a dispute between you and Red Brush arising from or relating to these Terms or the use of our platform, both parties agree to first attempt resolution through good-faith informal negotiation. To initiate this process, you must contact Red Brush at <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a> with a written description of the dispute and your proposed resolution.</p>
        <p style={{ marginBottom: 12 }}>If informal resolution is not achieved within thirty (30) days, disputes shall be resolved through binding arbitration administered in Sacramento, California, in accordance with the rules of the American Arbitration Association. You waive the right to participate in class action litigation or class-wide arbitration.</p>
        <p>These Terms are governed by the laws of the State of California without regard to its conflict of law provisions. Nothing in this section prevents either party from seeking emergency injunctive relief in a court of competent jurisdiction where necessary to prevent irreparable harm.</p>
      </>
    ),
  },
  {
    title: '10. Changes to Terms',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush reserves the right to modify these Terms of Service at any time. When we make material changes, we will notify users by updating the "Last Updated" date at the top of this document and, where appropriate, by sending a notification to the email address associated with your account.</p>
        <p style={{ marginBottom: 12 }}>Your continued use of the Red Brush platform following the effective date of any revised Terms constitutes your acceptance of those changes. If you do not agree to the revised Terms, you must discontinue use of the platform.</p>
        <p>We encourage you to review these Terms periodically to stay informed of any updates.</p>
      </>
    ),
  },
  {
    title: '11. Contact',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>For questions or concerns regarding these Terms of Service, please contact us:</p>
        <ul style={{ listStyle: 'none', paddingLeft: 0 }}>
          <li style={{ marginBottom: 8 }}><strong>Email:</strong> <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a></li>
          <li style={{ marginBottom: 8 }}><strong>General Inquiries:</strong> <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a></li>
          {/* <li style={{ marginBottom: 8 }}><strong>Phone:</strong> (839) 888-2388</li> commented out pending automated Twilio call service */}
          <li><strong>Mailing Address:</strong> Red Brush Painting Leads, Sacramento, CA</li>
        </ul>
      </>
    ),
  },
];

export default function TermsOfServicePage() {
  return (
    <>
      <Helmet>
        <title>Terms of Service — Red Brush</title>
        <meta name="description" content="Red Brush Terms of Service — the rules and conditions governing use of our platform." />
        <link rel="canonical" href="https://redbrushpainting.com/legal/terms-of-service" />
        <meta property="og:title" content="Terms of Service — Red Brush" />
        <meta property="og:description" content="Red Brush Terms of Service — the rules and conditions governing use of our platform." />
        <meta property="og:url" content="https://redbrushpainting.com/legal/terms-of-service" />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
      </Helmet>
      <LegalLayout
        title="Terms of Service"
        subtitle="The rules and conditions that govern your use of the Red Brush platform."
        lastUpdated="January 1, 2025"
        sections={sections}
      />
    </>
  );
}
