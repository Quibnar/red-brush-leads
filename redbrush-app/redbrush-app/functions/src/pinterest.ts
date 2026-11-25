import { getFirestore } from 'firebase-admin/firestore';

/**
 * Minimal Pinterest API v5 client for the Post Generator.
 *
 * TOKENS: the OAuth access/refresh tokens live in Firestore at
 * integrations/pinterest. That collection is DENIED to every client by the
 * catch-all rule in firestore.rules — only the Admin SDK (these functions) can
 * read it. The app secret is a Secret Manager secret (PINTEREST_APP_SECRET);
 * the app id is a plain env var (PINTEREST_APP_ID) since it's public anyway.
 */

const API = 'https://api.pinterest.com/v5';
export const PINTEREST_SCOPES = ['boards:read', 'pins:read', 'pins:write', 'user_accounts:read'];
const TOKEN_DOC = 'integrations/pinterest';

type FetchInit = { method?: string; headers?: Record<string, string>; body?: string };
type FetchResp = { ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> };
// Resolved at call time (not import time) so tests can swap in a fake fetch.
const doFetch = (u: string, i?: FetchInit): Promise<FetchResp> =>
  (globalThis as unknown as { fetch: (u: string, i?: FetchInit) => Promise<FetchResp> }).fetch(u, i);
const db = () => getFirestore();

export interface PinterestConfig { appId: string; appSecret: string; redirectUri: string }

export function isConfigured(cfg: PinterestConfig): boolean {
  return !!cfg.appId && !!cfg.appSecret && cfg.appSecret !== 'not-configured';
}

interface TokenDoc {
  accessToken?: string; refreshToken?: string; expiresAtISO?: string; refreshExpiresAtISO?: string;
  scope?: string; username?: string; connectedBy?: string; connectedAtISO?: string;
}

export function authorizeUrl(cfg: PinterestConfig, state: string): string {
  const q = new URLSearchParams({
    client_id: cfg.appId,
    redirect_uri: cfg.redirectUri,
    response_type: 'code',
    scope: PINTEREST_SCOPES.join(','),
    state,
  });
  return `https://www.pinterest.com/oauth/?${q.toString()}`;
}

async function tokenRequest(cfg: PinterestConfig, form: Record<string, string>): Promise<TokenDoc> {
  const resp = await doFetch(`${API}/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${cfg.appId}:${cfg.appSecret}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(form).toString(),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    access_token?: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number; scope?: string; message?: string;
  };
  if (!resp.ok || !data.access_token) throw new Error(`pinterest token ${resp.status}: ${data.message || 'failed'}`);
  const now = Date.now();
  const out: TokenDoc = {
    accessToken: data.access_token,
    expiresAtISO: new Date(now + (data.expires_in || 3600) * 1000).toISOString(),
    scope: data.scope || '',
  };
  if (data.refresh_token) out.refreshToken = data.refresh_token;
  if (data.refresh_token_expires_in) out.refreshExpiresAtISO = new Date(now + data.refresh_token_expires_in * 1000).toISOString();
  return out;
}

/** OAuth callback: swap the code for tokens and store them. */
export async function exchangeCode(cfg: PinterestConfig, code: string, by: string): Promise<void> {
  const tok = await tokenRequest(cfg, { grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri });
  await db().doc(TOKEN_DOC).set({ ...tok, connectedBy: by, connectedAtISO: new Date().toISOString() });
  try {
    const me = await api<{ username?: string }>(cfg, 'GET', '/user_account');
    await db().doc(TOKEN_DOC).set({ username: me.username || '' }, { merge: true });
  } catch { /* username is cosmetic */ }
}

export async function disconnect(): Promise<void> {
  await db().doc(TOKEN_DOC).delete();
}

export async function status(): Promise<{ connected: boolean; username: string; connectedAtISO: string }> {
  const snap = await db().doc(TOKEN_DOC).get();
  const d = (snap.data() || {}) as TokenDoc;
  return { connected: !!d.accessToken, username: d.username || '', connectedAtISO: d.connectedAtISO || '' };
}

async function accessToken(cfg: PinterestConfig): Promise<string> {
  const ref = db().doc(TOKEN_DOC);
  const d = ((await ref.get()).data() || {}) as TokenDoc;
  if (!d.accessToken) throw new Error('pinterest-not-connected');
  const expires = d.expiresAtISO ? Date.parse(d.expiresAtISO) : 0;
  if (expires - Date.now() > 5 * 60 * 1000) return d.accessToken;
  if (!d.refreshToken) throw new Error('pinterest-reconnect-required');
  const tok = await tokenRequest(cfg, { grant_type: 'refresh_token', refresh_token: d.refreshToken });
  await ref.set(tok, { merge: true });
  return tok.accessToken as string;
}

export async function api<T>(cfg: PinterestConfig, method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = await accessToken(cfg);
  const resp = await doFetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await resp.text();
  let data: unknown = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text.slice(0, 300) }; }
  if (!resp.ok) {
    const msg = (data as { message?: string }).message || 'request failed';
    throw new Error(`pinterest ${method} ${path} ${resp.status}: ${msg}`);
  }
  return data as T;
}

export async function listBoards(cfg: PinterestConfig): Promise<Array<{ id: string; name: string; privacy: string }>> {
  const out: Array<{ id: string; name: string; privacy: string }> = [];
  let bookmark = '';
  for (let i = 0; i < 5; i++) {
    const q = new URLSearchParams({ page_size: '100' });
    if (bookmark) q.set('bookmark', bookmark);
    const r = await api<{ items?: Array<{ id: string; name: string; privacy?: string }>; bookmark?: string }>(cfg, 'GET', `/boards?${q}`);
    (r.items || []).forEach((b) => out.push({ id: b.id, name: b.name, privacy: b.privacy || '' }));
    if (!r.bookmark) break;
    bookmark = r.bookmark;
  }
  return out;
}

export async function createPin(cfg: PinterestConfig, pin: {
  boardId: string; title: string; description: string; link: string; altText: string; pngBase64: string;
}): Promise<{ id: string; url: string }> {
  const r = await api<{ id: string }>(cfg, 'POST', '/pins', {
    board_id: pin.boardId,
    title: pin.title.slice(0, 100),
    description: pin.description.slice(0, 800),
    link: pin.link,
    alt_text: pin.altText.slice(0, 500),
    media_source: { source_type: 'image_base64', content_type: 'image/png', data: pin.pngBase64 },
  });
  return { id: r.id, url: `https://www.pinterest.com/pin/${r.id}/` };
}

/** Growing home-decor keywords in the US. Returns [] on any failure. */
export async function trendingKeywords(cfg: PinterestConfig): Promise<Array<{ keyword: string; wow?: number; mom?: number; yoy?: number }>> {
  try {
    const q = new URLSearchParams({ interests: 'home_decor', limit: '25' });
    const r = await api<{ trends?: Array<{ keyword: string; pct_growth_wow?: number; pct_growth_mom?: number; pct_growth_yoy?: number }> }>(
      cfg, 'GET', `/trends/keywords/US/top/growing?${q}`);
    return (r.trends || []).map((t) => ({ keyword: t.keyword, wow: t.pct_growth_wow, mom: t.pct_growth_mom, yoy: t.pct_growth_yoy }));
  } catch (err) {
    console.warn('pinterest.trends.unavailable', err instanceof Error ? err.message : err);
    return [];
  }
}
