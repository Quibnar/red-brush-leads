import { z } from 'zod';
import { slugify } from './news-assistant-lib';

/**
 * News topic scout — pure helpers (no Firebase, no network).
 * The scout itself runs in news-assistant.ts (nightly + on demand).
 *
 * Each idea must cite evidence: a Search Console query, our own aggregate
 * lead/visit data, a web page it actually found (with URL), or the seasonal
 * calendar below. Ideas are suggestions only — a person clicks "Draft it".
 */

// ── Search Console ───────────────────────────────────────────────────────────
export interface ScRow { keys: string[]; clicks: number; impressions: number; ctr?: number; position: number }

export interface ScQuery { query: string; impressions: number; clicks: number; position: number; topPage: string }

/** Roll rows of [query, page] up to one line per query (impression-weighted position). */
export function rollUpQueries(rows: ScRow[]): ScQuery[] {
  const by = new Map<string, { imp: number; clicks: number; posW: number; pages: Map<string, number> }>();
  for (const r of rows) {
    const q = String(r.keys?.[0] ?? '').trim().toLowerCase();
    if (!q) continue;
    const page = String(r.keys?.[1] ?? '');
    const imp = Number(r.impressions) || 0;
    const e = by.get(q) || { imp: 0, clicks: 0, posW: 0, pages: new Map<string, number>() };
    e.imp += imp;
    e.clicks += Number(r.clicks) || 0;
    e.posW += (Number(r.position) || 0) * imp;
    if (page) e.pages.set(page, (e.pages.get(page) || 0) + imp);
    by.set(q, e);
  }
  return [...by.entries()].map(([query, e]) => ({
    query,
    impressions: e.imp,
    clicks: e.clicks,
    position: e.imp ? Math.round((e.posW / e.imp) * 10) / 10 : 0,
    topPage: [...e.pages.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '',
  })).sort((a, b) => b.impressions - a.impressions || a.query.localeCompare(b.query));
}

/**
 * Searches we already show up for but rank low on (roughly page 1 bottom to
 * page 4) — the clearest signal for a new or improved article.
 */
export function opportunities(qs: ScQuery[], minImpressions = 5): ScQuery[] {
  return qs.filter((q) => q.impressions >= minImpressions && q.position >= 5 && q.position <= 40).slice(0, 20);
}

// Question/research phrasing → a guide can rank for it. Everything else
// (service + location, "near me", "contractor", "cost", "quote") is commercial
// intent a city/service page should own, not a blog post. Mirrors the regex in
// seo-assistant.ts so the scout and the SEO dashboard agree.
const INFO_RE =
  /\b(how|what|why|when|which|should|guide|tips?|ideas?|vs|versus|diy|prepare|prep|long|often|type|types|before|after|checklist|mean|meaning|difference|worth it)\b/i;

export function queryIntent(q: string): 'informational' | 'commercial' {
  return INFO_RE.test(q) ? 'informational' : 'commercial';
}

/**
 * The $40k/month SEO play: queries Google already shows us for, where we earn
 * almost no clicks (searched-but-not-clicked), that read like a question a guide
 * can answer. These are the daily write-a-guide targets.
 */
export function guideOpportunities(qs: ScQuery[], minImpressions = 3): ScQuery[] {
  return qs
    .filter((q) => q.impressions >= minImpressions)
    .filter((q) => q.clicks === 0 || (q.impressions > 0 && q.clicks / q.impressions < 0.1))
    .filter((q) => queryIntent(q.query) === 'informational')
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 12);
}

export function renderSearchConsole(input: { site: string; startDate: string; endDate: string; queries: ScQuery[] } | { error: string }): string {
  if ('error' in input) return `(not available: ${input.error})`;
  const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, '') || '/';
  const line = (q: ScQuery) => `"${q.query}" — ${q.impressions} impressions, ${q.clicks} clicks, avg position ${q.position}${q.topPage ? `, page ${path(q.topPage)}` : ''}`;
  const top = input.queries.slice(0, 20);
  const opp = opportunities(input.queries);
  const guides = guideOpportunities(input.queries);
  const news = input.queries.filter((q) => q.topPage.includes('/news/')).slice(0, 10);
  if (!input.queries.length) return `(${input.site}, ${input.startDate}..${input.endDate}: no search data yet)`;
  return [
    `Property ${input.site}, ${input.startDate} to ${input.endDate}:`,
    'Top searches the site appears for:',
    ...top.map((q) => '- ' + line(q)),
    '★ WRITE-A-GUIDE TARGETS (question searches we appear for but earn almost no clicks — the daily priority):',
    ...(guides.length ? guides.map((q) => '- ' + line(q)) : ['- (none yet — fall back to the opportunities and seasonal calendar below)']),
    'Other opportunities (we appear, but rank on positions 5-40):',
    ...(opp.length ? opp.map((q) => '- ' + line(q)) : ['- (none yet)']),
    'Searches landing on News articles:',
    ...(news.length ? news.map((q) => '- ' + line(q)) : ['- (none yet)']),
  ].join('\n');
}

// ── Seasonal calendar (Sacramento-area painting) ────────────────────────────
// General climate/market patterns, phrased as tendencies — not statistics.
const SEASONS: Record<number, string> = {
  1: 'Wet, cool season: interior projects, cabinets, ceilings; homeowners start planning spring exteriors and booking early.',
  2: 'Still rainy: interior work; good time to get exterior quotes before the spring rush.',
  3: 'Rains usually tapering: exterior prep (pressure washing, repairs) and booking for spring; spring-cleaning interiors.',
  4: 'Exterior season opens: mild temperatures suit exterior paint curing; spring curb appeal and home-selling season.',
  5: 'Peak exterior demand: curb appeal before summer, pre-listing paint jobs, HOA color approvals.',
  6: 'Heat arrives: exterior crews start early in the day; heat- and sun-resistant paints and lighter exterior colors.',
  7: 'Hottest stretch (often 100°F+): paint can dry too fast in direct sun; scheduling around heat; interiors stay comfortable projects.',
  8: 'Heat and possible wildfire smoke, which can pause exterior work; back-to-school interior refreshes.',
  9: 'Fall exterior window if smoke allows; last chance to finish exteriors before the rainy season.',
  10: 'Final dry weeks for exteriors before rains typically start; interiors before holiday hosting.',
  11: 'Rains usually begin: shift to interiors; refresh before Thanksgiving and holiday guests.',
  12: 'Holidays and year-end: interior touch-ups, planning next year\'s projects and budgets.',
};

export function seasonalNotes(now: Date, tz = 'America/Los_Angeles'): string {
  const m = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'numeric' }).format(now));
  const next = (m % 12) + 1;
  const name = (n: number) => new Date(Date.UTC(2026, n - 1, 15)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
  return `${name(m)} (now): ${SEASONS[m]}\n${name(next)} (next — articles need lead time to rank): ${SEASONS[next]}`;
}

// ── Ideas ────────────────────────────────────────────────────────────────────
export const EVIDENCE_SOURCES = ['search-console', 'internal', 'web', 'seasonal'] as const;

const evidenceSchema = z.object({
  signal: z.string().trim().min(3).max(300),
  source: z.enum(EVIDENCE_SOURCES).catch('internal'),
  url: z.string().trim().max(500).optional().default(''),
});

export const ideaSchema = z.object({
  title: z.string().trim().min(8).max(110),
  angle: z.string().trim().min(10).max(700),
  targetQuery: z.string().trim().max(120).optional().default(''),
  outline: z.array(z.string().trim().min(3).max(160)).min(3).max(10),
  evidence: z.array(evidenceSchema).min(1).max(5)
    // A "web" claim must point at the page it came from.
    .transform((ev) => ev.filter((e) => e.source !== 'web' || /^https?:\/\//.test(e.url)))
    .refine((ev) => ev.length > 0, 'needs at least one piece of evidence (web evidence needs a URL)'),
  category: z.string().trim().max(60).optional().default('Guides'),
  internalLinks: z.array(z.string().trim().max(200)).max(8).optional().default([]),
  differsFrom: z.string().trim().max(400).optional().default(''),
});
export type Idea = z.infer<typeof ideaSchema>;

/** Validate a batch; drop ideas that duplicate an article or a pending/past idea. */
export function parseIdeas(raw: unknown, existingTitles: string[]): { ideas: Idea[]; errors: string[] } {
  const arr = Array.isArray(raw) ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { ideas?: unknown }).ideas) ? (raw as { ideas: unknown[] }).ideas : [];
  const seen = new Set(existingTitles.map(slugify).filter(Boolean));
  const ideas: Idea[] = [];
  const errors: string[] = [];
  arr.forEach((it, i) => {
    const r = ideaSchema.safeParse(it);
    if (!r.success) { errors.push(`idea ${i}: ${r.error.issues.map((x) => `${x.path.join('.')} ${x.message}`).join('; ')}`); return; }
    const key = slugify(r.data.title);
    if (seen.has(key)) { errors.push(`idea ${i}: duplicates an existing article or idea ("${r.data.title}")`); return; }
    seen.add(key);
    ideas.push(r.data);
  });
  if (!arr.length) errors.push('no ideas array found');
  return { ideas, errors };
}

export interface ScoutSettings { nightly: boolean; ideasPerNight: number; maxPending: number; guidance: string }
export const scoutDefaults: ScoutSettings = { nightly: true, ideasPerNight: 3, maxPending: 12, guidance: '' };

export function normalizeScoutSettings(raw: Record<string, unknown> | undefined): ScoutSettings {
  const r = raw || {};
  const clamp = (v: unknown, lo: number, hi: number, d: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, n)) : d;
  };
  return {
    nightly: r.nightly !== false,
    ideasPerNight: clamp(r.ideasPerNight, 1, 6, scoutDefaults.ideasPerNight),
    maxPending: clamp(r.maxPending, 1, 40, scoutDefaults.maxPending),
    guidance: typeof r.guidance === 'string' ? r.guidance.slice(0, 4000) : '',
  };
}

export interface PastIdea { title: string; status: string; rejectReason?: string }

export const IDEA_JSON_SPEC = `Return ONLY a JSON object {"ideas": [ ... ]} — no prose. Each idea:
{
  "title": string,          // working title, <= 90 chars
  "angle": string,          // 1-3 sentences: what the article covers, for whom, and why it will help a homeowner
  "targetQuery": string,    // the main search phrase it should rank for ("" if none)
  "outline": string[],      // 4-8 question-style H2 headings
  "evidence": [ { "signal": string, "source": "search-console" | "internal" | "web" | "seasonal", "url": string } ],  // 1-4 items; url required for "web"
  "category": string,       // Guides, Cost Guides, Color Trends, Neighborhoods, Seasonal...
  "internalLinks": string[],// site paths it should link to (from VALID LINK TARGETS)
  "differsFrom": string     // how it differs from the closest existing article ("" if nothing close)
}`;

export function scoutSystem(base: string): string {
  return `${base}

──────────────────────────────────────────
YOU ARE NOW THE NEWS TOPIC SCOUT. Each night you suggest article ideas to the editor, who approves or rejects them. You never write or publish articles here — only ideas.

PRIORITY — THE DAILY GUIDE: Each day, lead with the "WRITE-A-GUIDE TARGETS" in the signals: question-style searches the site already appears for but earns almost no clicks (searched-but-not-clicked). Pick the strongest one and shape an idea whose targetQuery IS that search phrase, so a single focused guide can capture that demand. Only when there are no such targets do you fall back to the other opportunities and the seasonal calendar.

GOOD IDEAS: answer a real question Sacramento-area homeowners search for; match the season with enough lead time to rank; are backed by evidence (Search Console searches we already appear for but rank low on are the strongest signal; then our own lead/visit data; then current trends you find with web search, with URLs; then the seasonal calendar). Never invent numbers. Avoid overlapping an existing article — if one is close, propose a clearly different angle and say how it differs. Never repeat a rejected idea; learn from the rejection reasons.`;
}

export function scoutPrompt(input: {
  todayISO: string; insights: string; seasonal: string; library: string; linkTargets: string;
  past: PastIdea[]; guidance: string; count: number;
}): string {
  const past = input.past.length
    ? input.past.map((p) => `- [${p.status}] ${p.title}${p.rejectReason ? ` — rejected because: ${p.rejectReason}` : ''}`).join('\n')
    : '- (none yet)';
  return `TODAY: ${input.todayISO.slice(0, 10)}

SIGNALS:
${input.insights}

SEASONAL CALENDAR:
${input.seasonal}

EXISTING ARTICLES (outlines):
${input.library}

VALID LINK TARGETS:
${input.linkTargets}

PAST IDEAS AND THE EDITOR'S DECISIONS:
${past}
${input.guidance.trim() ? `\nEDITOR GUIDANCE (follow closely):\n${input.guidance.trim()}\n` : ''}
Suggest ${input.count} new article idea${input.count === 1 ? '' : 's'}.
${IDEA_JSON_SPEC}`;
}

/** The chat message that turns an approved idea into a full draft. */
export function draftIdeaPrompt(idea: Idea & { id: string }): string {
  return `Write the full article for this approved idea and save it with create_draft (one draft). Follow the outline unless something better serves the reader, keep every compliance rule, link to the suggested internal pages where natural, and end with a call to action to /contact (get free quotes).

IDEA (id ${idea.id}):
${JSON.stringify({ title: idea.title, angle: idea.angle, targetQuery: idea.targetQuery, outline: idea.outline, category: idea.category, internalLinks: idea.internalLinks, evidence: idea.evidence }, null, 2)}`;
}
