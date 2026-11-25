import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DB, firestore, bucket, FieldValue, reset } from '../test/fake-admin';

const SECRETS: Record<string, string> = { ANTHROPIC_API_KEY: 'sk-test' };
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => firestore, FieldValue }));
vi.mock('firebase-admin/storage', () => ({ getStorage: () => ({ bucket: () => bucket }) }));
vi.mock('firebase-functions/params', () => ({ defineSecret: (name: string) => ({ name, value: () => SECRETS[name] ?? '' }) }));

// ── Fake Claude: each test queues the responses it wants, in order ──────────
type Body = { system?: string; messages: Array<{ role: string; content: unknown }>; tools?: Array<{ name?: string; type?: string }> };
const calls: Body[] = [];
let queue: Array<(b: Body) => { status?: number; body: unknown }> = [];
function respond(status: number, body: unknown) {
  const text = JSON.stringify(body);
  return { ok: status < 400, status, text: async () => text, json: async () => JSON.parse(text) };
}
const msg = (content: unknown[], stop = 'end_turn') => ({ body: { content, stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 } } });
const toolUse = (name: string, input: unknown, id = 'tu1') => msg([{ type: 'text', text: 'On it.' }, { type: 'tool_use', id, name, input }], 'tool_use');

(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { body?: string }) => {
  if (url.includes('api.anthropic.com')) {
    const body = JSON.parse(init?.body || '{}') as Body;
    calls.push(JSON.parse(JSON.stringify(body)));
    const next = queue.shift();
    if (!next) return respond(500, { error: 'no scripted response' });
    const r = next(body);
    return respond(r.status ?? 200, r.body);
  }
  return respond(404, { message: 'unexpected ' + url }); // metadata server / Search Console: not available in tests
};

type Callable = { run: (req: unknown) => Promise<unknown> };
type Sched = { run: (ev?: unknown) => Promise<void> };
let na: { newsAssistant: Callable; newsScout: Sched };
const admin = { auth: { uid: 'u1', token: { admin: true, email: 'ed@test' } } };
const call = (data: Record<string, unknown>, who: unknown = admin) => na.newsAssistant.run({ data, ...(who as object), rawRequest: {} });

beforeAll(async () => { na = (await import('./news-assistant')) as unknown as typeof na; });

const LIVE_BODY = '## Why hire vetted painters?\nVetted painters carry insurance.\n\n## How much does it cost?\nIt depends on the home.';
function seed() {
  DB.articles = {
    live1: { title: 'Hiring a Painter in Sacramento', slug: 'hiring-a-painter', status: 'published', publishedAtISO: '2026-09-01T00:00:00Z', body: LIVE_BODY, metaDescription: 'm', tags: ['hiring'] },
    draft1: { title: 'Interior Painting Cost', slug: 'interior-painting-cost', status: 'draft', body: 'Draft body', metaDescription: 'm2' },
  };
  DB.leads = { l1: { createdAtISO: new Date().toISOString(), projectType: 'interior', firstName: 'Jane', email: 'jane@example.com', phone: '916-555-0100', description: 'Jane wants a navy accent wall', source: { citySlug: 'folsom' } } };
  DB.services = { 'interior-painting': { name: 'Interior Painting' } };
  DB.cities = { folsom: { name: 'Folsom' } };
}
const snapshotArticles = () => JSON.parse(JSON.stringify(DB.articles));
const longBody = '## What does it cost?\n' + 'Useful sentence about painting costs in Folsom. '.repeat(40);

beforeEach(() => { reset(); calls.length = 0; queue = []; seed(); });

describe('news assistant', () => {
  it('refuses anyone without the admin claim', async () => {
    await expect(call({ action: 'chat', messages: [{ role: 'user', content: 'hi' }] }, { auth: { uid: 'x', token: {} } })).rejects.toThrow(/Admin access/);
    await expect(call({ action: 'chat', messages: [] }, {})).rejects.toThrow(/Sign in/);
  });

  it('creates a NEW draft from the list view and leaves every existing article untouched', async () => {
    const before = snapshotArticles();
    queue.push(
      () => ({ status: 400, body: { error: { message: 'web_search tool is not enabled' } } }),
      () => toolUse('create_draft', { title: 'Interior Painting Cost', slug: 'interior-painting-cost', metaDescription: 'x'.repeat(130), body: longBody, tags: ['cost'], status: 'published' }),
      () => msg([{ type: 'text', text: 'I drafted "Interior Painting Cost" for Folsom.' }]),
    );
    const r = await call({ action: 'chat', messages: [{ role: 'user', content: 'Draft a Folsom cost guide' }] }) as {
      reply: string; drafts: Array<{ id: string; slug: string }>; proposals: unknown[]; note: string; webSearch: boolean;
    };
    expect(r.drafts).toHaveLength(1);
    expect(r.reply).toContain('I drafted');
    expect(r.webSearch).toBe(false); // fell back without web search
    expect(r.note).toMatch(/created draft "Interior Painting Cost"/);
    const created = DB.articles[r.drafts[0].id] as Record<string, unknown>;
    expect(created.status).toBe('draft');
    expect(created.slug).toBe('interior-painting-cost-2'); // existing slug is never reused
    expect(created.origin).toBe('news-assistant');
    expect(created.createdBy).toBe('ed@test');
    for (const id of Object.keys(before)) expect(DB.articles[id]).toEqual(before[id]);

    // With no article open, Claude isn't even offered the edit tool; the library is in the prompt.
    expect(calls[0].tools!.map((t) => t.name)).toEqual(['create_draft', 'read_article', 'site_insights', 'web_search']);
    expect(calls[1].tools!.map((t) => t.name)).toEqual(['create_draft', 'read_article', 'site_insights']); // retried without search
    expect(calls[1].system).toContain('[live1] "Hiring a Painter in Sacramento"');
    expect(calls[1].system).not.toContain('Vetted painters carry insurance'); // outlines, not bodies
    // The tool result went back to Claude.
    expect(JSON.stringify(calls[2].messages)).toContain('"type":"tool_result"');
  });

  it('proposes edits to the open article without saving anything', async () => {
    const before = snapshotArticles();
    queue.push(
      () => toolUse('propose_edits', {
        summary: 'Tighten the intro',
        changes: [
          { field: 'body', find: 'Vetted painters carry insurance.', replace: 'Vetted painters carry liability insurance.', reason: 'specific' },
          { field: 'body', find: 'painters', replace: 'pros' },
          { field: 'slug', replace: 'new-url' },
        ],
      }),
      () => msg([{ type: 'text', text: 'Two of those could not apply; one change is ready for you.' }]),
    );
    const open = { id: 'live1', status: 'published', fields: { ...DB.articles.live1 } };
    const r = await call({ action: 'chat', messages: [{ role: 'user', content: 'Improve the intro' }], open }) as {
      proposals: Array<{ articleId: string; summary: string; changes: Array<{ field: string; kind: string; find: string; replace: string }> }>; drafts: unknown[]; note: string;
    };
    expect(r.drafts).toEqual([]);
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0]).toMatchObject({ articleId: 'live1', summary: 'Tighten the intro' });
    expect(r.proposals[0].changes).toEqual([expect.objectContaining({ field: 'body', kind: 'replace', find: 'Vetted painters carry insurance.' })]);
    expect(r.note).toMatch(/proposed 1 edit.*2 proposed edits could not be validated/);
    expect(DB.articles).toEqual(before); // nothing written

    const result = JSON.stringify(calls[1].messages[calls[1].messages.length - 1].content);
    expect(result).toMatch(/appears \d+ times/);
    expect(result).toMatch(/live/);
    expect(calls[0].tools!.map((t) => t.name)).toContain('propose_edits');
    expect(calls[0].system).toContain('Vetted painters carry insurance.'); // the open article's full text
  });

  it('gives Claude aggregate insights only — no names, emails, phones or request text', async () => {
    queue.push(
      () => toolUse('site_insights', {}),
      () => msg([{ type: 'text', text: 'Interior leads lead the way.' }]),
    );
    await call({ action: 'chat', messages: [{ role: 'user', content: 'What should we write about?' }] });
    const toolResult = JSON.stringify(calls[1].messages[calls[1].messages.length - 1]);
    expect(toolResult).toContain('interior 1');
    expect(toolResult).toContain('folsom 1');
    expect(toolResult).toContain('GOOGLE SEARCH CONSOLE');
    // Only fixed-vocabulary word counts leave the lead text ("accent wall 1"), never the text itself.
    expect(toolResult).not.toMatch(/Jane|jane@example|555-0100|wants a navy/);
  });

  it('reads another article on request, read-only', async () => {
    const before = snapshotArticles();
    queue.push(() => toolUse('read_article', { idOrSlug: 'hiring-a-painter' }), () => msg([{ type: 'text', text: 'Read it.' }]));
    await call({ action: 'chat', messages: [{ role: 'user', content: 'What does our hiring guide say?' }] });
    expect(JSON.stringify(calls[1].messages)).toContain('Vetted painters carry insurance.');
    expect(DB.articles).toEqual(before);
  });

  it('caps drafts per request and reports invalid drafts back to Claude', async () => {
    const d = (title: string) => ({ title, metaDescription: 'x'.repeat(130), body: longBody });
    queue.push(
      () => msg([
        { type: 'tool_use', id: 'a', name: 'create_draft', input: d('First new article title') },
        { type: 'tool_use', id: 'b', name: 'create_draft', input: { title: 'Thin', metaDescription: 'short', body: 'tiny' } },
        { type: 'tool_use', id: 'c', name: 'create_draft', input: d('Second new article title') },
        { type: 'tool_use', id: 'e', name: 'create_draft', input: d('Third new article title') },
      ], 'tool_use'),
      () => msg([{ type: 'text', text: 'Done.' }]),
    );
    const r = await call({ action: 'chat', messages: [{ role: 'user', content: 'Write three' }] }) as { drafts: unknown[] };
    expect(r.drafts).toHaveLength(2);
    const results = JSON.stringify(calls[1].messages[calls[1].messages.length - 1].content);
    expect(results).toMatch(/Draft not saved/);
    expect(results).toMatch(/Limit reached/);
  });
});

describe('topic scout and ideas', () => {
  const idea = (title: string) => ({
    title, angle: 'Helpful angle for homeowners in Sacramento.', targetQuery: 'q',
    outline: ['Question one?', 'Question two?', 'Question three?'],
    evidence: [{ signal: 'Seasonal: last dry weeks before rain', source: 'seasonal', url: '' }], category: 'Seasonal',
  });

  it('suggests ideas, drops invalid or duplicate ones, and records the run', async () => {
    queue.push(() => msg([{ type: 'text', text: JSON.stringify({ ideas: [idea('Last call for exterior painting before the rains'), idea('Hiring a Painter in Sacramento'), { title: 'bad' }] }) }]));
    const r = await call({ action: 'scout', count: 3 }) as { created: string[]; errors: string[]; searchConsole: string };
    expect(r.created).toHaveLength(1);
    expect(r.errors.join(' ')).toMatch(/duplicates/);
    expect(r.searchConsole).toBe('not connected');
    expect(DB.articleIdeas[r.created[0]]).toMatchObject({ status: 'new', source: 'manual', createdBy: 'ed@test' });
    expect(Object.values(DB.newsScoutRuns)[0]).toMatchObject({ created: 1, searchConsole: 'not connected' });
    const prompt = JSON.stringify(calls[0].messages);
    expect(prompt).toContain('SEASONAL CALENDAR');
    expect(prompt).not.toMatch(/Jane|jane@example|555-0100/);
  });

  it('nightly run respects the on/off switch and the pending cap', async () => {
    DB.settings = { newsScout: { nightly: false } };
    await na.newsScout.run();
    expect(calls).toHaveLength(0);
    DB.settings = { newsScout: { nightly: true, maxPending: 1 } };
    DB.articleIdeas = { i1: { ...idea('Pending idea title here'), status: 'new', createdAtISO: 'x' } };
    await na.newsScout.run();
    expect(calls).toHaveLength(0);
  });

  it('drafts an idea once, then rejects/restores only in the right states', async () => {
    DB.articleIdeas = { idea0001: { ...idea('Exterior timing before the rains'), status: 'new', createdAtISO: 'x' } };
    queue.push(
      () => toolUse('create_draft', { title: 'Exterior timing before the rains', metaDescription: 'x'.repeat(130), body: longBody }),
      () => msg([{ type: 'text', text: 'Draft saved.' }]),
    );
    const r = await call({ action: 'draftIdea', ideaId: 'idea0001' }) as { articleId: string };
    expect(DB.articles[r.articleId]).toMatchObject({ status: 'draft', origin: 'scout-idea', ideaId: 'idea0001' });
    expect(DB.articleIdeas.idea0001).toMatchObject({ status: 'drafted', articleId: r.articleId });
    await expect(call({ action: 'draftIdea', ideaId: 'idea0001' })).rejects.toThrow(/already drafted/);
    await expect(call({ action: 'rejectIdea', ideaId: 'idea0001' })).rejects.toThrow(/Only new/);

    DB.articleIdeas.idea0002 = { ...idea('Another idea title'), status: 'new', createdAtISO: 'y' };
    await call({ action: 'rejectIdea', ideaId: 'idea0002', reason: 'Too generic' });
    expect(DB.articleIdeas.idea0002).toMatchObject({ status: 'rejected', rejectReason: 'Too generic' });
    await call({ action: 'restoreIdea', ideaId: 'idea0002' });
    expect(DB.articleIdeas.idea0002).toMatchObject({ status: 'new' });
  });

  it('keeps a draft linked to its idea even if a later step fails, and frees abandoned claims', async () => {
    DB.articleIdeas = { idea0004: { ...idea('Idea whose follow-up call fails'), status: 'drafting', updatedAtISO: '2020-01-01T00:00:00Z', createdAtISO: 'x' } };
    queue.push(() => toolUse('create_draft', { title: 'Idea whose follow-up call fails', metaDescription: 'x'.repeat(130), body: longBody }));
    // no second scripted response → the follow-up Claude call errors after the draft was saved
    const r = await call({ action: 'draftIdea', ideaId: 'idea0004' }) as { articleId: string };
    expect(DB.articles[r.articleId]).toMatchObject({ status: 'draft', ideaId: 'idea0004' });
    expect(DB.articleIdeas.idea0004).toMatchObject({ status: 'drafted', articleId: r.articleId });
  });

  it('puts the idea back if drafting fails', async () => {
    DB.articleIdeas = { idea0003: { ...idea('Idea that fails to draft'), status: 'new', createdAtISO: 'x' } };
    queue.push(() => msg([{ type: 'text', text: 'I could not write it.' }]));
    await expect(call({ action: 'draftIdea', ideaId: 'idea0003' })).rejects.toThrow(/did not produce a draft/);
    expect(DB.articleIdeas.idea0003).toMatchObject({ status: 'new' });
  });
});

describe('data safety guard', () => {
  it('news-assistant.ts never updates, overwrites or deletes an article', () => {
    const src = readFileSync(join(__dirname, 'news-assistant.ts'), 'utf8');
    // The articles collection is touched in exactly two places: one read…
    const uses = src.match(/collection\('articles'\)[^\n]*/g) || [];
    expect(uses).toEqual([
      "collection('articles').limit(300).get(),",
      "collection('articles').doc();",
    ]);
    // …and one write: create() on that fresh document (create fails rather than overwrite).
    expect(src).toMatch(/const ref = db\(\)\.collection\('articles'\)\.doc\(\);\s*\n\s*await ref\.create\(doc\)/);
    // Every other document reference in the file is an idea.
    const refs = (src.match(/const ref = [^\n;]*/g) || []).filter((r) => !r.includes("collection('articles')"));
    for (const r of refs) expect(r).toMatch(/collection\(IDEAS\)\.doc\(/);
  });
});
