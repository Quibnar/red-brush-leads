import { Helmet } from '@dr.pogodin/react-helmet';
import LegalLayout from '@/components/rb/LegalLayout';

const sections = [
  {
    title: '1. What Is a Qualifying Lead',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>A qualifying lead is a homeowner project request that meets all of the following minimum requirements before being distributed to painting contractors:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}><strong>Valid contact information:</strong> The request includes a verifiable phone number and email address associated with a real person.</li>
          <li style={{ marginBottom: 8 }}><strong>Geographic validity:</strong> The project address or zip code falls within a service area covered by active Red Brush contractors.</li>
          <li style={{ marginBottom: 8 }}><strong>Project completeness:</strong> The request includes sufficient information to identify a genuine painting project — including project type and a description that indicates real intent to hire.</li>
          <li style={{ marginBottom: 8 }}><strong>Intent signals:</strong> The request demonstrates behavioral signals consistent with a homeowner actively seeking contractor quotes — such as selecting a timeline, providing a budget range, or describing the project in specific detail.</li>
          <li><strong>Uniqueness:</strong> The request is not a duplicate of a submission from the same homeowner within the prior thirty (30) day window.</li>
        </ul>
        <p>Requests that meet these requirements are assigned a quality score before distribution. Only requests that achieve a qualifying score are released to contractors.</p>
      </>
    ),
  },
  {
    title: '2. Lead Scoring Methodology',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Every homeowner request submitted through the Red Brush platform is evaluated using a multi-factor scoring model before distribution. Requests are assigned a score of A, B, or C based on the following criteria:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}><strong>Contact quality (A/B/C):</strong> Whether the provided phone number and email pass validation checks and are associated with a real, reachable person.</li>
          <li style={{ marginBottom: 8 }}><strong>Project specificity (A/B/C):</strong> The level of detail provided in the project description. Requests that specify room count, square footage, surface type, or other concrete details score higher than vague submissions.</li>
          <li style={{ marginBottom: 8 }}><strong>Timeline urgency (A/B):</strong> Requests indicating an immediate or near-term timeline score higher than requests indicating no defined timeline.</li>
          <li style={{ marginBottom: 8 }}><strong>Platform behavior (A/B):</strong> Behavioral indicators such as time spent on the form, device type, and submission pattern are evaluated for consistency with genuine homeowner intent.</li>
        </ul>
        <p><strong>Distribution threshold:</strong> Only requests scoring A or B are distributed to contractors. C-scored requests are held for manual review. Requests that fail review are discarded and never charged to contractors.</p>
      </>
    ),
  },
  {
    title: '3. Leads That Are Not Distributed',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>The following categories of requests are filtered out before distribution and are never charged to contractors:</p>
        <ul style={{ paddingLeft: 20 }}>
          <li style={{ marginBottom: 8 }}>Submissions with invalid, disconnected, or undeliverable phone numbers or email addresses</li>
          <li style={{ marginBottom: 8 }}>Test or bot submissions identified by behavioral analysis or pattern detection</li>
          <li style={{ marginBottom: 8 }}>Duplicate submissions from the same homeowner within a thirty (30) day window</li>
          <li style={{ marginBottom: 8 }}>Requests for services outside the supported project categories (e.g., non-painting services submitted through painting forms)</li>
          <li style={{ marginBottom: 8 }}>Requests from geographic areas with no active contractors in the Red Brush network</li>
          <li style={{ marginBottom: 8 }}>Requests that score C on our quality model and do not pass manual review</li>
          <li>Requests flagged for unusual submission patterns consistent with form abuse or fraudulent activity</li>
        </ul>
      </>
    ),
  },
  {
    title: '4. The 4-Contractor Cap',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Every lead distributed through the Red Brush platform is sent to a maximum of four (4) painting contractors. This is an absolute contractual and technical cap with no exceptions.</p>
        <p style={{ marginBottom: 12 }}>The 4-contractor cap is enforced at the point of distribution through our lead routing system. Once a lead has been delivered to four contractors, it is closed and cannot be assigned to additional recipients regardless of circumstances.</p>
        <p style={{ marginBottom: 8 }}>The following are explicitly prohibited and not available under any circumstance:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}>Paid upgrades that allow a lead to be sent to additional contractors beyond the cap</li>
          <li style={{ marginBottom: 8 }}>Priority placement that gives one contractor exclusive or first-notification access at the expense of the cap</li>
          <li>Re-opening of a closed lead for distribution to new contractors</li>
        </ul>
        <p>This cap exists to ensure that contractors on our platform compete on quality and responsiveness — not on who outbids others for lead access.</p>
      </>
    ),
  },
  {
    title: '5. No Reselling or Recycling Policy',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush maintains a strict policy against reselling, repackaging, or redistributing leads after initial delivery. Every lead distributed through our platform is a fresh request from a homeowner who submitted their information within the current active window.</p>
        <p style={{ marginBottom: 8 }}>Red Brush explicitly prohibits the following practices:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}><strong>Reselling:</strong> Selling lead data to third-party platforms, aggregators, or brokers after initial distribution</li>
          <li style={{ marginBottom: 8 }}><strong>Recycling:</strong> Re-distributing a previously delivered lead — in whole or in part — to new contractors at a later date</li>
          <li><strong>Repackaging:</strong> Combining or rebranding lead data and distributing it under a different product or offering</li>
        </ul>
        <p>A lead is considered "fresh" if it was submitted by the homeowner within the prior seventy-two (72) hours and has not previously been distributed to any contractor. Leads that do not meet this standard are discarded rather than delivered.</p>
      </>
    ),
  },
  {
    title: '6. Lead Dispute Process',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>If you believe a lead delivered to your account does not meet Red Brush's quality standards, you may submit a dispute using the following process:</p>
        <ul style={{ listStyle: 'none', paddingLeft: 0 }}>
          <li style={{ marginBottom: 12 }}><strong>Step 1 — Submission window:</strong> Disputes must be submitted within five (5) business days of lead delivery. Disputes submitted outside this window will not be reviewed.</li>
          <li style={{ marginBottom: 12 }}><strong>Step 2 — Submit your dispute:</strong> Email <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a> with the subject line "Lead Dispute — [Lead ID]." Include the lead ID, delivery date and time, and a clear description of the quality issue with any supporting documentation.</li>
          <li style={{ marginBottom: 12 }}><strong>Step 3 — Review:</strong> Our quality team will review your dispute within five (5) business days of receipt. We may contact you for additional information during the review period.</li>
          <li><strong>Step 4 — Outcome:</strong> You will receive written notification of the dispute outcome — either a credit issuance, a denial with explanation, or escalation for further review.</li>
        </ul>
        <p style={{ marginTop: 12 }}>Credits issued as a result of upheld disputes are applied to your account within two (2) business days of the decision and will be applied against your next billing cycle.</p>
      </>
    ),
  },
  {
    title: '7. Grounds for a Valid Dispute',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>The following conditions constitute valid grounds for a lead dispute. Disputes submitted on grounds not listed below may be denied at Red Brush's discretion:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}>The phone number provided in the lead is disconnected, out of service, or does not reach the homeowner after three (3) documented contact attempts</li>
          <li style={{ marginBottom: 8 }}>The homeowner confirms in writing or verbally that they did not submit a request through Red Brush</li>
          <li style={{ marginBottom: 8 }}>The lead is a confirmed duplicate of a lead received within the prior thirty (30) day window for the same homeowner and project</li>
          <li style={{ marginBottom: 8 }}>The project location falls outside the contractor's defined service area and the mismatch is attributable to a platform routing error rather than a recent change in service area settings</li>
          <li>The lead contains materially false or fabricated information that renders it non-actionable</li>
        </ul>
        <p>The following do <strong>not</strong> constitute valid grounds for dispute: homeowner choosing not to respond, homeowner hiring a different contractor, homeowner deciding not to proceed with the project, or dissatisfaction with the scope or budget of the project as described.</p>
      </>
    ),
  },
  {
    title: '8. Continuous Quality Improvement',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush uses contractor feedback and lead outcome data as a core input in our ongoing effort to improve lead quality. After each lead, contractors are encouraged to provide outcome data — whether the homeowner was reached, whether a quote was provided, and whether the job was awarded.</p>
        <p style={{ marginBottom: 8 }}>This data is used to:</p>
        <ul style={{ paddingLeft: 20, marginBottom: 12 }}>
          <li style={{ marginBottom: 8 }}>Refine our A/B/C scoring model by identifying patterns in high- and low-quality submissions</li>
          <li style={{ marginBottom: 8 }}>Improve geographic and project-type matching accuracy over time</li>
          <li style={{ marginBottom: 8 }}>Identify and suppress homeowner submission sources that consistently produce low-quality leads</li>
          <li>Provide contractors with performance insights to help improve their own conversion rates</li>
        </ul>
        <p>We are committed to transparency in this process. When significant changes to our scoring methodology result in changes to lead volume or eligibility criteria, we will communicate those changes to active contractors in advance.</p>
      </>
    ),
  },
  {
    title: '9. Updates to These Standards',
    content: (
      <>
        <p style={{ marginBottom: 12 }}>Red Brush may update these Lead Quality Standards as our platform evolves, as market conditions change, or as we identify opportunities to improve lead quality and contractor outcomes. When updates materially affect lead eligibility criteria, dispute grounds, or the distribution cap, we will notify active contractors by email at least fourteen (14) days before the changes take effect.</p>
        <p>The current version of these standards, along with the effective date, will always be available at redbrushpainting.com/legal. Questions about how a specific update may affect your account can be directed to <a href="mailto:info@redbrushpainting.com" style={{ color: 'var(--rb-brand)' }}>info@redbrushpainting.com</a>.</p>
      </>
    ),
  },
];

export default function LeadQualityStandardsPage() {
  return (
    <>
      <Helmet>
        <title>Lead Quality Standards — Red Brush</title>
        <meta name="description" content="Red Brush Lead Quality Standards — how we score, filter, and guarantee the quality of every lead delivered to painting contractors." />
        <link rel="canonical" href="https://redbrushpainting.com/legal/lead-quality-standards" />
        <meta property="og:title" content="Lead Quality Standards — Red Brush" />
        <meta property="og:description" content="Red Brush Lead Quality Standards — how we score, filter, and guarantee the quality of every lead delivered to painting contractors." />
        <meta property="og:url" content="https://redbrushpainting.com/legal/lead-quality-standards" />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content="https://redbrushpainting.com/assets/Red%20Brush%20Original-1.png" />
      </Helmet>
      <LegalLayout
        title="Lead Quality Standards"
        subtitle="How we score, filter, and guarantee the quality of every lead delivered to painting contractors."
        lastUpdated="January 1, 2025"
        sections={sections}
      />
    </>
  );
}
