import { describe, it, expect } from 'vitest';
import { assessLead, isFakeUsPhone, usPhoneDigits, areaAnswer, qualityPrefix, type QualityInput } from './lead-quality';

const good: QualityInput = {
  phone: '(916) 482-7731', email: 'pat.homeowner@gmail.com', firstName: 'Pat', lastName: 'Rivera',
  areaStatus: 'in', platform: 'fb', duplicateCount: 0,
};
const q = (o: Partial<QualityInput> = {}) => assessLead({ ...good, ...o });

describe('phone checks', () => {
  it('accepts normal US numbers in any format', () => {
    for (const p of ['916-482-7731', '+1 916 482 7731', '19164827731', '(279) 555-2210']) expect(isFakeUsPhone(p)).toBe(false);
  });
  it('rejects impossible or fake numbers', () => {
    for (const p of ['', '12345', '0164827731', '9161827731', '9115551234', '9165550123', '1111111111', '1234567890', '9876543210', '2222222223', '+44 20 7946 0958']) {
      expect(isFakeUsPhone(p), p).toBe(true);
    }
  });
  it('normalizes to 10 digits', () => {
    expect(usPhoneDigits('+1 (916) 482-7731')).toBe('9164827731');
    expect(usPhoneDigits('482-7731')).toBeNull();
  });
});

describe('areaAnswer', () => {
  it('reads the Higher Intent area question', () => {
    expect(areaAnswer({ 'is_the_home_within_about_30_miles_of_sacramento?': 'No' })).toBe('no');
    expect(areaAnswer({ 'is_the_home_within_about_30_miles_of_sacramento?': 'Yes' })).toBe('yes');
    expect(areaAnswer({ 'what_do_you_need_painted?': 'Interior' })).toBeNull();
    expect(areaAnswer(undefined)).toBeNull();
  });
});

describe('assessLead', () => {
  it('a normal lead is good with no reasons', () => {
    expect(q()).toMatchObject({ score: 100, tier: 'good', disqualified: false, reasons: [] });
  });
  it('missing email costs nothing (it is optional on the form)', () => expect(q({ email: '' }).tier).toBe('good'));
  it('test leads are never scored', () => expect(q({ isTest: true, phone: '1' })).toMatchObject({ tier: 'test', disqualified: false }));

  it('a fake phone is junk and disqualified', () => {
    const r = q({ phone: '1234567890' });
    expect(r.tier).toBe('junk');
    expect(r.disqualified).toBe(true);
    expect(r.reasons[0]).toBe('phone-invalid');
  });
  it('out of area is junk and disqualified', () => expect(q({ areaStatus: 'out' })).toMatchObject({ tier: 'junk', disqualified: true, reasons: ['out-of-area'] }));
  it('answering No to the area question is junk', () => expect(q({ answers: { within_30_miles_of_sacramento: 'No' } }).tier).toBe('junk'));
  it('Twilio "invalid" line is junk; VoIP is a small penalty', () => {
    expect(q({ lineType: 'invalid' }).tier).toBe('junk');
    expect(q({ lineType: 'nonFixedVoip' })).toMatchObject({ tier: 'good', score: 85 });
  });

  it('Audience Network alone → still good, flagged', () => expect(q({ platform: 'an' })).toMatchObject({ tier: 'good', score: 75, reasons: ['audience-network'] }));
  it('duplicate alone → good at the edge, flagged', () => expect(q({ duplicateCount: 1 })).toMatchObject({ tier: 'good', score: 70, reasons: ['duplicate'] }));
  it('Audience Network + duplicate → review at the edge', () => expect(q({ platform: 'an', duplicateCount: 2 })).toMatchObject({ score: 45, tier: 'review' }));
  it('stacked soft signals become junk', () => {
    const r = q({ platform: 'an', duplicateCount: 1, firstName: 'asdf', lastName: '' });
    expect(r.score).toBe(25);
    expect(r).toMatchObject({ tier: 'junk', disqualified: true });
  });
  it('junk names and bad emails are flagged', () => {
    expect(q({ firstName: 'Test', lastName: 'Lead' }).reasons).toContain('name-junk');
    expect(q({ firstName: 'John123' }).reasons).toContain('name-junk');
    expect(q({ email: 'x@mailinator.com' }).reasons).toContain('email-disposable');
    expect(q({ email: 'not-an-email' }).reasons).toContain('email-invalid');
  });
  it('no ZIP is a small penalty, not a disqualification', () => expect(q({ areaStatus: 'unknown' })).toMatchObject({ tier: 'good', score: 90 }));
  it('hard fails are listed first', () => expect(q({ platform: 'an', phone: '1111111111' }).reasons).toEqual(['phone-invalid', 'audience-network']));
});

describe('qualityPrefix', () => {
  it('is empty for clean, test and out-of-area-only leads', () => {
    expect(qualityPrefix(q())).toBe('');
    expect(qualityPrefix(q({ isTest: true }))).toBe('');
    expect(qualityPrefix(q({ areaStatus: 'out' }))).toBe('');
    expect(qualityPrefix(null)).toBe('');
  });
  it('labels review and junk leads in plain words', () => {
    expect(qualityPrefix(q({ platform: 'an' }))).toBe('⚠ Heads-up (came from Audience Network (outside Facebook/Instagram)) — ');
    expect(qualityPrefix(q({ platform: 'an', duplicateCount: 1 }))).toMatch(/^⚠ Needs review \(came from Audience Network.*; same phone as an earlier lead\) — $/);
    expect(qualityPrefix(q({ phone: '1234567890' }))).toMatch(/^⚠ Likely junk \(phone number is not a real US number\) — $/);
  });
});
