import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { getFirestore } from 'firebase-admin/firestore';

import { contentStudioSecrets, loadGuidelines } from './content-studio';
import { isAdminToken } from './roles';
import { extractJson, summarizeLeads, summarizeSessions, type LeadLite, type SessionLite } from './post-generator-lib';
import {
  assistantSystem, buildDraftDoc, draftSchema, historyNote, renderInsights, renderLibrary, renderLinkTargets,
  renderOpenArticle, sanitizeChat, sanitizeOpen, toLibraryItem, validateChanges,
  TOOL_CREATE_DRAFT, TOOL_PROPOSE_EDITS, TOOL_READ_ARTICLE, TOOL_SITE_INSIGHTS,
  type ArticleData, type LibraryItem, type OpenFields, type Proposal,
} from './news-assistant-lib';
import {
  draftIdeaPrompt, normalizeScoutSettings, parseIdeas, renderSearchConsole, scoutPrompt, scoutSystem, seasonalNotes,
  type Idea, type PastIdea,
} from './news-scout-lib';
import { searchConsoleQueries, serviceAccountEmail } from './search-console';

/**
 * NEWS ASSISTANT — the AI helper on the admin News page (replaces Content Studio).
 *
 *   chat       → talk about the library / the open article; may create NEW drafts
 *                and PROPOSE edits to the open article (applied only in the editor,
 *                by a person, and saved only when they click Save)
 *   scout      → suggest article ideas with evidence (also runs nightly)
 *   draftIdea  → turn an approved idea into a new draft
 *   rejectIdea / restoreIdea / saveScoutSettings / scoutStatus
 *
 * DATA SAFETY: the only write this file makes to `articles` is creating a NEW
 * document with `.create()` (which fails rather than overwrite) and status
 * 'draft'. There is no update, set or delete on articles anywhere in this file
 * (a unit test checks that). Every other write is to articleIdeas,
 * newsScoutRuns, aiUsage or settings/newsScout.
 * PRIVACY: Claude gets aggregate lead/visit counts only (post-generator-lib.ts).
 * SECURITY: every action requires the admin claim; the Anthropic key is a secret.
 */

const anthropicKey = contentStudioSecrets[0];
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5';
const SITE = (process.env.PUBLIC_URL || 'https://redbrushpainting.com').replace(/\/+$/, '');
const REGION = 'us-central1';
const IDEAS = 'articleIdeas';
const MAX_DRAFTS_PER_REQUEST = 2;
const MAX_TURNS = 10;

const db = () => getFirestore();

type FetchInit = { method?: string; headers?: Record<string, string>; body?: string };
type FetchResp = { ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> };
const doFetch = (u: string, i?: FetchInit): Promise<FetchResp> =>
  (globalThis as unknown as { fetch: (u: string, i?: FetchInit) => Promise<FetchResp> }).fetch(u, i);

// ── Claude (tool use + optional web search) ─────────────────────────────────
type Block = Record<string, unknown>;
type Msg = { role: 'user' | 'assistant'; content: string | Block[] };
type ToolResult = { content: string; isError?: boolean };

async function runClaude(o: {
  system: string; messages: Msg[]; tools: Block[]; maxTokens: number; webSearch: boolean; mode: string; by: string;
  exec?: (name: string, input: Record<string, unknown>) => Promise<ToolResult>;
}): Promise<{ text: string; webSearch: boolean }> {
  const key = anthropicKey.value();
  if (!key) throw new HttpsError('failed-precondition', 'ANTHROPIC_API_KEY is not configured.');
  let useSearch = o.webSearch;
  const messages = [...o.messages];
  const texts: string[] = [];
  let inTok = 0, outTok = 0;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const tools = [...o.tools, ...(useSearch ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] : [])];
    const body: Record<string, unknown> = { model: MODEL, max_tokens: o.maxTokens, system: o.system, messages };
    if (tools.length) body.tools = tools;
    let resp: FetchResp;
    try {
      resp = await doFetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (err) {
      console.error('news.claude.fetch', err);
      throw new HttpsError('unavailable', 'Could not reach Claude. Try again.');
    }
    if (!resp.ok) {
      const detail = (await resp.text().catch(() => '')).slice(0, 600);
      // Web search may be disabled for the organisation — retry once without it.
      if (useSearch && resp.status === 400 && /web_search/i.test(detail)) {
        console.warn('news.claude.websearch.unavailable', detail);
        useSearch = false; turn--; continue;
      }
      console.error('news.claude.api', { status: resp.status, detail });
      if (resp.status === 401) throw new HttpsError('failed-precondition', 'The Anthropic API key was rejected.');
      if (resp.status === 429) throw new HttpsError('resource-exhausted', 'Claude is rate limited. Wait a moment.');
      throw new HttpsError('internal', `Claude error (${resp.status}).`);
    }
    const data = (await resp.json()) as { content?: Block[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } };
    inTok += data.usage?.input_tokens || 0;
    outTok += data.usage?.output_tokens || 0;
    const content = data.content || [];
    const turnText = content.filter((b) => b.type === 'text').map((b) => String(b.text || '')).join('').trim();
    if (turnText) texts.push(turnText);

    if (data.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content }); continue; }
    if (data.stop_reason === 'tool_use' && o.exec) {
      const uses = content.filter((b) => b.type === 'tool_use');
      messages.push({ role: 'assistant', content });
      const results: Block[] = [];
      for (const u of uses) {
        let r: ToolResult;
        try { r = await o.exec(String(u.name), (u.input || {}) as Record<string, unknown>); } catch (e) {
          console.error('news.tool.error', { name: u.name, e });
          r = { content: `Tool failed: ${e instanceof Error ? e.message : String(e)}`, isError: true };
        }
        results.push({ type: 'tool_result', tool_use_id: u.id, content: r.content.slice(0, 60000), ...(r.isError ? { is_error: true } : {}) });
      }
      messages.push({ role: 'user', content: results });
      continue;
    }
    if (data.stop_reason === 'max_tokens') texts.push('(My reply was cut off — ask me to continue, or ask for a shorter piece.)');
    break;
  }
  try {
    await db().collection('aiUsage').doc().set({
      by: o.by, mode: `newsAssistant.${o.mode}`, model: MODEL, inputTokens: inTok, outputTokens: outTok, atISO: new Date().toISOString(),
    });
  } catch { /* best effort */ }
  return { text: texts.join('\n\n').trim(), webSearch: useSearch };
}

// ── Context (read-only) ─────────────────────────────────────────────────────
interface Ctx {
  articles: Array<{ id: string; data: ArticleData }>;
  library: LibraryItem[];
  services: Array<{ slug: string; name: string }>;
  cities: Array<{ slug: string; name: string }>;
}

async function loadContext(): Promise<Ctx> {
  const safe = async <T>(p: Promise<T>, d: T): Promise<T> => { try { return await p; } catch (e) { console.warn('news.ctx.part', e); return d; } };
  const [arts, svc, cit] = await Promise.all([
    db().collection('articles').limit(300).get(),
    safe(db().collection('services').get(), null),
    safe(db().collection('cities').get(), null),
  ]);
  const active = (d: { data: () => unknown }) => ((d.data() || {}) as { active?: boolean }).active !== false;
  const articles = arts.docs.map((d) => ({ id: d.id, data: (d.data() || {}) as ArticleData }));
  return {
    articles,
    library: articles.map((a) => toLibraryItem(a.id, a.data)),
    services: svc ? svc.docs.filter(active).map((d) => ({ slug: d.id, name: String(d.get('name') || d.id) })) : [],
    cities: cit ? cit.docs.filter(active).map((d) => ({ slug: d.id, name: String(d.get('name') || d.id) })) : [],
  };
}

async function buildInsights(now = new Date()): Promise<{ text: string; searchConsoleOk: boolean }> {
  const d90 = new Date(now.getTime() - 90 * 86400000).toISOString();
  const d30 = new Date(now.getTime() - 30 * 86400000).toISOString();
  const safe = async <T>(p: Promise<T>, d: T): Promise<T> => { try { return await p; } catch (e) { console.warn('news.insights.part', e); return d; } };
  const [leadSnap, sessSnap, sc] = await Promise.all([
    safe(db().collection('leads').where('createdAtISO', '>=', d90)
      .select('createdAtISO', 'projectType', 'timeline', 'budget', 'description', 'source').get(), null),
    safe(db().collection('sessions').where('firstSeenAtISO', '>=', d30)
      .select('firstSeenAtISO', 'landingPage', 'isBot', 'status', 'utm').limit(20000).get(), null),
    searchConsoleQueries(SITE, now),
  ]);
  const leads = leadSnap ? leadSnap.docs.map((d) => d.data() as LeadLite) : [];
  const sessions = sessSnap ? sessSnap.docs.map((d) => d.data() as SessionLite) : [];
  return {
    text: renderInsights({ leads: summarizeLeads(leads, now), sessions: summarizeSessions(sessions, now), searchConsole: renderSearchConsole(sc), now }),
    searchConsoleOk: !('error' in sc),
  };
}

// ── One assistant conversation turn ─────────────────────────────────────────
interface DraftRef { id: string; title: string; slug: string }
interface ProposalSet { id: string; articleId: string | null; summary: string; changes: Proposal[] }

async function converse(o: {
  messages: Msg[]; open: { id: string | null; status: string; fields: OpenFields } | null; by: string;
  origin: string; ideaId?: string; mode: string;
  /** Filled as drafts are saved — the caller still sees them if a later step fails. */
  drafts?: DraftRef[];
}): Promise<{ reply: string; drafts: DraftRef[]; proposals: ProposalSet[]; lastRejected: number; webSearch: boolean }> {
  const [ctx, base] = await Promise.all([loadContext(), loadGuidelines()]);
  const nowISO = new Date().toISOString();
  const system = assistantSystem({
    base, todayISO: nowISO, library: renderLibrary(ctx.library), libraryCount: ctx.library.length,
    linkTargets: renderLinkTargets(SITE, ctx.services, ctx.cities, ctx.library), open: renderOpenArticle(o.open), webSearch: true,
  });
  const drafts: DraftRef[] = o.drafts || [];
  const proposals: ProposalSet[] = [];
  let lastRejected = 0;
  let insights: string | null = null;
  const taken = new Set(ctx.library.map((a) => a.slug).filter(Boolean));

  const tools: Block[] = [TOOL_CREATE_DRAFT, TOOL_READ_ARTICLE, TOOL_SITE_INSIGHTS];
  if (o.open) tools.splice(1, 0, TOOL_PROPOSE_EDITS);

  const exec = async (name: string, input: Record<string, unknown>): Promise<ToolResult> => {
    if (name === 'create_draft') {
      if (drafts.length >= MAX_DRAFTS_PER_REQUEST) return { content: `Limit reached: at most ${MAX_DRAFTS_PER_REQUEST} new drafts per request.`, isError: true };
      const r = draftSchema.safeParse(input);
      if (!r.success) return { content: 'Draft not saved — fix and retry: ' + r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '), isError: true };
      const doc = buildDraftDoc(r.data, { by: o.by, nowISO: new Date().toISOString(), takenSlugs: taken, origin: o.origin, ideaId: o.ideaId });
      const ref = db().collection('articles').doc();
      await ref.create(doc); // NEW document only — create() fails rather than overwrite
      taken.add(String(doc.slug));
      drafts.push({ id: ref.id, title: String(doc.title), slug: String(doc.slug) });
      return { content: JSON.stringify({ ok: true, id: ref.id, slug: doc.slug, status: 'draft', note: 'Saved as a draft. Tell the editor briefly what you wrote; they can open it from the chat.' }) };
    }
    if (name === 'propose_edits') {
      if (!o.open) return { content: 'No article is open in the editor, so there is nothing to edit.', isError: true };
      const changes = Array.isArray(input.changes) ? input.changes : [];
      const v = validateChanges(o.open.fields, o.open.status, changes, `p${proposals.length}c`);
      lastRejected = v.rejected.length;
      if (v.accepted.length) {
        proposals.push({ id: `p${proposals.length}`, articleId: o.open.id, summary: String(input.summary || '').slice(0, 300), changes: v.accepted });
      }
      return {
        content: JSON.stringify({
          shownToEditor: v.accepted.length,
          rejected: v.rejected.map((x) => ({ change: x.index, error: x.error })),
          note: v.accepted.length ? 'Accepted changes are shown to the editor to accept or reject. Do not repeat them.' : undefined,
        }),
        isError: !v.accepted.length && v.rejected.length > 0,
      };
    }
    if (name === 'read_article') {
      const key = String(input.idOrSlug || '').trim();
      const a = ctx.articles.find((x) => x.id === key || x.data.slug === key);
      if (!a) return { content: `No article with id or slug "${key}".`, isError: true };
      const d = a.data;
      return { content: `"${String(d.title || '')}" — /news/${String(d.slug || '')} — ${d.status === 'published' ? 'published' : 'draft'}\nmeta: ${String(d.metaDescription || '')}\n\n${String(d.body || '').slice(0, 40000)}` };
    }
    if (name === 'site_insights') {
      if (insights === null) insights = (await buildInsights()).text;
      return { content: insights };
    }
    return { content: `Unknown tool ${name}`, isError: true };
  };

  const r = await runClaude({ system, messages: o.messages, tools, maxTokens: 12000, webSearch: true, mode: o.mode, by: o.by, exec });
  const fallback = drafts.length ? `Saved ${drafts.length === 1 ? 'a new draft' : `${drafts.length} new drafts`}.` : proposals.length ? 'Here are my suggested changes.' : '(no reply)';
  return { reply: r.text || fallback, drafts, proposals, lastRejected, webSearch: r.webSearch };
}

// ── Scout ────────────────────────────────────────────────────────────────────
async function runScout(count: number, source: 'nightly' | 'manual', by: string): Promise<{ runId: string; created: string[]; errors: string[]; searchConsole: string }> {
  const settingsSnap = await db().doc('settings/newsScout').get().catch(() => null);
  const settings = normalizeScoutSettings(settingsSnap?.data());
  const now = new Date();
  const [ctx, base, ins, pastSnap] = await Promise.all([
    loadContext(), loadGuidelines(), buildInsights(now),
    db().collection(IDEAS).orderBy('createdAtISO', 'desc').limit(60).get().catch(() => null),
  ]);
  const past: PastIdea[] = pastSnap ? pastSnap.docs.map((d) => {
    const x = d.data() as { title?: string; status?: string; rejectReason?: string };
    return { title: String(x.title || ''), status: String(x.status || 'new'), rejectReason: x.rejectReason || undefined };
  }) : [];
  const system = scoutSystem(base);
  const messages: Msg[] = [{
    role: 'user',
    content: scoutPrompt({
      todayISO: now.toISOString(), insights: ins.text, seasonal: seasonalNotes(now), library: renderLibrary(ctx.library),
      linkTargets: renderLinkTargets(SITE, ctx.services, ctx.cities, ctx.library), past, guidance: settings.guidance, count,
    }),
  }];
  const existing = [...ctx.library.map((a) => a.title), ...past.map((p) => p.title)];
  let r = await runClaude({ system, messages, tools: [], maxTokens: 8000, webSearch: true, mode: 'scout', by });
  let { ideas, errors } = parseIdeas(extractJson(r.text), existing);
  if (!ideas.length) {
    messages.push({ role: 'assistant', content: r.text || '(empty)' });
    messages.push({ role: 'user', content: `That did not validate: ${errors.join(' | ') || 'no JSON found'}. Return ONLY the corrected JSON object {"ideas": [...]}.` });
    r = await runClaude({ system, messages, tools: [], maxTokens: 8000, webSearch: false, mode: 'scout-repair', by });
    ({ ideas, errors } = parseIdeas(extractJson(r.text), existing));
  }
  const nowISO = new Date().toISOString();
  const runId = db().collection('newsScoutRuns').doc().id;
  const batch = db().batch();
  const created: string[] = [];
  for (const idea of ideas.slice(0, count)) {
    const ref = db().collection(IDEAS).doc();
    created.push(ref.id);
    batch.set(ref, { ...idea, status: 'new', source, runId, createdBy: source === 'nightly' ? 'scout (nightly)' : by, createdAtISO: nowISO, updatedAtISO: nowISO });
  }
  batch.set(db().collection('newsScoutRuns').doc(runId), {
    source, by, atISO: nowISO, requested: count, created: created.length, errors: errors.slice(0, 20),
    searchConsole: ins.searchConsoleOk ? 'connected' : 'not connected', model: MODEL,
  });
  await batch.commit();
  return { runId, created, errors, searchConsole: ins.searchConsoleOk ? 'connected' : 'not connected' };
}

// ── Callable ─────────────────────────────────────────────────────────────────
function assertAdmin(req: CallableRequest): string {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (!isAdminToken(req.auth.token)) throw new HttpsError('permission-denied', 'Admin access required.');
  return String(req.auth.token.email || req.auth.uid);
}
function idArg(v: unknown, what = 'id'): string {
  const s = String(v || '');
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(s)) throw new HttpsError('invalid-argument', `Bad ${what}.`);
  return s;
}

type Handler = (data: Record<string, unknown>, by: string) => Promise<unknown>;

const handlers: Record<string, Handler> = {
  async chat(data, by) {
    const messages = sanitizeChat(data.messages);
    if (!messages.length || messages[messages.length - 1].role !== 'user') throw new HttpsError('invalid-argument', 'Say something first.');
    const open = sanitizeOpen(data.open);
    const saved: DraftRef[] = [];
    let r: Awaited<ReturnType<typeof converse>>;
    try {
      r = await converse({ messages, open, by, origin: 'news-assistant', mode: 'chat', drafts: saved });
    } catch (err) {
      if (!saved.length) throw err;
      // A draft was already saved before the error — report it rather than lose track of it.
      console.error('news.chat.partial', err);
      r = { reply: `I saved the draft, but then hit an error (${err instanceof Error ? err.message : 'unknown'}). The draft is in your list.`, drafts: saved, proposals: [], lastRejected: 0, webSearch: false };
    }
    const proposalCount = r.proposals.reduce((n, p) => n + p.changes.length, 0);
    return {
      ok: true, reply: r.reply, drafts: r.drafts, proposals: r.proposals, webSearch: r.webSearch,
      note: historyNote(r.drafts, proposalCount, r.lastRejected),
    };
  },

  async scout(data, by) {
    const n = Math.min(6, Math.max(1, Math.round(Number(data.count) || 3)));
    return runScout(n, 'manual', by);
  },

  async draftIdea(data, by) {
    const id = idArg(data.ideaId, 'idea id');
    const ref = db().collection(IDEAS).doc(id);
    // Claim the idea so a double click can't write two drafts.
    const idea = await db().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const x = snap.data() as (Idea & { status?: string }) | undefined;
      if (!x) throw new HttpsError('not-found', 'Idea not found.');
      // A 'drafting' claim older than the function timeout was abandoned (e.g. a timeout) — allow a retry.
      const stuck = x.status === 'drafting' && String((x as { updatedAtISO?: string }).updatedAtISO || '') < new Date(Date.now() - 15 * 60000).toISOString();
      if (x.status !== 'new' && !stuck) throw new HttpsError('failed-precondition', x.status === 'drafting' ? 'This idea is already being drafted.' : `This idea is already ${x.status}.`);
      tx.update(ref, { status: 'drafting', updatedAtISO: new Date().toISOString() });
      return x;
    });
    const saved: DraftRef[] = [];
    let reply = '';
    try {
      reply = (await converse({
        messages: [{ role: 'user', content: draftIdeaPrompt({ ...idea, id }) }], open: null, by, origin: 'scout-idea', ideaId: id, mode: 'draftIdea', drafts: saved,
      })).reply;
    } catch (err) {
      if (!saved.length) {
        await ref.update({ status: 'new', updatedAtISO: new Date().toISOString() }).catch(() => undefined);
        throw err;
      }
      console.error('news.draftIdea.partial', err); // the draft exists — keep it linked to the idea
    }
    const d = saved[0];
    if (!d) {
      await ref.update({ status: 'new', updatedAtISO: new Date().toISOString() }).catch(() => undefined);
      throw new HttpsError('internal', 'The assistant did not produce a draft. Try again.');
    }
    const nowISO = new Date().toISOString();
    await ref.update({ status: 'drafted', articleId: d.id, decidedBy: by, decidedAtISO: nowISO, updatedAtISO: nowISO });
    return { ok: true, articleId: d.id, title: d.title, reply };
  },

  async rejectIdea(data, by) {
    const ref = db().collection(IDEAS).doc(idArg(data.ideaId, 'idea id'));
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Idea not found.');
    if (snap.get('status') !== 'new') throw new HttpsError('failed-precondition', 'Only new ideas can be rejected.');
    const nowISO = new Date().toISOString();
    await ref.update({ status: 'rejected', rejectReason: String(data.reason || '').trim().slice(0, 500), decidedBy: by, decidedAtISO: nowISO, updatedAtISO: nowISO });
    return { ok: true };
  },

  async restoreIdea(data) {
    const ref = db().collection(IDEAS).doc(idArg(data.ideaId, 'idea id'));
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Idea not found.');
    if (snap.get('status') !== 'rejected') throw new HttpsError('failed-precondition', 'Only rejected ideas can be restored.');
    await ref.update({ status: 'new', updatedAtISO: new Date().toISOString() });
    return { ok: true };
  },

  async saveScoutSettings(data, by) {
    const s = normalizeScoutSettings((data.settings || {}) as Record<string, unknown>);
    await db().doc('settings/newsScout').set({ ...s, updatedBy: by, updatedAtISO: new Date().toISOString() });
    return { ok: true, settings: s };
  },

  async scoutStatus() {
    const snap = await db().doc('settings/newsScout').get().catch(() => null);
    const sc = await searchConsoleQueries(SITE);
    return {
      settings: normalizeScoutSettings(snap?.data()),
      searchConsole: 'error' in sc ? { connected: false, error: sc.error } : { connected: true, site: sc.site, queries: sc.queries.length },
      serviceAccount: await serviceAccountEmail(),
    };
  },
};

export const newsAssistant = onCall(
  // invoker 'public' = the browser may reach it; the handler itself still requires the admin claim.
  { region: REGION, invoker: 'public', secrets: [anthropicKey], timeoutSeconds: 540, memory: '512MiB' },
  async (req) => {
    const by = assertAdmin(req);
    const data = (req.data || {}) as Record<string, unknown>;
    const action = String(data.action || '');
    const h = handlers[action];
    if (!h) throw new HttpsError('invalid-argument', `Unknown action "${action}".`);
    try {
      return await h(data, by);
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      console.error('news.action.error', { action, err });
      throw new HttpsError('internal', err instanceof Error ? err.message : 'Something went wrong.');
    }
  },
);

// Nightly topic scout — 4:30 AM Pacific (the Pinterest scout runs at 4:00).
export const newsScout = onSchedule(
  { schedule: '30 4 * * *', timeZone: 'America/Los_Angeles', region: REGION, secrets: [anthropicKey], timeoutSeconds: 540, memory: '512MiB' },
  async () => {
    const snap = await db().doc('settings/newsScout').get().catch(() => null);
    const settings = normalizeScoutSettings(snap?.data());
    if (!settings.nightly) { console.info('news.scout.nightly.disabled'); return; }
    const pending = (await db().collection(IDEAS).where('status', '==', 'new').count().get()).data().count;
    const room = settings.maxPending - pending;
    if (room <= 0) { console.info('news.scout.nightly.skip', { pending }); return; }
    const r = await runScout(Math.min(settings.ideasPerNight, room), 'nightly', 'scout');
    console.info('news.scout.nightly.done', { created: r.created.length, errors: r.errors.length, searchConsole: r.searchConsole });
  },
);
