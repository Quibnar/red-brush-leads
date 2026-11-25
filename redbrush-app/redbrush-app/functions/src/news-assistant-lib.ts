import { z } from 'zod';
import type { LeadDigest, SessionDigest } from './post-generator-lib';

/**
 * News assistant — pure helpers (no Firebase, no network) so they can be unit
 * tested. The callable lives in news-assistant.ts.
 *
 * SAFETY MODEL (see claude/News-Assistant-Plan.md):
 *  - The assistant can CREATE NEW drafts (buildDraftDoc forces status 'draft').
 *    A new document can't overwrite or affect any existing article.
 *  - It can never change an existing article. For the article open in the
 *    editor it returns PROPOSALS (validateChanges) that the person accepts one
 *    by one into the editor form; nothing is saved until they click Save.
 *  - Everything it reads is read-only context. Lead data reaches it only as the
 *    aggregate counts from post-generator-lib.ts (no names/emails/phones/text).
 */

export type ArticleData = Record<string, unknown>;

/** Fields a person edits in the News editor (and the assistant may propose). */
export const EDITABLE_FIELDS = ['title', 'slug', 'metaDescription', 'body', 'category', 'tags', 'heroAlt'] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];
export type OpenFields = Partial<Record<EditableField, unknown>>;

export function slugify(s: unknown): string {
  return String(s ?? '').toLowerCase().trim()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
}

/** `base`, or `base-2`, `base-3`… — whichever no other article uses. */
export function uniqueSlug(base: string, taken: Set<string>): string {
  const b = slugify(base) || 'article';
  if (!taken.has(b)) return b;
  for (let i = 2; i < 1000; i++) {
    const s = `${b.slice(0, 75)}-${i}`;
    if (!taken.has(s)) return s;
  }
  return `${b.slice(0, 60)}-${Date.now()}`;
}

export function wordCount(body: unknown): number {
  return typeof body === 'string' ? body.split(/\s+/).filter(Boolean).length : 0;
}

/** The article's ## / ### headings — its outline, without the full text. */
export function headings(body: unknown, max = 14): string[] {
  if (typeof body !== 'string') return [];
  return body.split('\n')
    .map((l) => l.match(/^(#{2,3})\s+(.+?)\s*#*\s*$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => (m[1] === '###' ? '  - ' : '- ') + m[2].slice(0, 140))
    .slice(0, max);
}

// ── Library context ──────────────────────────────────────────────────────────
export interface LibraryItem {
  id: string; title: string; slug: string; status: string; category: string;
  tags: string[]; words: number; updatedAtISO: string; publishedAtISO: string;
  scheduledForISO: string; outline: string[];
}

export function toLibraryItem(id: string, a: ArticleData): LibraryItem {
  return {
    id,
    title: String(a.title ?? '(untitled)').slice(0, 200),
    slug: String(a.slug ?? ''),
    status: a.status === 'published' ? 'published' : 'draft',
    category: String(a.category ?? ''),
    tags: Array.isArray(a.tags) ? a.tags.map(String).slice(0, 10) : [],
    words: wordCount(a.body),
    updatedAtISO: String(a.updatedAtISO ?? a.createdAtISO ?? ''),
    publishedAtISO: String(a.publishedAtISO ?? ''),
    scheduledForISO: typeof a.scheduledForISO === 'string' ? a.scheduledForISO : '',
    outline: headings(a.body),
  };
}

/** Every article as a compact outline block (titles, status, headings — no bodies). */
export function renderLibrary(items: LibraryItem[], maxItems = 150): string {
  if (!items.length) return '(no articles yet)';
  const sorted = [...items].sort((a, b) =>
    (a.status === b.status ? 0 : a.status === 'published' ? -1 : 1) || (b.updatedAtISO > a.updatedAtISO ? 1 : -1));
  return sorted.slice(0, maxItems).map((a) => {
    const when = a.status === 'published'
      ? `published ${a.publishedAtISO.slice(0, 10)}`
      : a.scheduledForISO ? `draft, scheduled ${a.scheduledForISO.slice(0, 16)}Z` : 'draft';
    const head = `• [${a.id}] "${a.title}" — /news/${a.slug} — ${when} — ${a.category || 'no category'} — ${a.words} words${a.tags.length ? ` — tags: ${a.tags.join(', ')}` : ''}`;
    return a.outline.length ? `${head}\n${a.outline.map((l) => '    ' + l).join('\n')}` : head;
  }).join('\n');
}

// ── New drafts ───────────────────────────────────────────────────────────────
const tagList = z.preprocess(
  (v) => (typeof v === 'string' ? v.split(',') : v),
  z.array(z.string().trim().min(1).max(40)).max(8),
).catch([]);

export const draftSchema = z.object({
  title: z.string().trim().min(5).max(110),
  slug: z.string().trim().max(90).optional().default(''),
  metaDescription: z.string().trim().min(50).max(200),
  body: z.string().trim().min(300).max(60000),
  category: z.string().trim().max(60).optional().default('Guides'),
  tags: tagList.optional().default([]),
  heroAlt: z.string().trim().max(200).optional().default(''),
});
export type DraftInput = z.infer<typeof draftSchema>;

/**
 * The exact document the assistant may write: a NEW article, always a draft,
 * labelled with where it came from, with a slug no other article uses.
 */
export function buildDraftDoc(
  input: DraftInput,
  opts: { by: string; nowISO: string; takenSlugs: Set<string>; origin: string; ideaId?: string },
): ArticleData {
  const slug = uniqueSlug(input.slug || input.title, opts.takenSlugs);
  const doc: ArticleData = {
    title: input.title,
    slug,
    metaDescription: input.metaDescription,
    body: input.body,
    category: input.category || 'Guides',
    tags: input.tags,
    heroImage: '',
    heroAlt: input.heroAlt,
    ogImage: '',
    author: 'Red Brush Painting',
    status: 'draft', // forced — the assistant can never publish
    origin: opts.origin,
    createdBy: opts.by,
    createdAtISO: opts.nowISO,
    updatedAtISO: opts.nowISO,
  };
  if (opts.ideaId) doc.ideaId = opts.ideaId;
  return doc;
}

// ── Proposed edits to the open article ───────────────────────────────────────
export const changeSchema = z.object({
  field: z.enum(EDITABLE_FIELDS),
  find: z.string().max(4000).optional(),
  replace: z.union([z.string().max(60000), z.array(z.string().max(40)).max(8)]),
  reason: z.string().trim().max(400).optional().default(''),
});
export type ChangeInput = z.infer<typeof changeSchema>;

export interface Proposal {
  id: string;
  field: EditableField;
  kind: 'replace' | 'set';
  find: string;        // exact text replaced ('' for kind 'set')
  replace: string;     // new text (tags: comma-separated)
  before: string;      // whole field before (for 'set') or the found text
  reason: string;
}

export function countOccurrences(hay: string, needle: string): number {
  if (!needle) return 0;
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) n++;
  return n;
}

function fieldText(fields: OpenFields, f: EditableField): string {
  const v = fields[f];
  if (f === 'tags') return Array.isArray(v) ? v.map(String).join(', ') : String(v ?? '');
  return typeof v === 'string' ? v : String(v ?? '');
}

const LIMITS: Partial<Record<EditableField, number>> = {
  title: 110, slug: 90, metaDescription: 200, category: 60, heroAlt: 200,
};

/**
 * Check the assistant's proposed changes against the article as it is in the
 * editor right now. Each change is checked against the text as it would be
 * after the earlier changes in the same batch, so a batch is coherent.
 *  - `find` must appear EXACTLY once (otherwise we can't know which spot it means)
 *  - a live article's URL (slug) is never changed — that would break links
 */
export function validateChanges(
  fields: OpenFields,
  status: string,
  raw: unknown[],
  idPrefix = 'c',
): { accepted: Proposal[]; rejected: Array<{ index: number; error: string }> } {
  const work: Record<string, string> = {};
  for (const f of EDITABLE_FIELDS) work[f] = fieldText(fields, f);
  const accepted: Proposal[] = [];
  const rejected: Array<{ index: number; error: string }> = [];

  raw.slice(0, 25).forEach((item, index) => {
    const r = changeSchema.safeParse(item);
    if (!r.success) { rejected.push({ index, error: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }); return; }
    const c = r.data;
    const replace = Array.isArray(c.replace) ? c.replace.map((t) => t.trim()).filter(Boolean).join(', ') : c.replace;
    if (c.field === 'slug' && status === 'published') {
      rejected.push({ index, error: 'This article is live — its URL (slug) is not changed, because that would break links to it.' });
      return;
    }
    const cur = work[c.field];
    const find = c.find ?? '';
    let next: string;
    if (find) {
      if (c.field === 'tags') { rejected.push({ index, error: 'For tags, give the complete new tag list without "find".' }); return; }
      const n = countOccurrences(cur, find);
      if (n === 0) { rejected.push({ index, error: `"find" text not found in ${c.field}. Copy it exactly from the current article.` }); return; }
      if (n > 1) { rejected.push({ index, error: `"find" text appears ${n} times in ${c.field}. Include more surrounding words so it is unique.` }); return; }
      if (find === replace) { rejected.push({ index, error: 'replace is identical to find.' }); return; }
      next = cur.replace(find, () => replace);
    } else {
      if (replace === cur) { rejected.push({ index, error: `No change: ${c.field} already has that value.` }); return; }
      next = c.field === 'slug' ? slugify(replace) : replace;
    }
    const lim = LIMITS[c.field];
    if (lim && next.length > lim) { rejected.push({ index, error: `${c.field} would be ${next.length} characters (limit ${lim}).` }); return; }
    if ((c.field === 'title' || c.field === 'body' || c.field === 'metaDescription') && !next.trim()) {
      rejected.push({ index, error: `${c.field} can't be empty.` }); return;
    }
    accepted.push({
      id: `${idPrefix}${index}`,
      field: c.field,
      kind: find ? 'replace' : 'set',
      find,
      replace: find ? replace : next,
      before: find ? find : cur,
      reason: c.reason,
    });
    work[c.field] = next;
  });
  return { accepted, rejected };
}

/** What the person will see when they apply one proposal to the editor field. */
export function applyProposal(current: string, p: Pick<Proposal, 'kind' | 'find' | 'replace'>): { ok: true; value: string } | { ok: false; error: string } {
  if (p.kind === 'set') return { ok: true, value: p.replace };
  const n = countOccurrences(current, p.find);
  if (n !== 1) return { ok: false, error: n === 0 ? 'The text this change targets is no longer in the article.' : 'The targeted text now appears more than once.' };
  return { ok: true, value: current.replace(p.find, () => p.replace) };
}

// ── Claude tools ─────────────────────────────────────────────────────────────
export const TOOL_CREATE_DRAFT = {
  name: 'create_draft',
  description:
    'Save a complete NEW article as a draft in the News list. It never changes or publishes any existing article; a person reviews it before it can go live. ' +
    'Only use when the editor asks you to write or draft an article. The body must be the full article in Markdown (## headings), at least ~700 words unless asked otherwise.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Compelling title, <= 70 characters ideally (max 110).' },
      slug: { type: 'string', description: 'lowercase-hyphenated URL slug derived from the title' },
      metaDescription: { type: 'string', description: '120-158 characters' },
      body: { type: 'string', description: 'Full article in Markdown' },
      category: { type: 'string', description: 'e.g. Guides, Cost Guides, Color Trends, Neighborhoods, Seasonal' },
      tags: { type: 'array', items: { type: 'string' }, description: '2-6 short tags' },
      heroAlt: { type: 'string', description: 'Alt text describing a suitable hero image' },
    },
    required: ['title', 'metaDescription', 'body'],
  },
};

export const TOOL_PROPOSE_EDITS = {
  name: 'propose_edits',
  description:
    'Propose changes to the article OPEN in the editor. Nothing is saved: the editor sees each change as before/after and accepts or rejects it. ' +
    'For text inside a field, give "find" (an exact excerpt copied from the current article that appears exactly once — include enough surrounding words) and "replace". ' +
    'To replace a whole short field (title, metaDescription, category, heroAlt, slug) omit "find". For tags, omit "find" and give the full new list. ' +
    'Prefer several small, targeted changes over rewriting the whole body.',
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'One sentence: what these changes do overall' },
      changes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            field: { type: 'string', enum: [...EDITABLE_FIELDS] },
            find: { type: 'string', description: 'Exact current text to replace (omit to replace the whole field)' },
            replace: { description: 'New text (or array of tags)', anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
            reason: { type: 'string', description: 'Why, in a few words' },
          },
          required: ['field', 'replace'],
        },
      },
    },
    required: ['changes'],
  },
};

export const TOOL_READ_ARTICLE = {
  name: 'read_article',
  description: 'Read the full text of another article in the library (read-only), e.g. to link to it or avoid repeating it. Give its id or slug from the LIBRARY.',
  input_schema: { type: 'object', properties: { idOrSlug: { type: 'string' } }, required: ['idOrSlug'] },
};

export const TOOL_SITE_INSIGHTS = {
  name: 'site_insights',
  description:
    'Aggregate business signals: lead counts by project type / city / service, top landing pages, traffic sources, and (when connected) Google Search Console queries the site appears for. Counts only — no personal data.',
  input_schema: { type: 'object', properties: {} },
};

// ── Prompts ──────────────────────────────────────────────────────────────────
export function renderOpenArticle(open: { id: string | null; status: string; fields: OpenFields } | null): string {
  if (!open) return 'None — the editor is on the article list. You cannot propose edits right now; you can discuss, suggest topics, or create new drafts.';
  const f = open.fields;
  const tags = fieldText(f, 'tags');
  return [
    `id: ${open.id || '(new, not saved yet)'} · status: ${open.status === 'published' ? 'PUBLISHED (live — edits must be accepted by the editor and saved before anything changes)' : 'draft'}`,
    `title: ${fieldText(f, 'title')}`,
    `slug: ${fieldText(f, 'slug')}`,
    `metaDescription (${fieldText(f, 'metaDescription').length} chars): ${fieldText(f, 'metaDescription')}`,
    `category: ${fieldText(f, 'category')}`,
    `tags: ${tags}`,
    `heroAlt: ${fieldText(f, 'heroAlt')}`,
    `body (${wordCount(f.body)} words, Markdown) — between the markers:`,
    '<<<BODY',
    fieldText(f, 'body'),
    'BODY>>>',
  ].join('\n');
}

export function assistantSystem(input: {
  base: string; todayISO: string; library: string; libraryCount: number;
  linkTargets: string; open: string; webSearch: boolean;
}): string {
  return `${input.base}

──────────────────────────────────────────
YOU ARE NOW THE NEWS ASSISTANT inside the Red Brush admin dashboard. The person chatting with you is the site's editor. TODAY: ${input.todayISO.slice(0, 10)}.

WHAT YOU CAN AND CANNOT DO:
- You can never publish, delete, or directly change an existing article. The editor decides everything.
- create_draft saves a NEW draft (it can't affect existing articles). Use it only when asked to write/draft an article — at most 2 per request. After creating one, tell the editor in one or two sentences what you wrote; don't paste the article into chat.
- propose_edits suggests changes to the OPEN ARTICLE only. The editor accepts or rejects each change. Copy "find" text exactly from the article body between the markers. If a tool result says a change was rejected, fix it and call propose_edits again (only for the failed changes).
- read_article reads another article (read-only). site_insights returns aggregate lead, visit and search data.${input.webSearch ? '\n- web_search finds current facts and trends. When you rely on a web source, name it with its URL in your reply.' : ''}
- Before drafting a new article, check the LIBRARY for overlap. If a similar article exists, say so and suggest improving it or a clearly different angle.
- Keep chat replies concise (usually under 200 words) and practical. Use Markdown sparingly.

LIBRARY (${input.libraryCount} articles — outlines only; use read_article for full text):
${input.library}

VALID INTERNAL LINK TARGETS:
${input.linkTargets}

OPEN ARTICLE:
${input.open}`;
}

/** Valid link patterns for internal linking, from the live taxonomy. */
export function renderLinkTargets(site: string, services: Array<{ slug: string; name: string }>, cities: Array<{ slug: string; name: string }>, articles: LibraryItem[]): string {
  const pub = articles.filter((a) => a.status === 'published' && a.slug);
  return [
    `- ${site}/contact — get free quotes (call to action)`,
    `- ${site}/services/{service}: ${services.map((s) => `${s.slug} (${s.name})`).join(', ') || '(none loaded)'}`,
    `- ${site}/painters/{city} and ${site}/painters/{service}/{city}: cities ${cities.map((c) => c.slug).join(', ') || '(none loaded)'}`,
    `- ${site}/news/{slug} (published only): ${pub.map((a) => a.slug).join(', ') || '(none)'}`,
  ].join('\n');
}

/** Aggregate signals as text (no personal data — the digests are counts only). */
/** Labels come from visitor-controlled data (UTMs, paths, slugs): keep them short and plain. */
export function cleanLabel(s: unknown, max = 60): string {
  return String(s ?? '').replace(/[^\w\s/.+&-]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) || '(blank)';
}

export function renderInsights(input: { leads: LeadDigest; sessions: SessionDigest; searchConsole: string; now: Date }): string {
  const { leads: L, sessions: S } = input;
  const fmt = (rows: Array<[string, number]>) => (rows.length ? rows.map(([k, v]) => `${cleanLabel(k)} ${v}`).join(', ') : '(none)');
  return [
    `AS OF ${input.now.toISOString().slice(0, 10)} (aggregate counts only)`,
    `LEADS: last 30 days ${L.last30} (previous 30: ${L.prev30}); last 90: ${L.last90}`,
    `- project type, last 30: ${fmt(L.byProjectType30)} | previous 30: ${fmt(L.byProjectTypePrev30)}`,
    `- by city (90d): ${fmt(L.byCity90)}`,
    `- by service page (90d): ${fmt(L.byService90)}`,
    `- timeline (90d): ${fmt(L.byTimeline90)} | budget (90d): ${fmt(L.byBudget90)}`,
    `- words homeowners used in requests (90d, counts): ${fmt(L.styleTerms90)}`,
    `VISITS (humans, 30d): ${S.humanSessions30} sessions, ${S.converted30} became leads`,
    `- top landing pages: ${S.topLanding30.map((p) => `${cleanLabel(p.page, 100)} (${p.sessions} visits, ${p.converted} leads)`).join('; ') || '(none)'}`,
    `- traffic sources: ${fmt(S.bySource30)}`,
    `GOOGLE SEARCH CONSOLE:`,
    input.searchConsole,
  ].join('\n');
}

/** Short note kept in the chat history so later turns know what tools did. */
export function historyNote(drafts: Array<{ id: string; title: string }>, proposals: number, failed: number): string {
  const parts: string[] = [];
  drafts.forEach((d) => parts.push(`created draft "${d.title}" (id ${d.id})`));
  if (proposals) parts.push(`proposed ${proposals} edit${proposals === 1 ? '' : 's'} to the open article`);
  if (failed) parts.push(`${failed} proposed edit${failed === 1 ? '' : 's'} could not be validated`);
  return parts.length ? `[Assistant actions: ${parts.join('; ')}]` : '';
}

export function sanitizeChat(raw: unknown, max = 40): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const m of raw.slice(-max)) {
    const role = (m as { role?: string })?.role === 'assistant' ? 'assistant' : 'user';
    const content = String((m as { content?: unknown })?.content ?? '').slice(0, 20000).trim();
    if (!content) continue;
    // The API needs alternating roles; merge consecutive same-role turns.
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += '\n\n' + content;
    else out.push({ role, content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

export function sanitizeOpen(raw: unknown): { id: string | null; status: string; fields: OpenFields } | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { id?: unknown; status?: unknown; fields?: unknown };
  const f = (r.fields && typeof r.fields === 'object' ? r.fields : {}) as Record<string, unknown>;
  const fields: OpenFields = {};
  for (const k of EDITABLE_FIELDS) {
    const v = f[k];
    if (k === 'tags') fields.tags = Array.isArray(v) ? v.map((t) => String(t).slice(0, 40)).slice(0, 12) : [];
    else fields[k] = String(v ?? '').slice(0, k === 'body' ? 100000 : 400);
  }
  const id = typeof r.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(r.id) ? r.id : null;
  return { id, status: r.status === 'published' ? 'published' : 'draft', fields };
}
