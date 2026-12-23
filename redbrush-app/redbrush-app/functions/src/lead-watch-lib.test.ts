import { describe, it, expect } from 'vitest';
import { dueAlerts, isBusinessHours, humanWait } from './lead-watch-lib';

const H = 3600e3;
const now = Date.parse('2026-11-23T18:00:00Z'); // 10:00 am Pacific

describe('dueAlerts', () => {
  it('alerts once after 2 hours, not before', () => {
    const leads = [
      { id: 'a', status: 'new', createdAtISO: new Date(now - 3 * H).toISOString() },
      { id: 'b', status: 'new', createdAtISO: new Date(now - 1 * H).toISOString() },
    ];
    expect(dueAlerts(leads, now).map((x) => [x.lead.id, x.kind])).toEqual([['a', 'first']]);
  });
  it('sends one reminder after 24 hours, then stops', () => {
    const base = { status: 'new', createdAtISO: new Date(now - 30 * H).toISOString(), staleAlertAtISO: 'x' };
    expect(dueAlerts([{ id: 'r', ...base }], now)[0].kind).toBe('reminder');
    expect(dueAlerts([{ id: 'r', ...base, staleReminderAtISO: 'y' }], now)).toEqual([]);
  });
  it('ignores contacted, test and undated leads', () => {
    const old = new Date(now - 5 * H).toISOString();
    expect(dueAlerts([
      { id: 'c', status: 'contacted', createdAtISO: old },
      { id: 't', status: 'new', createdAtISO: old, flags: { test: true } },
      { id: 'u', status: 'new' },
    ], now)).toEqual([]);
  });
  it('skips out-of-area leads but still alerts in-area and unknown ones', () => {
    const old = new Date(now - 5 * H).toISOString();
    expect(dueAlerts([
      { id: 'o', status: 'new', createdAtISO: old, area: { status: 'out' } },
      { id: 'i', status: 'new', createdAtISO: old, area: { status: 'in' } },
      { id: 'k', status: 'new', createdAtISO: old, area: { status: 'unknown' } },
    ], now).map((x) => x.lead.id).sort()).toEqual(['i', 'k']);
  });
  it('skips leads held for review as likely junk', () => {
    const old = new Date(now - 5 * H).toISOString();
    expect(dueAlerts([
      { id: 'h', status: 'new', createdAtISO: old, stage: 'needs-review' },
      { id: 'm', status: 'new', createdAtISO: old, stage: 'matched' },
    ], now).map((x) => x.lead.id)).toEqual(['m']);
  });
  it('lists the longest-waiting lead first', () => {
    const leads = [
      { id: 'x', status: 'new', createdAtISO: new Date(now - 3 * H).toISOString() },
      { id: 'y', status: 'new', createdAtISO: new Date(now - 9 * H).toISOString() },
    ];
    expect(dueAlerts(leads, now).map((d) => d.lead.id)).toEqual(['y', 'x']);
  });
});

describe('dueAlerts sinceMs', () => {
  it('skips leads created before the alarm started', () => {
    const leads = [{ id: 'old', status: 'new', createdAtISO: new Date(now - 40 * H).toISOString() }];
    expect(dueAlerts(leads, now, { sinceMs: now - 10 * H })).toEqual([]);
  });
});

describe('isBusinessHours / humanWait', () => {
  it('uses Pacific time, 8 am to 8 pm', () => {
    expect(isBusinessHours(now)).toBe(true);                                // 10 am PT
    expect(isBusinessHours(Date.parse('2026-11-23T07:00:00Z'))).toBe(false); // 11 pm PT
  });
  it('formats waits', () => {
    expect(humanWait(3 * H)).toBe('3 h');
    expect(humanWait(28 * H)).toBe('1 d 4 h');
  });
});
