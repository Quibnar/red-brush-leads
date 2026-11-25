import { describe, it, expect, vi, beforeEach } from 'vitest';

// In-memory stand-in for the one Firestore doc the client uses.
const store: Record<string, Record<string, unknown> | undefined> = {};
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    doc: (p: string) => ({
      get: async () => ({ exists: !!store[p], data: () => store[p] }),
      set: async (v: Record<string, unknown>, o?: { merge?: boolean }) => { store[p] = o?.merge ? { ...(store[p] || {}), ...v } : { ...v }; },
      delete: async () => { delete store[p]; },
    }),
  }),
}));

import * as pin from './pinterest';

const cfg = { appId: 'app1', appSecret: 'sec', redirectUri: 'https://x.example/cb' };
type Call = { url: string; init?: { method?: string; headers?: Record<string, string>; body?: string } };
let calls: Call[] = [];
function mockFetch(responder: (c: Call) => { status?: number; body: unknown }) {
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: Call['init']) => {
    const c = { url, init }; calls.push(c);
    const r = responder(c);
    const status = r.status ?? 200;
    return { ok: status < 400, status, text: async () => JSON.stringify(r.body), json: async () => r.body };
  };
}

beforeEach(() => { calls = []; for (const k of Object.keys(store)) delete store[k]; });

describe('pinterest client', () => {
  it('builds the OAuth URL with required scopes', () => {
    const u = new URL(pin.authorizeUrl(cfg, 'st8'));
    expect(u.origin + u.pathname).toBe('https://www.pinterest.com/oauth/');
    expect(u.searchParams.get('scope')).toContain('pins:write');
    expect(u.searchParams.get('state')).toBe('st8');
    expect(pin.isConfigured({ ...cfg, appSecret: 'not-configured' })).toBe(false);
  });

  it('exchanges a code, stores tokens, then creates a pin with base64 media', async () => {
    mockFetch((c) => {
      if (c.url.endsWith('/oauth/token')) return { body: { access_token: 'AT', refresh_token: 'RT', expires_in: 3600 } };
      if (c.url.endsWith('/user_account')) return { body: { username: 'redbrush' } };
      if (c.url.endsWith('/pins')) return { body: { id: '999' } };
      return { status: 404, body: { message: 'nope' } };
    });
    await pin.exchangeCode(cfg, 'CODE', 'dirk');
    expect((await pin.status()).connected).toBe(true);
    expect((await pin.status()).username).toBe('redbrush');
    expect(calls[0].init?.headers?.Authorization).toBe('Basic ' + Buffer.from('app1:sec').toString('base64'));

    const out = await pin.createPin(cfg, { boardId: 'b1', title: 't'.repeat(150), description: 'd', link: 'https://redbrushpainting.com/', altText: 'a', pngBase64: 'AAAA' });
    expect(out).toEqual({ id: '999', url: 'https://www.pinterest.com/pin/999/' });
    const body = JSON.parse(calls[calls.length - 1].init?.body || '{}');
    expect(body.board_id).toBe('b1');
    expect(body.title).toHaveLength(100);
    expect(body.media_source).toEqual({ source_type: 'image_base64', content_type: 'image/png', data: 'AAAA' });
    expect(calls[calls.length - 1].init?.headers?.Authorization).toBe('Bearer AT');
  });

  it('refreshes an expired token before calling the API', async () => {
    store['integrations/pinterest'] = { accessToken: 'OLD', refreshToken: 'RT', expiresAtISO: new Date(Date.now() - 1000).toISOString() };
    mockFetch((c) => c.url.endsWith('/oauth/token') ? { body: { access_token: 'NEW', expires_in: 3600 } } : { body: { items: [{ id: '1', name: 'Paint Ideas' }] } });
    const boards = await pin.listBoards(cfg);
    expect(boards).toEqual([{ id: '1', name: 'Paint Ideas', privacy: '' }]);
    expect(calls[0].init?.body).toContain('grant_type=refresh_token');
    expect(calls[1].init?.headers?.Authorization).toBe('Bearer NEW');
    expect(store['integrations/pinterest']?.refreshToken).toBe('RT');
  });

  it('refuses to call the API when not connected, and trends fail soft', async () => {
    await expect(pin.listBoards(cfg)).rejects.toThrow(/not-connected/);
    expect(await pin.trendingKeywords(cfg)).toEqual([]);
  });
});
