/**
 * Pure helpers for the uncontacted-lead alarm (lead-watch.ts). No Firebase, so
 * they're unit-tested directly (lead-watch-lib.test.ts).
 *
 * A lead "waits" while its status is still 'new' (nobody has marked it
 * contacted/reached/quoted/won/lost in the admin dashboard). After FIRST_ALERT_MS the
 * team gets one alert; if it's still 'new' after REMINDER_MS, one reminder.
 * Alerts only go out during business hours, so an 11 pm lead alerts at 8 am.
 */

export const FIRST_ALERT_MS = 2 * 60 * 60 * 1000;   // 2 hours
export const REMINDER_MS = 24 * 60 * 60 * 1000;     // 24 hours

export interface WatchedLead {
  id: string;
  status?: string;
  createdAtISO?: string;
  flags?: { test?: boolean; imported?: boolean };
  area?: { status?: string } | null;
  stage?: string;
  staleAlertAtISO?: string | null;
  staleReminderAtISO?: string | null;
}

export type AlertKind = 'first' | 'reminder';

/** Which waiting leads are due an alert right now, and which kind. */
export function dueAlerts(
  leads: WatchedLead[],
  nowMs: number,
  opts: { firstMs?: number; reminderMs?: number; sinceMs?: number } = {},
): Array<{ lead: WatchedLead; kind: AlertKind; waitedMs: number }> {
  const since = opts.sinceMs ?? -Infinity;
  const first = opts.firstMs ?? FIRST_ALERT_MS;
  const reminder = opts.reminderMs ?? REMINDER_MS;
  const out: Array<{ lead: WatchedLead; kind: AlertKind; waitedMs: number }> = [];
  for (const l of leads) {
    if ((l.status || 'new') !== 'new') continue;
    if (l.flags?.test) continue;
    if (l.area?.status === 'out') continue; // out of service area: tagged, not chased
    if (l.stage === 'needs-review') continue; // held as likely junk (lead-quality.ts): flagged once, not chased
    const created = Date.parse(l.createdAtISO || '');
    if (!Number.isFinite(created) || created < since) continue;
    const waited = nowMs - created;
    if (!l.staleAlertAtISO && waited >= first) out.push({ lead: l, kind: 'first', waitedMs: waited });
    else if (l.staleAlertAtISO && !l.staleReminderAtISO && waited >= reminder) out.push({ lead: l, kind: 'reminder', waitedMs: waited });
  }
  return out.sort((a, b) => b.waitedMs - a.waitedMs);
}

/** True between openHour and closeHour (local) in the given time zone. */
export function isBusinessHours(nowMs: number, tz = 'America/Los_Angeles', openHour = 8, closeHour = 20): boolean {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(nowMs)));
  return h >= openHour && h < closeHour;
}

/** "3 h", "1 d 4 h" — how long a lead has waited. */
export function humanWait(ms: number): string {
  const h = Math.floor(ms / 3600000);
  if (h < 24) return `${Math.max(h, 0)} h`;
  const d = Math.floor(h / 24);
  return `${d} d ${h % 24} h`;
}
