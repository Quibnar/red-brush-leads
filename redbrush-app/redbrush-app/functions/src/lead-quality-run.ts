import { getFirestore, type QuerySnapshot } from 'firebase-admin/firestore';

import { assessLead, usPhoneDigits, type QualityResult } from './lead-quality';
import { classifyZip } from './service-area';
import { loadAreaOverrides, twilioAuthToken } from './lead-pipeline';

/**
 * Runs lead-quality.ts against a new lead, with the Firestore / Twilio lookups
 * it needs. Everything is controlled by Firestore `settings/leadQuality`:
 *
 *   { enabled: true,      // score every new Meta lead (writes lead.quality)
 *     holdJunk: true,     // junk leads: no painter match, no homeowner email, stage "needs-review"
 *     twilioLookup: false // ask Twilio Lookup for the line type (~$0.008 per lead)
 *   }
 *
 * Missing doc = everything off = today's behaviour. Never throws: on any error
 * the lead is treated as unscored and handled exactly as before.
 */

const db = () => getFirestore();
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID || '';

export interface LeadQualitySettings { enabled: boolean; holdJunk: boolean; twilioLookup: boolean }

export async function loadLeadQualitySettings(): Promise<LeadQualitySettings> {
  try {
    const d = ((await db().doc('settings/leadQuality').get()).data() || {}) as Partial<LeadQualitySettings>;
    return { enabled: d.enabled === true, holdJunk: d.holdJunk === true, twilioLookup: d.twilioLookup === true };
  } catch (err) {
    console.error('leadQuality.settings.error', err);
    return { enabled: false, holdJunk: false, twilioLookup: false };
  }
}

/** How many OTHER leads share this phone number (by the normalized phoneE164 field, then the raw phone). */
export async function countOtherLeadsWithPhone(e164: string, rawPhone: string, selfId: string): Promise<number> {
  if (!e164 && !rawPhone) return 0;
  const ids = new Set<string>();
  const qs: Promise<QuerySnapshot>[] = [];
  if (e164) qs.push(db().collection('leads').where('phoneE164', '==', e164).limit(5).get());
  if (rawPhone) qs.push(db().collection('leads').where('phone', '==', rawPhone).limit(5).get());
  for (const snap of await Promise.all(qs)) {
    for (const d of snap.docs) {
      if (d.id === selfId) continue;
      if ((d.data() as { flags?: { test?: boolean } }).flags?.test) continue;
      ids.add(d.id);
    }
  }
  return ids.size;
}

type FetchResp = { ok: boolean; status: number; json: () => Promise<unknown> };
const doFetch = (globalThis as unknown as {
  fetch: (input: string, init?: { headers?: Record<string, string> }) => Promise<FetchResp>;
}).fetch;

/** Twilio Lookup v2 line type, 'invalid' for a number Twilio says can't exist, or null if unknown/off. */
export async function twilioLineType(e164: string): Promise<string | null> {
  const token = twilioAuthToken.value();
  if (!token || !TWILIO_ACCOUNT_SID || !e164) return null;
  try {
    const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${token}`).toString('base64');
    const resp = await doFetch(
      `https://lookups.twilio.com/v2/PhoneNumbers/${encodeURIComponent(e164)}?Fields=line_type_intelligence`,
      { headers: { Authorization: `Basic ${auth}` } },
    );
    const data = (await resp.json().catch(() => ({}))) as { valid?: boolean; line_type_intelligence?: { type?: string } | null };
    if (!resp.ok) return null;
    if (data.valid === false) return 'invalid';
    return data.line_type_intelligence?.type ?? null;
  } catch (err) {
    console.error('leadQuality.lookup.error', err);
    return null;
  }
}

export interface AssessArgs {
  leadId: string;
  phone: string;
  email: string;
  firstName: string;
  lastName: string;
  zipCode: string;
  platform: string | null;
  isTest: boolean;
  answers: Record<string, string>;
}

/** Score a lead, or null when scoring is off or failed. */
export async function assessNewLead(a: AssessArgs, s: LeadQualitySettings): Promise<(QualityResult & { assessedAtISO: string; lineType?: string | null }) | null> {
  if (!s.enabled) return null;
  try {
    const digits = usPhoneDigits(a.phone);
    const e164 = digits ? `+1${digits}` : '';
    const [overrides, duplicateCount, lineType] = await Promise.all([
      loadAreaOverrides(),
      countOtherLeadsWithPhone(e164, a.phone, a.leadId),
      s.twilioLookup && e164 && !a.isTest ? twilioLineType(e164) : Promise.resolve(null),
    ]);
    const area = classifyZip(a.zipCode, overrides);
    const q = assessLead({
      phone: a.phone, email: a.email, firstName: a.firstName, lastName: a.lastName,
      areaStatus: area.status, platform: a.platform, duplicateCount, isTest: a.isTest,
      answers: a.answers, lineType,
    });
    return { ...q, assessedAtISO: new Date().toISOString(), ...(s.twilioLookup ? { lineType } : {}) };
  } catch (err) {
    console.error('leadQuality.assess.error', { leadId: a.leadId, error: err });
    return null;
  }
}
