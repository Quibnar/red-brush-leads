/**
 * meta-crm-config.mjs — turn the Meta CRM events (metaCrmEvents) on or off.
 * Writes Firestore settings/metaCrm; no redeploy needed.
 *
 * Usage (from redbrush-app/):
 *   node scripts/meta-crm-config.mjs                     # show current setting
 *   node scripts/meta-crm-config.mjs --verify            # on + Meta's verification/test leads included (Events Manager CRM check)
 *   node scripts/meta-crm-config.mjs --test TEST12345    # on, events go to Events Manager → Test events only
 *   node scripts/meta-crm-config.mjs --live              # on, real leads only (clears test code + verification mode)
 *   node scripts/meta-crm-config.mjs --off               # off
 * Needs: gcloud auth application-default login
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DATASET_ID = '29486601394331719'; // "Red Brush CRM" dataset, Red Brush business
const PROJECT = process.env.GCLOUD_PROJECT || 'red-brush';
const here = path.dirname(fileURLToPath(import.meta.url));
const fnRequire = createRequire(path.join(here, '..', 'functions', 'package.json'));
const { initializeApp, applicationDefault } = fnRequire('firebase-admin/app');
const { getFirestore, FieldValue } = fnRequire('firebase-admin/firestore');
initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const ref = getFirestore().doc('settings/metaCrm');

const a = process.argv;
const ti = a.indexOf('--test');
let update = null;
if (ti >= 0) {
  const code = a[ti + 1];
  if (!/^TEST\w+$/.test(code || '')) throw new Error('Give the test code from Events Manager → Test events, e.g. --test TEST12345');
  update = { enabled: true, datasetId: DATASET_ID, testEventCode: code };
} else if (a.includes('--verify')) update = { enabled: true, datasetId: DATASET_ID, testEventCode: FieldValue.delete(), includeTestLeads: true };
else if (a.includes('--live')) update = { enabled: true, datasetId: DATASET_ID, testEventCode: FieldValue.delete(), includeTestLeads: FieldValue.delete() };
else if (a.includes('--off')) update = { enabled: false };
if (update) await ref.set({ ...update, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
const cur = (await ref.get()).data() || {};
console.log(`settings/metaCrm: enabled=${!!cur.enabled} dataset=${cur.datasetId || '-'} mode=${cur.testEventCode ? 'TEST (' + cur.testEventCode + ')' : cur.includeTestLeads ? 'live + verification leads' : 'live'}`);
