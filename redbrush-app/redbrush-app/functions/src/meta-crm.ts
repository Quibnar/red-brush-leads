import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

import { metaLeadId, stagesToSend, eventTimeFor, buildEventsBody, markerId, type LeadDoc } from './meta-crm-lib';

/**
 * Meta Conversions API for CRM — send each Meta lead's progress back to Meta.
 *
 * When a Meta lead is created (→ "Lead") or its status moves forward in the
 * admin console (contacted → "Contacted", reached → "Reached",
 * quoted → "Quoted", won → "Won"), or is scored junk by lead-quality.ts
 * (→ "Disqualified"),
 * this posts a Conversion Leads event to the Red Brush CRM dataset. Meta uses
 * it to learn which ads bring leads that actually book.
 *
 * Off until configured (scripts/meta-crm-config.mjs). Firestore `settings/metaCrm`:
 *   { enabled: true, datasetId: "<CRM dataset id>", testEventCode?: "TEST…", includeTestLeads?: true }
 * (testEventCode routes events to Events Manager → Test events only; remove it to go live.)
 *
 * Secret (set BEFORE deploying, or the deploy stops to ask):
 *   firebase functions:secrets:set META_CAPI_TOKEN --data-file <file>
 *   (Events Manager → the CRM dataset → Settings → Conversions API → Generate access token)
 *
 * Every event is recorded in `metaCrmEvents/{leadgenId}_{stage}` (sent / error),
 * so each stage is sent once and failures are visible. In test mode the marker
 * ends in `_test`, and Lead Ads Testing Tool leads are included (never in live mode).
 * Sends no PII — only the lead id Meta generated.
 */

const db = () => getFirestore();
const metaCapiToken = defineSecret('META_CAPI_TOKEN');
const GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v24.0';

type FetchResp = { ok: boolean; status: number; json: () => Promise<unknown> };
const doFetch = (globalThis as unknown as {
  fetch: (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<FetchResp>;
}).fetch;

type CrmSettings = { enabled?: boolean; datasetId?: string; testEventCode?: string; includeTestLeads?: boolean };

export const metaCrmEvents = onDocumentWritten(
  { document: 'leads/{leadId}', secrets: [metaCapiToken], retry: false },
  async (event) => {
    const before = event.data?.before?.data() as LeadDoc | undefined;
    const after = event.data?.after?.data() as LeadDoc | undefined;
    // Test leads (Lead Ads Testing Tool) are considered here and dropped below unless in test mode.
    const stages = stagesToSend(before, after, true);
    if (!stages.length) return;
    const leadgenId = metaLeadId(after, true)!;

    const cfg = ((await db().doc('settings/metaCrm').get()).data() || {}) as CrmSettings;
    const testMode = !!cfg.testEventCode;
    // includeTestLeads: for Events Manager's CRM check, which watches real events about its verification lead.
    if (after?.flags?.test && !testMode && !cfg.includeTestLeads) return;
    const datasetId = String(cfg.datasetId || '').trim();
    if (!cfg.enabled || !/^\d+$/.test(datasetId)) {
      console.info('metaCrm.disabled', { leadgenId, stages });
      return;
    }

    // Skip stages already sent (Firestore triggers can fire more than once).
    const refs = stages.map((s) => db().collection('metaCrmEvents').doc(markerId(leadgenId, s, testMode)));
    const snaps = await db().getAll(...refs);
    const nowS = Math.floor(Date.now() / 1000);
    const todo = stages
      .map((s, i) => ({ stage: s, ref: refs[i], done: snaps[i].exists && snaps[i].get('status') === 'sent' }))
      .filter((x) => !x.done);
    if (!todo.length) return;

    const body = buildEventsBody(
      todo.map((x) => ({ leadId: leadgenId, eventName: x.stage, eventTime: eventTimeFor(x.stage, after!, nowS) })),
      cfg.testEventCode || undefined,
    );
    const base = { leadgenId, leadDoc: event.params.leadId, datasetId, test: !!cfg.testEventCode, at: FieldValue.serverTimestamp() };
    try {
      const resp = await doFetch(`https://graph.facebook.com/${GRAPH_VERSION}/${datasetId}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${metaCapiToken.value().trim()}` },
        body,
      });
      const data = (await resp.json().catch(() => ({}))) as { events_received?: number; fbtrace_id?: string; error?: { message?: string; code?: number } };
      if (!resp.ok || data.error) throw new Error(`capi ${resp.status}: ${data.error?.message || 'send failed'} (code ${data.error?.code ?? '-'})`);
      await Promise.all(todo.map((x) => x.ref.set({ ...base, stage: x.stage, status: 'sent', fbtraceId: data.fbtrace_id ?? null }, { merge: true })));
      console.info('metaCrm.sent', { leadgenId, stages: todo.map((x) => x.stage), received: data.events_received });
    } catch (err) {
      const msg = String((err as Error).message || err).slice(0, 500);
      await Promise.all(todo.map((x) => x.ref.set({ ...base, stage: x.stage, status: 'error', lastError: msg }, { merge: true })));
      console.error('metaCrm.error', { leadgenId, msg });
    }
  },
);
