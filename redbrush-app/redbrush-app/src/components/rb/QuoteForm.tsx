import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { submitLead } from '@/lib/api-client';
import { warmAppCheckWhenIdle } from '@/lib/app-check';
import { leadSchema, PROJECT_TYPES, TIMELINES, BUDGETS } from '@/shared/lead-schema';
import { getLeadSource, markFormSubmitted } from '@/lib/journey';
import { trackEvent, trackLeadConversion } from '@/lib/analytics';

/**
 * Compact single-screen quote form for landing pages (city/service hubs).
 * Reuses the exact /api/leads submit contract and Google Ads conversion
 * tracking as the contact funnel, so a lead from here is identical to one from
 * /contact (and attributes to the city via source.citySlug). It deliberately
 * does NOT reimplement the multi-step overlay — it's the low-friction inline
 * option right beneath the hero.
 */

const PROJECT_LABELS: Record<string, string> = {
  interior: 'Interior painting', exterior: 'Exterior painting', 'interior-exterior': 'Interior + Exterior',
  cabinets: 'Cabinet refinishing', 'deck-fence': 'Deck / Fence', commercial: 'Commercial', other: 'Other',
};
const TIMELINE_LABELS: Record<string, string> = {
  flexible: 'Flexible / just planning', asap: 'ASAP', '2-4-weeks': 'Within 2–4 weeks', '1-3-months': '1–3 months',
};
const BUDGET_LABELS: Record<string, string> = {
  'not-sure': 'Not sure yet', 'under-1k': 'Under $1,000', '1k-3k': '$1,000–$3,000',
  '3k-5k': '$3,000–$5,000', '5k-10k': '$5,000–$10,000', 'over-10k': 'Over $10,000',
};

type Fields = Record<string, string>;
const EMPTY: Fields = { firstName: '', lastName: '', phone: '', email: '', zipCode: '', projectType: '', timeline: '', budget: '', description: '' };

function fieldErrors(issues: { path: (string | number)[]; message: string }[]): Fields {
  const f: Fields = {};
  for (const i of issues) { const k = String(i.path[0] ?? ''); if (k && !f[k]) f[k] = i.message; }
  return f;
}

const ipt: React.CSSProperties = {
  font: 'inherit', fontSize: 15, padding: '11px 13px', border: '1px solid var(--line, #e8e0d6)',
  borderRadius: 8, background: '#fff', color: 'var(--ink, #262220)', width: '100%', boxSizing: 'border-box',
};
const lbl: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: '#3a2020', marginBottom: 6, display: 'block' };
const errStyle: React.CSSProperties = { color: '#b3261e', fontSize: 12, marginTop: 4 };

export default function QuoteForm({ citySlug, cityName, serviceSlug }: { citySlug?: string; cityName?: string; serviceSlug?: string }) {
  const navigate = useNavigate();
  const [data, setData] = useState<Fields>(EMPTY);
  const [errors, setErrors] = useState<Fields>({});
  const [status, setStatus] = useState<'idle' | 'submitting' | 'failed'>('idle');
  const [hp, setHp] = useState(''); // honeypot
  useEffect(() => { warmAppCheckWhenIdle(); }, []); // invisible bot check for the submit (see lib/app-check)

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setData((d) => ({ ...d, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const source = {
      ...getLeadSource(citySlug ? `/${citySlug}` : '/contact'),
      ...(citySlug ? { citySlug } : {}),
      ...(serviceSlug ? { serviceSlug } : {}),
    };
    const parsed = leadSchema.safeParse({ ...data, source });
    if (!parsed.success) { setErrors(fieldErrors(parsed.error.issues)); return; }
    setErrors({});
    setStatus('submitting');
    trackEvent('funnel_step_3', { form: 'city-inline', city: citySlug ?? '' });
    if (hp.trim() !== '') { navigate('/thank-you'); return; } // honeypot: silent accept
    const result = await submitLead(parsed.data);
    if (result.ok) {
      trackEvent('funnel_complete', { form: 'city-inline' });
      trackLeadConversion();
      markFormSubmitted();
      navigate('/thank-you');
      return;
    }
    if (result.kind === 'validation') { setErrors(result.fields as Fields); setStatus('idle'); return; }
    setStatus('failed');
  };

  const Err = ({ k }: { k: string }) => (errors[k] ? <div style={errStyle}>{errors[k]}</div> : null);

  return (
    <section id="get-quotes" style={{ padding: '56px 32px', background: 'var(--rb-tint)' }}>
      <div style={{ maxWidth: 680, margin: '0 auto', background: '#fff', border: '1px solid var(--line, #e8e0d6)', borderRadius: 16, padding: '32px 28px', boxShadow: '0 10px 30px rgba(30,16,16,0.06)' }}>
        <h2 style={{ fontSize: 24, color: '#1a0a0a', margin: '0 0 6px', fontFamily: 'var(--font-heading)' }}>
          Get your free {cityName || 'painting'} quotes
        </h2>
        <p style={{ fontSize: 14, color: '#6a5550', margin: '0 0 22px', fontFamily: 'var(--font-sans)' }}>
          Tell us about your project — up to 3–4 vetted local painters reach out. No spam, no obligation.
        </p>
        <form onSubmit={submit} noValidate>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <div><label style={lbl}>First name</label><input style={ipt} value={data.firstName} onChange={set('firstName')} autoComplete="given-name" /><Err k="firstName" /></div>
            <div><label style={lbl}>Last name</label><input style={ipt} value={data.lastName} onChange={set('lastName')} autoComplete="family-name" /><Err k="lastName" /></div>
            <div><label style={lbl}>Phone</label><input style={ipt} value={data.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" /><Err k="phone" /></div>
            <div><label style={lbl}>Email</label><input style={ipt} value={data.email} onChange={set('email')} inputMode="email" autoComplete="email" /><Err k="email" /></div>
            <div><label style={lbl}>ZIP code</label><input style={ipt} value={data.zipCode} onChange={set('zipCode')} inputMode="numeric" autoComplete="postal-code" /><Err k="zipCode" /></div>
            <div>
              <label style={lbl}>Project type</label>
              <select style={ipt} value={data.projectType} onChange={set('projectType')}>
                <option value="">Select…</option>
                {PROJECT_TYPES.map((p) => <option key={p} value={p}>{PROJECT_LABELS[p]}</option>)}
              </select><Err k="projectType" />
            </div>
            <div>
              <label style={lbl}>Timeline <span style={{ fontWeight: 400, color: '#9a8580' }}>(optional)</span></label>
              <select style={ipt} value={data.timeline} onChange={set('timeline')}>
                <option value="">Select…</option>
                {TIMELINES.map((t) => <option key={t} value={t}>{TIMELINE_LABELS[t]}</option>)}
              </select>
            </div>
            <div>
              <label style={lbl}>Budget <span style={{ fontWeight: 400, color: '#9a8580' }}>(optional)</span></label>
              <select style={ipt} value={data.budget} onChange={set('budget')}>
                <option value="">Select…</option>
                {BUDGETS.map((b) => <option key={b} value={b}>{BUDGET_LABELS[b]}</option>)}
              </select>
            </div>
          </div>
          <div style={{ marginTop: 16 }}>
            <label style={lbl}>Project details <span style={{ fontWeight: 400, color: '#9a8580' }}>(optional)</span></label>
            <textarea style={{ ...ipt, resize: 'vertical', minHeight: 72 }} value={data.description} onChange={set('description')} />
          </div>
          {/* Honeypot — hidden from humans; bots fill it and are silently dropped. */}
          <input type="text" tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }} aria-hidden="true" />
          {status === 'failed' && (
            <div style={{ marginTop: 14, background: '#fbeceb', border: '1px solid #f3cfcc', borderRadius: 8, padding: '10px 12px', fontSize: 14, color: '#7d1712' }}>
              Something went wrong sending your request. Please try again, or call (839) 888-2388.
            </div>
          )}
          <button type="submit" disabled={status === 'submitting'} style={{
            marginTop: 20, width: '100%', font: 'inherit', fontWeight: 700, fontSize: 16, padding: '14px 20px',
            borderRadius: 10, border: 'none', background: 'var(--rb-brand, #b3261e)', color: '#fff', cursor: 'pointer', opacity: status === 'submitting' ? 0.6 : 1,
          }}>
            {status === 'submitting' ? 'Sending…' : 'Get My Free Quotes →'}
          </button>
          <p style={{ fontSize: 12, color: '#9a8580', textAlign: 'center', margin: '12px 0 0', fontFamily: 'var(--font-sans)' }}>
            By submitting, you agree to be contacted by up to 4 local painters. We never sell your information.{' '}Protected by reCAPTCHA — Google's <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>Privacy Policy</a> and <a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>Terms</a> apply.
          </p>
        </form>
      </div>
    </section>
  );
}
