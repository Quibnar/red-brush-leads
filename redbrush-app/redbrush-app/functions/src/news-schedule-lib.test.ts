import { describe, it, expect } from 'vitest';
import {
  approvalValid, checkChosenTime, nextOpenSlot, normalizeScheduleSettings, publishDecision, scheduleDefaults,
  tzOffsetMinutes, upcomingSlots, versionKey, zonedToUtc, WORKFLOW_FIELDS,
} from './news-schedule-lib';
import { IGNORED } from './article-history';

const art = { title: 'T', slug: 's', metaDescription: 'm', body: 'Body text', tags: ['a', 'b'], status: 'draft' };

describe('version fingerprint', () => {
  it('ignores key order, status, stamps and workflow fields', () => {
    const k = versionKey(art);
    expect(versionKey({ body: 'Body text', tags: ['a', 'b'], metaDescription: 'm', slug: 's', title: 'T' })).toBe(k);
    expect(versionKey({ ...art, status: 'published', updatedAtISO: 'x', approval: { versionKey: 'z' }, scheduledForISO: 'y' })).toBe(k);
    expect(versionKey({ ...art, heroImage: '', category: undefined })).toBe(k); // empty == missing
    expect(versionKey({ ...art, body: 'Body text\r\n'.trim() })).toBe(k);
  });
  it('changes with any reader-visible edit', () => {
    const k = versionKey(art);
    expect(versionKey({ ...art, body: 'Body text!' })).not.toBe(k);
    expect(versionKey({ ...art, tags: ['b', 'a'] })).not.toBe(k);
    expect(versionKey({ ...art, heroImage: 'https://x/y.jpg' })).not.toBe(k);
  });
  it('approval only counts for the exact version approved', () => {
    const approved = { ...art, approval: { versionKey: versionKey(art), approvedAtISO: 'x', approvedBy: 'e' } };
    expect(approvalValid(approved)).toBe(true);
    expect(approvalValid({ ...approved, body: 'edited' })).toBe(false);
    expect(approvalValid(art)).toBe(false);
  });
  it('workflow fields never create a revision (kept in sync with article-history)', () => {
    for (const f of WORKFLOW_FIELDS) expect(IGNORED.has(f)).toBe(true);
  });
});

describe('publish decision', () => {
  const approved = { ...art, approval: { versionKey: versionKey(art), approvedAtISO: 'x', approvedBy: 'e' } };
  it('publishes only an approved, unchanged, complete draft', () => {
    expect(publishDecision(approved, false)).toEqual({ action: 'publish' });
    expect(publishDecision({ ...approved, body: 'changed' }, false)).toMatchObject({ action: 'block', reason: expect.stringMatching(/edited after/) });
    expect(publishDecision(art, false)).toMatchObject({ action: 'block', reason: 'Not approved.' });
    expect(publishDecision(approved, true)).toMatchObject({ action: 'block', reason: expect.stringMatching(/slug/) });
    expect(publishDecision({ ...approved, status: 'published' }, false)).toEqual({ action: 'clear' });
    const empty = { ...art, metaDescription: '' };
    expect(publishDecision({ ...empty, approval: { versionKey: versionKey(empty) } }, false)).toMatchObject({ action: 'block', reason: expect.stringMatching(/meta/) });
  });
});

describe('time zones', () => {
  it('knows Pacific daylight and standard time', () => {
    expect(tzOffsetMinutes(Date.parse('2026-10-27T16:00:00Z'), 'America/Los_Angeles')).toBe(-420);
    expect(tzOffsetMinutes(Date.parse('2026-11-03T17:00:00Z'), 'America/Los_Angeles')).toBe(-480);
    expect(new Date(zonedToUtc(2026, 10, 27, 9, 0, 'America/Los_Angeles')).toISOString()).toBe('2026-10-27T16:00:00.000Z');
    expect(new Date(zonedToUtc(2026, 11, 3, 9, 0, 'America/Los_Angeles')).toISOString()).toBe('2026-11-03T17:00:00.000Z');
    expect(new Date(zonedToUtc(2026, 3, 10, 9, 0, 'America/Los_Angeles')).toISOString()).toBe('2026-03-10T16:00:00.000Z');
  });

  it('lists Tue/Thu 9am PT slots across the DST change', () => {
    const from = new Date('2026-10-26T12:00:00Z'); // Mon Oct 26
    expect(upcomingSlots(scheduleDefaults, from, 10)).toEqual([
      '2026-10-27T16:00:00.000Z', // Tue Oct 27, PDT
      '2026-10-29T16:00:00.000Z', // Thu Oct 29, PDT
      '2026-11-03T17:00:00.000Z', // Tue Nov 3, PST
      '2026-11-05T17:00:00.000Z', // Thu Nov 5, PST
    ]);
  });

  it('skips a slot that has passed today and slots already taken', () => {
    const from = new Date('2026-10-27T16:30:00Z'); // Tue 9:30am PT
    expect(upcomingSlots(scheduleDefaults, from, 3)[0]).toBe('2026-10-29T16:00:00.000Z');
    expect(nextOpenSlot(scheduleDefaults, from, ['2026-10-29T16:00:00.000Z'])).toBe('2026-11-03T17:00:00.000Z');
  });

  it('uses the local date, not the UTC date, late in the evening', () => {
    // Mon Oct 26, 8pm PT = Tue 03:00 UTC. Tue 9am PT is still ahead.
    expect(upcomingSlots(scheduleDefaults, new Date('2026-10-27T03:00:00Z'), 2)[0]).toBe('2026-10-27T16:00:00.000Z');
  });
});

describe('settings and chosen times', () => {
  it('normalizes settings', () => {
    expect(normalizeScheduleSettings(undefined)).toEqual(scheduleDefaults);
    expect(normalizeScheduleSettings({ enabled: false, days: [5, 1, 1, 9, 'x'], time: '7:00', timeZone: 'Mars/Base' }))
      .toEqual({ enabled: false, days: [1, 5], time: '09:00', timeZone: 'America/Los_Angeles' });
    expect(normalizeScheduleSettings({ days: [], time: '14:30', timeZone: 'America/New_York' }))
      .toEqual({ enabled: true, days: [2, 4], time: '14:30', timeZone: 'America/New_York' });
  });
  it('accepts only future times within a year', () => {
    const now = new Date('2026-10-04T00:00:00Z');
    expect(checkChosenTime('2026-10-05T16:00:00Z', now)).toEqual({ ok: true, iso: '2026-10-05T16:00:00.000Z' });
    expect(checkChosenTime('2026-10-03T16:00:00Z', now).ok).toBe(false);
    expect(checkChosenTime('2028-01-01T00:00:00Z', now).ok).toBe(false);
    expect(checkChosenTime('soon', now).ok).toBe(false);
  });
});
