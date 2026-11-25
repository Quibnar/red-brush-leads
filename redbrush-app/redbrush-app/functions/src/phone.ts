import express, { type Request, type Response } from 'express';
import { defineSecret } from 'firebase-functions/params';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { escapeHtml, headerSafe } from './util';
import * as crypto from 'crypto';

import {
  buildLeadEmail,
  buildConfirmationEmail,
  buildLeadSms,
  buildLeadTelegram,
  type LeadRecord,
} from './messages';
import { telegramBotToken, notifyTelegramTeam } from './telegram';
import {
  PROJECT_TYPE_LABELS,
  TIMELINE_LABELS,
  BUDGET_LABELS,
  label,
} from './lead-schema';

/**
 * Red Brush automated phone system — Twilio Voice IVR + SMS quote flow.
 *
 * VOICE  (/voice/incoming → /voice/menu):
 *   Greeting → press 1 to start the text-quote flow (we text the caller and hang
 *   up), press 2 to reach a live rep (only inside business hours; otherwise we
 *   read the hours and offer press 1).
 *
 * SMS  (/sms/incoming):
 *   A 7-step conversational quote request stored per phone number in
 *   `smsSessions`. On completion it writes a lead into the same `leads`
 *   collection the website uses, so phone leads appear in the dashboard and fire
 *   the same team notifications as web leads.
 *
 * SECURITY: every webhook is verified with the Twilio request signature
 * (X-Twilio-Signature) using the account Auth Token, so only Twilio can drive
 * these endpoints (they send SMS / place calls, i.e. they cost money). Set
 * PHONE_SIGNATURE_ENFORCE=false only for local testing.
 *
 * firebase-admin is initialized in index.ts (which imports this module), so we
 * fetch Firestore lazily inside handlers rather than at module load.
 */

// ── Config (env-overridable; some also overridable at runtime via settings/phone) ──
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID || '';
const TWILIO_FROM = process.env.TWILIO_FROM || '+18398882388';
// "Red Brush Leads" Messaging Service (holds the A2P 10DLC campaign).
const TWILIO_MESSAGING_SERVICE_SID = process.env.TWILIO_MESSAGING_SERVICE_SID || '';
const twilioAuthToken = defineSecret('TWILIO_AUTH_TOKEN');
export const phoneSecrets = [twilioAuthToken, telegramBotToken];

// Consumer (homeowner) texting is OFF: Red Brush's A2P 10DLC campaign is
// registered for internal staff alerts only. Carriers prohibit third-party
// lead-gen texting, so the homeowner SMS confirmation, the text-based quote
// flow and the IVR "press 1" option stay disabled unless a compliant
// campaign is approved and CONSUMER_SMS_ENABLED=true is set.
export const CONSUMER_SMS_ENABLED = process.env.CONSUMER_SMS_ENABLED === 'true';

const SIGNATURE_ENFORCE = process.env.PHONE_SIGNATURE_ENFORCE !== 'false';
const PUBLIC_URL = process.env.PUBLIC_URL || 'https://redbrushpainting.com';
const VOICE = process.env.TWILIO_VOICE || 'Polly.Joanna-Neural';
const DEFAULT_EMAIL_TO = (process.env.LEADS_EMAIL_TO || 'info@redbrushpainting.com')
  .split(',').map((s) => s.trim()).filter(Boolean);

// Business hours / rep line defaults (overridable via settings/phone at runtime).
const DEF_OPEN_HOUR = parseInt(process.env.PHONE_OPEN_HOUR || '8', 10);
const DEF_CLOSE_HOUR = parseInt(process.env.PHONE_CLOSE_HOUR || '20', 10);
const DEF_TZ = process.env.PHONE_TZ || 'America/Los_Angeles';
const DEF_REP = process.env.REP_PHONE || '';

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

const db = () => getFirestore();

// ── Small utilities ────────────────────────────────────────────────────────────
type FetchResp = { ok: boolean; status: number; json: () => Promise<unknown> };
const doFetch = (globalThis as unknown as {
  fetch: (input: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<FetchResp>;
}).fetch;

export function toE164(raw: string): string {
  const s = (raw || '').trim();
  const digits = s.replace(/[^\d]/g, '');
  if (s.startsWith('+')) return '+' + digits;
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits.startsWith('1')) return '+' + digits;
  return digits ? '+' + digits : '';
}

function xmlEscape(s: string): string {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** Send one SMS via the Twilio REST API (used for the IVR-initiated first text). */
async function sendSms(to: string, body: string): Promise<{ ok: boolean; sid?: string; error?: string }> {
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

/** Verify the Twilio request signature against one or more candidate URLs. */
function signatureValid(req: Request): boolean {
  if (!SIGNATURE_ENFORCE) return true;
  const sig = req.header('X-Twilio-Signature');
  const token = twilioAuthToken.value();
  if (!sig || !token) return false;

  const params = (req.body || {}) as Record<string, string>;
  const sortedConcat = Object.keys(params).sort().map((k) => k + String(params[k])).join('');

  const proto = req.header('x-forwarded-proto') || req.protocol || 'https';
  const fwdHost = req.header('x-forwarded-host');
  const host = req.header('host');
  const path = req.originalUrl;
  const candidates = [
    process.env.PHONE_PUBLIC_URL ? process.env.PHONE_PUBLIC_URL + path : '',
    fwdHost ? `${proto}://${fwdHost}${path}` : '',
    fwdHost ? `https://${fwdHost}${path}` : '',
    host ? `${proto}://${host}${path}` : '',
    host ? `https://${host}${path}` : '',
    PUBLIC_URL + path,
  ].filter(Boolean);

  for (const url of candidates) {
    const expected = crypto.createHmac('sha1', token).update(Buffer.from(url + sortedConcat, 'utf-8')).digest('base64');
    try {
      if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return true;
    } catch { /* length mismatch → not equal */ }
  }
  return false;
}

interface PhoneSettings { repNumber: string; openHour: number; closeHour: number; tz: string; }
async function loadPhoneSettings(): Promise<PhoneSettings> {
  const fallback: PhoneSettings = { repNumber: DEF_REP, openHour: DEF_OPEN_HOUR, closeHour: DEF_CLOSE_HOUR, tz: DEF_TZ };
  try {
    const snap = await db().doc('settings/phone').get();
    const d = (snap.data() || {}) as Partial<PhoneSettings>;
    return {
      repNumber: typeof d.repNumber === 'string' && d.repNumber ? d.repNumber : fallback.repNumber,
      openHour: Number.isFinite(d.openHour) ? Number(d.openHour) : fallback.openHour,
      closeHour: Number.isFinite(d.closeHour) ? Number(d.closeHour) : fallback.closeHour,
      tz: typeof d.tz === 'string' && d.tz ? d.tz : fallback.tz,
    };
  } catch {
    return fallback;
  }
}

/** True if the current time falls within [openHour, closeHour) in the given tz. */
export function withinHours(now: Date, openHour: number, closeHour: number, tz: string): boolean {
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hour12: false }).format(now);
    let hour = parseInt(hourStr, 10);
    if (hour === 24) hour = 0; // some ICU builds render midnight as 24
    return hour >= openHour && hour < closeHour;
  } catch {
    return true; // if tz resolution fails, don't block the transfer
  }
}

interface NotifySettings { emailTo: string[]; smsTo: string[]; sendHomeownerConfirmation: boolean; voicemailSms: boolean; }
async function loadNotify(): Promise<NotifySettings> {
  try {
    const snap = await db().doc('settings/notifications').get();
    const d = (snap.data() || {}) as Partial<NotifySettings>;
    return {
      emailTo: Array.isArray(d.emailTo) && d.emailTo.length ? d.emailTo : DEFAULT_EMAIL_TO,
      smsTo: Array.isArray(d.smsTo) ? d.smsTo : [],
      sendHomeownerConfirmation: d.sendHomeownerConfirmation !== false,
      // Voicemail SMS alerts are OFF unless explicitly enabled: the A2P campaign
      // currently covers quote-request alerts only. Email always goes out.
      voicemailSms: d.voicemailSms === true,
    };
  } catch {
    return { emailTo: DEFAULT_EMAIL_TO, smsTo: [], sendHomeownerConfirmation: true, voicemailSms: false };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
//  SMS quote flow — pure state machine (exported for testing)
// ══════════════════════════════════════════════════════════════════════════════

export interface SmsSession {
  step: number | 'done';          // 1..6 = awaiting that answer; 'done' = complete
  name?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  zipCode?: string;
  projectType?: string;
  timeline?: string;
  budget?: string;
  leadId?: string;
  createdAtISO?: string;
  updatedAtISO?: string;
}

export interface CompletedLead {
  firstName: string;
  lastName: string;
  email: string;
  zipCode: string;
  projectType: string;
  timeline: string;
  budget: string;
  name: string;
}

export interface ReduceResult {
  session: SmsSession;
  reply: string;        // '' means send no message (e.g. STOP)
  completed?: CompletedLead;
}

const PRIVACY = 'Your info is for Red Brush use only and is never shared or resold. Reply STOP to opt out, HELP for help.';

const PROMPTS = {
  name: `Red Brush Painting here. To start your free painting quotes, reply with your name. ${PRIVACY}`,
  email: (name: string) => `Red Brush: Thanks, ${name}! Where should we send your free quotes? Reply with your email address. Reply STOP to opt out.`,
  zip: 'Great. Now the project details — reply with the ZIP code where the work will happen.',
  project: 'What type of project is this? Reply with a number:\n1) Interior\n2) Exterior\n3) Interior + Exterior\n4) Cabinets\n5) Deck / Fence Staining\n6) Commercial\n7) Something else',
  timeline: 'When would you like it finished? Reply:\n1) Flexible / still planning\n2) ASAP\n3) In 2-4 weeks\n4) In 1-3 months',
  budget: "What's your budget for the project? Reply:\n1) Not sure yet\n2) Under $1,000\n3) $1,000-$3,000\n4) $3,000-$5,000\n5) $5,000-$10,000\n6) $10,000+",
  help: 'Red Brush Painting free-quote text line. Answer each question to get matched with local painters. Reply RESTART to start over, STOP to opt out.',
  doneAlready: "You're all set — we'll be in touch soon with your free quotes. Reply RESTART to begin a new request.",
};

const PROJECT_BY_DIGIT: Record<string, string> = {
  '1': 'interior', '2': 'exterior', '3': 'interior-exterior', '4': 'cabinets',
  '5': 'deck-fence', '6': 'commercial', '7': 'other',
};
const TIMELINE_BY_DIGIT: Record<string, string> = {
  '1': 'flexible', '2': 'asap', '3': '2-4-weeks', '4': '1-3-months',
};
const BUDGET_BY_DIGIT: Record<string, string> = {
  '1': 'not-sure', '2': 'under-1k', '3': '1k-3k', '4': '3k-5k', '5': '5k-10k', '6': 'over-10k',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STOP_WORDS = new Set(['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT']);

function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().replace(/\s+/g, ' ').split(' ');
  const firstName = (parts[0] || name).slice(0, 60);
  const lastName = (parts.slice(1).join(' ') || '—').slice(0, 60);
  return { firstName, lastName };
}

function summary(c: CompletedLead): string {
  return `Process complete! We'll reach out soon with your free quotes.\n\n`
    + `Name: ${c.name}\n`
    + `Email: ${c.email}\n`
    + `ZIP: ${c.zipCode}\n`
    + `Project: ${label(PROJECT_TYPE_LABELS, c.projectType)}\n`
    + `Timeline: ${label(TIMELINE_LABELS, c.timeline)}\n`
    + `Budget: ${label(BUDGET_LABELS, c.budget)}\n\n`
    + 'Thank you for choosing Red Brush!';
}

function freshSession(): SmsSession {
  const iso = new Date().toISOString();
  return { step: 1, createdAtISO: iso, updatedAtISO: iso };
}

/**
 * Pure state-machine step. Given the existing session (or null) and the raw
 * inbound text, returns the next session, the reply to send, and — when the
 * flow completes — the collected lead.
 */
export function reduceSms(prev: SmsSession | null, rawText: string): ReduceResult {
  const text = (rawText || '').trim();
  const upper = text.toUpperCase();

  // Carrier-level opt-out: never reply.
  if (STOP_WORDS.has(upper)) return { session: prev || freshSession(), reply: '' };
  // HELP/INFO are answered by the Messaging Service's Advanced Opt-Out (branded
  // reply set in the Twilio console); replying here too would double-text.
  if (upper === 'HELP' || upper === 'INFO') return { session: prev || freshSession(), reply: '' };

  // No active session → begin the flow (don't consume this message as an answer).
  if (!prev || prev.step === undefined) {
    return { session: freshSession(), reply: PROMPTS.name };
  }
  if (upper === 'RESTART' || upper === 'RESET' || upper === 'START OVER') {
    return { session: freshSession(), reply: PROMPTS.name };
  }

  const s: SmsSession = { ...prev };
  s.updatedAtISO = new Date().toISOString();

  switch (s.step) {
    case 1: {
      if (!text) return { session: s, reply: 'Please reply with your name to continue.' };
      s.name = text.slice(0, 120);
      const { firstName, lastName } = splitName(s.name);
      s.firstName = firstName; s.lastName = lastName;
      s.step = 2;
      return { session: s, reply: PROMPTS.email(firstName) };
    }
    case 2: {
      if (!EMAIL_RE.test(text) || text.length > 254) {
        return { session: s, reply: "That doesn't look like a valid email. Please reply with a valid email address (e.g. you@example.com)." };
      }
      s.email = text;
      s.step = 3;
      return { session: s, reply: PROMPTS.zip };
    }
    case 3: {
      const zip = text.match(/\b\d{5}\b/);
      if (!zip) return { session: s, reply: 'Please reply with a valid 5-digit US ZIP code.' };
      s.zipCode = zip[0];
      s.step = 4;
      return { session: s, reply: PROMPTS.project };
    }
    case 4: {
      const v = PROJECT_BY_DIGIT[text];
      if (!v) return { session: s, reply: 'Please reply with a number from 1 to 7.\n' + PROMPTS.project };
      s.projectType = v;
      s.step = 5;
      return { session: s, reply: PROMPTS.timeline };
    }
    case 5: {
      const v = TIMELINE_BY_DIGIT[text];
      if (!v) return { session: s, reply: 'Please reply with a number from 1 to 4.\n' + PROMPTS.timeline };
      s.timeline = v;
      s.step = 6;
      return { session: s, reply: PROMPTS.budget };
    }
    case 6: {
      const v = BUDGET_BY_DIGIT[text];
      if (!v) return { session: s, reply: 'Please reply with a number from 1 to 6.\n' + PROMPTS.budget };
      s.budget = v;
      s.step = 'done';
      const completed: CompletedLead = {
        firstName: s.firstName || s.name || 'Unknown',
        lastName: s.lastName || '—',
        email: s.email || '',
        zipCode: s.zipCode || '',
        projectType: s.projectType || 'other',
        timeline: s.timeline || 'flexible',
        budget: v,
        name: s.name || `${s.firstName || ''} ${s.lastName || ''}`.trim(),
      };
      return { session: s, reply: summary(completed), completed };
    }
    case 'done':
    default:
      return { session: s, reply: PROMPTS.doneAlready };
  }
}

// ── Persistence + side effects ─────────────────────────────────────────────────
async function persistCompletedLead(from: string, c: CompletedLead): Promise<string | null> {
  try {
    const ref = db().collection('leads').doc();
    const createdAtISO = new Date().toISOString();
    const leadDoc = {
      firstName: c.firstName,
      lastName: c.lastName,
      phone: from,
      email: c.email,
      zipCode: c.zipCode,
      projectType: c.projectType,
      timeline: c.timeline,
      budget: c.budget,
      description: 'Submitted via phone text-quote system.',
      status: 'new',
      notes: [],
      flags: {},
      source: { page: 'phone-sms', channel: 'sms' },
      smsConsent: true,
      createdAt: FieldValue.serverTimestamp(),
      createdAtISO,
    };
    await ref.set(leadDoc);

    // Team notifications — reuse the same builders as the web lead pipeline.
    const record: LeadRecord = {
      firstName: c.firstName, lastName: c.lastName, phone: from, email: c.email,
      zipCode: c.zipCode, projectType: c.projectType as LeadRecord['projectType'],
      timeline: c.timeline as LeadRecord['timeline'], budget: c.budget as LeadRecord['budget'],
      source: { page: 'phone-sms' }, id: ref.id, createdAtISO,
      smsConsent: true, // they started the text flow themselves
    };
    try {
      const settings = await loadNotify();
      const batch = db().batch();
      const teamMail = buildLeadEmail(record);
      // One email to every team recipient (see index.ts).
      if (settings.emailTo.length) {
        batch.set(db().collection('mail').doc(), {
          to: settings.emailTo, replyTo: c.email,
          message: { subject: teamMail.subject, html: teamMail.html, text: teamMail.text },
          leadId: ref.id, kind: 'lead-notification',
        });
      }
      if (settings.sendHomeownerConfirmation && c.email) {
        const conf = buildConfirmationEmail(record);
        batch.set(db().collection('mail').doc(), {
          to: c.email, message: { subject: conf.subject, html: conf.html, text: conf.text },
          leadId: ref.id, kind: 'homeowner-confirmation',
        });
      }
      await batch.commit();

      const smsBody = buildLeadSms(record, PUBLIC_URL);
      for (const raw of settings.smsTo) {
        const to = toE164(raw);
        const result = await sendSms(to, smsBody);
        await db().collection('messages').doc().set({
          to, body: smsBody, leadId: ref.id,
          delivery: result.ok
            ? { state: 'SUCCESS', sid: result.sid ?? null, at: FieldValue.serverTimestamp() }
            : { state: 'ERROR', error: result.error ?? 'unknown', at: FieldValue.serverTimestamp() },
        });
      }

      // Team Telegram alert — same as website / Meta leads.
      const tg = buildLeadTelegram(record, PUBLIC_URL);
      const tgResults = await notifyTelegramTeam(tg.html, { text: 'Open lead in admin', url: tg.url });
      for (const r of tgResults) {
        await db().collection('messages').doc().set({
          channel: 'telegram', to: `telegram:${r.chatId}`, body: tg.html, leadId: ref.id,
          delivery: r.ok
            ? { state: 'SUCCESS', sid: r.messageId ?? null, at: FieldValue.serverTimestamp() }
            : { state: 'ERROR', error: r.error ?? 'unknown', at: FieldValue.serverTimestamp() },
        });
      }
    } catch (err) {
      console.error('phone.notify.error', { leadId: ref.id, error: err });
    }
    return ref.id;
  } catch (err) {
    console.error('phone.lead.persist.error', err);
    return null;
  }
}

/** Kick off the SMS quote flow (used by the IVR press-1 branch). */
async function startQuoteFlow(to: string): Promise<void> {
  const session = freshSession();
  try {
    await db().collection('smsSessions').doc(to).set(session);
  } catch (err) {
    console.error('phone.startflow.session.error', err);
  }
  await sendSms(to, PROMPTS.name);
}

// ══════════════════════════════════════════════════════════════════════════════
//  Express app
// ══════════════════════════════════════════════════════════════════════════════
const app = express();
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false }));

function twiml(res: Response, xml: string): void {
  res.set('Content-Type', 'text/xml').status(200).send(`<?xml version="1.0" encoding="UTF-8"?>${xml}`);
}

app.get('/voice/health', (_req, res) => { res.json({ status: 'ok', ts: new Date().toISOString() }); });

// ── Voice: incoming call → greeting + menu ─────────────────────────────────────
app.post('/voice/incoming', (req: Request, res: Response) => {
  if (!signatureValid(req)) return res.status(403).send('invalid signature');
  // Simple menu: "press 1 to book an estimate" → voicemail. If the caller
  // presses nothing, the menu repeats once, then goes to voicemail anyway.
  const attempt = parseInt(String(req.query.attempt ?? '1'), 10) || 1;
  const greeting = attempt === 1
    ? 'Welcome to Red Brush. To book a painting estimate, press 1.'
    : 'To book a painting estimate, press 1.';
  const next = attempt < 2
    ? `<Redirect method="POST">/voice/incoming?attempt=${attempt + 1}</Redirect>`
    : `<Redirect method="POST">/voice/voicemail</Redirect>`;
  twiml(res,
    `<Response>`
    + `<Gather input="dtmf" numDigits="1" action="/voice/menu" method="POST" timeout="6">`
    + `<Say voice="${VOICE}">${xmlEscape(greeting)}</Say>`
    + `</Gather>`
    + next
    + `</Response>`);
});

// ── Voice: handle the key press ────────────────────────────────────────────────
app.post('/voice/menu', async (req: Request, res: Response) => {
  if (!signatureValid(req)) return res.status(403).send('invalid signature');
  const digit = String((req.body?.Digits ?? '')).trim();
  const caller = toE164(String(req.body?.From ?? ''));

  if (digit === '1' && !CONSUMER_SMS_ENABLED) {
    // Book an estimate → ring the rep (settings/phone.repNumber) during business
    // hours; no answer, after hours, or no number set → voicemail.
    const settings = await loadPhoneSettings();
    const open = withinHours(new Date(), settings.openHour, settings.closeHour, settings.tz);
    if (open && settings.repNumber) {
      const rep = xmlEscape(settings.repNumber);
      const callerId = TWILIO_FROM ? ` callerId="${xmlEscape(TWILIO_FROM)}"` : '';
      twiml(res,
        `<Response>`
        + `<Say voice="${VOICE}">Connecting you with Red Brush to book your estimate. Please hold.</Say>`
        + `<Dial timeout="25" action="/voice/dial-result" method="POST"${callerId}>${rep}</Dial>`
        + `</Response>`);
      return;
    }
    twiml(res, `<Response><Redirect method="POST">/voice/voicemail</Redirect></Response>`);
    return;
  }

  if (digit === '1') {
    if (caller) await startQuoteFlow(caller);
    twiml(res,
      `<Response><Say voice="${VOICE}">Great! You'll receive a text message shortly to start your free quote request. Thank you for choosing Red Brush.</Say><Hangup/></Response>`);
    return;
  }

  if (digit === '2') {
    const settings = await loadPhoneSettings();
    const open = withinHours(new Date(), settings.openHour, settings.closeHour, settings.tz);
    if (open && settings.repNumber) {
      const rep = xmlEscape(settings.repNumber);
      const callerId = TWILIO_FROM ? ` callerId="${xmlEscape(TWILIO_FROM)}"` : '';
      twiml(res,
        `<Response>`
        + `<Say voice="${VOICE}">Connecting you with a Red Brush representative now. Please hold.</Say>`
        + `<Dial timeout="25" action="/voice/dial-result" method="POST"${callerId}>${rep}</Dial>`
        + `</Response>`);
      return;
    }
    // Outside hours (or no rep line configured): read hours (and offer the text
    // option only when consumer texting is enabled).
    if (!CONSUMER_SMS_ENABLED) {
      twiml(res,
        `<Response><Say voice="${VOICE}">Our representatives are available every day from 8 a.m. to 8 p.m. Pacific time, `
        + `and you can request free quotes anytime at red brush painting dot com.</Say>`
        + `<Redirect method="POST">/voice/voicemail</Redirect></Response>`);
      return;
    }
    twiml(res,
      `<Response>`
      + `<Gather input="dtmf" numDigits="1" action="/voice/menu" method="POST" timeout="6">`
      + `<Say voice="${VOICE}">Our representatives are available every day from 8 a.m. to 8 p.m. Pacific time. `
      + `To receive free quotes by text right now, press 1. Otherwise, please call back during business hours.</Say>`
      + `</Gather>`
      + `<Say voice="${VOICE}">Thank you for calling Red Brush. Goodbye.</Say>`
      + `<Hangup/>`
      + `</Response>`);
    return;
  }

  twiml(res,
    `<Response><Say voice="${VOICE}">Sorry, that wasn't a valid option.</Say><Redirect method="POST">/voice/voicemail</Redirect></Response>`);
});

// ── Voice: after ringing the rep — voicemail if nobody picked up ───────────────
app.post('/voice/dial-result', (req: Request, res: Response) => {
  if (!signatureValid(req)) return res.status(403).send('invalid signature');
  const status = String(req.body?.DialCallStatus ?? '');
  if (status === 'completed' || status === 'answered') return twiml(res, '<Response><Hangup/></Response>');
  twiml(res,
    `<Response><Say voice="${VOICE}">Sorry, no one is available to take your call right now.</Say>`
    + `<Redirect method="POST">/voice/voicemail</Redirect></Response>`);
});

// ── Voice: record a voicemail ──────────────────────────────────────────────────
app.post('/voice/voicemail', (req: Request, res: Response) => {
  if (!signatureValid(req)) return res.status(403).send('invalid signature');
  twiml(res,
    `<Response>`
    + `<Say voice="${VOICE}">Please leave your name, phone number, address, and a short description of your painting project after the tone, `
    + `and a Red Brush representative will call you back to schedule your estimate. Press the pound key when you are finished.</Say>`
    + `<Record maxLength="120" playBeep="true" finishOnKey="#" timeout="7" trim="trim-silence" `
    + `action="/voice/voicemail-done" method="POST" `
    + `recordingStatusCallback="/voice/recording" recordingStatusCallbackMethod="POST" recordingStatusCallbackEvent="completed"/>`
    + `<Say voice="${VOICE}">We didn't receive a message. Thank you for calling Red Brush. Goodbye.</Say>`
    + `<Hangup/>`
    + `</Response>`);
});

app.post('/voice/voicemail-done', (req: Request, res: Response) => {
  if (!signatureValid(req)) return res.status(403).send('invalid signature');
  twiml(res,
    `<Response><Say voice="${VOICE}">Thank you. Your message has been received, and a Red Brush representative will call you back soon. Goodbye.</Say><Hangup/></Response>`);
});

/** Pure builder for the voicemail notification (exported for tests). */
export function buildVoicemailNotice(v: { from: string; durationSec: number; recordingUrl: string; receivedISO: string }): {
  subject: string; text: string; html: string; sms: string; telegram: string; recordingMp3: string;
} {
  const from = v.from || 'Unknown caller';
  const mp3 = v.recordingUrl ? `${v.recordingUrl}.mp3` : '';
  const when = new Date(v.receivedISO).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  const subject = headerSafe(`New Red Brush voicemail from ${from}`);
  const text = `New voicemail on the Red Brush line (839) 888-2388.\n\n`
    + `From: ${from}\nLength: ${v.durationSec} seconds\nReceived: ${when} (Pacific)\n`
    + (mp3 ? `Recording: ${mp3}\n(If prompted to sign in, use the Twilio console: Monitor > Call logs.)\n` : '');
  const html = `<div style="font-family:sans-serif;max-width:560px;color:#1a0a0a;">`
    + `<h2 style="margin:0 0 12px;">New voicemail on the Red Brush line</h2>`
    + `<p style="margin:4px 0;"><strong>From:</strong> <a href="tel:${escapeHtml(from)}">${escapeHtml(from)}</a></p>`
    + `<p style="margin:4px 0;"><strong>Length:</strong> ${escapeHtml(v.durationSec)} seconds</p>`
    + `<p style="margin:4px 0;"><strong>Received:</strong> ${escapeHtml(when)} (Pacific)</p>`
    + (mp3 ? `<p style="margin:16px 0;"><a href="${escapeHtml(mp3)}" style="background:#c0392b;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:700;">Play recording</a></p>`
      + `<p style="font-size:12px;color:#888;">If the link asks you to sign in, open the Twilio console: Monitor &gt; Call logs.</p>` : '')
    + `</div>`;
  const sms = `Red Brush alert: New voicemail from ${from} (${v.durationSec}s). Check email for the recording. Reply STOP to opt out.`;
  const telegram = `<b>New voicemail (estimate line)</b>\n`
    + `From: ${escapeHtml(from)}\nLength: ${escapeHtml(v.durationSec)} seconds\nReceived: ${escapeHtml(when)} (Pacific)`;
  return { subject, text, html, sms, telegram, recordingMp3: mp3 };
}

// ── Voice: recording finished → store + notify the team ────────────────────────
app.post('/voice/recording', async (req: Request, res: Response) => {
  if (!signatureValid(req)) return res.status(403).send('invalid signature');
  const b = (req.body || {}) as Record<string, string>;
  const recordingSid = String(b.RecordingSid || '');
  const recordingUrl = String(b.RecordingUrl || '');
  const durationSec = parseInt(String(b.RecordingDuration || '0'), 10) || 0;
  const callSid = String(b.CallSid || '');
  let from = '';
  // The recording callback doesn't include From; look it up from the call.
  try {
    const token = twilioAuthToken.value();
    if (token && callSid && TWILIO_ACCOUNT_SID) {
      const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${token}`).toString('base64');
      const r = await (globalThis as unknown as { fetch: (u: string, i: { headers: Record<string, string> }) => Promise<FetchResp> })
        .fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Calls/${callSid}.json`, { headers: { Authorization: `Basic ${auth}` } });
      const call = (await r.json().catch(() => ({}))) as { from?: string };
      from = toE164(String(call.from || ''));
    }
  } catch (err) {
    console.error('phone.voicemail.calllookup.error', err);
  }

  const receivedISO = new Date().toISOString();
  try {
    await db().collection('voicemails').doc(recordingSid || db().collection('voicemails').doc().id).set({
      from, callSid, recordingSid, recordingUrl, durationSec,
      status: 'new', receivedISO, createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.error('phone.voicemail.persist.error', err);
  }

  // Ignore empty / accidental recordings (hang-up right at the beep).
  if (durationSec >= 2) {
    try {
      const settings = await loadNotify();
      const n = buildVoicemailNotice({ from, durationSec, recordingUrl, receivedISO });
      if (settings.emailTo.length) {
        await db().collection('mail').doc().set({
          to: settings.emailTo,
          message: { subject: n.subject, html: n.html, text: n.text },
          kind: 'voicemail-notification', recordingSid,
        });
      }
      const tgResults = await notifyTelegramTeam(n.telegram,
        n.recordingMp3 ? { text: 'Play recording', url: n.recordingMp3 } : undefined);
      for (const r of tgResults) {
        await db().collection('messages').doc().set({
          channel: 'telegram', to: `telegram:${r.chatId}`, body: n.telegram, kind: 'voicemail-alert', recordingSid,
          delivery: r.ok
            ? { state: 'SUCCESS', sid: r.messageId ?? null, at: FieldValue.serverTimestamp() }
            : { state: 'ERROR', error: r.error ?? 'unknown', at: FieldValue.serverTimestamp() },
        });
      }
      if (settings.voicemailSms) {
        for (const raw of settings.smsTo) {
          const to = toE164(raw);
          const result = await sendSms(to, n.sms);
          await db().collection('messages').doc().set({
            to, body: n.sms, kind: 'voicemail-alert', recordingSid,
            delivery: result.ok
              ? { state: 'SUCCESS', sid: result.sid ?? null, at: FieldValue.serverTimestamp() }
              : { state: 'ERROR', error: result.error ?? 'unknown', at: FieldValue.serverTimestamp() },
          });
        }
      }
    } catch (err) {
      console.error('phone.voicemail.notify.error', err);
    }
  }
  res.status(204).send('');
});

// ── SMS: inbound message → advance the quote flow ──────────────────────────────
app.post('/sms/incoming', async (req: Request, res: Response) => {
  if (!signatureValid(req)) return res.status(403).send('invalid signature');
  const from = toE164(String(req.body?.From ?? ''));
  const bodyText = String(req.body?.Body ?? '');
  if (!from) return twiml(res, '<Response></Response>');
  // Staff-alert-only campaign: no conversational replies. STOP/START/HELP are
  // answered by the Messaging Service's Advanced Opt-Out.
  if (!CONSUMER_SMS_ENABLED) return twiml(res, '<Response></Response>');

  // Load (and expire) the session.
  let prev: SmsSession | null = null;
  try {
    const snap = await db().collection('smsSessions').doc(from).get();
    if (snap.exists) {
      const d = snap.data() as SmsSession;
      const age = Date.now() - Date.parse(d.updatedAtISO || d.createdAtISO || '');
      if (!Number.isFinite(age) || age <= SESSION_TTL_MS) prev = d;
    }
  } catch (err) {
    console.error('phone.sms.session.load.error', err);
  }

  const result = reduceSms(prev, bodyText);

  if (result.completed) {
    const leadId = await persistCompletedLead(from, result.completed);
    if (leadId) result.session.leadId = leadId;
  }

  try {
    await db().collection('smsSessions').doc(from).set(result.session);
  } catch (err) {
    console.error('phone.sms.session.save.error', err);
  }

  if (!result.reply) return twiml(res, '<Response></Response>');
  twiml(res, `<Response><Message>${xmlEscape(result.reply)}</Message></Response>`);
});

export const phoneApp = app;
