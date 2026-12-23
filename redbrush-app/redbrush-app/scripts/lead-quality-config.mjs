/**
 * lead-quality-config.mjs — turn lead quality scoring (functions/src/lead-quality.ts) on or off.
 * Writes Firestore settings/leadQuality; no redeploy needed once the functions are deployed.
 *
 * Usage (from redbrush-app/):
 *   node scripts/lead-quality-config.mjs              # show current setting
 *   node scripts/lead-quality-config.mjs --score      # score + flag team alerts; nothing held (safe first step)
 *   node scripts/lead-quality-config.mjs --hold       # also hold junk: no painter, no homeowner email, stage "needs-review"
 *   node scripts/lead-quality-config.mjs --lookup-on  # add Twilio Lookup line-type check (~$0.008 per lead)
 *   node scripts/lead-quality-config.mjs --lookup-off
 *   node scripts/lead-quality-config.mjs --off        # off (today's behaviour)
 * With the Meta CRM on (settings/metaCrm), junk leads also send a "Disqualified" event to Meta.
 * Needs: gcloud auth application-default login
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PROJECT = process.env.GCLOUD_PROJECT || 'red-brush';
const here = path.dirname(fileURLToPath(import.meta.url));
const fnRequire = createRequire(path.join(here, '..', 'functions', 'package.json'));
const { initializeApp, applicationDefault } = fnRequire('firebase-admin/app');
const { getFirestore, FieldValue } = fnRequire('firebase-admin/firestore');
initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const ref = getFirestore().doc('settings/leadQuality');

const a = process.argv;
let update = null;
if (a.includes('--score')) update = { enabled: true, holdJunk: false };
else if (a.includes('--hold')) update = { enabled: true, holdJunk: true };
else if (a.includes('--off')) update = { enabled: false, holdJunk: false };
if (a.includes('--lookup-on')) update = { ...(update || {}), twilioLookup: true };
if (a.includes('--lookup-off')) update = { ...(update || {}), twilioLookup: false };
if (update) await ref.set({ ...update, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
const cur = (await ref.get()).data() || {};
console.log(`settings/leadQuality: scoring=${cur.enabled ? 'on' : 'off'} holdJunk=${cur.holdJunk ? 'on' : 'off'} twilioLookup=${cur.twilioLookup ? 'on' : 'off'}`);
