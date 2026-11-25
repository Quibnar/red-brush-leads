/**
 * SEO monitor — raw data collection only (no AI here).
 * -----------------------------------------------------
 * A scheduled Cloud Function that each morning snapshots Search Console into
 * Firestore `seoSnapshots/{YYYY-MM-DD}`:
 *   - per-page and per-query performance (last 30 days),
 *   - index status of our priority URLs (URL Inspection API).
 *
 * Interpretation/briefings are intentionally NOT done here. The Terminal agent
 * (terminal.ts) reads these raw snapshots and discusses them with the operator.
 *
 * AUTH — no API key. The function's own service account gets a token from the
 * metadata server (same pattern as search-console.ts). One-time setup:
 *   1. gcloud services enable searchconsole.googleapis.com --project red-brush
 *   2. Search Console → Settings → Users and permissions → add the functions'
 *      service account (see serviceAccountEmail()) as a "Restricted" user.
 *      Sitemap SUBMIT (submitSitemaps(), optional) needs "Full" + the rw scope.
 */

import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from 'firebase-admin';

if (!admin.apps.length) admin.initializeApp();

const REGION = 'us-central1';
const SITE_URL = process.env.PUBLIC_URL || 'https://redbrushpainting.com/'; // URL-prefix property: keep trailing slash

// Pages whose index status we check every run. Keep in sync with the indexable
// set in src/data/cities.json (ideally generate from the shared taxonomy).
const PRIORITY_PATHS = [
  '', 'how-it-works', 'faq', 'about', 'news',
  'sacramento', 'elk-grove', 'roseville', 'folsom', 'citrus-heights',
  'rancho-cordova', 'rocklin', 'el-dorado-hills', 'granite-bay',
  'news/the-complete-guide-to-hiring-a-painter-in-sacramento',
  'painters', 'painters/epc-painting',
  'services/exterior-painting', 'services/interior-painting',
];

type FetchInit = { method?: string; headers?: Record<string, string>; body?: string };
type FetchResp = { ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> };
const doFetch = (u: string, i?: FetchInit): Promise<FetchResp> =>
  (globalThis as unknown as { fetch: (u: string, i?: FetchInit) => Promise<FetchResp> }).fetch(u, i);

const SCOPE_RO = 'https://www.googleapis.com/auth/webmasters.readonly';
const SCOPE_RW = 'https://www.googleapis.com/auth/webmasters';

async function googleToken(scope: string): Promise<string> {
  const url = `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=${encodeURIComponent(scope)}`;
  const r = await doFetch(url, { headers: { 'Metadata-Flavor': 'Google' } });
  if (!r.ok) throw new Error(`google token failed (${r.status}) — only works when deployed`);
  const t = (await r.json()) as { access_token?: string };
  if (!t.access_token) throw new Error('no access token returned');
  return t.access_token;
}

export async function serviceAccountEmail(): Promise<string> {
  const r = await doFetch(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email',
    { headers: { 'Metadata-Flavor': 'Google' } },
  );
  return r.ok ? (await r.text()).trim() : '';
}

export interface ScRow { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }

async function searchAnalytics(dimension: 'page' | 'query', startDate: string, endDate: string, rowLimit = 25): Promise<ScRow[]> {
  const tok = await googleToken(SCOPE_RO);
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(SITE_URL)}/searchAnalytics/query`;
  const r = await doFetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ startDate, endDate, dimensions: [dimension], rowLimit }),
  });
  if (!r.ok) throw new Error(`searchAnalytics ${dimension} failed (${r.status}): ${await r.text()}`);
  const data = (await r.json()) as { rows?: ScRow[] };
  return data.rows ?? [];
}

export interface IndexStatus {
  url: string; verdict?: string; coverageState?: string; robotsTxtState?: string;
  indexingState?: string; lastCrawlTime?: string; googleCanonical?: string; error?: string;
}

async function inspectUrl(inspectionUrl: string): Promise<IndexStatus> {
  try {
    const tok = await googleToken(SCOPE_RO);
    const r = await doFetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ inspectionUrl, siteUrl: SITE_URL, languageCode: 'en-US' }),
    });
    if (!r.ok) return { url: inspectionUrl, error: `inspect failed (${r.status})` };
    const data = (await r.json()) as { inspectionResult?: { indexStatusResult?: Record<string, string> } };
    const i = data.inspectionResult?.indexStatusResult ?? {};
    return {
      url: inspectionUrl, verdict: i.verdict, coverageState: i.coverageState,
      robotsTxtState: i.robotsTxtState, indexingState: i.indexingState,
      lastCrawlTime: i.lastCrawlTime, googleCanonical: i.googleCanonical,
    };
  } catch (e) {
    return { url: inspectionUrl, error: e instanceof Error ? e.message : String(e) };
  }
}

function daysAgo(n: number): string { return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10); }

// ── Content-opportunity mining ───────────────────────────────────────────────
// "Searched but not clicked": queries Google already shows us for, yet we earn
// no clicks — usually because we rank on page 2+. These are the richest targets
// for new content (informational) or page-strengthening (commercial).
export interface Opportunity {
  query: string;
  impressions: number;
  clicks: number;
  /** avg position (1 = top of page 1). */
  position: number;
  ctr: number;
  intent: 'informational' | 'commercial';
  /** informational → write a guide; commercial → strengthen the money page. */
  action: 'write-guide' | 'strengthen-page';
  /** demand × proximity-to-page-1; higher = better opportunity. */
  score: number;
}

// Question/research phrasing → a guide can rank and capture it. Everything else
// (service + location, "near me", "contractor", "cost", "quote") is commercial
// intent that a city/service page should own, not a blog post.
const INFO_RE =
  /\b(how|what|why|when|which|should|guide|tips?|ideas?|vs|versus|diy|prepare|prep|long|often|type|types|before|after|checklist|mean|meaning|difference|worth it)\b/i;
const BRAND_RE = /red\s*brush/i;

/** Weight by how close a query already is to page 1 — page-2 wins are cheapest. */
function positionWeight(pos: number): number {
  if (pos <= 10) return 0.3; // already on page 1 — small headroom (CTR tuning)
  if (pos <= 20) return 1.0; // page 2 — the sweet spot, one push from clicks
  if (pos <= 50) return 0.6; // pages 3–5
  return 0.25; // deep — needs more than one guide to move
}

/** Rank the searched-but-not-clicked queries into actionable content targets. */
export function computeOpportunities(queryRows: ScRow[], limit = 25): Opportunity[] {
  const opps: Opportunity[] = [];
  for (const r of queryRows) {
    const q = (r.keys?.[0] || '').trim();
    if (!q || BRAND_RE.test(q)) continue; // skip empty + our own brand searches
    if (!r.impressions || r.impressions < 3) continue; // need real demand
    if (r.clicks > 0 && r.ctr >= 0.1) continue; // already capturing this one
    const intent: Opportunity['intent'] = INFO_RE.test(q) ? 'informational' : 'commercial';
    opps.push({
      query: q,
      impressions: r.impressions,
      clicks: r.clicks,
      position: Math.round(r.position * 10) / 10,
      ctr: Math.round(r.ctr * 1000) / 1000,
      intent,
      action: intent === 'informational' ? 'write-guide' : 'strengthen-page',
      score: Math.round(r.impressions * positionWeight(r.position)),
    });
  }
  return opps.sort((a, b) => b.score - a.score).slice(0, limit);
}

export async function buildSnapshot(): Promise<Record<string, unknown>> {
  const end = daysAgo(2); // SC data lags ~2 days
  const start = daysAgo(30);
  const [topPages, queryRows] = await Promise.all([
    searchAnalytics('page', start, end, 25).catch((e) => ({ error: String(e) }) as never),
    // Pull deep (100) so the opportunity miner sees the long tail, not just the head.
    searchAnalytics('query', start, end, 100).catch((e) => ({ error: String(e) }) as never),
  ]);
  const queriesOk = Array.isArray(queryRows);
  const opportunities = queriesOk ? computeOpportunities(queryRows as ScRow[]) : [];
  const topQueries = queriesOk ? (queryRows as ScRow[]).slice(0, 25) : queryRows;
  const index: IndexStatus[] = [];
  for (const p of PRIORITY_PATHS) index.push(await inspectUrl(SITE_URL + p));
  return { generatedAt: new Date().toISOString(), window: { start, end }, topPages, topQueries, opportunities, index };
}

export const seoMonitor = onSchedule(
  { schedule: 'every day 07:00', timeZone: 'America/Los_Angeles', region: REGION, timeoutSeconds: 300 },
  async () => {
    const snapshot = await buildSnapshot();
    const dateId = new Date().toISOString().slice(0, 10);
    const db = admin.firestore();
    await db.collection('seoSnapshots').doc(dateId).set(snapshot, { merge: true });
    // A stable, single doc the dashboard and news-assistant read for the current
    // ranked opportunities — no need to know today's snapshot id.
    await db.collection('seoOpportunities').doc('current').set(
      { generatedAt: snapshot.generatedAt, window: snapshot.window, opportunities: snapshot.opportunities ?? [] },
      { merge: true },
    );
  },
);

// OPTIONAL write path: re-submit sitemaps (needs "Full" SC permission + rw scope).
export async function submitSitemaps(feeds = ['sitemap.xml', 'news-sitemap.xml', 'painters-sitemap.xml']): Promise<void> {
  const tok = await googleToken(SCOPE_RW);
  for (const feed of feeds) {
    const feedpath = encodeURIComponent(`${SITE_URL}${feed}`);
    const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(SITE_URL)}/sitemaps/${feedpath}`;
    const r = await doFetch(url, { method: 'PUT', headers: { Authorization: `Bearer ${tok}` } });
    if (!r.ok) throw new Error(`sitemap submit ${feed} failed (${r.status})`);
  }
}
