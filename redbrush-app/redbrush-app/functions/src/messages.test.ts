import { describe, it, expect } from 'vitest';
import { leadSchema, zodErrorToFields } from './lead-schema';
import { buildLeadEmail, buildConfirmationEmail, buildLeadSms, buildHomeownerSms, buildLeadTelegram, type LeadRecord } from './messages';
import { escapeHtml, headerSafe, smsSafe } from './util';

const validBody = {
  firstName: 'Pat',
  lastName: 'Tester',
  phone: '(916) 555-0100',
  email: 'pat@example.com',
  zipCode: '95814',
  projectType: 'interior',
  timeline: 'asap',
  budget: '1k-3k',
  description: 'Two rooms.',
};

const record = (over: Partial<LeadRecord> = {}): LeadRecord => ({
  ...(leadSchema.parse(validBody) as LeadRecord),
  id: 'ABC123',
  createdAtISO: '2026-07-28T12:00:00.000Z',
  ...over,
});

describe('lead schema', () => {
  it('accepts a valid body', () => {
    expect(leadSchema.safeParse(validBody).success).toBe(true);
  });
  it('accepts empty optional timeline/budget/description', () => {
    const r = leadSchema.safeParse({ ...validBody, timeline: '', budget: '', description: '' });
    expect(r.success).toBe(true);
  });
  it('rejects a bad email and reports the field', () => {
    const r = leadSchema.safeParse({ ...validBody, email: 'nope' });
    expect(r.success).toBe(false);
    if (!r.success) expect(zodErrorToFields(r.error).email).toMatch(/valid email/);
  });
  it('rejects a bad zip and a bad project type', () => {
    expect(leadSchema.safeParse({ ...validBody, zipCode: '9x' }).success).toBe(false);
    expect(leadSchema.safeParse({ ...validBody, projectType: 'roofing' }).success).toBe(false);
  });
  it('ignores unknown keys like the honeypot', () => {
    const r = leadSchema.safeParse({ ...validBody, rb_hp: 'bot' });
    expect(r.success).toBe(true);
    if (r.success) expect('rb_hp' in r.data).toBe(false);
  });
});

describe('escaping (audit H3)', () => {
  it('escapes HTML in email body values', () => {
    const mail = buildLeadEmail(record({ description: '<script>alert(1)</script>', firstName: 'A&B' } as any));
    expect(mail.html).not.toContain('<script>alert');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).toContain('A&amp;B');
  });
  it('strips CR/LF from the subject line', () => {
    const mail = buildLeadEmail(record({ lastName: 'X\r\nBcc: evil@x.com' } as any));
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });
  it('helpers behave', () => {
    expect(escapeHtml(`<b>"'&`)).toBe('&lt;b&gt;&quot;&#39;&amp;');
    expect(headerSafe('a\r\nb')).toBe('a b');
    expect(smsSafe('x'.repeat(60), 10)).toHaveLength(10);
  });
});

describe('sms builder (team alert)', () => {
  it('includes the request details and admin deep link, with injected newlines collapsed', () => {
    const sms = buildLeadSms(record({ description: 'line1\nline2 extra' }), 'https://redbrushpainting.com/');
    expect(sms).toContain('/admin/leads/ABC123');
    expect(sms).toContain('Pat Tester');
    expect(sms).toContain('pat@example.com');
    expect(sms).toContain('95814');
    expect(sms).toContain('Notes: line1 line2 extra');
    // Only the builder's own line breaks — the description can't add lines.
    expect(sms.split('\n').length).toBe(7);
  });
});

describe('homeowner sms', () => {
  it('carries the brand, first name and opt-out', () => {
    const sms = buildHomeownerSms(record());
    expect(sms).toMatch(/^Red Brush:/);
    expect(sms).toContain('Pat');
    expect(sms).toContain('STOP to opt out');
    expect(sms).toContain('Msg & data rates may apply');
  });
});

describe('confirmation email', () => {
  it('addresses the homeowner by first name', () => {
    const c = buildConfirmationEmail(record());
    expect(c.html).toContain('Hi Pat');
    expect(c.subject).toMatch(/request/i);
  });
});

describe('buildLeadTelegram', () => {
  it('builds escaped HTML with details and an admin deep link', () => {
    const t = buildLeadTelegram(record({ description: '<b>two</b>\nrooms & hall' }), 'https://redbrushpainting.com/');
    expect(t.html).toMatch(/^<b>New quote request: /);
    expect(t.html).toContain('Notes: &lt;b&gt;two&lt;/b&gt; rooms &amp; hall');
    expect(t.html).not.toContain('<b>two</b>');
    expect(t.url).toMatch(/^https:\/\/redbrushpainting\.com\/admin\/leads\/.+/);
  });
});
