/**
 * Lead quality scoring — pure functions (no Firebase, no network), unit-tested
 * in lead-quality.test.ts.
 *
 * Every Meta lead gets a 0–100 score and a tier:
 *   good    — score ≥ 70: handled exactly as today.
 *   review  — 40–69: handled as today, team alert is flagged "Needs review".
 *   junk    — < 40, or a hard fail (bad phone, out of area, said "No" to the
 *             area question): team still alerted, but when settings/leadQuality
 *             holdJunk is on, it is NOT sent to a painter or emailed a
 *             confirmation, and its stage is "needs-review".
 *   test    — Lead Ads Testing Tool leads; never scored.
 *
 * `disqualified` (junk tier) is what the Meta CRM trigger sends to Meta as a
 * "Disqualified" event, so Meta learns which ads bring junk.
 *
 * Nothing here drops a lead: every lead is saved and the team is always told.
 */

export type QualityTier = 'good' | 'review' | 'junk' | 'test';

export interface QualityInput {
  phone?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  /** Service-area tag from service-area.ts (status in/out/unknown). */
  areaStatus?: 'in' | 'out' | 'unknown' | null;
  /** Meta placement: fb / ig / an (Audience Network) / msg … */
  platform?: string | null;
  /** Other leads already on file with the same phone number. */
  duplicateCount?: number;
  isTest?: boolean;
  /** Raw Instant Form answers, keyed by Meta field name. */
  answers?: Record<string, string>;
  /** Optional Twilio Lookup line type (mobile, landline, fixedVoip, nonFixedVoip, …) or 'invalid'. */
  lineType?: string | null;
}

export interface QualityResult {
  score: number;
  tier: QualityTier;
  disqualified: boolean;
  /** Short machine codes, most serious first, e.g. ["phone-invalid", "audience-network"]. */
  reasons: string[];
  version: number;
}

export const QUALITY_VERSION = 1;
export const GOOD_MIN = 70;
export const REVIEW_MIN = 40;

/** Human labels for team alerts and the admin console. */
export const REASON_LABELS: Record<string, string> = {
  'phone-invalid': 'phone number is not a real US number',
  'phone-line-invalid': 'carrier lookup says the number does not exist',
  'phone-voip': 'internet (VoIP) phone number',
  'out-of-area': 'outside the service area',
  'area-answer-no': 'said the home is not near Sacramento',
  'audience-network': 'came from Audience Network (outside Facebook/Instagram)',
  duplicate: 'same phone as an earlier lead',
  'email-invalid': 'email address is malformed',
  'email-disposable': 'throwaway email address',
  'name-junk': 'name looks fake',
  'no-zip': 'no ZIP code',
};

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', '10minutemail.com',
  'tempmail.com', 'temp-mail.org', 'yopmail.com', 'trashmail.com', 'getnada.com', 'dispostable.com',
  'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'mailnesia.com', 'moakt.com', 'emailondeck.com',
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Ten NANP digits (area code + number) or null if it can't be a US number. */
export function usPhoneDigits(raw: string | undefined): string | null {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d.length === 10 ? d : null;
}

/**
 * True when the number can't be a working US phone: wrong length, area code or
 * exchange starting 0/1, an N11 area code, the 555-01xx fiction block, all one
 * digit, or a straight run like 1234567890.
 */
export function isFakeUsPhone(raw: string | undefined): boolean {
  const d = usPhoneDigits(raw);
  if (!d) return true;
  const area = d.slice(0, 3);
  const exch = d.slice(3, 6);
  if (/^[01]/.test(area) || /^[01]/.test(exch)) return true;
  if (/^\d11$/.test(area)) return true;
  if (exch === '555' && /^01\d\d$/.test(d.slice(6))) return true;
  if (/^(\d)\1{9}$/.test(d)) return true;
  if ('01234567890123'.includes(d) || '98765432109876'.includes(d)) return true;
  // Mostly one repeated digit (e.g. 9165555555 is fine, 2222222223 is not).
  const counts = new Map<string, number>();
  for (const c of d) counts.set(c, (counts.get(c) || 0) + 1);
  if (Math.max(...counts.values()) >= 8) return true;
  return false;
}

const JUNK_NAME_RE = /^(test|testing|asdf+|qwerty|aaa+|xxx+|none|na|n\/a|fake|lead|facebook lead|john doe|jane doe)$/i;

function nameLooksJunk(first = '', last = ''): boolean {
  const f = first.trim();
  const l = last.trim();
  const full = `${f} ${l}`.trim();
  if (!f) return true;
  if (/\d|https?:|www\.|@/.test(full)) return true;
  if (JUNK_NAME_RE.test(f) || JUNK_NAME_RE.test(full)) return true;
  if (f.length < 2 && l.length < 2) return true;
  return false;
}

/** The area-question answer on the Higher Intent form, if present: "yes" / "no" / null. */
export function areaAnswer(answers: Record<string, string> | undefined): 'yes' | 'no' | null {
  if (!answers) return null;
  for (const [k, v] of Object.entries(answers)) {
    const key = k.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
    if (/\b(within|miles|sacramento|service area|area)\b/.test(key)) {
      const val = String(v).trim().toLowerCase();
      if (/^no\b/.test(val)) return 'no';
      if (/^yes\b/.test(val)) return 'yes';
    }
  }
  return null;
}

export function assessLead(i: QualityInput): QualityResult {
  if (i.isTest) return { score: 0, tier: 'test', disqualified: false, reasons: [], version: QUALITY_VERSION };

  let score = 100;
  const reasons: string[] = [];
  let hardFail = false;
  const hit = (code: string, penalty: number, hard = false) => {
    reasons.push(code);
    score -= penalty;
    if (hard) hardFail = true;
  };

  // Phone — the one field the team needs to reach anyone.
  if (isFakeUsPhone(i.phone)) hit('phone-invalid', 60, true);
  else if (i.lineType === 'invalid') hit('phone-line-invalid', 60, true);
  else if (i.lineType && /voip/i.test(i.lineType)) hit('phone-voip', 15);

  // Area.
  if (areaAnswer(i.answers) === 'no') hit('area-answer-no', 50, true);
  if (i.areaStatus === 'out') hit('out-of-area', 50, true);
  else if (i.areaStatus === 'unknown') hit('no-zip', 10);

  // Placement: Audience Network is where most accidental / bot fills come from.
  if (i.platform === 'an') hit('audience-network', 25);

  // Repeat submission.
  if ((i.duplicateCount ?? 0) > 0) hit('duplicate', 30);

  // Email is optional on the form: missing costs nothing, bad costs a little.
  const email = String(i.email ?? '').trim().toLowerCase();
  if (email) {
    if (!EMAIL_RE.test(email)) hit('email-invalid', 10);
    else if (DISPOSABLE_DOMAINS.has(email.split('@')[1]) || /^test\b|^fake\b/.test(email)) hit('email-disposable', 20);
  }

  if (nameLooksJunk(i.firstName, i.lastName)) hit('name-junk', 20);

  score = Math.max(0, Math.min(100, score));
  const tier: QualityTier = hardFail || score < REVIEW_MIN ? 'junk' : score < GOOD_MIN ? 'review' : 'good';
  // Most serious first: hard fails lead.
  const hardCodes = new Set(['phone-invalid', 'phone-line-invalid', 'area-answer-no', 'out-of-area']);
  reasons.sort((a, b) => Number(hardCodes.has(b)) - Number(hardCodes.has(a)));
  return { score, tier, disqualified: tier === 'junk', reasons, version: QUALITY_VERSION };
}

/** "⚠ Likely junk (phone number is not a real US number; …) — " for team alerts; "" for clean leads. */
export function qualityPrefix(q: QualityResult | null | undefined): string {
  if (!q || q.tier === 'test' || !q.reasons.length) return '';
  // Out-of-area alone already has its own prefix from service-area.ts.
  const rs = q.reasons.filter((r) => r !== 'out-of-area');
  if (!rs.length) return '';
  const label = q.tier === 'junk' ? 'Likely junk' : q.tier === 'review' ? 'Needs review' : 'Heads-up';
  return `⚠ ${label} (${rs.map((r) => REASON_LABELS[r] ?? r).join('; ')}) — `;
}
