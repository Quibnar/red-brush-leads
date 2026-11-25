/**
 * import-meta-leads.mjs — load a Meta Ads Manager lead export into Firestore.
 *
 * Brings Instant Form leads that arrived before the metaLeads webhook was live
 * into the `leads` collection, exactly where the webhook would have put them
 * (`leads/meta_<leadgenId>`), so they show in the admin dashboard and the
 * webhook / backup sweep will treat them as already received.
 *
 * It sends NOTHING: no team email, no Telegram, no homeowner email, no painter
 * alert. Imported leads get status 'new' (update it in the dashboard as calls
 * are made) and flags.imported = true. The uncontacted-lead alarm only watches
 * leads created after it went live, so these won't trigger it.
 * Safe to re-run: a lead that already exists is skipped, never overwritten.
 *
 *   cd functions ; npm run build ; cd ..
 *   node scripts/import-meta-leads.mjs "<path to export .csv>"            # report only
 *   node scripts/import-meta-leads.mjs "<path to export .csv>" --apply    # write
 *
 * The CSV is Meta's export (tab-separated, UTF-8 or UTF-16), e.g.
 * "Meta leads/2026-11-22/meta_leads_2026-11-22.csv" in the project folder.
 *
 * Needs Google credentials:  gcloud auth application-default login
 * (or GOOGLE_APPLICATION_CREDENTIALS pointing at a service-account key).
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const APPLY = process.argv.includes('--apply');
const CSV = process.argv.slice(2).find((a) => !a.startsWith('--'));
const PROJECT = process.env.GCLOUD_PROJECT || 'red-brush';
const here = path.dirname(fileURLToPath(import.meta.url));
const fnRequire = createRequire(path.join(here, '..', 'functions', 'package.json'));

if (!CSV) { console.error('Usage: node scripts/import-meta-leads.mjs <export.csv> [--apply]'); process.exit(1); }

const { initializeApp, applicationDefault } = fnRequire('firebase-admin/app');
const { getFirestore, Timestamp } = fnRequire('firebase-admin/firestore');
// Same field mapping as the live webhook (compiled functions/lib).
const { mapMetaLead } = fnRequire(path.join(here, '..', 'functions', 'lib', 'meta-lead-lib.js'));

// ── Read the export (Meta writes UTF-16 or UTF-8, tab-separated) ──
const buf = readFileSync(CSV);
let text = (buf[0] === 0xff && buf[1] === 0xfe) ? buf.toString('utf16le') : buf.toString('utf8');
text = text.replace(/^﻿/, '');
const delim = text.split('\n')[0].includes('\t') ? '\t' : ',';
function parse(t) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
const [header, ...data] = parse(text);
const STANDARD = new Set(['id', 'created_time', 'ad_id', 'ad_name', 'adset_id', 'adset_name', 'campaign_id', 'campaign_name',
  'form_id', 'form_name', 'is_organic', 'platform', 'phone_number_verified', 'inbox_url', 'lead_status']);
// Meta prefixes ids and some values in exports: "l:123", "f:456", "p:+1916…", "z:95827".
const strip = (v) => String(v ?? '').replace(/^(l|f|ag|as|c|p|z):/, '').trim();

initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const db = getFirestore();

let created = 0, skipped = 0;
for (const cols of data) {
  const r = Object.fromEntries(header.map((h, i) => [h.trim(), cols[i] ?? '']));
  const leadgenId = strip(r.id);
  if (!/^\d+$/.test(leadgenId)) { console.warn('skip row without a lead id'); continue; }
  const graph = {
    id: leadgenId,
    created_time: r.created_time,
    ad_id: strip(r.ad_id), ad_name: r.ad_name, adset_id: strip(r.adset_id), adset_name: r.adset_name,
    campaign_id: strip(r.campaign_id), campaign_name: r.campaign_name, form_id: strip(r.form_id),
    platform: r.platform, is_organic: r.is_organic === 'true',
    field_data: header.map((h) => h.trim()).filter((h) => h && !STANDARD.has(h)).map((h) => ({ name: h, values: [strip(r[h])] })),
  };
  const { lead, isTest, answers } = mapMetaLead(graph);
  const ref = db.collection('leads').doc(`meta_${leadgenId}`);
  const label = `${lead.firstName} ${lead.lastName} · ${lead.zipCode} · ${lead.projectType} · ${r.created_time}`;
  if ((await ref.get()).exists) { skipped++; console.log(`exists   ${label}`); continue; }
  console.log(`${APPLY ? 'import  ' : 'would add'} ${label}`);
  if (!APPLY) continue;
  const when = new Date(r.created_time);
  await ref.create({
    ...lead,
    status: 'new',
    notes: [],
    flags: { imported: true, ...(isTest ? { test: true } : {}) },
    channel: 'meta',
    meta: {
      leadgenId, formId: graph.form_id || null, adId: graph.ad_id || null, adName: graph.ad_name || null,
      adsetId: graph.adset_id || null, adsetName: graph.adset_name || null,
      campaignId: graph.campaign_id || null, campaignName: graph.campaign_name || null,
      platform: graph.platform || null, isOrganic: graph.is_organic, metaCreatedTime: r.created_time,
      phoneVerified: r.phone_number_verified === 'true', answers, importedFrom: path.basename(CSV),
    },
    createdAt: Timestamp.fromDate(when),
    createdAtISO: when.toISOString(),
    importedAtISO: new Date().toISOString(),
  });
  await db.collection('metaLeadEvents').doc(leadgenId).set({ leadgenId, status: 'imported', leadId: ref.id, importedAtISO: new Date().toISOString() }, { merge: true });
  created++;
}
console.log(`\n${APPLY ? 'Imported' : 'Would import'} ${APPLY ? created : data.length - skipped} lead(s); ${skipped} already in Firestore.${APPLY ? '' : '  Re-run with --apply to write.'}`);
