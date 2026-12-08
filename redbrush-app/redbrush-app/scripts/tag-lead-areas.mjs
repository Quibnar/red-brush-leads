/**
 * tag-lead-areas.mjs — add the service-area tag (in / out / unknown) to leads
 * that don't have one yet. Uses the same rules as the live pipeline
 * (compiled functions/lib/service-area.js) and the settings/serviceArea
 * overrides. Sends nothing; only writes the `area` field.
 *
 * Usage (from redbrush-app/, after `cd functions; npm run build; cd ..`):
 *   node scripts/tag-lead-areas.mjs            # report only
 *   node scripts/tag-lead-areas.mjs --apply    # write tags
 *   node scripts/tag-lead-areas.mjs --apply --all   # re-tag every lead
 * Needs: gcloud auth application-default login
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const APPLY = process.argv.includes('--apply');
const ALL = process.argv.includes('--all');
const PROJECT = process.env.GCLOUD_PROJECT || 'red-brush';
const here = path.dirname(fileURLToPath(import.meta.url));
const fnRequire = createRequire(path.join(here, '..', 'functions', 'package.json'));

const { initializeApp, applicationDefault } = fnRequire('firebase-admin/app');
const { getFirestore } = fnRequire('firebase-admin/firestore');
const { classifyZip, areaLabel } = fnRequire(path.join(here, '..', 'functions', 'lib', 'service-area.js'));

initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const db = getFirestore();

const ov = (await db.doc('settings/serviceArea').get()).data() || {};
const overrides = { alwaysIn: ov.alwaysIn || [], alwaysOut: ov.alwaysOut || [] };

const snap = await db.collection('leads').get();
let tagged = 0, skipped = 0;
const counts = { in: 0, out: 0, unknown: 0 };
const batch = db.batch();
for (const d of snap.docs) {
  const lead = d.data();
  if (lead.area && !ALL) { skipped++; continue; }
  const tag = classifyZip(lead.zipCode, overrides);
  counts[tag.status]++;
  const who = `${lead.firstName || ''} ${lead.lastName || ''}`.trim() || d.id;
  console.log(`${APPLY ? 'tag    ' : 'would  '} ${tag.status.padEnd(7)} ${who} · ${lead.zipCode || '—'} · ${areaLabel(tag)}`);
  if (APPLY) batch.update(d.ref, { area: { ...tag, taggedAtISO: new Date().toISOString(), backfilled: true } });
  tagged++;
}
if (APPLY && tagged) await batch.commit();
console.log(`\n${APPLY ? 'Tagged' : 'Would tag'} ${tagged} lead(s): ${counts.in} in, ${counts.out} out, ${counts.unknown} unknown. ${skipped} already tagged.`);
if (!APPLY) console.log('Re-run with --apply to write.');
