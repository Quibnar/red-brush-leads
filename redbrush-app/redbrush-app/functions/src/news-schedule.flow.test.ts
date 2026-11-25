import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { DB, firestore, FieldValue, reset } from '../test/fake-admin';
import { versionKey } from './news-schedule-lib';

vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => firestore, FieldValue }));

type Callable = { run: (req: unknown) => Promise<unknown> };
type Sched = { run: (ev?: unknown) => Promise<void> };
type Trigger = { run: (ev: unknown) => Promise<void> };
let ns: { newsScheduler: Callable; newsPublisher: Sched; newsApprovalGuard: Trigger };
const admin = { auth: { uid: 'u1', token: { role: 'admin', email: 'ed@test' } } };
const call = (data: Record<string, unknown>, who: unknown = admin) => ns.newsScheduler.run({ data, ...(who as object), rawRequest: {} });

beforeAll(async () => { ns = (await import('./news-schedule')) as unknown as typeof ns; });

const draft = { title: 'Exterior timing', slug: 'exterior-timing', metaDescription: 'When to paint.', body: 'Full body.', status: 'draft', tags: ['exterior'] };
type Art = Record<string, unknown> & { approval?: { versionKey: string }; scheduledForISO?: string; publishBlocked?: { reason: string }; approvalCleared?: { reason: string } };
const A = (id: string) => DB.articles[id] as Art;

beforeEach(() => {
  reset();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-26T19:00:00Z')); // Mon Oct 26, noon PT
  DB.articles = { art00001: { ...draft }, art00002: { ...draft, slug: 'other', title: 'Other' }, live0001: { ...draft, slug: 'live-one', status: 'published', publishedAtISO: '2026-09-01T00:00:00Z' } };
});
afterEach(() => { vi.useRealTimers(); });

describe('approval and scheduling', () => {
  it('refuses non-admins', async () => {
    await expect(call({ action: 'calendar' }, { auth: { uid: 'x', token: { role: 'painter' } } })).rejects.toThrow(/Admin access/);
  });

  it('approves the saved version into the next open slot, one article per slot', async () => {
    const r1 = await call({ action: 'approve', articleId: 'art00001', when: 'next' }) as { scheduledForISO: string };
    expect(r1.scheduledForISO).toBe('2026-10-27T16:00:00.000Z'); // Tue 9am PDT
    expect(A('art00001').approval!.versionKey).toBe(versionKey(draft));
    const r2 = await call({ action: 'approve', articleId: 'art00002', when: 'next' }) as { scheduledForISO: string };
    expect(r2.scheduledForISO).toBe('2026-10-29T16:00:00.000Z'); // Thu
    // Content untouched by approving.
    expect(A('art00001').body).toBe('Full body.');
    expect(A('art00001').status).toBe('draft');
  });

  it('accepts a chosen time, refuses the past, incomplete or published articles', async () => {
    await call({ action: 'approve', articleId: 'art00001', when: '2026-11-02T18:30:00Z' });
    expect(A('art00001').scheduledForISO).toBe('2026-11-02T18:30:00.000Z');
    await expect(call({ action: 'approve', articleId: 'art00002', when: '2026-10-01T00:00:00Z' })).rejects.toThrow(/past/);
    await expect(call({ action: 'approve', articleId: 'live0001' })).rejects.toThrow(/already published/);
    DB.articles.art00003 = { ...draft, slug: 'x', metaDescription: '' };
    await expect(call({ action: 'approve', articleId: 'art00003' })).rejects.toThrow(/meta description/);
    DB.articles.art00004 = { ...draft, slug: 'live-one' };
    await expect(call({ action: 'approve', articleId: 'art00004' })).rejects.toThrow(/same URL slug/);
  });

  it('refuses to approve if a newer version was saved since the page loaded it', async () => {
    DB.articles.art00001.updatedAtISO = '2026-10-26T18:00:00Z';
    await expect(call({ action: 'approve', articleId: 'art00001', expectUpdatedAtISO: '2026-10-26T17:00:00Z' })).rejects.toThrow(/saved again/);
    await call({ action: 'approve', articleId: 'art00001', expectUpdatedAtISO: '2026-10-26T18:00:00Z' });
    expect(A('art00001').approval).toBeTruthy();
  });

  it('unschedules, reschedules and revokes', async () => {
    await call({ action: 'approve', articleId: 'art00001', when: 'none' });
    expect(A('art00001').scheduledForISO).toBeUndefined();
    expect(A('art00001').approval).toBeTruthy();
    await call({ action: 'schedule', articleId: 'art00001', when: 'next' });
    expect(A('art00001').scheduledForISO).toBe('2026-10-27T16:00:00.000Z');
    await call({ action: 'unschedule', articleId: 'art00001' });
    expect(A('art00001').scheduledForISO).toBeUndefined();
    await call({ action: 'revoke', articleId: 'art00001' });
    expect(A('art00001').approval).toBeUndefined();
    await expect(call({ action: 'schedule', articleId: 'art00001' })).rejects.toThrow(/Approve the current version/);
  });

  it('saves settings and shows the calendar', async () => {
    const s = await call({ action: 'saveSettings', settings: { days: [1], time: '10:15', enabled: true } }) as { settings: { days: number[] } };
    expect(s.settings.days).toEqual([1]);
    const c = await call({ action: 'calendar' }) as { slots: string[]; nextOpen: string };
    expect(c.slots[0]).toBe('2026-11-02T18:15:00.000Z'); // Mon Nov 2 10:15 PST (today's slot already passed)
    expect(c.nextOpen).toBe(c.slots[0]);
  });
});

describe('publisher', () => {
  it('publishes an approved article when its time comes — not before', async () => {
    await call({ action: 'approve', articleId: 'art00001', when: 'next' });
    await ns.newsPublisher.run();
    expect(A('art00001').status).toBe('draft');
    vi.setSystemTime(new Date('2026-10-27T16:05:00Z'));
    await ns.newsPublisher.run();
    expect(A('art00001')).toMatchObject({ status: 'published', publishedAtISO: '2026-10-27T16:05:00.000Z', publishedBy: 'timer' });
    expect(A('art00001').scheduledForISO).toBeUndefined();
    expect(A('art00001').body).toBe('Full body.');
  });

  it('holds back an article edited after approval', async () => {
    await call({ action: 'approve', articleId: 'art00001', when: 'next' });
    A('art00001').body = 'Edited after approval, never reviewed.';
    vi.setSystemTime(new Date('2026-10-27T16:05:00Z'));
    await ns.newsPublisher.run();
    expect(A('art00001').status).toBe('draft');
    expect(A('art00001').publishBlocked!.reason).toMatch(/edited after/);
    expect(A('art00001').scheduledForISO).toBeUndefined();
  });

  it('does nothing while the timer is paused', async () => {
    await call({ action: 'approve', articleId: 'art00001', when: 'next' });
    DB.settings = { newsSchedule: { enabled: false } };
    vi.setSystemTime(new Date('2026-10-27T16:05:00Z'));
    await ns.newsPublisher.run();
    expect(A('art00001').status).toBe('draft');
    expect(A('art00001').scheduledForISO).toBe('2026-10-27T16:00:00.000Z');
  });
});

describe('approval guard trigger', () => {
  const event = (id: string) => ({
    params: { articleId: id }, id: 'ev1', time: new Date().toISOString(),
    data: { before: { exists: true, data: () => ({}) }, after: { exists: true, data: () => JSON.parse(JSON.stringify(DB.articles[id])), ref: firestore.collection('articles').doc(id) } },
  });

  it('clears approval and schedule as soon as approved content changes', async () => {
    await call({ action: 'approve', articleId: 'art00001', when: 'next' });
    await ns.newsApprovalGuard.run(event('art00001')); // unchanged → keeps approval
    expect(A('art00001').approval).toBeTruthy();
    A('art00001').title = 'New title';
    await ns.newsApprovalGuard.run(event('art00001'));
    expect(A('art00001').approval).toBeUndefined();
    expect(A('art00001').scheduledForISO).toBeUndefined();
    expect(A('art00001').approvalCleared).toMatchObject({ reason: 'Edited after approval', wasScheduledForISO: '2026-10-27T16:00:00.000Z' });
    await ns.newsApprovalGuard.run(event('art00001')); // idempotent
    expect(A('art00001').title).toBe('New title');
  });

  it('a late event never clears an approval given since, and ignores deleted articles', async () => {
    await call({ action: 'approve', articleId: 'art00001', when: 'next' });
    A('art00001').title = 'Edited';
    const late = event('art00001');                 // snapshot of the edited, stale-approved version
    await call({ action: 'approve', articleId: 'art00001', when: 'next' }); // re-approved meanwhile
    await ns.newsApprovalGuard.run(late);
    expect(A('art00001').approval).toBeTruthy();
    const gone = event('art00002');
    (gone.data.after as unknown as { data: () => unknown }).data = () => ({ ...draft, approval: { versionKey: 'stale' } });
    delete DB.articles.art00002;
    await expect(ns.newsApprovalGuard.run(gone)).resolves.toBeUndefined();
    expect(DB.articles.art00002).toBeUndefined();
  });
});
