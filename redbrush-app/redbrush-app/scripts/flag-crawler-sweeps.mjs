/**
 * flag-crawler-sweeps.mjs — label behavioural crawlers the UA filter can't catch.
 *
 * Some automation uses an ordinary browser user-agent (e.g. a fleet all sending
 * one identical Chrome-on-ChromeOS string) so bots.ts can't flag it without also
 * flagging real Chromebook owners. What gives it away is behaviour, not the UA:
 * a single IP produces many one-page sessions that together sweep most of the
 * site, and none of them ever convert. That is a crawler harvesting pages, not a
 * homeowner.
 *
 * This complements classify-bot-sessions.mjs (which is UA-based). It groups
 * sessions by hashed IP and flags a group as `crawler-sweep` only when ALL hold:
 *   · at least MIN_SESSIONS sessions from that IP, and
 *   · at least SINGLE_PAGE_FRAC of them are single-page, and
 *   · they cover at least MIN_DISTINCT_PATHS distinct landing pages, and
 *   · none of the IP's sessions converted to a lead.
 * A converted session is never touched, and a session already flagged a bot by
 * its UA keeps that (more specific) reason. Deliberately conservative: a missed
 * crawler is a little dashboard noise; a flagged homeowner is a lost signal.
 *
 *   cd functions ; npm run build ; cd ..        # (only needed for the UA script)
 *   node scripts/flag-crawler-sweeps.mjs            # report only (dry run)
 *   node scripts/flag-crawler-sweeps.mjs --apply    # write the labels
 *
 * Needs Google credentials:  gcloud auth application-default login
 * (or GOOGLE_APPLICATION_CREDENTIALS pointing at a service-account key).
 * Safe to re-run; nothing is ever deleted.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const APPLY = process.argv.includes('--apply');
const PROJECT = process.env.GCLOUD_PROJECT || 'red-brush';
const here = path.dirname(fileURLToPath(import.meta.url));

// Thresholds — tune here. Chosen so an ordinary engaged household/office (which
// produces multi-page sessions) stays well clear, while a page-by-page sweep trips.
const MIN_SESSIONS = 5;        // one IP must produce at least this many sessions
const SINGLE_PAGE_FRAC = 0.8;  // ...and this share of them must be single-page
const MIN_DISTINCT_PATHS = 5;  // ...covering at least this many distinct pages

const fnRequire = createRequire(path.join(here, '..', 'functions', 'package.json'));
let initializeApp, applicationDefault, getFirestore;
try {
  ({ initializeApp, applicationDefault } = fnRequire('firebase-admin/app'));
  ({ getFirestore } = fnRequire('firebase-admin/firestore'));
} catch {
  console.error('\nCannot load firebase-admin from functions/node_modules:\n\n  cd functions ; npm install\n');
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

const normPath = (p) => (p || '').replace(/[?#].*$/, '') || '(none)';
const isConverted = (d) => d.get('status') === 'converted' || !!d.get('leadId');

// Group sessions by hashed IP.
const byIp = new Map();
for (const d of snap.docs) {
  const ip = d.get('ipHash');
  if (!ip) continue; // can't group without an IP
  if (!byIp.has(ip)) byIp.set(ip, []);
  byIp.get(ip).push(d);
}

const toFlag = [];
let sweepIps = 0;
for (const [ip, docs] of byIp) {
  if (docs.length < MIN_SESSIONS) continue;
  if (docs.some(isConverted)) continue; // a real buyer lives behind this IP
  const singlePage = docs.filter((d) => (Number(d.get('pageCount')) || 0) <= 1).length;
  if (singlePage / docs.length < SINGLE_PAGE_FRAC) continue;
  const distinctPaths = new Set(docs.map((d) => normPath(d.get('landingPage')))).size;
  if (distinctPaths < MIN_DISTINCT_PATHS) continue;

  sweepIps++;
  for (const d of docs) {
    if (isConverted(d)) continue;              // never touch a converted session
    if (d.get('isBot') === true) continue;     // keep a more specific UA reason
    if (d.get('botReason') === 'crawler-sweep' && d.get('isBot') === true) continue;
    toFlag.push(d.ref);
  }
  const geos = {};
  docs.forEach((d) => { const g = d.get('geo') || '?'; geos[g] = (geos[g] || 0) + 1; });
  console.log(`  sweep IP: ${docs.length} sessions, ${distinctPaths} distinct pages, geo ${JSON.stringify(geos)}`);
}

console.log(`\nsessions total        ${snap.size}`);
console.log(`IPs examined          ${byIp.size}`);
console.log(`crawler-sweep IPs     ${sweepIps}`);
console.log(`labels to write       ${toFlag.length}`);

if (!APPLY) {
  console.log(toFlag.length
    ? '\nDRY RUN — nothing written. Re-run with --apply to write the labels.'
    : '\nNo behavioural sweeps found. Nothing to do.');
  process.exit(0);
}

for (let i = 0; i < toFlag.length; i += 400) {
  const batch = db.batch();
  toFlag.slice(i, i + 400).forEach((ref) =>
    batch.set(ref, { isBot: true, botReason: 'crawler-sweep' }, { merge: true }));
  await batch.commit();
  console.log(`  ${Math.min(i + 400, toFlag.length)}/${toFlag.length}`);
}
console.log(`\nDone. Flagged ${toFlag.length} sessions as crawler-sweep. Nothing was deleted.`);
