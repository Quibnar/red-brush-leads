import { defineSecret } from 'firebase-functions/params';
import { getFirestore, FieldValue, type DocumentReference } from 'firebase-admin/firestore';

import type { LeadInput } from './lead-schema';
import { CONSUMER_SMS_ENABLED } from './phone';
import { notifyTelegramTeam } from './telegram';
import {
  buildLeadEmail,
  buildConfirmationEmail,
  buildLeadSms,
  buildLeadTelegram,
  buildHomeownerSms,
  buildPainterAlert,
  type LeadRecord,
} from './messages';

/**
 * Shared lead pipeline: painter matching + team/homeowner/painter notifications.
 *
 * Extracted from index.ts (2026-11-02) so that every lead source — the website
 * quote form (/api/leads) and Meta Instant Form leads (meta-leads.ts) — runs
 * the exact same speed-to-lead path. Callers persist the lead FIRST, then call
 * dispatchLead(); nothing in here can throw back to the caller.
 */

const db = () => getFirestore();
const PUBLIC_URL = process.env.PUBLIC_URL || 'https://redbrushpainting.com';

// Fallback recipients if settings/notifications is missing.
const DEFAULT_EMAIL_TO = (process.env.LEADS_EMAIL_TO || 'info@redbrushpainting.com')
  .split(',').map((s) => s.trim()).filter(Boolean);

// ── Twilio SMS (direct REST; replaces the decommissioned send-message extension) ──
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID || '';
// Red Brush number (839) 888-2388 — the old +1 737-232-4091 default is retired.
const TWILIO_FROM = process.env.TWILIO_FROM || '+18398882388';
// "Red Brush Leads" Messaging Service (holds the A2P 10DLC campaign).
const TWILIO_MESSAGING_SERVICE_SID = process.env.TWILIO_MESSAGING_SERVICE_SID || '';
export const twilioAuthToken = defineSecret('TWILIO_AUTH_TOKEN');

type FetchResp = { ok: boolean; status: number; json: () => Promise<unknown> };
const doFetch = (globalThis as unknown as {
  fetch: (input: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<FetchResp>;
}).fetch;

/** Normalize a US phone number to E.164 (+1XXXXXXXXXX). */
export function toE164(raw: string): string {
  const s = (raw || '').trim();
  const digits = s.replace(/[^\d]/g, '');
  if (s.startsWith('+')) return '+' + digits;
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits.startsWith('1')) return '+' + digits;
  return digits ? '+' + digits : '';
}

/** Send one SMS via the Twilio REST API. */
export async function sendSms(to: string, body: string): Promise<{ ok: boolean; sid?: string; error?: string }> {
  const token = twilioAuthToken.value();
  if (!token || !TWILIO_ACCOUNT_SID || (!TWILIO_MESSAGING_SERVICE_SID && !TWILIO_FROM) || !to) {
    return { ok: false, error: 'twilio-not-configured' };
  }
  const url = `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`;
  const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${token}`).toString('base64');
  // Send through the A2P-registered Messaging Service so every text is tied to
  // the approved 10DLC campaign; fall back to a bare From number if unset.
  const form = new URLSearchParams(TWILIO_MESSAGING_SERVICE_SID
    ? { To: to, MessagingServiceSid: TWILIO_MESSAGING_SERVICE_SID, Body: body }
    : { To: to, From: TWILIO_FROM, Body: body });
  try {
    const resp = await doFetch(url, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const data = (await resp.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!resp.ok) return { ok: false, error: `${resp.status}: ${data.message || 'send failed'}` };
    return { ok: true, sid: data.sid };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface NotifySettings {
  emailTo: string[];
  smsTo: string[];
  sendHomeownerConfirmation: boolean;
}

export async function loadSettings(): Promise<NotifySettings> {
  try {
    const snap = await db().doc('settings/notifications').get();
    const d = (snap.data() || {}) as Partial<NotifySettings>;
    return {
      emailTo: Array.isArray(d.emailTo) && d.emailTo.length ? d.emailTo : DEFAULT_EMAIL_TO,
      smsTo: Array.isArray(d.smsTo) ? d.smsTo : [],
      sendHomeownerConfirmation: d.sendHomeownerConfirmation !== false,
    };
  } catch (err) {
    console.error('settings.load.error', err);
    return { emailTo: DEFAULT_EMAIL_TO, smsTo: [], sendHomeownerConfirmation: true };
  }
}

// ── Rapid-response v1: lead → painter matching ──────────────────────────────
// Maps a lead's project type to the canonical service slug when the lead didn't
// come from a matrix page carrying an explicit service. Keep in sync with the
// service taxonomy slugs (seed: scripts/seo-seed/services.json). 'other' is
// intentionally unmapped (too ambiguous to auto-match).
export const PROJECT_TYPE_TO_SERVICE: Record<string, string> = {
  interior: 'interior-painting',
  exterior: 'exterior-painting',
  'interior-exterior': 'interior-painting',
  cabinets: 'cabinet-painting-refinishing',
  'deck-fence': 'deck-fence-staining',
  commercial: 'commercial-painting',
};

export interface MatchedPainter { id: string; name?: string; slug?: string; contactEmail?: string; cityMatched: boolean; }

/** Pick the best vetted painter for a service (+ city when known). */
export async function matchPainter(serviceSlug: string, citySlug?: string): Promise<MatchedPainter | null> {
  if (!serviceSlug) return null;
  let cands: Array<Record<string, unknown> & { id: string }>;
  try {
    const snap = await db().collection('painters')
      .where('status', '==', 'vetted').where('services', 'array-contains', serviceSlug)
      .orderBy('avgRating', 'desc').limit(20).get();
    cands = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }))
      .filter((p) => (p as { active?: boolean }).active !== false);
  } catch (err) { console.error('match.query.error', err); return null; }
  if (!cands.length) return null;
  let cityMatched = false;
  if (citySlug) {
    const inCity = cands.filter((p) => Array.isArray((p as { serviceAreas?: string[] }).serviceAreas)
      && ((p as { serviceAreas?: string[] }).serviceAreas as string[]).includes(citySlug));
    if (inCity.length) { cands = inCity; cityMatched = true; }
  }
  const p = cands[0] as { id: string; name?: string; slug?: string; contactEmail?: string };
  return { id: p.id, name: p.name, slug: p.slug, contactEmail: p.contactEmail, cityMatched };
}

function prettyArea(citySlug?: string, zip?: string): string {
  if (citySlug) return citySlug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return zip || '';
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Match a freshly persisted lead to a vetted painter, then queue every
 * notification (team email + SMS, homeowner confirmation, matched-painter
 * alert) and stamp firstResponseAt. Best-effort throughout: errors are logged,
 * never thrown — the lead document is already safe.
 */
export async function dispatchLead(
  ref: DocumentReference,
  lead: LeadInput,
  createdAtISO: string,
): Promise<void> {
  const hasEmail = EMAIL_RE.test((lead.email || '').trim());
  // 5c. Rapid-response v1: match this lead to a vetted painter and stage it.
  //     Best-effort — a match failure must never fail the lead.
  const src = (lead.source || {}) as { serviceSlug?: string; citySlug?: string };
  const serviceSlug = src.serviceSlug || PROJECT_TYPE_TO_SERVICE[lead.projectType] || '';
  const citySlug = src.citySlug;
  const areaLabel = prettyArea(citySlug, lead.zipCode);
  let matched: MatchedPainter | null = null;
  try {
    matched = await matchPainter(serviceSlug, citySlug);
    await ref.update(matched
      ? {
          stage: 'matched',
          matchedPainterId: matched.id,
          matchedPainterName: matched.name ?? null,
          matchedPainterSlug: matched.slug ?? null,
          matchedCity: matched.cityMatched,
          matchedAtISO: new Date().toISOString(),
        }
      : { stage: 'requested' });
  } catch (err) {
    console.error('lead.match.error', { leadId: ref.id, error: err });
  }

  // 6. Queue notifications (Firestore-first; the extensions deliver them async).
  //    Failures here are logged but do NOT fail the request — the lead is safe.
  const record: LeadRecord = { ...lead, id: ref.id, createdAtISO };
  try {
    const settings = await loadSettings();
    const batch = db().batch();

    // Team notification: ONE email addressed to every team recipient (Trigger
    // Email extension reads `mail`). One message instead of one per address
    // keeps us well inside the sending provider's daily quota.
    const teamMail = buildLeadEmail(record);
    if (settings.emailTo.length) {
      batch.set(db().collection('mail').doc(), {
        to: settings.emailTo,
        ...(hasEmail ? { replyTo: lead.email } : {}),
        message: { subject: teamMail.subject, html: teamMail.html, text: teamMail.text },
        leadId: ref.id,
        kind: 'lead-notification',
      });
    }

    // Homeowner confirmation email.
    if (settings.sendHomeownerConfirmation && hasEmail) {
      const conf = buildConfirmationEmail(record);
      batch.set(db().collection('mail').doc(), {
        to: lead.email,
        message: { subject: conf.subject, html: conf.html, text: conf.text },
        leadId: ref.id,
        kind: 'homeowner-confirmation',
      });
    }

    await batch.commit();

    // Homeowner confirmation text — ONLY with explicit opt-in (A2P 10DLC).
    if (CONSUMER_SMS_ENABLED && lead.smsConsent === true) {
      const to = toE164(lead.phone);
      const body = buildHomeownerSms(record);
      const result = await sendSms(to, body);
      await db().collection('messages').doc().set({
        to,
        body,
        leadId: ref.id,
        kind: 'homeowner-confirmation',
        delivery: result.ok
          ? { state: 'SUCCESS', sid: result.sid ?? null, at: FieldValue.serverTimestamp() }
          : { state: 'ERROR', error: result.error ?? 'unknown', at: FieldValue.serverTimestamp() },
      });
    }

    // Team Telegram alerts (every chat that joined via the private invite
    // link; see telegram.ts). Sent before SMS; each attempt is in `messages`.
    try {
      const tg = buildLeadTelegram(record, PUBLIC_URL);
      const results = await notifyTelegramTeam(tg.html, { text: 'Open lead in admin', url: tg.url });
      for (const r of results) {
        await db().collection('messages').doc().set({
          channel: 'telegram',
          to: `telegram:${r.chatId}`,
          body: tg.html,
          leadId: ref.id,
          delivery: r.ok
            ? { state: 'SUCCESS', sid: r.messageId ?? null, at: FieldValue.serverTimestamp() }
            : { state: 'ERROR', error: r.error ?? 'unknown', at: FieldValue.serverTimestamp() },
        });
      }
    } catch (err) {
      console.error('notify.telegram.error', { leadId: ref.id, error: err });
    }

    // Team SMS alerts (Red Brush staff, from settings/notifications.smsTo)
    // with the full request. Sent via the Twilio REST API; each attempt is
    // recorded in `messages`.
    const smsBody = buildLeadSms(record, PUBLIC_URL);
    for (const raw of settings.smsTo) {
      const to = toE164(raw);
      const result = await sendSms(to, smsBody);
      await db().collection('messages').doc().set({
        to,
        body: smsBody,
        leadId: ref.id,
        delivery: result.ok
          ? { state: 'SUCCESS', sid: result.sid ?? null, at: FieldValue.serverTimestamp() }
          : { state: 'ERROR', error: result.error ?? 'unknown', at: FieldValue.serverTimestamp() },
      });
    }

    // Instant alert to the MATCHED painter (rapid-response v1) — the speed-to-lead
    // differentiator. Only when the painter has a contact email on file.
    if (matched && matched.contactEmail) {
      const pa = buildPainterAlert(record, { name: matched.name }, areaLabel);
      await db().collection('mail').doc().set({
        to: matched.contactEmail,
        ...(hasEmail ? { replyTo: lead.email } : {}),
        message: { subject: pa.subject, html: pa.html, text: pa.text },
        leadId: ref.id,
        kind: 'painter-match-alert',
      });
    }

    // Speed-to-lead: stamp when the automated first response was dispatched.
    await ref.update({
      firstResponseAtISO: new Date().toISOString(),
      firstResponseAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.error('notify.enqueue.error', { leadId: ref.id, error: err });
  }
}
