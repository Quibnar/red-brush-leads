import { describe, it, expect } from 'vitest';
import { metaLeadId, stagesToSend, eventTimeFor, buildEventsBody, markerId, MAX_EVENT_AGE_S } from './meta-crm-lib';

const meta = (o: Record<string, unknown> = {}) => ({ channel: 'meta', status: 'new', meta: { leadgenId: '1234567890123456789' }, ...o });

describe('metaLeadId', () => {
  it('returns the id for a real Meta lead', () => expect(metaLeadId(meta())).toBe('1234567890123456789'));
  it('ignores website leads, test leads and bad ids', () => {
    expect(metaLeadId({ channel: 'web', meta: { leadgenId: '1234567890123' } })).toBeNull();
    expect(metaLeadId(meta({ flags: { test: true } }))).toBeNull();
    expect(metaLeadId(meta({ meta: { leadgenId: 'abc' } }))).toBeNull();
    expect(metaLeadId(undefined)).toBeNull();
  });
});

describe('test leads and markers', () => {
  it('test leads count only when allowed', () => {
    const t = meta({ flags: { test: true } });
    expect(stagesToSend(undefined, t)).toEqual([]);
    expect(stagesToSend(undefined, t, true)).toEqual(['Lead']);
    expect(metaLeadId(t, true)).toBe('1234567890123456789');
  });
  it('test-mode markers never collide with live ones', () => {
    expect(markerId('123', 'Lead', false)).toBe('123_Lead');
    expect(markerId('123', 'Lead', true)).toBe('123_Lead_test');
  });
});

describe('stagesToSend', () => {
  it('new lead → Lead', () => expect(stagesToSend(undefined, meta())).toEqual(['Lead']));
  it('new → contacted → Contacted', () => expect(stagesToSend(meta(), meta({ status: 'contacted' }))).toEqual(['Contacted']));
  it('skipped stages are filled in', () => expect(stagesToSend(meta(), meta({ status: 'won' }))).toEqual(['Contacted', 'Reached', 'Quoted', 'Won']));
  it('contacted → reached → Reached', () => expect(stagesToSend(meta({ status: 'contacted' }), meta({ status: 'reached' }))).toEqual(['Reached']));
  it('new → quoted fills Contacted and Reached', () => expect(stagesToSend(meta(), meta({ status: 'quoted' }))).toEqual(['Contacted', 'Reached', 'Quoted']));
  it('no status change → nothing', () => expect(stagesToSend(meta({ status: 'quoted' }), meta({ status: 'quoted' }))).toEqual([]));
  it('moving backwards or to lost sends nothing', () => {
    expect(stagesToSend(meta({ status: 'quoted' }), meta({ status: 'contacted' }))).toEqual([]);
    expect(stagesToSend(meta({ status: 'reached' }), meta({ status: 'contacted' }))).toEqual([]);
    expect(stagesToSend(meta({ status: 'contacted' }), meta({ status: 'lost' }))).toEqual([]);
  });
  it('a lead created as lost still records Lead', () => expect(stagesToSend(undefined, meta({ status: 'lost' }))).toEqual(['Lead']));
  it('deletes and non-Meta leads send nothing', () => {
    expect(stagesToSend(meta(), undefined)).toEqual([]);
    expect(stagesToSend(undefined, { channel: 'web', status: 'won' })).toEqual([]);
  });
});

describe('eventTimeFor', () => {
  const now = 1_800_000_000;
  it('uses Meta created_time for Lead when recent', () => {
    const iso = new Date((now - 3600) * 1000).toISOString();
    expect(eventTimeFor('Lead', meta({ meta: { leadgenId: '1234567890', metaCreatedTime: iso } }), now)).toBe(now - 3600);
  });
  it('falls back to now when too old, missing, or for later stages', () => {
    const old = new Date((now - MAX_EVENT_AGE_S - 10) * 1000).toISOString();
    expect(eventTimeFor('Lead', meta({ meta: { leadgenId: '1234567890', metaCreatedTime: old } }), now)).toBe(now);
    expect(eventTimeFor('Lead', meta(), now)).toBe(now);
    expect(eventTimeFor('Won', meta(), now)).toBe(now);
  });
});

describe('buildEventsBody', () => {
  it('writes the lead id as an exact JSON number in the Conversion Leads shape', () => {
    const body = buildEventsBody([{ leadId: '1234567890123456789', eventName: 'Quoted', eventTime: 1 }]);
    expect(body).toContain('"lead_id":1234567890123456789');
    const parsed = JSON.parse(body);
    expect(parsed.data[0]).toMatchObject({
      event_name: 'Quoted', event_time: 1, action_source: 'system_generated',
      custom_data: { event_source: 'crm', lead_event_source: 'Red Brush CRM' },
    });
    expect(parsed.test_event_code).toBeUndefined();
  });
  it('adds test_event_code when given and rejects bad ids', () => {
    expect(JSON.parse(buildEventsBody([{ leadId: '1234567890', eventName: 'Lead', eventTime: 1 }], 'TEST123')).test_event_code).toBe('TEST123');
    expect(() => buildEventsBody([{ leadId: '12"3', eventName: 'Lead', eventTime: 1 }])).toThrow();
  });
});

describe('Disqualified (lead quality)', () => {
  const dq = (o: Record<string, unknown> = {}) => meta({ quality: { disqualified: true }, ...o });
  it('a junk lead sends Lead and Disqualified on create', () => expect(stagesToSend(undefined, dq())).toEqual(['Lead', 'Disqualified']));
  it('Disqualified is sent once, not on later writes', () => {
    expect(stagesToSend(dq(), dq())).toEqual([]);
    expect(stagesToSend(dq(), dq({ status: 'contacted' }))).toEqual(['Contacted']);
  });
  it('marking an existing lead junk later sends just Disqualified', () => expect(stagesToSend(meta(), dq())).toEqual(['Disqualified']));
  it('good or unscored leads never send it', () => {
    expect(stagesToSend(undefined, meta({ quality: { disqualified: false } }))).toEqual(['Lead']);
    expect(stagesToSend(undefined, meta({ quality: null }))).toEqual(['Lead']);
  });
  it('test leads stay out unless allowed', () => expect(stagesToSend(undefined, dq({ flags: { test: true } }))).toEqual([]));
});
