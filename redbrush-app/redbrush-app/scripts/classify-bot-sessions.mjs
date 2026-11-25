/**
 * classify-bot-sessions.mjs — label every stored session as bot or human.
 *
 * Replaces clean-bot-sessions.mjs, which DELETED crawler sessions. The
 * dashboard now has a toggle to include or exclude bots, so they are kept and
 * labelled instead: every session gets `isBot` (true/false) and `botReason`.
 *
 * New sessions are labelled by /api/events as they arrive. This script labels
 * everything recorded before that — and must run once, because the dashboard's
 * "humans only" counts use `isBot == false`, and Firestore excludes documents
 * that have no isBot field at all from that filter. Until it runs, the page
 * shows a banner with the number of unlabelled sessions.
 *
 * It uses the SAME detector as the live endpoint (the compiled
 * functions/lib/bots.js), so the two can never disagree about what a bot is.
 * Safe to re-run any time — e.g. after adding a crawler to bots.ts — it only
 * writes documents whose label would change. Nothing is ever deleted.
 *
 *   cd functions ; npm run build ; cd ..
 *   node scripts/classify-bot-sessions.mjs            # report only
 *   node scripts/classify-bot-sessions.mjs --apply    # write the labels
 *
 * Needs Google credentials:  gcloud auth application-default login
 * (or GOOGLE_APPLICATION_CREDENTIALS pointing at a service-account key).
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const APPLY = process.argv.includes('--apply');
const PROJECT = process.env.GCLOUD_PROJECT || 'red-brush';
const here = path.dirname(fileURLToPath(import.meta.url));

// firebase-admin and the compiled detector both live under functions/, not at
// the app root, so resolve them from there explicitly.
const fnRequire = createRequire(path.join(here, '..', 'functions', 'package.json'));

let initializeApp, applicationDefault, getFirestore, botReason;
try {
  ({ initializeApp, applicationDefault } = fnRequire('firebase-admin/app'));
  ({ getFirestore } = fnRequire('firebase-admin/firestore'));
} catch {
  console.error('\nCannot load firebase-admin from functions/node_modules:\n\n  cd functions ; npm install\n');
  process.exit(1);
}
try {
  ({ botReason } = fnRequire('./lib/bots.js'));
} catch {
  console.error('\nCannot load functions/lib/bots.js — build the functions first:\n\n  cd functions ; npm run build\n');
  process.exit(1);
}

initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const db = getFirestore();

let snap;
try {
  snap = await db.collection('sessions').get();
} catch (err) {
  console.error(
    '\nCould not read Firestore: ' + String(err && err.message ? err.message : err).split('\n')[0] + '\n\n' +
    'Sign in once with:\n\n  gcloud auth application-default login\n',
  );
  process.exit(1);
}

const changes = [];
const byReason = new Map();
let bots = 0;
let humans = 0;
let forcedHuman = 0;

for (const d of snap.docs) {
  let reason = botReason(d.get('ua'));
  // A session that produced a lead is a person, whatever its UA claims.
  if (reason && (d.get('status') === 'converted' || d.get('leadId'))) {
    console.warn(`  note: ${d.id} converted to a lead but matched [${reason}] — labelling human`);
    reason = null;
    forcedHuman++;
  }
  const isBot = reason !== null;
  if (isBot) { bots++; byReason.set(reason, (byReason.get(reason) || 0) + 1); } else humans++;

  if (d.get('isBot') !== isBot || (d.get('botReason') ?? null) !== reason) {
    changes.push({ ref: d.ref, isBot, botReason: reason });
  }
}

console.log(`\nsessions total      ${snap.size}`);
console.log(`bots                ${bots}`);
console.log(`humans              ${humans}  (${snap.size ? Math.round((humans / snap.size) * 100) : 0}%)`);
if (forcedHuman) console.log(`converted, forced human  ${forcedHuman}  — check bots.ts for a false positive`);
console.log('\nbots by detector:');
[...byReason.entries()].sort((a, b) => b[1] - a[1])
  .forEach(([r, n]) => console.log(`  ${String(n).padStart(5)}  ${r}`));
console.log(`\nlabels to write     ${changes.length}`);

if (!APPLY) {
  console.log(changes.length
    ? '\nDRY RUN — nothing written. Re-run with --apply to write the labels.'
    : '\nEverything is already labelled. Nothing to do.');
  process.exit(0);
}

for (let i = 0; i < changes.length; i += 400) {
  const batch = db.batch();
  changes.slice(i, i + 400).forEach((c) => batch.set(c.ref, { isBot: c.isBot, botReason: c.botReason }, { merge: true }));
  await batch.commit();
  console.log(`  ${Math.min(i + 400, changes.length)}/${changes.length}`);
}
console.log(`\nDone. Labelled ${changes.length} sessions. Nothing was deleted.`);
