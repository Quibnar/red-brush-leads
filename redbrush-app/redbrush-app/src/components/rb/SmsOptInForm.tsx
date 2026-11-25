import { useState, type FormEvent } from 'react';

/**
 * Live web opt-in for Red Brush staff SMS alerts (A2P 10DLC evidence).
 * Posts to /api/sms-optin. The consent checkbox is never pre-checked.
 */
export const SMS_OPTIN_CONSENT_TEXT =
  'By checking this box and submitting, I agree to receive recurring automated text message alerts from Red Brush ' +
  'about new quote requests at the mobile number provided. Msg frequency varies. Msg & data rates may apply. ' +
  'Reply HELP for help, STOP to opt out. Consent is not a condition of any purchase or employment.';

const label = { display: 'block', fontSize: 14, fontWeight: 600, marginBottom: 6 } as const;
const input = { width: '100%', padding: '10px 12px', fontSize: 16, border: '1px solid #d9c4c4', borderRadius: 8, boxSizing: 'border-box' } as const;
const err = { color: '#b3261e', fontSize: 13, marginTop: 4 } as const;

export default function SmsOptInForm() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [hp, setHp] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const f: Record<string, string> = {};
    if (name.trim().length < 2) f.name = 'Please enter your name.';
    if (phone.replace(/\D/g, '').length < 10) f.phone = 'Please enter a valid US mobile number.';
    if (!consent) f.consent = 'Please check the box to agree to receive alert texts.';
    setFields(f);
    if (Object.keys(f).length) return;
    setState('sending');
    try {
      const res = await fetch('/api/sms-optin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, consent, rb_hp: hp }),
      });
      if (res.ok) { setState('done'); return; }
      if (res.status === 400) {
        const body = await res.json().catch(() => null) as { fields?: Record<string, string> } | null;
        if (body?.fields) { setFields(body.fields); setState('idle'); return; }
      }
      setState('error');
    } catch {
      setState('error');
    }
  }

  if (state === 'done') {
    return (
      <div role="status" style={{ border: '2px solid #2e7d32', borderRadius: 10, padding: '18px 20px', background: '#f3faf3' }}>
        <p style={{ margin: 0, fontWeight: 700 }}>You're signed up.</p>
        <p style={{ margin: '8px 0 0' }}>You'll receive a confirmation text: "Red Brush staff alerts: You're subscribed to new quote request alerts. Msg frequency varies. Msg &amp; data rates may apply. Reply HELP for help, STOP to opt out." Alerts start once a Red Brush admin confirms you're on the team.</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Sign up for Red Brush staff SMS alerts"
      style={{ border: '2px solid #c0392b', borderRadius: 10, padding: '20px', background: '#fdf6f6', marginBottom: 16 }}>
      <p style={{ margin: '0 0 14px', fontWeight: 700, fontSize: 17 }}>Sign up for Red Brush staff alerts (team members only)</p>
      <div style={{ marginBottom: 14 }}>
        <label htmlFor="sms-name" style={label}>Full name</label>
        <input id="sms-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} style={input} />
        {fields.name && <div style={err}>{fields.name}</div>}
      </div>
      <div style={{ marginBottom: 14 }}>
        <label htmlFor="sms-phone" style={label}>Mobile number</label>
        <input id="sms-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(916) 555-0123" value={phone} onChange={(e) => setPhone(e.target.value)} style={input} />
        {fields.phone && <div style={err}>{fields.phone}</div>}
      </div>
      <div style={{ position: 'absolute', left: -9999 }} aria-hidden="true">
        <label>Leave blank<input tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} /></label>
      </div>
      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14, lineHeight: 1.5, marginBottom: 6 }}>
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 4, width: 18, height: 18, flexShrink: 0 }} />
        <span>{SMS_OPTIN_CONSENT_TEXT} See our <a href="/legal/privacy-policy">Privacy Policy</a> and <a href="/legal/terms-of-service">Terms of Service</a>.</span>
      </label>
      {fields.consent && <div style={err}>{fields.consent}</div>}
      <button type="submit" disabled={state === 'sending'}
        style={{ marginTop: 14, background: '#c0392b', color: '#fff', border: 0, borderRadius: 8, padding: '12px 22px', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
        {state === 'sending' ? 'Signing up…' : 'Sign up for alerts'}
      </button>
      {state === 'error' && <div style={err}>Something went wrong. Please try again, or text START to (839) 888-2388.</div>}
    </form>
  );
}
