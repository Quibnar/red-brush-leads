import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  verifyMetaSignature, extractLeadgenChanges, mapMetaLead, mapProjectType, mapTimeline, sweepSinceUnix,
} from './meta-lead-lib';
import { leadSchema } from './lead-schema';

const SECRET = 'app-secret';
const sign = (body: string) => 'sha256=' + createHmac('sha256', SECRET).update(body).digest('hex');

describe('verifyMetaSignature', () => {
  const body = JSON.stringify({ object: 'page', entry: [] });
  it('accepts a correct signature', () => expect(verifyMetaSignature(body, sign(body), SECRET)).toBe(true));
  it('rejects a tampered body', () => expect(verifyMetaSignature(body + ' ', sign(body), SECRET)).toBe(false));
  it('rejects missing / malformed headers', () => {
    expect(verifyMetaSignature(body, undefined, SECRET)).toBe(false);
    expect(verifyMetaSignature(body, 'sha1=abc', SECRET)).toBe(false);
    expect(verifyMetaSignature(body, 'sha256=zz', SECRET)).toBe(false);
  });
  it('rejects when no secret is configured', () => expect(verifyMetaSignature(body, sign(body), '')).toBe(false));
});

describe('extractLeadgenChanges', () => {
  it('pulls leadgen changes and ignores other fields/objects', () => {
    const changes = extractLeadgenChanges({
      object: 'page',
      entry: [{
        id: '1377097848822087',
        changes: [
          { field: 'leadgen', value: { leadgen_id: '444', page_id: '1377097848822087', form_id: '555', ad_id: '666', created_time: 1762100000 } },
          { field: 'feed', value: { item: 'post' } },
          { field: 'leadgen', value: { leadgen_id: 'not-a-number' } },
        ],
      }],
    });
    expect(changes).toEqual([{ leadgenId: '444', pageId: '1377097848822087', formId: '555', adId: '666', createdTime: 1762100000 }]);
    expect(extractLeadgenChanges({ object: 'user', entry: [] })).toEqual([]);
    expect(extractLeadgenChanges(null)).toEqual([]);
  });
});

describe('answer mapping', () => {
  it('maps the approved form options', () => {
    expect(mapProjectType('Interior')).toBe('interior');
    expect(mapProjectType('exterior')).toBe('exterior');
    expect(mapProjectType('Cabinets')).toBe('cabinets');
    expect(mapProjectType('Other')).toBe('other');
    expect(mapProjectType('interior_and_exterior')).toBe('interior-exterior');
    expect(mapTimeline('ASAP')).toBe('asap');
    expect(mapTimeline('2–4 weeks')).toBe('2-4-weeks');
    expect(mapTimeline('2-4_weeks')).toBe('2-4-weeks');
    expect(mapTimeline('Just planning')).toBe('flexible');
    expect(mapTimeline('')).toBe('');
  });
});

describe('mapMetaLead', () => {
  const graph = {
    id: '444',
    form_id: '555',
    platform: 'ig',
    is_organic: false,
    campaign_name: 'RB Leads – Sacramento',
    ad_name: 'Before/After 1',
    field_data: [
      { name: 'full_name', values: ['Pat Q Tester'] },
      { name: 'phone_number', values: ['+19165550100'] },
      { name: 'email', values: ['pat@example.com'] },
      { name: 'what_do_you_need_painted?', values: ['Exterior'] },
      { name: 'when_do_you_want_it_done?', values: ['ASAP'] },
      { name: 'zip_code', values: ['95661'] },
      { name: 'anything_else?', values: ['Two-story stucco'] },
    ],
  };

  it('produces a lead that passes the website lead schema', () => {
    const { lead, isTest } = mapMetaLead(graph);
    expect(isTest).toBe(false);
    expect(lead).toMatchObject({
      firstName: 'Pat', lastName: 'Q Tester', phone: '+19165550100', email: 'pat@example.com',
      zipCode: '95661', projectType: 'exterior', timeline: 'asap',
    });
    expect(lead.description).toBe('anything else?: Two-story stucco');
    expect(lead.source?.utm).toMatchObject({ utm_source: 'instagram', utm_medium: 'paid-social', utm_campaign: 'RB Leads – Sacramento' });
    expect(leadSchema.safeParse(lead).success).toBe(true);
  });

  it('handles a custom "ZIP code" question and a single-word name', () => {
    const { lead } = mapMetaLead({
      id: '1',
      field_data: [
        { name: 'full_name', values: ['Cher'] },
        { name: 'zip_code?', values: ['Roseville 95678'] },
      ],
    });
    expect(lead.firstName).toBe('Cher');
    expect(lead.lastName).toBe('Lead');
    expect(lead.zipCode).toBe('95678');
  });

  it('flags Lead Ads Testing Tool leads and forces project type "other"', () => {
    const { lead, isTest } = mapMetaLead({
      id: '2',
      field_data: [
        { name: 'full_name', values: ['<test lead: dummy data for full_name>'] },
        { name: 'what_do_you_need_painted?', values: ['<test lead: dummy data for what_do_you_need_painted?>'] },
      ],
    });
    expect(isTest).toBe(true);
    expect(lead.projectType).toBe('other');
  });
});

describe('sweepSinceUnix', () => {
  const now = Date.UTC(2026, 10, 23, 16, 0, 0);
  it('first run looks back only 2 hours (no re-alerting old leads)', () => {
    expect(sweepSinceUnix(null, now)).toBe(Math.floor((now - 2 * 3600e3) / 1000));
  });
  it('overlaps the previous run by 30 minutes', () => {
    const last = now - 15 * 60e3;
    expect(sweepSinceUnix(last, now)).toBe(Math.floor((last - 30 * 60e3) / 1000));
  });
  it('never looks back more than 48 hours after a long outage', () => {
    expect(sweepSinceUnix(now - 10 * 86400e3, now)).toBe(Math.floor((now - 48 * 3600e3) / 1000));
  });
});
