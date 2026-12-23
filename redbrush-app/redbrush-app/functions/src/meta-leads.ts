import { defineSecret } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import express, { type Request, type Response } from 'express';

import { dispatchLead, loadSettings, twilioAuthToken } from './lead-pipeline';
import { assessNewLead, loadLeadQualitySettings } from './lead-quality-run';
import { usPhoneDigits } from './lead-quality';
import { telegramBotToken } from './telegram';
import {
  verifyMetaSignature,
  extractLeadgenChanges,
  mapMetaLead,
  GRAPH_LEAD_FIELDS,
  sweepSinceUnix,
  type GraphLead,
  type LeadgenChange,
} from './meta-lead-lib';

/**
 * Meta Lead Ads → Red Brush (speed-to-lead).
 *
 *   GET  /meta/webhook  — Meta's one-time subscription handshake (hub.challenge).
 *   POST /meta/webhook  — `leadgen` events for the Red Brush Page. Each one is
 *                         signature-checked, fetched from the Graph API, saved
 *                         to `leads/meta_<leadgenId>` (idempotent — Meta retries
 *                         are no-ops), then run through dispatchLead(): the same
 *                         painter match + team email/SMS + homeowner email as a
 *                         website quote.
 *
 * Every webhook leadgen id is also logged to `metaLeadEvents/{leadgenId}` with
 * its processing status, so a lead whose Graph fetch failed is never silent:
 * the team gets one "check Leads Center" email and Meta retries.
 *
 * Secrets (set BEFORE deploying, or the deploy stops to ask):
 *   firebase functions:secrets:set META_APP_SECRET      (App → Settings → Basic → App secret)
 *   firebase functions:secrets:set META_PAGE_TOKEN      (System-user token with leads_retrieval on the Page)
 *   firebase functions:secrets:set META_VERIFY_TOKEN    (any random string; paste the same into the webhook setup)
 */

const db = () => getFirestore();
const metaAppSecret = defineSecret('META_APP_SECRET');
const metaPageToken = defineSecret('META_PAGE_TOKEN');
const metaVerifyToken = defineSecret('META_VERIFY_TOKEN');
export const metaSecrets = [metaAppSecret, metaPageToken, metaVerifyToken, twilioAuthToken, telegramBotToken];

// Red Brush Page (asset 1377097848822087). Events for any other Page are ignored.
const META_PAGE_ID = process.env.META_PAGE_ID || '1377097848822087';
const GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v24.0';

type FetchResp = { ok: boolean; status: number; json: () => Promise<unknown> };
const doFetch = (globalThis as unknown as {
  fetch: (input: string, init?: { method?: string; headers?: Record<string, string> }) => Promise<FetchResp>;
}).fetch;

async function fetchGraphLead(leadgenId: string): Promise<GraphLead> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${leadgenId}?fields=${GRAPH_LEAD_FIELDS}`;
  const resp = await doFetch(url, { headers: { Authorization: `Bearer ${metaPageToken.value().trim()}` } });
  const data = (await resp.json().catch(() => ({}))) as GraphLead & { error?: { message?: string; code?: number } };
  if (!resp.ok || data.error) {
    throw new Error(`graph ${resp.status}: ${data.error?.message || 'lead fetch failed'} (code ${data.error?.code ?? '-'})`);
  }
  return data;
}

/** Process one leadgen event. Returns false if it should be retried by Meta. */
async function handleLeadgen(ch: LeadgenChange): Promise<boolean> {
  const evRef = db().collection('metaLeadEvents').doc(ch.leadgenId);
  const leadRef = db().collection('leads').doc(`meta_${ch.leadgenId}`);

  // Idempotency: Meta can deliver the same event more than once.
  if ((await leadRef.get()).exists) {
    await evRef.set({ lastDuplicateAt: FieldValue.serverTimestamp() }, { merge: true });
    return true;
  }
  await evRef.set({
    leadgenId: ch.leadgenId, pageId: ch.pageId, formId: ch.formId ?? null, adId: ch.adId ?? null,
    receivedAt: FieldValue.serverTimestamp(), status: 'received',
    attempts: FieldValue.increment(1),
  }, { merge: true });

  let g: GraphLead;
  try {
    g = await fetchGraphLead(ch.leadgenId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('meta.lead.fetch.error', { leadgenId: ch.leadgenId, error: msg });
    // Alert the team once, so a broken token can't silently eat leads.
    const ev = (await evRef.get()).data() || {};
    if (!ev.alertedAt) {
      try {
        const settings = await loadSettings();
        await db().collection('mail').doc().set({
          to: settings.emailTo,
          message: {
            subject: 'ACTION: Facebook lead received but could not be loaded',
            text: `A Facebook/Instagram Instant Form lead (id ${ch.leadgenId}) arrived but its details could not be fetched from Meta.\n\nError: ${msg}\n\nOpen Meta Business Suite → All tools → Leads Center and call this person now. Meta will keep retrying; the usual cause is an expired or revoked META_PAGE_TOKEN.`,
          },
          kind: 'meta-lead-fetch-error',
          leadgenId: ch.leadgenId,
        });
        await evRef.set({ alertedAt: FieldValue.serverTimestamp() }, { merge: true });
      } catch (e) { console.error('meta.lead.alert.error', e); }
    }
    await evRef.set({ status: 'fetch-error', lastError: msg.slice(0, 500) }, { merge: true });
    return false;
  }

  const { lead, isTest, answers } = mapMetaLead(g);
  const createdAtISO = new Date().toISOString();

  // Lead quality (settings/leadQuality; off = unchanged behaviour). Scored
  // BEFORE the doc is created so the Meta CRM trigger sees it on create.
  const lqSettings = await loadLeadQualitySettings();
  const quality = await assessNewLead({
    leadId: leadRef.id, phone: lead.phone, email: lead.email, firstName: lead.firstName,
    lastName: lead.lastName, zipCode: lead.zipCode, platform: g.platform ?? null, isTest, answers,
  }, lqSettings);
  const phoneDigits = usPhoneDigits(lead.phone);
  try {
    // create() fails if the doc exists — guards a concurrent duplicate delivery.
    await leadRef.create({
      ...lead,
      status: 'new',
      notes: [],
      flags: isTest ? { test: true } : {},
      channel: 'meta',
      phoneE164: phoneDigits ? `+1${phoneDigits}` : null,
      ...(quality ? { quality } : {}),
      meta: {
        leadgenId: g.id,
        formId: g.form_id ?? ch.formId ?? null,
        adId: g.ad_id ?? ch.adId ?? null,
        adName: g.ad_name ?? null,
        adsetId: g.adset_id ?? null,
        adsetName: g.adset_name ?? null,
        campaignId: g.campaign_id ?? null,
        campaignName: g.campaign_name ?? null,
        platform: g.platform ?? null,
        isOrganic: g.is_organic ?? null,
        metaCreatedTime: g.created_time ?? null,
        answers,
      },
      createdAt: FieldValue.serverTimestamp(),
      createdAtISO,
    });
  } catch (err) {
    if ((err as { code?: number }).code === 6) return true; // ALREADY_EXISTS
    console.error('meta.lead.persist.error', { leadgenId: ch.leadgenId, error: err });
    await evRef.set({ status: 'persist-error' }, { merge: true });
    return false;
  }

  await dispatchLead(leadRef, lead, createdAtISO, {
    quality,
    hold: lqSettings.holdJunk && quality?.tier === 'junk',
  });
  await evRef.set({ status: 'processed', leadId: leadRef.id, processedAt: FieldValue.serverTimestamp(), isTest, qualityTier: quality?.tier ?? null }, { merge: true });
  console.log('meta.lead.processed', { leadgenId: ch.leadgenId, leadId: leadRef.id, isTest, quality: quality ? { score: quality.score, tier: quality.tier, reasons: quality.reasons } : null });
  return true;
}

export const metaLeadsApp = express();
metaLeadsApp.disable('x-powered-by');

// Subscription handshake: Meta sends hub.mode=subscribe + our verify token.
metaLeadsApp.get('/meta/webhook', (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && typeof token === 'string' && token === metaVerifyToken.value().trim() && typeof challenge === 'string') {
    return res.status(200).type('text/plain').send(challenge);
  }
  const expected = metaVerifyToken.value().trim();
  console.warn('meta.webhook.verify-failed', {
    mode,
    gotType: typeof token,
    gotLen: typeof token === 'string' ? token.length : null,
    expectedLen: expected.length,
    samePrefix: typeof token === 'string' && token.slice(0, 4) === expected.slice(0, 4),
    hasChallenge: typeof challenge === 'string',
  });
  return res.sendStatus(403);
});

metaLeadsApp.post('/meta/webhook', express.json({ limit: '256kb' }), async (req: Request, res: Response) => {
  // Firebase exposes the untouched body as rawBody — the signature is over it.
  const raw = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
  if (!verifyMetaSignature(raw, req.header('x-hub-signature-256'), metaAppSecret.value().trim())) {
    console.warn('meta.webhook.bad-signature');
    return res.sendStatus(401);
  }

  const changes = extractLeadgenChanges(req.body).filter((c) => !c.pageId || c.pageId === META_PAGE_ID);
  let allOk = true;
  for (const ch of changes) {
    try {
      if (!(await handleLeadgen(ch))) allOk = false;
    } catch (err) {
      allOk = false;
      console.error('meta.lead.unhandled', { leadgenId: ch.leadgenId, error: err });
    }
  }
  // Non-2xx makes Meta redeliver the batch; already-saved leads are skipped.
  return res.sendStatus(allOk ? 200 : 500);
});

// ── Backup sweep ────────────────────────────────────────────────────────────
// Meta webhooks occasionally drop events. Every 15 minutes, list the Page's
// forms, ask each for leads created since the last run (with overlap), and run
// any lead we don't have through the same handleLeadgen() path as the webhook.
// Idempotent: leads/meta_<id> already present = skipped, no second alert.
async function graphGet<T>(path: string): Promise<T> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${path}`;
  const resp = await doFetch(url, { headers: { Authorization: `Bearer ${metaPageToken.value().trim()}` } });
  const data = (await resp.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!resp.ok || (data as { error?: unknown }).error) {
    throw new Error(`graph ${resp.status}: ${(data as { error?: { message?: string } }).error?.message || 'request failed'}`);
  }
  return data;
}

export async function runMetaLeadsSweep(nowMs = Date.now()): Promise<{ checked: number; recovered: number; errors: number }> {
  const stateRef = db().doc('settings/metaLeadsSweep');
  const state = ((await stateRef.get()).data() || {}) as { lastRunAtMs?: number };
  const since = sweepSinceUnix(state.lastRunAtMs ?? null, nowMs);
  const filtering = encodeURIComponent(JSON.stringify([{ field: 'time_created', operator: 'GREATER_THAN', value: since }]));

  let checked = 0, recovered = 0, errors = 0;
  const forms = await graphGet<{ data?: Array<{ id: string }> }>(`${META_PAGE_ID}/leadgen_forms?fields=id&limit=100`);
  for (const f of forms.data || []) {
    let page = await graphGet<{ data?: Array<{ id: string }>; paging?: { next?: string } }>(
      `${f.id}/leads?fields=id&limit=100&filtering=${filtering}`);
    for (let guard = 0; guard < 20; guard++) {
      for (const l of page.data || []) {
        checked++;
        if ((await db().collection('leads').doc(`meta_${l.id}`).get()).exists) continue;
        try {
          if (await handleLeadgen({ leadgenId: l.id, pageId: META_PAGE_ID, formId: f.id })) {
            recovered++;
            console.warn('meta.sweep.recovered', { leadgenId: l.id, formId: f.id });
          } else errors++;
        } catch (err) { errors++; console.error('meta.sweep.lead.error', { leadgenId: l.id, error: err }); }
      }
      const next = page.paging?.next;
      if (!next) break;
      const resp = await doFetch(next, { headers: { Authorization: `Bearer ${metaPageToken.value().trim()}` } });
      page = (await resp.json().catch(() => ({}))) as typeof page;
    }
  }
  await stateRef.set({ lastRunAtMs: nowMs, lastRunAtISO: new Date(nowMs).toISOString(), lastChecked: checked, lastRecovered: recovered, lastErrors: errors }, { merge: true });
  return { checked, recovered, errors };
}

export const metaLeadsSweep = onSchedule(
  { schedule: 'every 15 minutes', timeZone: 'America/Los_Angeles', region: 'us-central1', timeoutSeconds: 120, secrets: metaSecrets },
  async () => {
    try {
      const r = await runMetaLeadsSweep();
      console.log('meta.sweep.done', r);
    } catch (err) {
      // A failing sweep usually means the token is bad; the webhook path alerts on
      // per-lead fetch errors, this logs so Cloud Logging alerting can catch it.
      console.error('meta.sweep.error', err);
    }
  },
);
