/**
 * Terminal — the marketing agent.
 * -------------------------------
 * A Claude-powered chat (admin-only callable) with READ-ONLY access to the
 * marketing-relevant systems in the app. The operator discusses the data; the
 * agent fetches what it needs via tools and reasons across it. It cannot change
 * anything — every tool is a read.
 *
 * Data it can read (Firestore + the monitor snapshots):
 *   SEO (seoSnapshots), Google Ads (adsSnapshots), leads, visitor sessions
 *   ("stories"), reviews, articles, and the city taxonomy.
 *
 * Secret: ANTHROPIC_API_KEY (shared with the other Claude features).
 */

import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import { isAdminToken } from './roles';

if (!admin.apps.length) admin.initializeApp();

const REGION = 'us-central1';
const anthropicKey = defineSecret('ANTHROPIC_API_KEY');
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5';

type FetchInit = { method?: string; headers?: Record<string, string>; body?: string };
type FetchResp = { ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> };
const doFetch = (u: string, i?: FetchInit): Promise<FetchResp> =>
  (globalThis as unknown as { fetch: (u: string, i?: FetchInit) => Promise<FetchResp> }).fetch(u, i);

const db = () => admin.firestore();
const clip = (o: unknown, n = 45000) => { const s = JSON.stringify(o); return s.length > n ? s.slice(0, n) + '…(truncated)' : s; };

async function latestDoc(coll: string): Promise<unknown> {
  const s = await db().collection(coll).orderBy('generatedAt', 'desc').limit(1).get();
  return s.empty ? { note: `no ${coll} yet` } : s.docs[0].data();
}

// ── read tools ──────────────────────────────────────────────────────────────
interface ToolResult { content: string; isError?: boolean }
type Exec = (input: Record<string, unknown>) => Promise<ToolResult>;

const TOOLS = [
  { name: 'get_seo_snapshot', description: 'Latest SEO snapshot: Search Console per-page & per-query performance (30d) and index status of priority pages.', input_schema: { type: 'object', properties: {} } },
  { name: 'get_ads_snapshot', description: 'Latest Google Ads snapshot: campaign performance (cost/clicks/impressions/conversions, 30d) and the Search Terms report.', input_schema: { type: 'object', properties: {} } },
  { name: 'query_leads', description: 'Summarize recent leads: counts by status and project type, plus a recent sample. Optionally filter by status.', input_schema: { type: 'object', properties: { status: { type: 'string', description: 'new|contacted|reached|quoted|won|lost (optional)' }, limit: { type: 'number' } } } },
  { name: 'get_sessions', description: 'Recent visitor sessions ("stories"): source, landing page, page count, whether it became a lead. Newest first.', input_schema: { type: 'object', properties: { limit: { type: 'number' } } } },
  { name: 'list_reviews', description: 'Recent homeowner/painter reviews (rating, text, who).', input_schema: { type: 'object', properties: { limit: { type: 'number' } } } },
  { name: 'list_articles', description: 'News articles with title, slug, and publish status.', input_schema: { type: 'object', properties: {} } },
  { name: 'list_cities', description: 'City service-area pages and whether each is indexable (has unique content).', input_schema: { type: 'object', properties: {} } },
];

const clampLimit = (v: unknown, def: number, max: number) => Math.min(Math.max(Number(v) || def, 1), max);

const EXEC: Record<string, Exec> = {
  async get_seo_snapshot() { return { content: clip(await latestDoc('seoSnapshots')) }; },
  async get_ads_snapshot() { return { content: clip(await latestDoc('adsSnapshots')) }; },
  async query_leads(input) {
    const lim = clampLimit(input.limit, 25, 200);
    let q = db().collection('leads').orderBy('createdAtISO', 'desc').limit(200);
    const snap = await q.get();
    let docs = snap.docs.map((d) => d.data() as Record<string, unknown>);
    if (input.status) docs = docs.filter((l) => l.status === input.status);
    const byStatus: Record<string, number> = {}; const byType: Record<string, number> = {};
    for (const l of docs) { byStatus[String(l.status || 'new')] = (byStatus[String(l.status || 'new')] || 0) + 1; byType[String(l.projectType || 'other')] = (byType[String(l.projectType || 'other')] || 0) + 1; }
    const sample = docs.slice(0, lim).map((l) => ({ status: l.status, projectType: l.projectType, zip: l.zip, city: l.city, createdAt: l.createdAtISO }));
    return { content: clip({ total: docs.length, byStatus, byType, sample }) };
  },
  async get_sessions(input) {
    const lim = clampLimit(input.limit, 20, 100);
    const snap = await db().collection('sessions').orderBy('lastSeenAtISO', 'desc').limit(lim).get();
    const rows = snap.docs.map((d) => { const s = d.data() as Record<string, unknown>; return { source: s.source || s.referrer, landing: s.landingPage || s.firstPage, pages: s.pageCount || s.pages, becameLead: !!s.leadId, lastSeen: s.lastSeenAtISO }; });
    return { content: clip(rows) };
  },
  async list_reviews(input) {
    const lim = clampLimit(input.limit, 20, 100);
    const snap = await db().collection('reviews').limit(lim).get();
    return { content: clip(snap.docs.map((d) => { const r = d.data() as Record<string, unknown>; return { rating: r.rating, text: r.text || r.body, author: r.author || r.name, painter: r.painterSlug }; })) };
  },
  async list_articles() {
    const snap = await db().collection('articles').limit(100).get();
    return { content: clip(snap.docs.map((d) => { const a = d.data() as Record<string, unknown>; return { title: a.title, slug: a.slug, status: a.status || (a.published ? 'published' : 'draft') }; })) };
  },
  async list_cities() {
    const snap = await db().collection('cities').limit(200).get();
    return { content: clip(snap.docs.map((d) => { const c = d.data() as Record<string, unknown>; return { slug: c.slug, name: c.name, indexable: !!c.content, active: c.active !== false }; })) };
  },
};

// ── Claude agent loop ─────────────────────────────────────────────────────
type Block = Record<string, unknown>;
interface Msg { role: 'user' | 'assistant'; content: unknown }

const SYSTEM = [
  'You are Terminal, the marketing analyst agent for Red Brush, a Sacramento-area',
  'painting lead-generation platform. You have READ-ONLY access to the business\'s',
  'live data through tools: SEO (Search Console), Google Ads, leads, visitor',
  'sessions, reviews, articles, and the city taxonomy. Pull what you need before',
  'answering; cross-reference systems (e.g. an Ads search term with no organic',
  'page). Be concrete and cite the numbers. You cannot change anything — if asked',
  'to act, explain what you\'d recommend and that a human performs changes.',
  'If the Ads snapshot is not configured yet, say so rather than guessing.',
].join(' ');

function sanitize(messages: unknown): Msg[] {
  if (!Array.isArray(messages)) return [];
  return messages
    .map((m) => { const r = (m as { role?: string }).role === 'assistant' ? 'assistant' : 'user'; const c = String((m as { content?: unknown }).content ?? ''); return { role: r as Msg['role'], content: c }; })
    .filter((m) => m.content.trim().length);
}

async function runAgent(messages: Msg[], key: string): Promise<string> {
  const msgs: Msg[] = [...messages];
  const texts: string[] = [];
  for (let i = 0; i < 8; i++) {
    const resp = await doFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 2000, system: SYSTEM, tools: TOOLS, messages: msgs }),
    });
    if (!resp.ok) throw new HttpsError('internal', `Claude error (${resp.status}): ${(await resp.text()).slice(0, 300)}`);
    const data = (await resp.json()) as { content?: Block[]; stop_reason?: string };
    const content = data.content ?? [];
    for (const b of content) if (b.type === 'text' && typeof b.text === 'string') texts.push(b.text);
    if (data.stop_reason === 'tool_use') {
      msgs.push({ role: 'assistant', content });
      const results: Block[] = [];
      for (const b of content.filter((x) => x.type === 'tool_use')) {
        const exec = EXEC[String(b.name)];
        let r: ToolResult;
        try { r = exec ? await exec((b.input as Record<string, unknown>) || {}) : { content: `unknown tool ${b.name}`, isError: true }; }
        catch (e) { r = { content: `tool error: ${e instanceof Error ? e.message : e}`, isError: true }; }
        results.push({ type: 'tool_result', tool_use_id: b.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
      }
      msgs.push({ role: 'user', content: results });
      continue;
    }
    break; // end_turn / max_tokens
  }
  return texts.join('\n\n').trim() || '(no response)';
}

export const terminal = onCall(
  { region: REGION, invoker: 'public', secrets: [anthropicKey], timeoutSeconds: 300, memory: '512MiB' },
  async (req: CallableRequest<{ messages?: unknown }>) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
    if (!isAdminToken(req.auth.token)) throw new HttpsError('permission-denied', 'Admin access required.');
    const messages = sanitize(req.data?.messages);
    if (!messages.length || messages[messages.length - 1].role !== 'user') throw new HttpsError('invalid-argument', 'Say something first.');
    const reply = await runAgent(messages, anthropicKey.value());
    return { reply };
  },
);
