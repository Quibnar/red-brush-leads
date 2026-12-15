import { onRequest } from 'firebase-functions/v2/https';
import { setGlobalOptions } from 'firebase-functions/v2';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAppCheck } from 'firebase-admin/app-check';
import express, { type NextFunction, type Request, type Response } from 'express';

import { leadSchema, zodErrorToFields, type LeadInput } from './lead-schema';
import { allowRequest } from './ratelimit';
import { clientAddress, hashIp, escapeHtml } from './util';
import { eventsBatchSchema, writeJourneyBatch } from './events';
import { outOfAreaReason, classifyVisitor } from './bots';
import { newsApp } from './news';
import { phoneApp, phoneSecrets } from './phone';
import { pagesApp } from './pages';
import { dispatchLead, loadSettings, sendSms, toE164, twilioAuthToken } from './lead-pipeline';
import { SMS_OPTIN_CONSENT_TEXT, SMS_OPTIN_CONFIRMATION, OPTIN_CONFIRM_WINDOW_MS } from './sms-optin';
import { telegramBotToken, telegramWebhook } from './telegram';
import { metaLeadsApp, metaSecrets } from './meta-leads';

if (!getApps().length) initializeApp();
const db = getFirestore();
setGlobalOptions({ region: 'us-central1', maxInstances: 10 });

// ── Config (env-overridable) ────────────────────────────────────────────────
const RATE_MAX = parseInt(process.env.RATE_MAX || '5', 10);
const RATE_WINDOW_MS = parseInt(process.env.RATE_WINDOW_MS || '600000', 10); // 10 min
// Journey events are far chattier than leads, so they get their own generous
// per-IP budget on a separate counter bucket (see allowRequest `bucket`).
const EVENTS_RATE_MAX = parseInt(process.env.EVENTS_RATE_MAX || '120', 10);
const EVENTS_RATE_WINDOW_MS = parseInt(process.env.EVENTS_RATE_WINDOW_MS || '600000', 10); // 10 min
// Backstop keyed on the address that actually connected to Cloud Run (review
// H1). Behind Firebase Hosting that is a shared CDN edge, so the ceiling is far
// above real traffic; on a direct hit to the function URL it is the caller, so
// a forged Fastly-Client-IP can't buy unlimited requests.
const EDGE_RATE_MAX = parseInt(process.env.EDGE_RATE_MAX || '30', 10);
// SMS opt-in: per visitor, per edge, and a project-wide daily ceiling.
const OPTIN_RATE_MAX = 5;
const OPTIN_EDGE_MAX = 20;
const OPTIN_DAILY_MAX = parseInt(process.env.OPTIN_DAILY_MAX || '25', 10);
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;
// App Check (reCAPTCHA Enterprise via Firebase App Check) protects lead
// submissions: the website attaches a short-lived token in X-Firebase-AppCheck.
// While APPCHECK_ENFORCE is not 'true' this runs in MONITOR mode — every lead
// is accepted, and the log line `appcheck.monitor` records whether it carried
// a valid token. Once (nearly) all real leads show verified:true, set
// APPCHECK_ENFORCE=true in functions/.env and redeploy `api`.
// Journey events (/api/events) are never enforced: the token is only loaded on
// quote forms, and events fire on every page.
const APPCHECK_ENFORCE = process.env.APPCHECK_ENFORCE === 'true';

async function appCheckOk(req: Request, route: 'leads' | 'events'): Promise<boolean> {
  if (route === 'events') return true;
  const token = req.header('X-Firebase-AppCheck');
  let verified = false;
  let reason = 'missing';
  if (token) {
    try {
      await getAppCheck().verifyToken(token);
      verified = true;
      reason = 'ok';
    } catch {
      reason = 'invalid';
    }
  }
  if (!APPCHECK_ENFORCE) {
    console.log('appcheck.monitor', { route, verified, reason });
    return true;
  }
  if (!verified) console.warn('appcheck.rejected', { route, reason });
  return verified;
}

const app = express();
app.disable('x-powered-by');
// Route-aware body parsing: leads stay tight (16kb); the events batch endpoint
// gets more room for a full clickstream burst.
const jsonSmall = express.json({ limit: '16kb' });
const jsonLarge = express.json({ limit: '64kb' });
app.use((req, res, next) => (req.path === '/api/events' ? jsonLarge : jsonSmall)(req, res, next));

app.get('/api/health', async (req, res) => {
  try {
    await db.doc('settings/notifications').get(); // Firestore reachability
    // ipSource: 'fastly' when Firebase Hosting supplied the visitor IP header
    // (expected for redbrushpainting.com/api/health); 'edge' on a direct hit.
    // Rate limiting assumes 'fastly' behind Hosting (review H1).
    const ipSource = req.header('fastly-client-ip') ? 'fastly' : 'edge';
    res.json({ status: 'ok', timestamp: new Date().toISOString(), ipSource });
  } catch (err) {
    console.error('health.error', err);
    res.status(503).json({ status: 'unhealthy' });
  }
});

app.post('/api/leads', async (req: Request, res: Response) => {
  // 1. App Check (monitor mode until APPCHECK_ENFORCE=true).
  if (!(await appCheckOk(req, 'leads'))) {
    return res.status(401).json({ error: 'app-check' });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;

  // 2. Honeypot — a real user never fills rb_hp. Silently accept, don't persist.
  const honeypot = typeof body.rb_hp === 'string' ? body.rb_hp.trim() : '';
  if (honeypot !== '') {
    return res.status(200).json({ ok: true });
  }

  // 3. Rate limit per visitor IP, plus the unforgeable connecting-edge backstop.
  const { ip, edge } = clientAddress(req.headers as Record<string, unknown>, req.ip);
  if (!(await allowRequest(db, ip, { max: RATE_MAX, windowMs: RATE_WINDOW_MS }))
    || !(await allowRequest(db, edge, { max: EDGE_RATE_MAX, windowMs: RATE_WINDOW_MS, bucket: 'edge-leads' }))) {
    console.warn('lead.rate-limited', { ipHash: hashIp(ip), edgeHash: hashIp(edge) });
    return res.status(429).json({ error: 'rate-limited' });
  }

  // 4. Validate against the shared contract.
  const parsed = leadSchema.safeParse(body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'validation', fields: zodErrorToFields(parsed.error) });
  }
  const lead: LeadInput = parsed.data;

  // 5. Persist FIRST (audit H2) — a notification failure must never lose a lead.
  const ref = db.collection('leads').doc();
  const createdAtISO = new Date().toISOString();
  try {
    await ref.set({
      ...lead,
      status: 'new',
      notes: [],
      flags: {},
      source: lead.source ?? { page: '/contact' },
      createdAt: FieldValue.serverTimestamp(),
      createdAtISO,
    });
  } catch (err) {
    console.error('lead.persist.error', { ip, error: err });
    return res.status(500).json({ error: 'internal' });
  }

  // 5b. Stitch the originating visitor session to this lead (best-effort). This
  //     is what completes the story: ad click → session events → this lead. A
  //     failure here must never fail the lead, so it is caught and logged.
  const stitchSessionId = (lead.source as { sessionId?: string } | undefined)?.sessionId;
  if (stitchSessionId && /^[A-Za-z0-9_-]{8,64}$/.test(stitchSessionId)) {
    try {
      await db.collection('sessions').doc(stitchSessionId).set(
        {
          leadId: ref.id,
          status: 'converted',
          // A completed lead is proof of a human, whatever the UA said.
          isBot: false,
          convertedAt: FieldValue.serverTimestamp(),
          convertedAtISO: createdAtISO,
        },
        { merge: true },
      );
    } catch (err) {
      console.error('lead.session.stitch.error', { leadId: ref.id, error: err });
    }
  }

  // 5c + 6. Painter match + notifications (shared with Meta lead ads; see
  //     lead-pipeline.ts). Best-effort — never fails the request.
  await dispatchLead(ref, lead, createdAtISO);

  return res.status(200).json({ ok: true });
});

// ── First-party visitor-story events (see functions/src/events.ts) ──────────
// Accepts a batch of journey events and writes them to our own `sessions`
// collection. No third-party vendor ever receives this data.
app.post('/api/events', async (req: Request, res: Response) => {
  if (!(await appCheckOk(req, 'events'))) {
    return res.status(401).json({ error: 'app-check' });
  }

  const parsed = eventsBatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'validation' });
  }

  // Crawlers are RECORDED but LABELLED, never silently dropped: two thirds of
  // the sessions collection is robots (see bots.ts), and the dashboard needs to
  // show the funnel with them excluded by default — but also to show them on
  // demand, e.g. to confirm AdsBot is crawling the landing pages. So every
  // session carries isBot / botReason, and the dashboard filters on it.
  const ua = (req.header('user-agent') || '').slice(0, 300) || null;
  const geo = req.header('x-appengine-country') || req.header('x-country-code') || null;
  // Classify along a spectrum from UA + in-page signals. isBot is reserved for
  // confirmed crawler/automation only; out-of-area is a separate, orthogonal tag
  // (a real visitor, just not serviceable) so it is filtered, never hidden.
  const cls = classifyVisitor({ ua, signals: parsed.data.meta.signals });
  const geoOutOfArea = outOfAreaReason(geo) !== null;

  // Chatty stream → its own rate-limit bucket so it can't starve /api/leads.
  const { ip } = clientAddress(req.headers as Record<string, unknown>, req.ip);
  if (!(await allowRequest(db, ip, {
    max: EVENTS_RATE_MAX, windowMs: EVENTS_RATE_WINDOW_MS, bucket: 'events',
  }))) {
    return res.status(429).json({ error: 'rate-limited' });
  }

  try {
    await writeJourneyBatch(db, parsed.data, {
      ipHash: hashIp(ip), // hashed — raw IP is never stored
      ua,
      geo,
      isBot: cls.isBot,
      botReason: cls.botReason,
      visitorClass: cls.visitorClass,
      geoOutOfArea,
    });
  } catch (err) {
    console.error('events.persist.error', err);
    return res.status(500).json({ error: 'internal' });
  }

  // 202: accepted. sendBeacon ignores the body, so keep it minimal.
  return res.status(202).json({ ok: true });
});

// ── Staff SMS alert opt-in (public web form on /legal/sms-alerts) ────────────
// A2P 10DLC evidence: a live, working web opt-in. Submissions are stored as
// 'pending' with the exact consent text, the number gets the confirmation text
// right away (as the page and the registered campaign describe), and an admin
// confirms the person is a team member before adding the number to
// settings/notifications.smsTo.
//
// Abuse limits (review H1), so the form can't be used to text arbitrary
// numbers at Red Brush's cost: US numbers only; per visitor and per connecting
// edge per hour; a project-wide daily ceiling on valid submissions; and at most
// one confirmation text per number per 30 days.
app.post('/api/sms-optin', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (typeof body.rb_hp === 'string' && body.rb_hp.trim() !== '') return res.status(200).json({ ok: true });

  const { ip, edge } = clientAddress(req.headers as Record<string, unknown>, req.ip);
  if (!(await allowRequest(db, ip, { max: OPTIN_RATE_MAX, windowMs: HOUR_MS, bucket: 'smsoptin' }))
    || !(await allowRequest(db, edge, { max: OPTIN_EDGE_MAX, windowMs: HOUR_MS, bucket: 'smsoptin-edge' }))) {
    return res.status(429).json({ error: 'rate-limited' });
  }

  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  const phone = toE164(typeof body.phone === 'string' ? body.phone : '');
  const fields: Record<string, string> = {};
  if (name.length < 2) fields.name = 'Please enter your name.';
  if (!/^\+1\d{10}$/.test(phone)) fields.phone = 'Please enter a valid US mobile number.';
  if (body.consent !== true) fields.consent = 'Please check the box to agree to receive alert texts.';
  if (Object.keys(fields).length) return res.status(400).json({ error: 'validation', fields });

  // Project-wide ceiling, counted only for valid submissions.
  if (!(await allowRequest(db, 'all', { max: OPTIN_DAILY_MAX, windowMs: DAY_MS, bucket: 'smsoptin-daily' }))) {
    console.warn('smsoptin.daily-cap');
    return res.status(429).json({ error: 'rate-limited' });
  }

  const ref = db.collection('smsOptIns').doc();
  const createdAtISO = new Date().toISOString();
  try {
    await ref.set({
      name, phone, status: 'pending', method: 'web-form', page: '/legal/sms-alerts',
      consentText: SMS_OPTIN_CONSENT_TEXT, consentAtISO: createdAtISO,
      ipHash: hashIp(ip), userAgent: String(req.header('user-agent') || '').slice(0, 300),
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.error('smsoptin.persist.error', err);
    return res.status(500).json({ error: 'internal' });
  }

  // Confirmation text (consented above): once per number per 30 days, so
  // repeated submissions of someone else's number can't spam them.
  let sms: { ok: boolean; sid?: string; error?: string } = { ok: false, error: 'skipped-recent-confirmation' };
  if (await allowRequest(db, phone, { max: 1, windowMs: OPTIN_CONFIRM_WINDOW_MS, bucket: 'smsoptin-number' })) {
    sms = await sendSms(phone, SMS_OPTIN_CONFIRMATION);
    if (!sms.ok) console.warn('smsoptin.confirm.failed', sms.error);
  } else {
    console.info('smsoptin.confirm.skipped', { last4: phone.slice(-4), reason: 'recent-confirmation' });
  }

  // Tell the team (best-effort).
  try {
    const settings = await loadSettings();
    const last4 = phone.slice(-4);
    await db.collection('mail').doc().set({
      to: settings.emailTo,
      message: {
        subject: `SMS alert opt-in: ${name} (…${last4})`,
        text: `${name} (${phone}) opted in to Red Brush staff SMS alerts via redbrushpainting.com/legal/sms-alerts at ${createdAtISO}.\n\nIf this is a Red Brush team member, add ${phone} under Admin → Settings → SMS recipients. Otherwise ignore this email.`,
        html: `<p>${escapeHtml(name)} (${escapeHtml(phone)}) opted in to Red Brush staff SMS alerts via redbrushpainting.com/legal/sms-alerts at ${escapeHtml(createdAtISO)}.</p><p>If this is a Red Brush team member, add ${escapeHtml(phone)} under Admin → Settings → SMS recipients. Otherwise ignore this email.</p>`,
      },
      kind: 'sms-optin-notification',
      optInId: ref.id,
    });
    await ref.update({ confirmation: sms.ok ? { sid: sms.sid ?? null } : { error: sms.error ?? 'unknown' } });
  } catch (err) {
    console.error('smsoptin.notify.error', err);
  }
  return res.status(200).json({ ok: true });
});

// Telegram bot webhook (team lead alerts: /start <invite code>, /stop).
app.post('/api/telegram/webhook', telegramWebhook);

// JSON error middleware — never leak internals; always JSON on /api.
app.use('/api', (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  console.error('api.error', { url: req.url, error: err instanceof Error ? err.stack : String(err) });
  if (res.headersSent) return;
  res.status(500).json({ error: 'internal' });
});

export const api = onRequest({ secrets: [twilioAuthToken, telegramBotToken] }, app);

// News (blog) SSR — separate function so a news request can never affect lead
// intake. Serves /news, /news/<slug>, and /news-sitemap.xml from Firestore.
export const news = onRequest(newsApp);

// Meta (Facebook/Instagram) Instant Form leads → `leads` + the same
// notification pipeline as website quotes. Hosting rewrite /meta/** → here.
// Needs META_APP_SECRET, META_PAGE_TOKEN, META_VERIFY_TOKEN (see meta-leads.ts).
export const metaLeads = onRequest({ secrets: metaSecrets }, metaLeadsApp);
// Backup sweep: every 15 min, recover any Meta lead the webhook missed (same path, deduped).
export { metaLeadsSweep } from './meta-leads';

// Meta Conversions API for CRM — lead stages back to Meta (off until settings/metaCrm is set). See meta-crm.ts.
export { metaCrmEvents } from './meta-crm';
// Uncontacted-lead alarm: every 30 min (business hours), digest of leads still 'new' after 2 h / 24 h.
export { leadWatch } from './lead-watch';

// Twilio Voice IVR + SMS quote flow (needs the Auth Token for signature checks + outbound SMS).
export const phone = onRequest({ secrets: phoneSecrets }, phoneApp);

// Marketplace SSR — painter profiles, painters index, painter sitemap, and the
// verified-job review-capture form. Reads Firestore via the Admin SDK.
export const pages = onRequest(pagesApp);

// Callable: self-service admin-claim provisioning for the /admin dashboard.
export { grantAdmin } from './admin';

// Callable: the original Content Studio chat. RETIRED from the dashboard (its
// page now redirects to the News assistant); kept deployed so an old open tab
// still works. Safe to remove later. Draft-only —
// never writes or publishes articles itself. Needs the Anthropic API key
// (the secret is bound inside the onCall definition in content-studio.ts).
export { contentStudio } from './content-studio';

// Trigger: copies the previous version of every changed or deleted article into
// articleRevisions, so no edit — human or AI — can lose content.
export { articleHistory } from './article-history';

// News assistant (admin News page): Claude chat that knows every article, can
// create NEW drafts and PROPOSE edits (a person accepts them in the editor);
// plus the nightly topic scout (articleIdeas). Never updates/deletes articles.
export { newsAssistant, newsScout } from './news-assistant';

// News publishing timer: version-bound approval, publish slots, a publisher
// every 10 minutes, and a guard that clears approval when an article is edited.
export { newsScheduler, newsPublisher, newsApprovalGuard } from './news-schedule';

// Callable: admin-only Telegram alert bot management (connect, invite link, chats, test).
export { telegramAdmin } from './telegram';

// Callable: admin-only user management (create/list/promote/verify/disable/delete).
export { manageAdmins } from './users';

// Callables: painter portal (redbrushleads.com) onboarding + admin review.
export { painterRegister, painterSaveApplication, adminReviewApplication, portalSendVerification } from './portal';

// Post Generator (admin dashboard → post-generator.html): AI-scouted Pinterest
// pitches → Nano Banana images → operator approval → scheduled posting.
// Secrets: ANTHROPIC_API_KEY (shared), GEMINI_API_KEY, PINTEREST_APP_SECRET.
export { postGenerator, postGeneratorScout, postGeneratorPublisher, pinterestOAuth } from './post-generator';

// SEO monitor: daily Search Console snapshot (performance + index status) to
// Firestore `seoSnapshots`. Raw data only — the Terminal agent interprets it.
export { seoMonitor } from './seo-assistant';

// Google Ads monitor: daily campaign + search-terms snapshot to `adsSnapshots`.
// Raw data only. Secrets: GOOGLE_ADS_CLIENT_SECRET/REFRESH_TOKEN/DEVELOPER_TOKEN.
// TEMPORARILY DISABLED (2026-10-10): its three Google Ads secrets don't exist in
// Secret Manager yet, so every `firebase deploy --only functions` stopped to ask
// for them. Never deployed, so this changes nothing live. Re-enable this line
// after running `firebase functions:secrets:set` for GOOGLE_ADS_CLIENT_SECRET,
// GOOGLE_ADS_REFRESH_TOKEN and GOOGLE_ADS_DEVELOPER_TOKEN (see ads-monitor.ts).
// export { adsMonitor } from './ads-monitor';

// Terminal: admin-only Claude agent with READ-ONLY tools over the marketing
// systems (SEO, Ads, leads, sessions, reviews, articles, cities).
// Secret: ANTHROPIC_API_KEY (shared).
export { terminal } from './terminal';
