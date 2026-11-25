import { z } from 'zod';

/**
 * Post Generator — pure helpers (no Firebase, no network) so they can be unit
 * tested. The Cloud Functions live in post-generator.ts.
 *
 * PRIVACY: the summarizers below turn raw leads / sessions into COUNTS. Names,
 * emails, phones, ZIP-level detail and free-text descriptions never leave this
 * module — only aggregate numbers (and counts of a fixed vocabulary of
 * color/style words found in descriptions) are sent to the AI.
 */

// ── Workflow stages ──────────────────────────────────────────────────────────
//  pitch       → scout proposed it; waiting for the operator's pitch decision
//  production  → pitch approved; images being generated / composed
//  ready       → final creative approved; waiting to be scheduled
//  scheduled   → has a destination + time; publisher will post it
//  posting     → publisher has claimed it (transient)
//  posted      → live (Pinterest) or marked posted by hand (manual)
//  failed      → publisher gave up after retries (operator can reschedule)
//  rejected    → operator said no (reason feeds the next scout run)
//  archived    → put away without a verdict
export const STAGES = ['pitch', 'production', 'ready', 'scheduled', 'posting', 'posted', 'failed', 'rejected', 'archived'] as const;
export type Stage = (typeof STAGES)[number];

export const DESTINATIONS = ['pinterest', 'manual'] as const;
export type Destination = (typeof DESTINATIONS)[number];

// ── Pitch shape (what Claude returns, validated + normalized) ───────────────
const hex = z.string().trim().transform((s) => (s.startsWith('#') ? s : '#' + s).toUpperCase())
  .refine((s) => /^#[0-9A-F]{6}$/.test(s), 'hex must be #RRGGBB');

export const paletteColorSchema = z.object({
  brand: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(60),
  code: z.string().trim().max(24).optional().default(''),
  hex,
});
export type PaletteColor = z.infer<typeof paletteColorSchema>;

export const whySchema = z.object({
  signal: z.string().trim().min(1).max(300),
  source: z.enum(['internal', 'pinterest', 'web', 'seasonal']).catch('web'),
  url: z.string().trim().max(500).optional().default(''),
});

export const pitchSchema = z.object({
  idea: z.string().trim().min(3).max(90),
  angle: z.string().trim().min(3).max(600),
  whyNow: z.array(whySchema).min(1).max(6),
  template: z.enum(['palette', 'headline']).catch('palette'),
  kicker: z.string().trim().max(40).optional().default(''),
  headline: z.string().trim().min(2).max(60),
  palette: z.array(paletteColorSchema).min(2).max(6),
  scene: z.string().trim().min(20).max(1500),
  pinTitle: z.string().trim().min(3).max(100),
  pinDescription: z.string().trim().min(10).max(800),
  altText: z.string().trim().min(5).max(500),
  link: z.string().trim().max(500),
  keywords: z.array(z.string().trim().max(60)).max(12).optional().default([]),
});
export type Pitch = z.infer<typeof pitchSchema>;

/** Fields of a pitch the operator (or the chat) may change. */
export const PITCH_FIELDS = Object.keys(pitchSchema.shape) as Array<keyof Pitch>;

/**
 * Pull the first JSON object/array out of model text: prefers a ```json fence,
 * else the outermost {...}. Returns undefined when nothing parses.
 */
export function extractJson(text: string): unknown {
  if (!text) return undefined;
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates: string[] = [];
  if (fence) candidates.push(fence[1]);
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(text.slice(first, last + 1));
  for (const c of candidates) {
    try { return JSON.parse(c.trim()); } catch { /* try next */ }
  }
  return undefined;
}

/** Validate a batch of pitches; returns the good ones + reasons for the bad. */
export function parsePitches(raw: unknown, siteOrigin: string): { pitches: Pitch[]; errors: string[] } {
  const arr = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' && Array.isArray((raw as { pitches?: unknown }).pitches))
    ? (raw as { pitches: unknown[] }).pitches : [];
  const pitches: Pitch[] = [];
  const errors: string[] = [];
  arr.forEach((p, i) => {
    const r = pitchSchema.safeParse(p);
    if (!r.success) { errors.push(`pitch ${i}: ${r.error.issues.map((x) => x.path.join('.') + ' ' + x.message).join('; ')}`); return; }
    pitches.push({ ...r.data, link: safeSiteLink(r.data.link, siteOrigin) });
  });
  return { pitches, errors };
}

/**
 * Pins may only link to OUR site. Anything else (or garbage) falls back to the
 * homepage. Paths are kept; query/hash are dropped (UTMs are added at post time).
 */
export function safeSiteLink(link: string, siteOrigin: string): string {
  const origin = siteOrigin.replace(/\/+$/, '');
  try {
    const base = new URL(origin);
    const u = new URL(link, origin);
    const sameHost = u.hostname.replace(/^www\./, '') === base.hostname.replace(/^www\./, '');
    if (!sameHost || !/^https?:$/.test(u.protocol)) return origin + '/';
    const path = u.pathname.replace(/\/{2,}/g, '/');
    return origin + (path || '/');
  } catch {
    return origin + '/';
  }
}

/** Add campaign UTMs so leads from a pin are attributed back to its post id. */
export function withUtm(link: string, postId: string, source = 'pinterest'): string {
  const u = new URL(link);
  u.searchParams.set('utm_source', source);
  u.searchParams.set('utm_medium', 'social');
  u.searchParams.set('utm_campaign', 'post-generator');
  u.searchParams.set('utm_content', postId);
  return u.toString();
}

// ── Signal digests ───────────────────────────────────────────────────────────
export interface LeadLite {
  createdAtISO?: string;
  projectType?: string;
  timeline?: string;
  budget?: string;
  description?: string;
  source?: { serviceSlug?: string; citySlug?: string; landingPage?: string; page?: string; utm?: Record<string, string> };
}
export interface SessionLite {
  firstSeenAtISO?: string;
  landingPage?: string | null;
  isBot?: boolean;
  status?: string;
  utm?: Record<string, string>;
}

/** Fixed vocabulary we count in lead descriptions. Only the counts leave. */
export const STYLE_TERMS = [
  'white', 'off-white', 'cream', 'beige', 'greige', 'gray', 'grey', 'black', 'navy', 'blue', 'green', 'sage', 'olive',
  'teal', 'terracotta', 'brown', 'tan', 'taupe', 'pink', 'red', 'yellow', 'accent wall', 'cabinet', 'kitchen', 'bathroom',
  'bedroom', 'nursery', 'living room', 'office', 'trim', 'door', 'ceiling', 'stucco', 'siding', 'deck', 'fence', 'shutters',
  'garage', 'modern', 'farmhouse', 'craftsman', 'mid-century', 'moody', 'dark', 'two-tone', 'wallpaper', 'popcorn',
] as const;

function bump(map: Record<string, number>, key: string | undefined | null) {
  const k = (key || '').trim();
  if (!k) return;
  map[k] = (map[k] || 0) + 1;
}
function top(map: Record<string, number>, n: number): Array<[string, number]> {
  return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n);
}
function daysAgoISO(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86400000).toISOString();
}
export function countStyleTerms(texts: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const raw of texts) {
    const t = ` ${String(raw || '').toLowerCase()} `;
    for (const term of STYLE_TERMS) {
      const re = new RegExp(`[^a-z]${term.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}s?[^a-z]`);
      if (re.test(t)) out[term] = (out[term] || 0) + 1;
    }
  }
  return out;
}

export interface LeadDigest {
  last30: number; prev30: number; last90: number;
  byProjectType30: Array<[string, number]>; byProjectTypePrev30: Array<[string, number]>;
  byCity90: Array<[string, number]>; byService90: Array<[string, number]>;
  byTimeline90: Array<[string, number]>; byBudget90: Array<[string, number]>;
  styleTerms90: Array<[string, number]>;
  fromPinterest90: number; byPost: Record<string, number>;
}

export function summarizeLeads(leads: LeadLite[], now = new Date()): LeadDigest {
  const d30 = daysAgoISO(now, 30), d60 = daysAgoISO(now, 60), d90 = daysAgoISO(now, 90);
  const pt30: Record<string, number> = {}, ptPrev: Record<string, number> = {};
  const city: Record<string, number> = {}, svc: Record<string, number> = {};
  const tl: Record<string, number> = {}, bud: Record<string, number> = {};
  const byPost: Record<string, number> = {};
  const descs: string[] = [];
  let last30 = 0, prev30 = 0, last90 = 0, fromPinterest90 = 0;
  for (const l of leads) {
    const at = l.createdAtISO || '';
    if (!at || at < d90) continue;
    last90++;
    const src = l.source || {};
    bump(city, src.citySlug);
    bump(svc, src.serviceSlug);
    bump(tl, l.timeline);
    bump(bud, l.budget);
    if (l.description) descs.push(l.description);
    const utm = src.utm || {};
    if ((utm.utm_source || '').toLowerCase() === 'pinterest') {
      fromPinterest90++;
      if (utm.utm_content) bump(byPost, utm.utm_content);
    }
    if (at >= d30) { last30++; bump(pt30, l.projectType); }
    else if (at >= d60) { prev30++; bump(ptPrev, l.projectType); }
  }
  return {
    last30, prev30, last90,
    byProjectType30: top(pt30, 10), byProjectTypePrev30: top(ptPrev, 10),
    byCity90: top(city, 12), byService90: top(svc, 10),
    byTimeline90: top(tl, 6), byBudget90: top(bud, 8),
    styleTerms90: top(countStyleTerms(descs), 20),
    fromPinterest90, byPost,
  };
}

export interface SessionDigest {
  humanSessions30: number; converted30: number;
  topLanding30: Array<{ page: string; sessions: number; converted: number }>;
  bySource30: Array<[string, number]>;
}

export function summarizeSessions(sessions: SessionLite[], now = new Date()): SessionDigest {
  const d30 = daysAgoISO(now, 30);
  const pages: Record<string, { sessions: number; converted: number }> = {};
  const src: Record<string, number> = {};
  let humans = 0, conv = 0;
  for (const s of sessions) {
    if (s.isBot) continue;
    if (!s.firstSeenAtISO || s.firstSeenAtISO < d30) continue;
    humans++;
    const page = (s.landingPage || '/').split('?')[0].slice(0, 120) || '/';
    const p = (pages[page] = pages[page] || { sessions: 0, converted: 0 });
    p.sessions++;
    if (s.status === 'converted') { p.converted++; conv++; }
    bump(src, (s.utm && s.utm.utm_source) || 'direct/organic');
  }
  const topLanding30 = Object.entries(pages)
    .sort((a, b) => b[1].sessions - a[1].sessions).slice(0, 15)
    .map(([page, v]) => ({ page, ...v }));
  return { humanSessions30: humans, converted30: conv, topLanding30, bySource30: top(src, 8) };
}

export interface HistoryItem {
  id: string; idea: string; stage: string; rejectReason?: string; decidedAtISO?: string;
  postedAtISO?: string; leads?: number;
}

/** Render every signal as a compact text block for the scout prompt. */
export function renderDigest(input: {
  now: Date;
  leads: LeadDigest;
  sessions: SessionDigest;
  services: Array<{ slug: string; name: string }>;
  cities: Array<{ slug: string; name: string }>;
  articles: Array<{ slug: string; title: string }>;
  history: HistoryItem[];
  pinterestTrends: Array<{ keyword: string; wow?: number; mom?: number; yoy?: number }>;
  guidance: string;
  siteOrigin: string;
}): string {
  const { now, leads: L, sessions: S } = input;
  const fmt = (rows: Array<[string, number]>) => rows.length ? rows.map(([k, v]) => `${k} ${v}`).join(', ') : '(none)';
  const month = now.toLocaleString('en-US', { month: 'long', timeZone: 'America/Los_Angeles' });
  const lines: string[] = [];
  lines.push(`TODAY: ${now.toISOString().slice(0, 10)} (${month}, Sacramento-area market)`);
  lines.push('');
  lines.push('LEADS (aggregate counts only):');
  lines.push(`- last 30 days: ${L.last30} (previous 30: ${L.prev30}); last 90: ${L.last90}`);
  lines.push(`- project type, last 30: ${fmt(L.byProjectType30)} | previous 30: ${fmt(L.byProjectTypePrev30)}`);
  lines.push(`- by city (90d): ${fmt(L.byCity90)}`);
  lines.push(`- by service page (90d): ${fmt(L.byService90)}`);
  lines.push(`- timeline (90d): ${fmt(L.byTimeline90)} | budget (90d): ${fmt(L.byBudget90)}`);
  lines.push(`- color/style words homeowners used in their requests (90d, counts): ${fmt(L.styleTerms90)}`);
  lines.push(`- leads from Pinterest (90d): ${L.fromPinterest90}`);
  lines.push('');
  lines.push('WEBSITE VISITS (humans only, last 30 days):');
  lines.push(`- sessions ${S.humanSessions30}, converted to a lead ${S.converted30}`);
  lines.push(`- top landing pages: ${S.topLanding30.map((p) => `${p.page} (${p.sessions} visits, ${p.converted} leads)`).join('; ') || '(none)'}`);
  lines.push(`- traffic sources: ${fmt(S.bySource30)}`);
  lines.push('');
  lines.push('PINTEREST TRENDING KEYWORDS (US, home decor):');
  lines.push(input.pinterestTrends.length
    ? input.pinterestTrends.map((t) => `${t.keyword}${t.wow != null ? ` (wow ${t.wow}%` : ''}${t.mom != null ? `, mom ${t.mom}%` : ''}${t.yoy != null ? `, yoy ${t.yoy}%)` : t.wow != null ? ')' : ''}`).join('; ')
    : '(not connected — use web search for trend evidence instead)');
  lines.push('');
  lines.push(`VALID LINK TARGETS on ${input.siteOrigin} (pins must link to one of these patterns):`);
  lines.push(`- ${input.siteOrigin}/services/{service-slug}  services: ${input.services.map((s) => `${s.slug} (${s.name})`).join(', ') || '(none loaded)'}`);
  lines.push(`- ${input.siteOrigin}/painters/{service-slug}/{city-slug}  and city hubs ${input.siteOrigin}/painters/{city-slug}`);
  lines.push(`  cities: ${input.cities.map((c) => c.slug).join(', ') || '(none loaded)'}`);
  lines.push(`- ${input.siteOrigin}/news/{slug}  published articles: ${input.articles.map((a) => `${a.slug} ("${a.title}")`).join('; ') || '(none)'}`);
  lines.push(`- ${input.siteOrigin}/contact  (get free quotes)`);
  lines.push('');
  lines.push('PAST POSTS AND OPERATOR DECISIONS (learn from these; do not repeat rejected ideas):');
  lines.push(input.history.length
    ? input.history.map((h) => `- [${h.stage}] ${h.idea}${h.rejectReason ? ` — rejected because: ${h.rejectReason}` : ''}${h.leads ? ` — ${h.leads} leads attributed` : ''}`).join('\n')
    : '- (no history yet)');
  if (input.guidance.trim()) {
    lines.push('');
    lines.push('OPERATOR GUIDANCE (follow closely):');
    lines.push(input.guidance.trim().slice(0, 4000));
  }
  return lines.join('\n');
}

// ── Prompts ──────────────────────────────────────────────────────────────────
export const COMPLIANCE = `WHAT RED BRUSH IS (never violate):
- Red Brush is a platform that CONNECTS Sacramento-area homeowners with vetted local painters. It does NOT paint. Never imply Red Brush performs painting work or holds a contractor's license (California CSLB rule).
- Never fabricate statistics, prices, reviews or testimonials. A "why now" signal must come from the data provided, a Pinterest trend provided, or a web page you actually found (give its URL).
- Pins are inspiration, not ads: no prices, no "call now", no discount language. The Red Brush brand appears only as a small URL on the pin.
- No real people's faces, no brand logos, no trademarks other than naming paint colors (e.g. "Sherwin-Williams Agreeable Gray SW 7029").`;

export const PITCH_JSON_SPEC = `Each pitch is a JSON object with exactly these keys:
{
  "idea": string,            // short internal name, <= 90 chars
  "angle": string,           // 1-2 sentences: what the pin shows and why a homeowner would save it
  "whyNow": [ { "signal": string, "source": "internal" | "pinterest" | "web" | "seasonal", "url": string } ],  // 1-4 items; url required for "web"
  "template": "palette" | "headline",   // "palette" = photo on top + named swatches below; "headline" = full-bleed photo + big headline
  "kicker": string,          // small uppercase line above the headline, <= 40 chars (may be "")
  "headline": string,        // <= 60 chars, the pin's big text
  "palette": [ { "brand": string, "name": string, "code": string, "hex": "#RRGGBB" } ],  // 3-5 REAL paint colors, most dominant first; hex is your best on-screen approximation
  "scene": string,           // detailed photographic brief for an image model: room, architecture, furniture, light, camera; which surfaces get which palette color. NO text in the image.
  "pinTitle": string,        // <= 100 chars, keyword-rich
  "pinDescription": string,  // 150-500 chars, natural keywords, ends with a soft line inviting readers to the linked page
  "altText": string,         // <= 500 chars, describes the image for screen readers
  "link": string,            // one of the VALID LINK TARGETS
  "keywords": string[]       // 3-8 search keywords
}`;

export function scoutSystem(): string {
  return `You are the creative strategist for Red Brush's Pinterest account. Each pin is a visually captivating painting idea (color palettes, room refreshes, exterior color schemes, cabinet colors) that links back to the Red Brush site. Think Millie Hart Interiors / MightyPaint: beautiful, useful, not salesy.

${COMPLIANCE}

YOUR JOB: study the business signals and trends, optionally research current paint/design trends with web search, then pitch ideas the operator can approve or reject. Favor ideas where our own demand data and outside trends agree, match the season in the Sacramento area, and link to a page that fits. Vary rooms, styles, and templates across a batch. Never repeat a rejected idea; lean toward what the operator approved.`;
}

export function scoutUserPrompt(digest: string, count: number): string {
  return `${digest}

Pitch ${count} new Pinterest post ideas.
${PITCH_JSON_SPEC}

Respond with ONLY a JSON object {"pitches": [ ... ]} — no prose before or after.`;
}

export function chatSystem(pitch: Pitch, digestShort: string): string {
  return `You are refining ONE Pinterest post pitch with the Red Brush operator, who has final say.

${COMPLIANCE}

CURRENT PITCH (JSON):
${JSON.stringify(pitch, null, 2)}

CONTEXT:
${digestShort}

Reply conversationally and briefly (under 150 words). Whenever the operator asks for a change — or you propose one they agree to — end your reply with the COMPLETE updated pitch in a \`\`\`json fenced block using the same keys. If nothing changes, include no JSON.`;
}

export function imagePrompt(p: Pitch, hasRefs: boolean): string {
  const colors = p.palette.map((c, i) => `${i === 0 ? 'dominant' : 'accent'}: ${c.name} (${c.hex})`).join('; ');
  const layout = p.template === 'palette'
    ? 'Compose for a vertical frame; keep the main subject centered in the upper two-thirds.'
    : 'Compose for a vertical 2:3 frame with a calm, uncluttered area (wall or ceiling) in the top third where a headline will be overlaid.';
  return [
    'Photorealistic interior/architectural photograph for a home-decor Pinterest pin, vertical 2:3.',
    `Scene: ${p.scene}`,
    `Paint colors, matched as closely as possible: ${colors}. Painted surfaces must read clearly as these exact colors under natural light.`,
    layout,
    'Editorial home-decor photography: soft natural daylight, realistic proportions and perspective, straight verticals, believable furniture, no distortion.',
    'Absolutely NO text, letters, numbers, logos, watermarks, signage, or people.',
    hasRefs ? 'Match the photographic style, lighting, and mood of the attached reference images, but create a new, original room — do not copy them.' : '',
  ].filter(Boolean).join('\n');
}

export function critiquePrompt(p: Pitch, n: number): string {
  return `You are the quality reviewer for Red Brush Pinterest images. ${n} candidate images follow, in order (index 0..${n - 1}).
The intended palette is: ${p.palette.map((c) => `${c.name} ${c.hex}`).join(', ')}. Intended scene: ${p.scene}

For each image check: warped or impossible furniture/architecture, stray text or logos, people, obvious AI artifacts, and whether the painted surfaces plausibly match the dominant palette color.
Respond with ONLY JSON: {"reviews":[{"index":0,"score":1-10,"wallMatch":"good"|"close"|"off","issues":["short phrase", ...]}]}`;
}

export const critiqueSchema = z.object({
  reviews: z.array(z.object({
    index: z.number().int().min(0),
    score: z.number().min(0).max(10),
    wallMatch: z.enum(['good', 'close', 'off']).catch('close'),
    issues: z.array(z.string().max(200)).max(8).catch([]),
  })),
});

export const settingsDefaults = {
  nightly: true,
  pitchesPerNight: 4,
  maxPendingPitches: 10,
  imagesPerRun: 3,
  imageModel: '',
  guidance: '',
  defaultBoardId: '',
  defaultBoardName: '',
  postTime: '09:00',
};
export type PGSettings = typeof settingsDefaults;

export function normalizeSettings(raw: Record<string, unknown> | undefined): PGSettings {
  const r = raw || {};
  const clampInt = (v: unknown, lo: number, hi: number, d: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  const str = (v: unknown, max: number, d: string) => (typeof v === 'string' ? v.slice(0, max) : d);
  return {
    nightly: r.nightly !== false,
    pitchesPerNight: clampInt(r.pitchesPerNight, 1, 8, settingsDefaults.pitchesPerNight),
    maxPendingPitches: clampInt(r.maxPendingPitches, 1, 30, settingsDefaults.maxPendingPitches),
    imagesPerRun: clampInt(r.imagesPerRun, 1, 4, settingsDefaults.imagesPerRun),
    imageModel: str(r.imageModel, 80, ''),
    guidance: str(r.guidance, 4000, ''),
    defaultBoardId: str(r.defaultBoardId, 80, ''),
    defaultBoardName: str(r.defaultBoardName, 120, ''),
    postTime: /^\d{2}:\d{2}$/.test(String(r.postTime)) ? String(r.postTime) : settingsDefaults.postTime,
  };
}

/** A stage transition table: the only moves the callable will perform. */
export const TRANSITIONS: Record<string, Stage[]> = {
  approvePitch: ['pitch'],
  rejectPitch: ['pitch', 'production', 'ready'],
  generate: ['production', 'ready'],
  approveCreative: ['production', 'ready'],
  reopen: ['ready', 'failed', 'rejected', 'archived'],
  schedule: ['ready', 'scheduled', 'failed'],
  unschedule: ['scheduled', 'failed'],
  postNow: ['ready', 'scheduled', 'failed'],
  markPosted: ['ready', 'scheduled', 'failed'],
  archive: ['pitch', 'production', 'ready', 'failed', 'rejected', 'posted'],
};

export function canTransition(action: string, stage: string): boolean {
  const allowed = TRANSITIONS[action];
  return !!allowed && (allowed as string[]).includes(stage);
}
