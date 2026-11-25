// Seed the Red Brush SEO taxonomies (cities + services) into Firestore.
//
// Idempotent: doc id = slug, so re-running overwrites the same docs. Safe to run
// again after editing cities.json / services.json.
//
// RUN (from this folder), authenticated as a project admin:
//   1. Have a service-account key and point to it:
//        export GOOGLE_APPLICATION_CREDENTIALS=/path/to/red-brush-serviceaccount.json
//      (or run `gcloud auth application-default login` for ADC)
//   2. Ensure firebase-admin is available. Easiest: run using the functions
//      package's install —  from redbrush-app/redbrush-app/functions:
//        node ../scripts/seo-seed/seed-taxonomy.mjs
//      or `npm i firebase-admin` in this folder first.
//
// Nothing here is destructive to painters/jobs/quotes/reviews — it only writes
// the `cities` and `services` collections.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const here = dirname(fileURLToPath(import.meta.url));
// Single source of truth for city data (incl. per-city page content) lives in
// src/data/cities.json so the React app and this seeder cannot drift apart.
const cities = JSON.parse(readFileSync(join(here, '../../src/data/cities.json'), 'utf8'));
const services = JSON.parse(readFileSync(join(here, 'services.json'), 'utf8'));

initializeApp({ credential: applicationDefault(), projectId: process.env.GCLOUD_PROJECT || 'red-brush' });
const db = getFirestore();

async function seed(collection, rows) {
  let batch = db.batch();
  let n = 0;
  for (const row of rows) {
    if (!row.slug) throw new Error(`Row missing slug in ${collection}: ${JSON.stringify(row)}`);
    batch.set(db.collection(collection).doc(row.slug), { ...row, updatedAtISO: new Date().toISOString() });
    if (++n % 400 === 0) { await batch.commit(); batch = db.batch(); }
  }
  await batch.commit();
  console.log(`seeded ${rows.length} → ${collection}`);
}

try {
  await seed('cities', cities);
  await seed('services', services);
  console.log('Done. Taxonomies are live; edit them anytime in the admin dashboard → Taxonomy.');
  process.exit(0);
} catch (err) {
  console.error('Seed failed:', err.message);
  process.exit(1);
}
