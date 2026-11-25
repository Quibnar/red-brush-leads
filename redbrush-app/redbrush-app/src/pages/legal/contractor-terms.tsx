import { Helmet } from '@dr.pogodin/react-helmet';
import LegalLayout from '@/components/rb/LegalLayout';

const sections = [
  {
    title: '1. Contractor Eligibility',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>To participate in the Red Brush lead program, painting contractors must meet the following minimum requirements at all times during their participation:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}>Hold all required state and local business licenses applicable to painting contractors in your service area</li>
          <li style={{ marginBottom: 8 }}>Maintain valid general liability insurance at coverage levels sufficient for residential and/or commercial painting work as applicable</li>
          <li style={{ marginBottom: 8 }}>Operate within a defined and verifiable geographic service area</li>
          <li style={{ marginBottom: 8 }}>Have a legitimate, operating painting business with a track record of completing painting projects</li>
          <li>Be at least eighteen (18) years of age and legally authorized to enter into binding contracts</li>
        </ul>
        <p>Red Brush reserves the right to request proof of licensing and insurance at any time. Failure to provide documentation upon request, or discovery that a contractor does not meet eligibility requirements, may result in immediate account suspension.</p>
      </>
    ),
  },
  {
    title: '2. Lead Delivery and Distribution',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush delivers leads to contractors in real time via SMS and email notification. Each lead notification includes the homeowner's name, phone number, email address, property location, project type, timeline, and any additional details provided by the homeowner.</p>
        <p style={{ marginBottom: 12 }}><strong>The 4-Contractor Cap:</strong> Every lead distributed through the Red Brush platform is contractually limited to a maximum of four (4) painting contractors. This cap is absolute, non-negotiable, and cannot be overridden by any paid upgrade, premium tier, or other means. Red Brush enforces this cap technically and contractually.</p>
        <p style={{ marginBottom: 12 }}>Lead distribution is based on contractor service area settings, project type preferences, and platform rotation criteria. Contractors are matched to leads that fall within their defined service area and align with the project categories selected in their account settings.</p>
        <p>Red Brush does not guarantee a minimum volume of leads per day, week, or month. Lead volume is subject to demand in your service area and the accuracy of your account configuration.</p>
      </>
    ),
  },
  {
    title: '3. Billing and Payment',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush operates on a per-lead pricing model. Contractors are charged a flat fee for each qualifying lead delivered to their account. Lead pricing varies based on market, project type, and current demand and will be communicated to contractors at the time of account setup.</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 10 }}><strong>Billing cycle:</strong> Charges are applied at the time of lead delivery or on a periodic billing cycle as agreed at account setup.</li>
          <li style={{ marginBottom: 10 }}><strong>Payment methods:</strong> Red Brush accepts major credit and debit cards. Contractors are required to maintain a valid payment method on file at all times.</li>
          <li style={{ marginBottom: 10 }}><strong>Failed payments:</strong> Lead delivery may be paused automatically in the event of a failed payment. Service will resume upon resolution of the outstanding balance.</li>
          <li><strong>Invoicing:</strong> Contractors receive itemized invoices documenting each lead delivered, including lead ID, delivery timestamp, and charge amount.</li>
        </ul>
        <p>Red Brush reserves the right to adjust lead pricing with thirty (30) days advance written notice to active contractors.</p>
      </>
    ),
  },
  {
    title: '4. Lead Quality and Disputes',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush is committed to delivering qualified leads that meet defined quality standards. If you believe a lead does not meet these standards, you may submit a dispute within five (5) business days of lead delivery.</p>
        <p style={{ marginBottom: 12 }}>To submit a dispute: Contact our contractor support team at <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a> with the lead ID, delivery timestamp, and a description of the quality issue.</p>
        <p style={{ marginBottom: 8 }}>Valid grounds for dispute include:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}>Phone number is disconnected, invalid, or does not reach the homeowner</li>
          <li style={{ marginBottom: 8 }}>Homeowner confirms they did not submit a request on our platform</li>
          <li style={{ marginBottom: 8 }}>Lead is a confirmed duplicate of a lead received within the prior thirty (30) days</li>
          <li>Project location falls outside the contractor's defined service area due to a platform error</li>
        </ul>
        <p>Red Brush will review all disputes within five (5) business days. If a dispute is upheld, a credit equal to the lead charge will be applied to your account. Credits do not expire and will be applied against future lead charges.</p>
      </>
    ),
  },
  {
    title: '5. Contractor Conduct Standards',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Contractors who participate in the Red Brush platform agree to uphold the following professional conduct standards:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 10 }}><strong>Response time:</strong> Contractors are expected to make first contact with homeowners within four (4) hours of lead delivery during normal business hours. Prompt response is the single most significant factor in converting a lead to a booked job.</li>
          <li style={{ marginBottom: 10 }}><strong>Professional communication:</strong> All interactions with homeowners must be professional, respectful, and accurate. Contractors must not misrepresent their credentials, pricing, or services.</li>
          <li style={{ marginBottom: 10 }}><strong>Honest quoting:</strong> Estimates and quotes provided to homeowners must be made in good faith and reflect a genuine intent to complete the described project.</li>
          <li><strong>Data use restriction:</strong> Homeowner contact information may only be used to respond to the specific lead for which it was provided. It may not be added to marketing lists, shared with third parties, or used for any unrelated outreach.</li>
        </ul>
        <p>Failure to maintain these standards may result in performance review, lead volume reduction, or account termination at Red Brush's discretion.</p>
      </>
    ),
  },
  {
    title: '6. Account Suspension and Termination',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush reserves the right to suspend or terminate a contractor account for any of the following reasons:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}>Non-payment or repeated payment failures</li>
          <li style={{ marginBottom: 8 }}>Submission of fraudulent dispute claims</li>
          <li style={{ marginBottom: 8 }}>Violation of Contractor Conduct Standards as described in Section 5</li>
          <li style={{ marginBottom: 8 }}>Misuse of homeowner contact information</li>
          <li style={{ marginBottom: 8 }}>Discovery that the contractor no longer meets eligibility requirements</li>
          <li style={{ marginBottom: 8 }}>Repeated complaints from homeowners regarding contractor conduct or misrepresentation</li>
          <li>Any conduct that violates our Terms of Service or applicable law</li>
        </ul>
        <p>In cases of suspected fraud or serious misconduct, Red Brush may suspend an account immediately and without prior notice. In all other cases, we will provide written notice and an opportunity to cure the issue within ten (10) business days where practicable.</p>
      </>
    ),
  },
  {
    title: '7. Pausing and Cancellation',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Contractors may pause lead delivery at any time through their account settings or by contacting contractor support. Pausing stops new leads from being delivered but does not affect outstanding charges for leads already received.</p>
        <p style={{ marginBottom: 12 }}>To cancel your contractor account, contact <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a>. Cancellations take effect within two (2) business days of confirmed request. Any outstanding balance at the time of cancellation remains due and payable. Credits on account at the time of cancellation are non-refundable but will be applied against any outstanding balance.</p>
        <p>There are no cancellation fees, early termination penalties, or long-term contract obligations associated with the Red Brush lead program.</p>
      </>
    ),
  },
  {
    title: '8. Confidentiality of Homeowner Data',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Homeowner contact information and project details shared through the Red Brush platform are provided exclusively for the purpose of allowing the contractor to respond to that specific lead. Contractors agree to treat all homeowner data as confidential and to use it solely for the purpose for which it was provided.</p>
        <p style={{ marginBottom: 8 }}>Contractors expressly agree not to:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}>Add homeowner contact information to any marketing list, CRM, or database for purposes unrelated to the specific lead</li>
          <li style={{ marginBottom: 8 }}>Share, sell, or transfer homeowner contact information to any third party</li>
          <li style={{ marginBottom: 8 }}>Use homeowner contact information to solicit services unrelated to the project described in the lead</li>
          <li>Contact a homeowner more than a reasonable number of times after the homeowner has indicated they are not interested</li>
        </ul>
        <p>Violation of this section constitutes a material breach of these Contractor Terms and may result in immediate account termination and legal action.</p>
      </>
    ),
  },
  {
    title: '9. Modifications to Terms',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush may update these Contractor Terms from time to time. When material changes are made, we will notify active contractors by email at least fourteen (14) days before the changes take effect. Continued use of the platform after the effective date of any revision constitutes acceptance of the updated terms.</p>
        <p>If you do not agree to revised Contractor Terms, you may cancel your account prior to the effective date without penalty.</p>
      </>
    ),
  },
  {
    title: '10. Contact',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>For questions about these Contractor Terms or your account, please contact our contractor support team:</p>
        <ul style={{ listStyle: 'none', paddingLeft: 0 }}>
          <li style={{ marginBottom: 8 }}><strong>Email:</strong> <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a></li>
          {/* <li style={{ marginBottom: 8 }}><strong>Phone:</strong> (839) 888-2388</li> commented out pending automated Twilio call service */}
          <li><strong>Hours:</strong> Monday–Friday, 8:00 AM – 6:00 PM PT</li>
        </ul>
      </>
    ),
  },
];

export default function ContractorTermsPage() {
  return (
    <>
      <Helmet>
        <title>Contractor Terms — Red Brush</title>
        <meta name="description" content="Red Brush Contractor Terms — the agreement governing painting contractors who participate in our lead program." />
        <link rel="canonical" href="https://redbrushpainting.com/legal/contractor-terms" />
        <meta property="og:title" content="Contractor Terms — Red Brush" />
        <meta property="og:description" content="Red Brush Contractor Terms — the agreement governing painting contractors who participate in our lead program." />
        <meta property="og:url" content="https://redbrushpainting.com/legal/contractor-terms" />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
      </Helmet>
      <LegalLayout
        title="Contractor Terms"
        subtitle="The agreement governing painting contractors who participate in the Red Brush lead program."
        lastUpdated="January 1, 2025"
        sections={sections}
      />
    </>
  );
}
