import { rollUpQueries, type ScQuery, type ScRow } from './news-scout-lib';

/**
 * Google Search Console (read-only) for the News topic scout.
 *
 * No API key: the Cloud Function's own service account asks Google's metadata
 * server for a token with the read-only Search Console scope. For that to work,
 * once:
 *   1. gcloud services enable searchconsole.googleapis.com --project red-brush
 *   2. Search Console → Settings → Users and permissions → Add user:
 *      the functions' service account (851957983797-compute@developer.gserviceaccount.com
 *      unless the project uses a custom one), permission "Restricted".
 * Until then every call returns { error } and the scout simply works without it.
 */

const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const TOKEN_URL = `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=${encodeURIComponent(SCOPE)}`;
const EMAIL_URL = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email';
const API = 'https://www.googleapis.com/webmasters/v3';

type FetchInit = { method?: string; headers?: Record<string, string>; body?: string };
type FetchResp = { ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> };
const doFetch = (u: string, i?: FetchInit): Promise<FetchResp> =>
  (globalThis as unknown as { fetch: (u: string, i?: FetchInit) => Promise<FetchResp> }).fetch(u, i);

async function token(): Promise<string> {
  let r: FetchResp;
  try { r = await doFetch(TOKEN_URL, { headers: { 'Metadata-Flavor': 'Google' } }); } catch {
    throw new Error('no Google credentials here (only works when deployed)');
  }
  if (!r.ok) throw new Error(`token request failed (${r.status})`);
  const t = (await r.json()) as { access_token?: string };
  if (!t.access_token) throw new Error('no access token returned');
  return t.access_token;
}

export async function serviceAccountEmail(): Promise<string> {
  try {
    const r = await doFetch(EMAIL_URL, { headers: { 'Metadata-Flavor': 'Google' } });
    return r.ok ? (await r.text()).trim() : '';
  } catch { return ''; }
}

function host(u: string): string {
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/** Which verified property to read: a domain property is preferred over a URL prefix. */
export function pickSite(entries: Array<{ siteUrl?: string; permissionLevel?: string }>, publicUrl: string): string | null {
  const want = host(publicUrl);
  const usable = entries.filter((e) => e.siteUrl && e.permissionLevel !== 'siteUnverifiedUser');
  const domain = usable.find((e) => e.siteUrl === `sc-domain:${want}`);
  if (domain) return domain.siteUrl!;
  const prefix = usable.find((e) => e.siteUrl && host(e.siteUrl) === want);
  return prefix ? prefix.siteUrl! : null;
}

function ymd(d: Date): string { return d.toISOString().slice(0, 10); }

export type ScResult = { site: string; startDate: string; endDate: string; queries: ScQuery[] } | { error: string };

/** Last 28 days of final data (Search Console lags ~3 days), rolled up by query. */
export async function searchConsoleQueries(publicUrl: string, now = new Date()): Promise<ScResult> {
  try {
    const auth = { Authorization: `Bearer ${await token()}` };
    const sitesResp = await doFetch(`${API}/sites`, { headers: auth });
    if (!sitesResp.ok) {
      const detail = (await sitesResp.text().catch(() => '')).slice(0, 300);
      if (sitesResp.status === 403 && /has not been used|disabled/i.test(detail)) {
        return { error: 'the Search Console API is not enabled for the project (gcloud services enable searchconsole.googleapis.com)' };
      }
      return { error: `Search Console refused the request (${sitesResp.status})` };
    }
    const sites = ((await sitesResp.json()) as { siteEntry?: Array<{ siteUrl?: string; permissionLevel?: string }> }).siteEntry || [];
    const site = pickSite(sites, publicUrl);
    if (!site) {
      const email = await serviceAccountEmail();
      return { error: `the service account${email ? ` ${email}` : ''} has not been added as a user on the ${host(publicUrl)} property yet` };
    }
    const end = new Date(now.getTime() - 3 * 86400000);
    const start = new Date(end.getTime() - 27 * 86400000);
    const q = await doFetch(`${API}/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ startDate: ymd(start), endDate: ymd(end), dimensions: ['query', 'page'], rowLimit: 1000 }),
    });
    if (!q.ok) return { error: `search analytics query failed (${q.status})` };
    const rows = ((await q.json()) as { rows?: ScRow[] }).rows || [];
    return { site, startDate: ymd(start), endDate: ymd(end), queries: rollUpQueries(rows) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
