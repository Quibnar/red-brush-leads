/**
 * restore-bot-sessions.mjs — bring back the sessions deleted on 24 Sep 2026.
 *
 * Firestore keeps ONE HOUR of document history even with point-in-time
 * recovery off. At 00:44 UTC the collection still held all 328 sessions, so
 * this reads the collection AS IT WAS at that moment and recreates every
 * session (and its events) that is missing now. It only ever CREATES missing
 * documents — nothing that exists today is touched or overwritten.
 *
 * Step 1 saves the old snapshot to a local JSON file FIRST, so once it has run
 * the data is safe on disk even after the one-hour window closes. If the write
 * step fails for any reason, re-run later with:  --from-file <that json>
 *
 *   node scripts/restore-bot-sessions.mjs
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fnRequire = createRequire(path.join(here, '..', 'functions', 'package.json'));
const { initializeApp, applicationDefault } = fnRequire('firebase-admin/app');
const { getFirestore, Timestamp } = fnRequire('firebase-admin/firestore');
const { botReason } = fnRequire('./lib/bots.js');

initializeApp({ credential: applicationDefault(), projectId: 'red-brush' });
const db = getFirestore();

const fromFileIdx = process.argv.indexOf('--from-file');
const BACKUP = path.join(here, '..', 'sessions-snapshot-2026-09-24T0044Z.json');

// Firestore Timestamps -> tagged JSON and back, so the file round-trips exactly.
const enc = (v) => {
  if (v instanceof Timestamp) return { __ts: [v.seconds, v.nanoseconds] };
  if (Array.isArray(v)) return v.map(enc);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)]));
  return v;
};
const dec = (v) => {
  if (v && typeof v === 'object' && Array.isArray(v.__ts)) return new Timestamp(v.__ts[0], v.__ts[1]);
  if (Array.isArray(v)) return v.map(dec);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)]));
  return v;
};

let snapshot;
if (fromFileIdx !== -1) {
  snapshot = JSON.parse(fs.readFileSync(process.argv[fromFileIdx + 1], 'utf8'));
  console.log(`Loaded ${snapshot.sessions.length} sessions from file.`);
} else {
  // Known-good moment: all 328 sessions were present at 00:44:02 UTC.
  const readTime = Timestamp.fromDate(new Date('2026-09-24T00:44:00Z'));
  console.log('Reading the collection as it was at 2026-09-24 00:44:00 UTC…');
  let docs;
  try {
    docs = await db.runTransaction((t) => t.get(db.collection('sessions')), { readOnly: true, readTime });
  } catch (err) {
    console.error('\nCould not read the old snapshot: ' + String(err.message).split('\n')[0]);
    console.error('If this says the read time is too old, the one-hour window has closed and the data is gone.');
    process.exit(1);
  }
  console.log(`  ${docs.size} sessions existed then. Reading their events…`);
  const sessions = [];
  for (const d of docs.docs) {
    const ev = await db.runTransaction((t) => t.get(d.ref.collection('events')), { readOnly: true, readTime });
    sessions.push({ id: d.id, data: enc(d.data()), events: ev.docs.map((e) => ({ id: e.id, data: enc(e.data()) })) });
  }
  snapshot = { readTime: '2026-09-24T00:44:00Z', sessions };
  fs.writeFileSync(BACKUP, JSON.stringify(snapshot));
  console.log(`  Saved to ${BACKUP}  — the data is now safe on disk.\n`);
}

// Restore only what is missing today.
const now = new Set((await db.collection('sessions').select().get()).docs.map((d) => d.id));
const missing = snapshot.sessions.filter((s) => !now.has(s.id));
console.log(`${snapshot.sessions.length} in snapshot, ${now.size} exist now, ${missing.length} to restore.`);

let batch = db.batch(), n = 0, sessionsDone = 0, eventsDone = 0;
const flush = async () => { if (n) { await batch.commit(); batch = db.batch(); n = 0; } };
for (const s of missing) {
  const data = dec(s.data);
  const reason = data.status === 'converted' || data.leadId ? null : botReason(data.ua);
  const ref = db.collection('sessions').doc(s.id);
  batch.set(ref, { ...data, isBot: reason !== null, botReason: reason, restoredFromSnapshot: '2026-09-24T00:44:00Z' });
  n++; sessionsDone++;
  for (const e of s.events) {
    batch.set(ref.collection('events').doc(e.id), dec(e.data));
    n++; eventsDone++;
    if (n >= 450) await flush();
  }
  if (n >= 450) await flush();
}
await flush();
console.log(`\nDone. Restored ${sessionsDone} sessions and ${eventsDone} events, each labelled bot/human.`);
