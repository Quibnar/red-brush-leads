/**
 * backfill-meta-crm.mjs — send recent Meta leads' stages to the Meta CRM dataset
 * (Conversions API for CRM), for leads that arrived before metaCrmEvents was live.
 * Meta only accepts events from the last 7 days, so older leads are skipped.
 * Uses the same rules/dedupe as the live function (compiled functions/lib).
 *
 * Usage (from redbrush-app/, after `cd functions; npm run build; cd ..`):
 *   node scripts/backfill-meta-crm.mjs                              # report only
 *   node scripts/backfill-meta-crm.mjs --apply --token-file <path>  # send
 * The token file holds the Conversions API token (same value as the
 * META_CAPI_TOKEN secret). It is read, never printed. Delete it afterwards.
 * Dataset id and testEventCode come from Firestore settings/metaCrm.
 * Needs: gcloud auth application-default login
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const APPLY = process.argv.includes('--apply');
const tfIdx = process.argv.indexOf('--token-file');
const PROJECT = process.env.GCLOUD_PROJECT || 'red-brush';
const GRAPH = process.env.META_GRAPH_VERSION || 'v24.0';
const here = path.dirname(fileURLToPath(import.meta.url));
const fnRequire = createRequire(path.join(here, '..', 'functions', 'package.json'));
const { initializeApp, applicationDefault } = fnRequire('firebase-admin/app');
const { getFirestore, FieldValue } = fnRequire('firebase-admin/firestore');
const lib = fnRequire(path.join(here, '..', 'functions', 'lib', 'meta-crm-lib.js'));

initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const db = getFirestore();
const cfg = (await db.doc('settings/metaCrm').get()).data() || {};
const datasetId = String(cfg.datasetId || '').trim();
const nowS = Math.floor(Date.now() / 1000);

const snap = await db.collection('leads').where('channel', '==', 'meta').get();
const plan = [];
for (const d of snap.docs) {
  const lead = d.data();
  const id = lib.metaLeadId(lead);
  if (!id) continue;
  const created = Math.floor(Date.parse(lead.meta?.metaCreatedTime || lead.createdAtISO || '') / 1000);
  if (!Number.isFinite(created) || nowS - created >= lib.MAX_EVENT_AGE_S) continue;
  for (const stage of lib.stagesToSend(undefined, lead)) {
    const ref = db.collection('metaCrmEvents').doc(lib.markerId(id, stage, !!cfg.testEventCode));
    const s = await ref.get();
    if (s.exists && s.get('status') === 'sent') continue;
    plan.push({ id, stage, ref, doc: d.id, eventTime: lib.eventTimeFor(stage, lead, nowS) });
  }
}
console.log(`${plan.length} event(s) to send from ${new Set(plan.map((p) => p.id)).size} recent Meta lead(s):`);
for (const p of plan) console.log(`  ${p.doc}  ${p.stage}`);
if (!APPLY) { console.log('\nReport only. Add --apply --token-file <path> to send.'); process.exit(0); }
if (!/^\d+$/.test(datasetId)) throw new Error('settings/metaCrm.datasetId is not set');
if (tfIdx < 0) throw new Error('--token-file <path> is required with --apply');
const token = readFileSync(process.argv[tfIdx + 1], 'utf8').trim();

for (let i = 0; i < plan.length; i += 50) {
  const chunk = plan.slice(i, i + 50);
  const body = lib.buildEventsBody(chunk.map((p) => ({ leadId: p.id, eventName: p.stage, eventTime: p.eventTime })), cfg.testEventCode || undefined);
  const resp = await fetch(`https://graph.facebook.com/${GRAPH}/${datasetId}/events`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body,
  });
  const data = await resp.json().catch(() => ({}));
  const ok = resp.ok && !data.error;
  for (const p of chunk) {
    await p.ref.set({ leadgenId: p.id, leadDoc: p.doc, stage: p.stage, datasetId, test: !!cfg.testEventCode, backfill: true,
      status: ok ? 'sent' : 'error', lastError: ok ? null : String(data.error?.message || resp.status).slice(0, 500), at: FieldValue.serverTimestamp() }, { merge: true });
  }
  console.log(ok ? `Sent ${chunk.length} (events_received: ${data.events_received})` : `Error: ${data.error?.message || resp.status}`);
}
