/**
 * Pure helpers for sending Red Brush lead stages back to Meta
 * (Conversions API for CRM → "Conversion Leads" optimization).
 *
 * Payload follows Meta's Conversion Leads spec:
 *   event_name: the CRM stage, action_source: "system_generated",
 *   user_data.lead_id: the Meta lead (leadgen) id,
 *   custom_data: { event_source: "crm", lead_event_source: "<CRM name>" }.
 * No PII is sent — only the Meta lead id Meta itself generated.
 */

export const LEAD_EVENT_SOURCE = 'Red Brush CRM';

/**
 * Admin-console status → Meta stage event name. `lost` is not sent.
 * contacted = called or texted; reached = got through to the homeowner.
 */
export const STATUS_EVENTS: Record<string, string> = {
  new: 'Lead',
  contacted: 'Contacted',
  reached: 'Reached',
  quoted: 'Quoted',
  won: 'Won',
};

/** Funnel order, so jumping new → quoted also records the skipped stages. */
export const STAGE_ORDER = ['Lead', 'Contacted', 'Reached', 'Quoted', 'Won'] as const;

/**
 * Sent once when lead-quality.ts marks a lead junk (bad phone, out of area,
 * said "No" to the area question, …). Outside the funnel order: a lead can be
 * Disqualified and still move on if the team reaches them after all.
 */
export const DISQUALIFIED_EVENT = 'Disqualified';

/** Meta rejects events older than 7 days. */
export const MAX_EVENT_AGE_S = 7 * 24 * 3600;

export type LeadDoc = {
  channel?: string;
  status?: string;
  flags?: { test?: boolean };
  meta?: { leadgenId?: string | null; metaCreatedTime?: string | null };
  quality?: { disqualified?: boolean } | null;
};

/**
 * The Meta lead id if this is a Meta lead, else null. Leads from Meta's Lead Ads
 * Testing Tool (flags.test) count only when allowTest is set (test mode).
 */
export function metaLeadId(lead: LeadDoc | undefined, allowTest = false): string | null {
  if (!lead || lead.channel !== 'meta' || (lead.flags?.test && !allowTest)) return null;
  const id = String(lead.meta?.leadgenId ?? '').trim();
  return /^\d{10,20}$/.test(id) ? id : null;
}

/**
 * Stage events implied by a write: every funnel stage up to and including the
 * lead's current status that it had not reached before this write, plus
 * "Disqualified" the first time the lead is marked junk.
 * Already-sent events are filtered later by the dedupe markers.
 */
export function stagesToSend(before: LeadDoc | undefined, after: LeadDoc | undefined, allowTest = false): string[] {
  if (!metaLeadId(after, allowTest)) return [];
  const rank = (s?: string) => {
    const ev = s ? STATUS_EVENTS[s] : undefined;
    return ev ? STAGE_ORDER.indexOf(ev as (typeof STAGE_ORDER)[number]) : -1;
  };
  const prev = before ? rank(before.status) : -1;
  // A brand-new lead (or one whose status is unknown/lost) still gets "Lead".
  const cur = Math.max(rank(after!.status), 0);
  const out: string[] = [];
  for (let i = Math.max(prev + 1, 0); i <= cur; i++) out.push(STAGE_ORDER[i]);
  if (after!.quality?.disqualified && !before?.quality?.disqualified) out.push(DISQUALIFIED_EVENT);
  return out;
}

/** Firestore id of the once-only marker. Test-mode sends are kept apart so they never block the live send. */
export function markerId(leadId: string, stage: string, testMode: boolean): string {
  return `${leadId}_${stage}${testMode ? '_test' : ''}`;
}

/** Unix seconds for the event, clamped into Meta's accepted window. */
export function eventTimeFor(stage: string, lead: LeadDoc, nowS: number): number {
  if (stage === 'Lead' && lead.meta?.metaCreatedTime) {
    const t = Math.floor(Date.parse(lead.meta.metaCreatedTime) / 1000);
    if (Number.isFinite(t) && t <= nowS && nowS - t < MAX_EVENT_AGE_S) return t;
  }
  return nowS;
}

/**
 * JSON body for POST /{dataset}/events. lead_id is written as a bare JSON
 * number (Meta's spec) without passing through a JS number, which would lose
 * precision on 16–17 digit ids.
 */
export function buildEventsBody(
  events: { leadId: string; eventName: string; eventTime: number }[],
  testEventCode?: string,
): string {
  const data = events.map((e) => {
    if (!/^\d{10,20}$/.test(e.leadId)) throw new Error('bad lead id');
    const base = JSON.stringify({
      event_name: e.eventName,
      event_time: e.eventTime,
      action_source: 'system_generated',
      user_data: { lead_id: '__LEAD_ID__' },
      custom_data: { event_source: 'crm', lead_event_source: LEAD_EVENT_SOURCE },
    });
    return base.replace('"__LEAD_ID__"', e.leadId);
  });
  const extra = testEventCode ? `,"test_event_code":${JSON.stringify(testEventCode)}` : '';
  return `{"data":[${data.join(',')}]${extra}}`;
}
