/**
 * Google Ads monitor — raw data collection only (no AI here).
 * -----------------------------------------------------------
 * A scheduled Cloud Function that snapshots Google Ads into Firestore
 * `adsSnapshots/{YYYY-MM-DD}`:
 *   - campaign performance (cost, clicks, impressions, conversions) last 30d,
 *   - the Search Terms report (what people actually searched), last 30d.
 *
 * The Terminal agent (terminal.ts) reads these snapshots and discusses them.
 *
 * SETUP (Google Ads API needs USER OAuth, not the function's service account):
 *   1. In the Cloud project, enable the Google Ads API and configure OAuth.
 *      (Developer tokens were sunset 2026-09-09; access now follows the Cloud
 *       project's OAuth. The header below is still accepted but ignored.)
 *   2. Create a refresh token for a user with access to the Ads account.
 *   3. Set secrets + config:
 *        firebase functions:secrets:set GOOGLE_ADS_CLIENT_SECRET
 *        firebase functions:secrets:set GOOGLE_ADS_REFRESH_TOKEN
 *        firebase functions:secrets:set GOOGLE_ADS_DEVELOPER_TOKEN   (optional)
 *      and in functions/.env:
 *        GOOGLE_ADS_CLIENT_ID=...
 *        GOOGLE_ADS_CUSTOMER_ID=1234567890          (no dashes; the account)
 *        GOOGLE_ADS_LOGIN_CUSTOMER_ID=1234567890    (manager account, if any)
 *        GOOGLE_ADS_API_VERSION=v18                 (bump as Google releases)
 *
 * If credentials are missing it writes { configured:false } and no-ops, so the
 * page and Terminal degrade gracefully until Ads auth is wired.
 */

import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';

if (!admin.apps.length) admin.initializeApp();

const REGION = 'us-central1';
const clientSecret = defineSecret('GOOGLE_ADS_CLIENT_SECRET');
const refreshToken = defineSecret('GOOGLE_ADS_REFRESH_TOKEN');
const developerToken = defineSecret('GOOGLE_ADS_DEVELOPER_TOKEN');

type FetchInit = { method?: string; headers?: Record<string, string>; body?: string };
type FetchResp = { ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> };
const doFetch = (u: string, i?: FetchInit): Promise<FetchResp> =>
  (globalThis as unknown as { fetch: (u: string, i?: FetchInit) => Promise<FetchResp> }).fetch(u, i);

async function accessToken(): Promise<string> {
  const body = new URLSearchParams({
    client_id: process.env.GOOGLE_ADS_CLIENT_ID || '',
    client_secret: clientSecret.value(),
    refresh_token: refreshToken.value(),
    grant_type: 'refresh_token',
  }).toString();
  const r = await doFetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  });
  if (!r.ok) throw new Error(`ads oauth failed (${r.status}): ${await r.text()}`);
  const t = (await r.json()) as { access_token?: string };
  if (!t.access_token) throw new Error('no ads access token');
  return t.access_token;
}

interface GaqlRow { [k: string]: unknown }
async function gaql(queryStr: string): Promise<GaqlRow[]> {
  const version = process.env.GOOGLE_ADS_API_VERSION || 'v18';
  const customer = (process.env.GOOGLE_ADS_CUSTOMER_ID || '').replace(/-/g, '');
  const tok = await accessToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${tok}`,
    'developer-token': developerToken.value() || '',
    'Content-Type': 'application/json',
  };
  const loginCid = (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || '').replace(/-/g, '');
  if (loginCid) headers['login-customer-id'] = loginCid;

  const url = `https://googleads.googleapis.com/${version}/customers/${customer}/googleAds:searchStream`;
  const r = await doFetch(url, { method: 'POST', headers, body: JSON.stringify({ query: queryStr }) });
  if (!r.ok) throw new Error(`ads query failed (${r.status}): ${await r.text()}`);
  // searchStream returns an array of batches, each { results: [...] }.
  const batches = (await r.json()) as Array<{ results?: GaqlRow[] }>;
  return batches.flatMap((b) => b.results ?? []);
}

const micros = (v: unknown) => (typeof v === 'number' ? v / 1e6 : Number(v || 0) / 1e6);
const num = (v: unknown) => (typeof v === 'number' ? v : Number(v || 0));

export interface CampaignStat { name: string; status?: string; cost: number; clicks: number; impressions: number; conversions: number; ctr: number; avgCpc: number }
export interface SearchTermStat { term: string; clicks: number; impressions: number; cost: number; conversions: number }

async function campaigns(): Promise<CampaignStat[]> {
  const rows = await gaql(
    `SELECT campaign.name, campaign.status, metrics.cost_micros, metrics.clicks,
            metrics.impressions, metrics.conversions, metrics.ctr, metrics.average_cpc
     FROM campaign WHERE segments.date DURING LAST_30_DAYS`,
  );
  const agg = new Map<string, CampaignStat>();
  for (const r of rows) {
    const c = (r.campaign ?? {}) as Record<string, unknown>;
    const m = (r.metrics ?? {}) as Record<string, unknown>;
    const name = String(c.name ?? '(unknown)');
    const cur = agg.get(name) || { name, status: c.status as string, cost: 0, clicks: 0, impressions: 0, conversions: 0, ctr: 0, avgCpc: 0 };
    cur.cost += micros(m.costMicros); cur.clicks += num(m.clicks);
    cur.impressions += num(m.impressions); cur.conversions += num(m.conversions);
    agg.set(name, cur);
  }
  const out = [...agg.values()];
  for (const c of out) { c.ctr = c.impressions ? c.clicks / c.impressions : 0; c.avgCpc = c.clicks ? c.cost / c.clicks : 0; }
  return out.sort((a, b) => b.cost - a.cost);
}

async function searchTerms(): Promise<SearchTermStat[]> {
  const rows = await gaql(
    `SELECT search_term_view.search_term, metrics.clicks, metrics.impressions,
            metrics.cost_micros, metrics.conversions
     FROM search_term_view WHERE segments.date DURING LAST_30_DAYS
     ORDER BY metrics.cost_micros DESC LIMIT 50`,
  );
  return rows.map((r) => {
    const s = (r.searchTermView ?? {}) as Record<string, unknown>;
    const m = (r.metrics ?? {}) as Record<string, unknown>;
    return { term: String(s.searchTerm ?? ''), clicks: num(m.clicks), impressions: num(m.impressions), cost: micros(m.costMicros), conversions: num(m.conversions) };
  });
}

export async function buildAdsSnapshot(): Promise<Record<string, unknown>> {
  if (!process.env.GOOGLE_ADS_CUSTOMER_ID || !process.env.GOOGLE_ADS_CLIENT_ID) {
    return { generatedAt: new Date().toISOString(), configured: false, note: 'Google Ads API not configured — see ads-monitor.ts setup.' };
  }
  const [camps, terms] = await Promise.all([
    campaigns().catch((e) => ({ error: String(e) }) as never),
    searchTerms().catch((e) => ({ error: String(e) }) as never),
  ]);
  return { generatedAt: new Date().toISOString(), configured: true, window: 'LAST_30_DAYS', campaigns: camps, searchTerms: terms };
}

export const adsMonitor = onSchedule(
  { schedule: 'every day 07:10', timeZone: 'America/Los_Angeles', region: REGION, timeoutSeconds: 300, secrets: [clientSecret, refreshToken, developerToken] },
  async () => {
    const snapshot = await buildAdsSnapshot();
    const dateId = new Date().toISOString().slice(0, 10);
    await admin.firestore().collection('adsSnapshots').doc(dateId).set(snapshot, { merge: true });
  },
);
