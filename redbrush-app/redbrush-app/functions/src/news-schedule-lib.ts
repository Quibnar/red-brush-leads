import { createHash } from 'crypto';
import { stableStringify } from './article-history';

/**
 * News publishing timer — pure helpers (no Firebase) so they can be unit tested.
 * The callable + scheduled publisher live in news-schedule.ts.
 *
 * APPROVAL IS VERSION-BOUND: approving an article stores a fingerprint
 * (`versionKey`) of its exact content. The publisher only publishes when the
 * article's current content still has that fingerprint. Any edit after approval
 * changes the fingerprint, so the approval no longer matches and the article is
 * held back (and newsApprovalGuard clears the stale approval right away).
 */

/** The fields that make up "what readers will see". Workflow fields are excluded. */
export const CONTENT_FIELDS = ['title', 'slug', 'metaDescription', 'body', 'category', 'tags', 'heroImage', 'heroAlt', 'ogImage', 'author'] as const;

/** Workflow bookkeeping on an article — not content, never part of a revision. */
export const WORKFLOW_FIELDS = ['approval', 'scheduledForISO', 'publishBlocked', 'approvalCleared'] as const;

export type ArticleData = Record<string, unknown>;

export function versionKey(a: ArticleData): string {
  const pick: Record<string, unknown> = {};
  for (const f of CONTENT_FIELDS) {
    const v = a[f];
    // Treat missing and empty the same, so saving an untouched form is not a change.
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    pick[f] = typeof v === 'string' ? v.replace(/\r\n/g, '\n') : v;
  }
  return createHash('sha256').update(stableStringify(pick)).digest('hex').slice(0, 24);
}

export interface Approval { versionKey: string; approvedAtISO: string; approvedBy: string }

export function approvalValid(a: ArticleData): boolean {
  const ap = a.approval as Approval | undefined;
  return !!ap && typeof ap.versionKey === 'string' && ap.versionKey === versionKey(a);
}

/** Why an article can't be approved yet, or null when it's complete. */
export function missingForPublish(a: ArticleData): string | null {
  if (!String(a.title ?? '').trim()) return 'It needs a title.';
  if (!String(a.slug ?? '').trim()) return 'It needs a URL slug.';
  if (!String(a.metaDescription ?? '').trim()) return 'It needs a meta description.';
  if (!String(a.body ?? '').trim()) return 'The article body is empty.';
  return null;
}

/** What the publisher should do with one due article. */
export function publishDecision(a: ArticleData, slugTakenByLive: boolean):
  | { action: 'publish' }
  | { action: 'clear' }
  | { action: 'block'; reason: string } {
  if (a.status === 'published') return { action: 'clear' };
  if (!a.approval) return { action: 'block', reason: 'Not approved.' };
  if (!approvalValid(a)) return { action: 'block', reason: 'The article was edited after it was approved — review it and approve again.' };
  const missing = missingForPublish(a);
  if (missing) return { action: 'block', reason: missing };
  if (slugTakenByLive) return { action: 'block', reason: 'Another live article already uses this URL slug.' };
  return { action: 'publish' };
}

// ── Settings ─────────────────────────────────────────────────────────────────
export interface ScheduleSettings {
  enabled: boolean;      // master switch for the timer
  days: number[];        // 0 = Sunday … 6 = Saturday
  time: string;          // 'HH:MM' local time
  timeZone: string;      // IANA zone
}
export const scheduleDefaults: ScheduleSettings = { enabled: true, days: [2, 4], time: '09:00', timeZone: 'America/Los_Angeles' };

export function validTimeZone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

export function normalizeScheduleSettings(raw: Record<string, unknown> | undefined): ScheduleSettings {
  const r = raw || {};
  const days = Array.isArray(r.days)
    ? [...new Set(r.days.map((d) => Math.round(Number(d))).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : scheduleDefaults.days;
  const time = typeof r.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? r.time : scheduleDefaults.time;
  const tz = typeof r.timeZone === 'string' && validTimeZone(r.timeZone) ? r.timeZone : scheduleDefaults.timeZone;
  return { enabled: r.enabled !== false, days: days.length ? days : scheduleDefaults.days, time, timeZone: tz };
}

// ── Time-zone math (no libraries; Intl has the zone data) ───────────────────
function parts(instant: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(instant))) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, hh: o.hour % 24, mm: o.minute, ss: o.second };
}

/** Minutes the zone is ahead of UTC at that instant (PDT = -420). */
export function tzOffsetMinutes(instant: number, tz: string): number {
  const p = parts(instant, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  return Math.round((asUtc - Math.floor(instant / 1000) * 1000) / 60000);
}

/** The UTC instant of a wall-clock time in a zone (DST-correct). */
export function zonedToUtc(y: number, m: number, d: number, hh: number, mm: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - tzOffsetMinutes(guess, tz) * 60000;
  const t2 = guess - tzOffsetMinutes(t, tz) * 60000; // re-check across a DST switch
  if (t2 !== t) t = t2;
  return t;
}

/** Publishing slots (UTC ISO) from `from` for the next `days` days. */
export function upcomingSlots(s: ScheduleSettings, from: Date, days = 14): string[] {
  const p = parts(from.getTime(), s.timeZone);
  const [hh, mm] = s.time.split(':').map(Number);
  const out: string[] = [];
  for (let i = 0; i <= days; i++) {
    const cal = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
    if (!s.days.includes(cal.getUTCDay())) continue;
    const t = zonedToUtc(cal.getUTCFullYear(), cal.getUTCMonth() + 1, cal.getUTCDate(), hh, mm, s.timeZone);
    if (t > from.getTime() + 2 * 60000) out.push(new Date(t).toISOString());
  }
  return out;
}

/** The first slot no other scheduled article occupies (within ~6 months). */
export function nextOpenSlot(s: ScheduleSettings, from: Date, taken: string[]): string | null {
  const busy = new Set(taken.map((t) => new Date(t).toISOString()));
  return upcomingSlots(s, from, 190).find((t) => !busy.has(t)) || null;
}

/** Validate a person-chosen publish time. */
export function checkChosenTime(iso: unknown, now: Date): { ok: true; iso: string } | { ok: false; error: string } {
  const t = new Date(String(iso ?? ''));
  if (isNaN(t.getTime())) return { ok: false, error: 'Pick a date and time.' };
  if (t.getTime() < now.getTime() + 2 * 60000) return { ok: false, error: 'That time is in the past.' };
  if (t.getTime() > now.getTime() + 366 * 86400000) return { ok: false, error: 'Pick a time within the next year.' };
  return { ok: true, iso: t.toISOString() };
}
