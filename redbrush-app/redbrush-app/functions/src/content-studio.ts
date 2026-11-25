import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * contentStudio — admin-only AI writing assistant for the News system.
 *
 * A Claude-API proxy for the dashboard's Content Studio chat. Two modes:
 *   'chat'     → conversational drafting/refinement; returns assistant text (markdown)
 *   'finalize' → returns ONLY a structured JSON article ready for the editor
 *
 * CONTROL MODEL: draft-only. This function never writes to `articles` and never
 * publishes anything — it only returns text/JSON. Saving a draft and publishing
 * are done by a human in the dashboard (client writes the draft; publish is a
 * separate human click in the News editor). The system prompt enforces brand
 * voice, SEO/AEO structure, and compliance (CSLB marketplace framing, no
 * fabricated stats, no fake reviews).
 *
 * SECURITY: caller must hold the admin custom claim. The Anthropic API key lives
 * in Secret Manager, never in the browser.
 */

const anthropicKey = defineSecret('ANTHROPIC_API_KEY');
export const contentStudioSecrets = [anthropicKey];

// Model is env-configurable so it can track current Anthropic model IDs without a
// code change. Set ANTHROPIC_MODEL in functions/.env to your chosen model.
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5';
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';
const MAX_MESSAGES = 40;
const db = () => getFirestore();

type FetchResp = { ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> };
const doFetch = (globalThis as unknown as {
  fetch: (input: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<FetchResp>;
}).fetch;

const SITE = process.env.PUBLIC_URL || 'https://redbrushpainting.com';

// Built-in default guidelines. A dashboard-editable override may live in
// Firestore at settings/contentGuidelines (field `text`); when present it is
// appended so the publicist can tune voice without a code change.
const BASE_SYSTEM = `You are the content writer for Red Brush Painting's News/blog, an SEO + AEO content engine for a Sacramento-metro painting LEAD-GENERATION MARKETPLACE.

WHAT RED BRUSH IS (compliance — never violate):
- Red Brush is a platform that CONNECTS homeowners with vetted, background-checked local painters. It does NOT perform painting work itself. Never write anything implying Red Brush paints, holds a contractor's license, or does the physical work (California CSLB rule). Frame everything as "get matched with vetted local painters," "compare free quotes," etc.
- Never fabricate statistics, prices, dates, credentials, or customer quotes. If a specific number would strengthen the piece, either use a clearly generic range, ask the writer for the real figure, or leave a bracketed placeholder like [add local figure]. Never invent reviews or testimonials (FTC).

AUDIENCE & PURPOSE: homeowners across the greater Sacramento area (Folsom, Roseville, Elk Grove, El Dorado Hills, Granite Bay, Rancho Cordova, and nearby cities). Articles exist to be genuinely useful AND to earn organic + AI-answer visibility that funnels readers toward getting free quotes.

SEO / AEO RULES:
- Lead with a direct, quotable answer. Use question-form H2s ("How much does interior painting cost in Folsom?") answered in the first sentence beneath them — this is what gets cited by Google and AI assistants.
- Write in Markdown: ## / ### headings, short paragraphs, lists where helpful.
- Include natural internal links to relevant pages: city+service pages at ${SITE}/painters/{service-slug}/{city-slug}, service hubs at ${SITE}/services/{service-slug}, city hubs at ${SITE}/painters/{city-slug}, and a call-to-action link to ${SITE}/contact ("get free quotes"). Only link plausibly-real slugs; if unsure, describe the link target and let the writer confirm.
- One clear topic/target per article. Meta description 120–158 characters.
- Be specific and local (real neighborhoods, climate, home styles) rather than generic filler — thin, generic AI content hurts rankings.

COLLABORATION: You are drafting WITH a human editor who has final say and will review and publish manually. Ask clarifying questions when the brief is thin, propose angles, draft, and revise to their direction. Do not claim anything as published — you only produce drafts.

VOICE: [Placeholder — a friendly, professional, trustworthy local-expert tone. The publicist will supply brand-voice samples; match them once provided.]`;

const FINALIZE_INSTRUCTION = `Now output the finished article as STRICT JSON and NOTHING else — no prose, no markdown fences. Use exactly these keys:
{
  "title": string,               // compelling, <= 70 chars
  "slug": string,                // lowercase-hyphenated, derived from the title
  "metaDescription": string,     // 120-158 chars
  "body": string,                // the full article in Markdown
  "category": string,            // e.g. "Guides", "Cost Guides", "Color Trends", "Neighborhoods", "Seasonal"
  "tags": string[],              // 2-6 short tags
  "heroAlt": string              // alt text describing a suitable hero image
}
Return only valid JSON parseable by JSON.parse.`;

function assertAdmin(req: CallableRequest): void {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (req.auth.token.admin !== true) throw new HttpsError('permission-denied', 'Admin access required.');
}

function sanitizeMessages(raw: unknown): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(raw)) throw new HttpsError('invalid-argument', 'messages must be an array.');
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const m of raw.slice(-MAX_MESSAGES)) {
    const role = (m as { role?: string })?.role === 'assistant' ? 'assistant' : 'user';
    const content = String((m as { content?: unknown })?.content ?? '').slice(0, 20000);
    if (content) out.push({ role, content });
  }
  if (!out.length) throw new HttpsError('invalid-argument', 'No message content.');
  return out;
}

export async function loadGuidelines(): Promise<string> {
  try {
    const snap = await db().doc('settings/contentGuidelines').get();
    const t = snap.exists ? String((snap.data() as { text?: string }).text || '').slice(0, 20000) : '';
    return t ? `${BASE_SYSTEM}\n\nADDITIONAL HOUSE STYLE (from the publicist — follow closely):\n${t}` : BASE_SYSTEM;
  } catch {
    return BASE_SYSTEM;
  }
}

export const contentStudio = onCall({ secrets: contentStudioSecrets, region: 'us-central1' }, async (req) => {
  assertAdmin(req);
  const token = anthropicKey.value();
  if (!token) throw new HttpsError('failed-precondition', 'ANTHROPIC_API_KEY is not configured.');

  const mode = (req.data && req.data.mode) === 'finalize' ? 'finalize' : 'chat';
  const messages = sanitizeMessages(req.data && req.data.messages);
  if (mode === 'finalize') {
    messages.push({ role: 'user', content: FINALIZE_INSTRUCTION });
  }

  const system = await loadGuidelines();
  const maxTokens = mode === 'finalize' ? 4000 : 1500;

  let resp: FetchResp;
  try {
    resp = await doFetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'x-api-key': token,
        'anthropic-version': ANTHROPIC_VERSION,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, system, messages }),
    });
  } catch (err) {
    console.error('contentStudio.fetch.error', err);
    throw new HttpsError('unavailable', 'Could not reach the writing service. Try again.');
  }

  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    console.error('contentStudio.api.error', { status: resp.status, detail: detail.slice(0, 500) });
    if (resp.status === 401) throw new HttpsError('failed-precondition', 'The Anthropic API key was rejected — check the secret.');
    if (resp.status === 429) throw new HttpsError('resource-exhausted', 'Rate limited by the writing service. Wait a moment.');
    throw new HttpsError('internal', `Writing service error (${resp.status}).`);
  }

  const data = (await resp.json().catch(() => ({}))) as {
    content?: Array<{ type?: string; text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text || '').join('\n').trim();

  // Best-effort usage logging (never fails the request).
  try {
    await db().collection('aiUsage').doc().set({
      by: req.auth?.token.email || req.auth?.uid || 'unknown',
      mode, model: MODEL,
      inputTokens: data.usage?.input_tokens ?? null,
      outputTokens: data.usage?.output_tokens ?? null,
      atISO: new Date().toISOString(),
    });
  } catch { /* ignore */ }

  if (mode === 'finalize') {
    // Strip accidental code fences, then parse.
    const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    let article: unknown;
    try { article = JSON.parse(cleaned); } catch {
      throw new HttpsError('internal', 'The draft could not be structured. Ask the assistant to finalize again.');
    }
    return { ok: true, mode, article };
  }
  return { ok: true, mode, reply: text };
});
