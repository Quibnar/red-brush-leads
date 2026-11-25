import { createHmac, timingSafeEqual } from 'node:crypto';
import type { LeadInput } from './lead-schema';

/**
 * Pure helpers for Meta (Facebook/Instagram) Instant Form leads — no Firebase,
 * no network, so they are unit-tested directly (meta-lead-lib.test.ts).
 *
 * Flow: Meta POSTs a `leadgen` webhook (ids only) → we verify the signature →
 * fetch the lead from the Graph API → mapMetaLead() turns its field_data into
 * the same LeadInput shape the website form produces.
 */

/** One `leadgen` change from a Page webhook payload. */
export interface LeadgenChange {
  leadgenId: string;
  pageId: string;
  formId?: string;
  adId?: string;
  createdTime?: number;
}

/** The lead object returned by GET /{leadgen_id} on the Graph API. */
export interface GraphLead {
  id: string;
  created_time?: string;
  field_data?: Array<{ name: string; values?: string[] }>;
  ad_id?: string;
  ad_name?: string;
  adset_id?: string;
  adset_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  form_id?: string;
  platform?: string; // "fb" | "ig"
  is_organic?: boolean;
}

export const GRAPH_LEAD_FIELDS =
  'id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,platform,is_organic';

/**
 * Verify Meta's X-Hub-Signature-256 header ("sha256=<hex>") against the raw
 * request body using the app secret. Constant-time compare.
 */
export function verifyMetaSignature(rawBody: Buffer | string, header: string | undefined, appSecret: string): boolean {
  if (!header || !appSecret || !header.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const got = header.slice('sha256='.length).trim().toLowerCase();
  if (got.length !== expected.length || !/^[0-9a-f]+$/.test(got)) return false;
  return timingSafeEqual(Buffer.from(got, 'hex'), Buffer.from(expected, 'hex'));
}

/** Pull every `leadgen` change out of a Page webhook body. Ignores anything else. */
export function extractLeadgenChanges(body: unknown): LeadgenChange[] {
  const out: LeadgenChange[] = [];
  const b = body as { object?: string; entry?: Array<{ id?: string; changes?: Array<{ field?: string; value?: Record<string, unknown> }> }> };
  if (!b || b.object !== 'page' || !Array.isArray(b.entry)) return out;
  for (const entry of b.entry) {
    for (const ch of entry.changes || []) {
      if (ch.field !== 'leadgen' || !ch.value) continue;
      const v = ch.value;
      const leadgenId = String(v.leadgen_id ?? '');
      if (!/^\d{1,30}$/.test(leadgenId)) continue;
      out.push({
        leadgenId,
        pageId: String(v.page_id ?? entry.id ?? ''),
        formId: v.form_id != null ? String(v.form_id) : undefined,
        adId: v.ad_id != null ? String(v.ad_id) : undefined,
        createdTime: typeof v.created_time === 'number' ? v.created_time : undefined,
      });
    }
  }
  return out;
}

/** Lowercase, collapse everything that isn't a letter/digit — for fuzzy matching. */
export const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Meta's Lead Ads Testing Tool fills fields with "<test lead: dummy data for …>". */
export const isTestValue = (s: string): boolean => /^<?\s*test lead/i.test(s.trim());

export function mapProjectType(raw: string): LeadInput['projectType'] {
  const n = norm(raw);
  if (/cabinet/.test(n)) return 'cabinets';
  const hasIn = /\binterior\b|\binside\b/.test(n);
  const hasEx = /\bexterior\b|\boutside\b/.test(n);
  if ((hasIn && hasEx) || /\bboth\b/.test(n)) return 'interior-exterior';
  if (hasIn) return 'interior';
  if (hasEx) return 'exterior';
  if (/deck|fence|stain/.test(n)) return 'deck-fence';
  if (/commercial|business|office/.test(n)) return 'commercial';
  return 'other';
}

export function mapTimeline(raw: string): LeadInput['timeline'] {
  const n = norm(raw);
  if (!n) return '';
  if (/asap|soon|immediate|right away/.test(n)) return 'asap';
  if (/2 4|2 to 4|two to four|weeks?/.test(n)) return '2-4-weeks';
  if (/1 3|month/.test(n)) return '1-3-months';
  if (/plan|flex|not sure|research|later/.test(n)) return 'flexible';
  return '';
}

export interface MappedMetaLead {
  lead: LeadInput;
  isTest: boolean;
  /** Raw answers keyed by Meta field name, kept for the audit trail. */
  answers: Record<string, string>;
}

/**
 * Map a Graph API lead into the website's LeadInput shape.
 *
 * Prefilled fields use Meta's standard keys (full_name / first_name /
 * last_name, email, phone_number, zip_code / post_code). Custom questions get
 * keys Meta derives from the question text (e.g. "what_do_you_need_painted?"),
 * so those are matched by keyword rather than exact name.
 */
export function mapMetaLead(g: GraphLead): MappedMetaLead {
  const answers: Record<string, string> = {};
  for (const f of g.field_data || []) {
    if (!f || typeof f.name !== 'string') continue;
    answers[f.name] = (f.values || []).map((v) => String(v)).join(', ').slice(0, 500);
  }
  const keys = Object.keys(answers);
  const find = (re: RegExp): string => {
    const k = keys.find((key) => re.test(norm(key)));
    return k ? answers[k].trim() : '';
  };

  const isTest = Object.values(answers).some(isTestValue);

  let firstName = find(/^first name$/);
  let lastName = find(/^last name$/);
  const full = find(/^full name$|^name$/);
  if (!firstName && full) {
    const parts = full.split(/\s+/).filter(Boolean);
    firstName = parts.shift() || '';
    lastName = lastName || parts.join(' ');
  }

  const zipRaw = find(/\bzip\b|zip code|zipcode|post code|postal/);
  const zipMatch = zipRaw.match(/\b(\d{5})(?:-\d{4})?\b/);

  const projectRaw = find(/paint|project|service|what do you need/);
  const timelineRaw = find(/when|timeline|timeframe|done/);

  // Anything we didn't map lands in the notes so the team still sees it.
  const used = new Set<string>();
  for (const k of keys) {
    const n = norm(k);
    if (/^(first name|last name|full name|name|email|phone number|phone)$/.test(n)) used.add(k);
    if (/\bzip\b|zip code|zipcode|post code|postal/.test(n)) used.add(k);
    if (/paint|project|service|what do you need/.test(n)) used.add(k);
    if (/when|timeline|timeframe|done/.test(n)) used.add(k);
  }
  const extra = keys.filter((k) => !used.has(k)).map((k) => `${k.replace(/_/g, ' ')}: ${answers[k]}`);

  const lead: LeadInput = {
    firstName: (firstName || 'Facebook').slice(0, 60),
    lastName: (lastName || 'Lead').slice(0, 60),
    phone: find(/^phone number$|^phone$/).slice(0, 20),
    email: find(/^email$/).slice(0, 254),
    zipCode: zipMatch ? zipMatch[1] : '',
    // Test leads are forced to "other": it never matches a painter, so a test
    // can't alert a real painter (same convention as website test leads).
    projectType: isTest ? 'other' : mapProjectType(projectRaw),
    timeline: mapTimeline(timelineRaw),
    budget: '',
    description: extra.join('\n').slice(0, 2000),
    source: {
      page: 'meta-instant-form',
      landingPage: g.form_id ? `meta:form:${g.form_id}` : 'meta:form',
      utm: {
        utm_source: g.platform === 'ig' ? 'instagram' : 'facebook',
        utm_medium: g.is_organic ? 'organic-social' : 'paid-social',
        ...(g.campaign_name ? { utm_campaign: g.campaign_name.slice(0, 200) } : {}),
        ...(g.ad_name ? { utm_content: g.ad_name.slice(0, 200) } : {}),
      },
    },
  };
  return { lead, isTest, answers };
}

/**
 * Backup-sweep window: the unix-seconds time to ask Meta for leads created
 * after. Overlaps the previous run by `overlapMs` (dedupe makes re-seeing a lead
 * harmless); with no previous run, looks back only `firstRunMs` so a first
 * deploy can't re-alert old leads; never looks back more than `maxMs`.
 */
export function sweepSinceUnix(
  lastRunMs: number | null,
  nowMs: number,
  opts: { overlapMs?: number; firstRunMs?: number; maxMs?: number } = {},
): number {
  const overlap = opts.overlapMs ?? 30 * 60 * 1000;
  const first = opts.firstRunMs ?? 2 * 60 * 60 * 1000;
  const max = opts.maxMs ?? 48 * 60 * 60 * 1000;
  const from = lastRunMs == null ? nowMs - first : Math.max(lastRunMs - overlap, nowMs - max);
  return Math.floor(from / 1000);
}
