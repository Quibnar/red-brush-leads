import { onCall, onRequest, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import { getFirestore, FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { randomUUID, randomBytes } from 'crypto';

import { contentStudioSecrets } from './content-studio';
import { isAdminToken } from './roles';
import * as pin from './pinterest';
import {
  canTransition, chatSystem, critiquePrompt, critiqueSchema, extractJson, imagePrompt, normalizeSettings,
  parsePitches, pitchSchema, renderDigest, safeSiteLink, scoutSystem, scoutUserPrompt, summarizeLeads,
  summarizeSessions, withUtm, DESTINATIONS,
  type HistoryItem, type LeadLite, type PGSettings, type Pitch, type SessionLite, type Stage,
} from './post-generator-lib';

/**
 * POST GENERATOR — the admin dashboard's AI Pinterest studio.
 *
 *   scout (nightly + on demand) → pitches → operator approves/rejects/chats
 *   → Nano Banana renders room images → Claude reviews them → operator composes
 *   + approves the final pin → operator picks WHERE (board / manual) and WHEN
 *   → publisher posts it → leads tagged with the pin's UTM feed the next scout.
 *
 * CONTROL MODEL: nothing is posted unless an admin approved the pitch, approved
 * the final creative, AND scheduled it. The AI only proposes.
 * SECURITY: every callable requires the admin claim; API keys are Secret
 * Manager secrets; Pinterest tokens sit in a rules-denied Firestore doc.
 * PRIVACY: the AI receives aggregate counts only (see post-generator-lib.ts).
 */

const anthropicKey = contentStudioSecrets[0];
const geminiKey = defineSecret('GEMINI_API_KEY');
const pinterestSecret = defineSecret('PINTEREST_APP_SECRET');

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5';
const DEFAULT_IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';
const SITE = (process.env.PUBLIC_URL || 'https://redbrushpainting.com').replace(/\/+$/, '');
const ADMIN_URL = (process.env.ADMIN_URL || 'https://red-brush-admin.web.app').replace(/\/+$/, '');
const REGION = 'us-central1';
const COL = 'generatedPosts';
const MAX_IMAGES_PER_POST = 12;
const MAX_PUBLISH_ATTEMPTS = 3;

const db = () => getFirestore();
const bucket = () => getStorage().bucket();

type FetchInit = { method?: string; headers?: Record<string, string>; body?: string };
type FetchResp = { ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> };
const doFetch = (u: string, i?: FetchInit): Promise<FetchResp> =>
  (globalThis as unknown as { fetch: (u: string, i?: FetchInit) => Promise<FetchResp> }).fetch(u, i);

function pinterestCfg(): pin.PinterestConfig {
  const project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'red-brush';
  return {
    appId: process.env.PINTEREST_APP_ID || '',
    appSecret: (() => { try { return pinterestSecret.value() || ''; } catch { return ''; } })(),
    redirectUri: process.env.PINTEREST_REDIRECT_URI || `https://${REGION}-${project}.cloudfunctions.net/pinterestOAuth`,
  };
}

async function loadSettings(): Promise<PGSettings> {
  try {
    const snap = await db().doc('settings/postGenerator').get();
    return normalizeSettings(snap.data());
  } catch { return normalizeSettings(undefined); }
}

// ── Claude ───────────────────────────────────────────────────────────────────
type Block = Record<string, unknown>;
type Msg = { role: 'user' | 'assistant'; content: string | Block[] };

async function claude(opts: { system: string; messages: Msg[]; maxTokens: number; webSearch?: boolean; mode: string; by: string }): Promise<string> {
  const key = anthropicKey.value();
  if (!key) throw new HttpsError('failed-precondition', 'ANTHROPIC_API_KEY is not configured.');
  let useSearch = !!opts.webSearch;
  const messages = [...opts.messages];
  let texts: string[] = [];
  let inTok = 0, outTok = 0;

  for (let turn = 0; turn < 4; turn++) {
    const body: Record<string, unknown> = { model: MODEL, max_tokens: opts.maxTokens, system: opts.system, messages };
    if (useSearch) body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }];
    let resp: FetchResp;
    try {
      resp = await doFetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (err) {
      console.error('pg.claude.fetch', err);
      throw new HttpsError('unavailable', 'Could not reach Claude. Try again.');
    }
    if (!resp.ok) {
      const detail = (await resp.text().catch(() => '')).slice(0, 600);
      // Web search may be disabled for the org — fall back to no tools once.
      if (useSearch && resp.status === 400 && /web_search|tool/i.test(detail)) {
        console.warn('pg.claude.websearch.unavailable', detail);
        useSearch = false; turn--; continue;
      }
      console.error('pg.claude.api', { status: resp.status, detail });
      if (resp.status === 401) throw new HttpsError('failed-precondition', 'The Anthropic API key was rejected.');
      if (resp.status === 429) throw new HttpsError('resource-exhausted', 'Claude is rate limited. Wait a moment.');
      throw new HttpsError('internal', `Claude error (${resp.status}).`);
    }
    const data = (await resp.json()) as { content?: Block[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } };
    inTok += data.usage?.input_tokens || 0;
    outTok += data.usage?.output_tokens || 0;
    const content = data.content || [];
    texts = texts.concat(content.filter((b) => b.type === 'text').map((b) => String(b.text || '')));
    if (data.stop_reason === 'pause_turn') {
      // Long web-search turn: hand the partial turn back so Claude can continue.
      messages.push({ role: 'assistant', content });
      texts = [];
      continue;
    }
    break;
  }
  try {
    await db().collection('aiUsage').doc().set({
      by: opts.by, mode: `postGenerator.${opts.mode}`, model: MODEL,
      inputTokens: inTok, outputTokens: outTok, atISO: new Date().toISOString(),
    });
  } catch { /* best effort */ }
  return texts.join('\n').trim();
}

// ── Nano Banana (Gemini image) ───────────────────────────────────────────────
async function geminiImage(model: string, prompt: string, refs: Array<{ mime: string; b64: string }>): Promise<{ mime: string; b64: string }> {
  const key = geminiKey.value();
  if (!key || key === 'not-configured') throw new HttpsError('failed-precondition', 'GEMINI_API_KEY is not configured.');
  const parts: Block[] = [{ text: prompt }, ...refs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.b64 } }))];
  const resp = await doFetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '2:3' } },
    }),
  });
  const raw = await resp.text();
  if (!resp.ok) {
    console.error('pg.gemini.api', { status: resp.status, detail: raw.slice(0, 600) });
    if (resp.status === 400 && /API key/i.test(raw)) throw new Error('The Gemini API key was rejected.');
    if (resp.status === 404) throw new Error(`Image model "${model}" not found — check Settings → Image model.`);
    if (resp.status === 429) throw new Error('Image service rate limited — wait a moment.');
    throw new Error(`Image service error (${resp.status}).`);
  }
  const data = JSON.parse(raw) as {
    candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> } }>;
    promptFeedback?: { blockReason?: string };
  };
  const partsOut = data.candidates?.[0]?.content?.parts || [];
  const img = partsOut.find((p) => p.inlineData && p.inlineData.data);
  if (!img || !img.inlineData?.data) {
    const why = data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason || 'no image returned';
    throw new Error(`Image not generated (${why}).`);
  }
  return { mime: img.inlineData.mimeType || 'image/png', b64: img.inlineData.data };
}

// ── Storage helpers ──────────────────────────────────────────────────────────
function publicUrl(path: string, token: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket().name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}
async function saveImage(path: string, buf: Buffer, contentType: string): Promise<string> {
  const token = randomUUID();
  await bucket().file(path).save(buf, { contentType, resumable: false, metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
  return publicUrl(path, token);
}
async function readFile(path: string, maxBytes = 12 * 1024 * 1024): Promise<{ buf: Buffer; mime: string }> {
  const f = bucket().file(path);
  const [meta] = await f.getMetadata();
  if (Number(meta.size || 0) > maxBytes) throw new HttpsError('invalid-argument', 'File too large.');
  const [buf] = await f.download();
  return { buf, mime: String(meta.contentType || 'image/png') };
}

// ── Auth + doc helpers ───────────────────────────────────────────────────────
function assertAdmin(req: CallableRequest): string {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (!isAdminToken(req.auth.token)) throw new HttpsError('permission-denied', 'Admin access required.');
  return String(req.auth.token.email || req.auth.uid);
}
function idArg(v: unknown): string {
  const s = String(v || '');
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(s)) throw new HttpsError('invalid-argument', 'Bad post id.');
  return s;
}
interface PostDoc {
  stage: Stage; pitch: Pitch; chat?: Array<{ role: 'user' | 'assistant'; content: string; atISO: string }>;
  images?: Array<{ id: string; path: string; url: string; model: string; createdAtISO: string; review?: unknown }>;
  finalPath?: string; finalUrl?: string;
  schedule?: { destination: string; boardId?: string; boardName?: string; atISO: string; blocked?: string };
  publish?: { attempts?: number; lastError?: string; pinId?: string; url?: string; postedAtISO?: string };
  createdAtISO: string;
}
async function loadPost(id: string): Promise<{ ref: DocumentReference; post: PostDoc }> {
  const ref = db().collection(COL).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Post not found.');
  return { ref, post: snap.data() as PostDoc };
}
function requireStage(action: string, stage: string) {
  if (!canTransition(action, stage)) throw new HttpsError('failed-precondition', `Can't ${action} a post that is "${stage}".`);
}
function decision(action: string, by: string, note = '') {
  return FieldValue.arrayUnion({ action, by, note: note.slice(0, 500), atISO: new Date().toISOString() });
}

// ── Scout ────────────────────────────────────────────────────────────────────
async function buildDigest(settings: PGSettings, now = new Date()): Promise<string> {
  const d90 = new Date(now.getTime() - 90 * 86400000).toISOString();
  const d30 = new Date(now.getTime() - 30 * 86400000).toISOString();
  const safe = async <T>(p: Promise<T>, d: T): Promise<T> => { try { return await p; } catch (e) { console.warn('pg.digest.part', e); return d; } };

  const [leadSnap, sessSnap, svcSnap, citySnap, artSnap, histSnap] = await Promise.all([
    safe(db().collection('leads').where('createdAtISO', '>=', d90)
      .select('createdAtISO', 'projectType', 'timeline', 'budget', 'description', 'source').get(), null),
    safe(db().collection('sessions').where('firstSeenAtISO', '>=', d30)
      .select('firstSeenAtISO', 'landingPage', 'isBot', 'status', 'utm').limit(20000).get(), null),
    safe(db().collection('services').get(), null),
    safe(db().collection('cities').get(), null),
    safe(db().collection('articles').orderBy('publishedAtISO', 'desc').limit(80).get(), null),
    safe(db().collection(COL).orderBy('createdAtISO', 'desc').limit(60).get(), null),
  ]);
  const leads = leadSnap ? leadSnap.docs.map((d) => d.data() as LeadLite) : [];
  const sessions = sessSnap ? sessSnap.docs.map((d) => d.data() as SessionLite) : [];
  const leadDigest = summarizeLeads(leads, now);
  const active = (d: FirebaseFirestore.QueryDocumentSnapshot) => (d.data() as { active?: boolean }).active !== false;
  const services = svcSnap ? svcSnap.docs.filter(active).map((d) => ({ slug: d.id, name: String(d.get('name') || d.id) })) : [];
  const cities = citySnap ? citySnap.docs.filter(active).map((d) => ({ slug: d.id, name: String(d.get('name') || d.id) })) : [];
  const articles = artSnap ? artSnap.docs.filter((d) => d.get('status') === 'published' && d.get('slug'))
    .map((d) => ({ slug: String(d.get('slug')), title: String(d.get('title') || '') })).slice(0, 40) : [];
  const history: HistoryItem[] = histSnap ? histSnap.docs.map((d) => {
    const x = d.data() as PostDoc & { rejectReason?: string };
    return { id: d.id, idea: x.pitch?.idea || '', stage: x.stage, rejectReason: x.rejectReason, leads: leadDigest.byPost[d.id] || 0 };
  }) : [];

  const cfg = pinterestCfg();
  const trends = pin.isConfigured(cfg) && (await pin.status()).connected ? await pin.trendingKeywords(cfg) : [];

  return renderDigest({
    now, leads: leadDigest, sessions: summarizeSessions(sessions, now),
    services, cities, articles, history, pinterestTrends: trends, guidance: settings.guidance, siteOrigin: SITE,
  });
}

async function runScout(count: number, source: 'nightly' | 'manual', by: string): Promise<{ runId: string; created: string[]; errors: string[] }> {
  const settings = await loadSettings();
  const digest = await buildDigest(settings);
  const runId = db().collection('postGeneratorRuns').doc().id;
  const system = scoutSystem();
  const messages: Msg[] = [{ role: 'user', content: scoutUserPrompt(digest, count) }];

  let text = await claude({ system, messages, maxTokens: 8000, webSearch: true, mode: 'scout', by });
  let { pitches, errors } = parsePitches(extractJson(text), SITE);
  if (!pitches.length) {
    // One repair round: show Claude what failed validation.
    messages.push({ role: 'assistant', content: text || '(empty)' });
    messages.push({ role: 'user', content: `That did not validate: ${errors.join(' | ') || 'no JSON found'}. Return ONLY the corrected JSON object {"pitches": [...]}.` });
    text = await claude({ system, messages, maxTokens: 8000, mode: 'scout-repair', by });
    ({ pitches, errors } = parsePitches(extractJson(text), SITE));
  }

  const nowISO = new Date().toISOString();
  const batch = db().batch();
  const created: string[] = [];
  for (const p of pitches.slice(0, count)) {
    const ref = db().collection(COL).doc();
    created.push(ref.id);
    batch.set(ref, {
      stage: 'pitch', pitch: p, source, runId, chat: [], images: [],
      createdAtISO: nowISO, updatedAtISO: nowISO,
      decisions: [{ action: 'pitched', by: source === 'nightly' ? 'scout (nightly)' : by, note: '', atISO: nowISO }],
    });
  }
  batch.set(db().collection('postGeneratorRuns').doc(runId), {
    source, by, atISO: nowISO, requested: count, created: created.length, errors: errors.slice(0, 20), digest, model: MODEL,
  });
  await batch.commit();
  return { runId, created, errors };
}

// ── Publisher ────────────────────────────────────────────────────────────────
async function publishOne(ref: DocumentReference, force = false): Promise<{ ok: boolean; message: string }> {
  const cfg = pinterestCfg();
  // Claim the post so two publisher runs can never double-post it.
  const claimed = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const p = snap.data() as PostDoc | undefined;
    if (!p || !['scheduled', 'ready', 'failed'].includes(p.stage)) return null;
    if (!force && p.stage !== 'scheduled') return null;
    tx.update(ref, { stage: 'posting', updatedAtISO: new Date().toISOString() });
    return p;
  });
  if (!claimed) return { ok: false, message: 'Post is not in a postable state.' };

  const sched = claimed.schedule;
  const fail = async (msg: string, countAttempt = true) => {
    const attempts = (claimed.publish?.attempts || 0) + (countAttempt ? 1 : 0);
    await ref.update({
      stage: attempts >= MAX_PUBLISH_ATTEMPTS ? 'failed' : (sched ? 'scheduled' : 'ready'),
      'publish.attempts': attempts, 'publish.lastError': msg.slice(0, 500), 'publish.lastTryISO': new Date().toISOString(),
      updatedAtISO: new Date().toISOString(),
    });
    return { ok: false, message: msg };
  };

  if (!sched || sched.destination !== 'pinterest' || !sched.boardId) return fail('No Pinterest board selected.', false);
  if (!claimed.finalPath) return fail('No approved final image.', false);
  if (!pin.isConfigured(cfg) || !(await pin.status()).connected) {
    await ref.update({ stage: 'scheduled', 'schedule.blocked': 'Pinterest is not connected — connect it in Settings.', updatedAtISO: new Date().toISOString() });
    return { ok: false, message: 'Pinterest is not connected.' };
  }
  try {
    const { buf } = await readFile(claimed.finalPath);
    const out = await pin.createPin(cfg, {
      boardId: sched.boardId,
      title: claimed.pitch.pinTitle,
      description: claimed.pitch.pinDescription,
      altText: claimed.pitch.altText,
      link: withUtm(claimed.pitch.link, ref.id),
      pngBase64: buf.toString('base64'),
    });
    const nowISO = new Date().toISOString();
    await ref.update({
      stage: 'posted', 'schedule.blocked': FieldValue.delete(),
      'publish.pinId': out.id, 'publish.url': out.url, 'publish.postedAtISO': nowISO, 'publish.lastError': FieldValue.delete(),
      updatedAtISO: nowISO,
      decisions: FieldValue.arrayUnion({ action: 'posted', by: 'publisher', note: out.url, atISO: nowISO }),
    });
    return { ok: true, message: out.url };
  } catch (err) {
    console.error('pg.publish.error', { id: ref.id, err });
    return fail(err instanceof Error ? err.message : String(err));
  }
}

// ── Callable: every operator action ──────────────────────────────────────────
type Handler = (data: Record<string, unknown>, by: string) => Promise<unknown>;

const handlers: Record<string, Handler> = {
  async scout(data, by) {
    const n = Math.min(8, Math.max(1, Math.round(Number(data.count) || 4)));
    return runScout(n, 'manual', by);
  },

  async approvePitch(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    requireStage('approvePitch', post.stage);
    await ref.update({ stage: 'production', updatedAtISO: new Date().toISOString(), decisions: decision('approvePitch', by) });
    return { ok: true };
  },

  async rejectPitch(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    requireStage('rejectPitch', post.stage);
    const reason = String(data.reason || '').trim().slice(0, 500);
    await ref.update({ stage: 'rejected', rejectReason: reason, updatedAtISO: new Date().toISOString(), decisions: decision('reject', by, reason) });
    return { ok: true };
  },

  async reopen(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    requireStage('reopen', post.stage);
    const stage: Stage = post.images && post.images.length ? 'production' : 'pitch';
    await ref.update({ stage, updatedAtISO: new Date().toISOString(), decisions: decision('reopen', by) });
    return { ok: true, stage };
  },

  async archive(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    requireStage('archive', post.stage);
    await ref.update({ stage: 'archived', updatedAtISO: new Date().toISOString(), decisions: decision('archive', by) });
    return { ok: true };
  },

  async updatePitch(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    if (!['pitch', 'production', 'ready'].includes(post.stage)) throw new HttpsError('failed-precondition', 'This post can no longer be edited.');
    const merged = { ...post.pitch, ...(data.pitch as Record<string, unknown> || {}) };
    const r = pitchSchema.safeParse(merged);
    if (!r.success) throw new HttpsError('invalid-argument', r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    const next = { ...r.data, link: safeSiteLink(r.data.link, SITE) };
    await ref.update({ pitch: next, updatedAtISO: new Date().toISOString(), decisions: decision('edit', by) });
    return { ok: true, pitch: next };
  },

  async chat(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    if (!['pitch', 'production', 'ready'].includes(post.stage)) throw new HttpsError('failed-precondition', 'This post can no longer be changed.');
    const message = String(data.message || '').trim().slice(0, 4000);
    if (!message) throw new HttpsError('invalid-argument', 'Say something first.');
    const settings = await loadSettings();
    const history = (post.chat || []).slice(-20);
    const context = [
      `Why this was pitched: ${post.pitch.whyNow.map((w) => w.signal).join(' | ')}`,
      settings.guidance ? `Operator guidance: ${settings.guidance}` : '',
      `Valid link base: ${SITE}`,
    ].filter(Boolean).join('\n');
    const reply = await claude({
      system: chatSystem(post.pitch, context),
      messages: [...history.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: message }],
      maxTokens: 3000, mode: 'chat', by,
    });
    let updated: Pitch | null = null;
    const json = /```/.test(reply) ? extractJson(reply) : undefined;
    if (json) {
      const r = pitchSchema.safeParse({ ...post.pitch, ...(json as object) });
      if (r.success) updated = { ...r.data, link: safeSiteLink(r.data.link, SITE) };
    }
    const visible = reply.replace(/```(?:json)?[\s\S]*?```/gi, '').trim() || (updated ? 'Updated the pitch.' : '');
    const nowISO = new Date().toISOString();
    const chat = [...history, { role: 'user' as const, content: message, atISO: nowISO }, { role: 'assistant' as const, content: visible, atISO: nowISO }];
    const upd: Record<string, unknown> = { chat, updatedAtISO: nowISO };
    if (updated) { upd.pitch = updated; upd.decisions = decision('chat-revision', by); }
    await ref.update(upd);
    return { ok: true, reply: visible, pitch: updated };
  },

  async generate(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    requireStage('generate', post.stage);
    const settings = await loadSettings();
    const n = Math.min(4, Math.max(1, Math.round(Number(data.count) || settings.imagesPerRun)));
    const model = String(data.model || settings.imageModel || DEFAULT_IMAGE_MODEL).slice(0, 80);
    const note = String(data.note || '').trim().slice(0, 1000);

    // Style references chosen by the operator (max 3).
    const refIds = (Array.isArray(data.referenceIds) ? data.referenceIds : []).map(String).slice(0, 3);
    const refs: Array<{ mime: string; b64: string }> = [];
    for (const id of refIds) {
      try {
        const snap = await db().collection('postReferences').doc(idArg(id)).get();
        const path = String(snap.get('path') || '');
        if (!path.startsWith('postGenerator/references/')) continue;
        const f = await readFile(path, 7 * 1024 * 1024);
        refs.push({ mime: f.mime, b64: f.buf.toString('base64') });
      } catch (e) { console.warn('pg.ref.skip', id, e); }
    }

    const prompt = imagePrompt(post.pitch, refs.length > 0) + (note ? `\nAdditional direction: ${note}` : '');
    const results = await Promise.allSettled(Array.from({ length: n }, () => geminiImage(model, prompt, refs)));
    const nowISO = new Date().toISOString();
    const fresh: NonNullable<PostDoc['images']> = [];
    const errors: string[] = [];
    const bufs: Array<{ b64: string; mime: string }> = [];
    for (const r of results) {
      if (r.status === 'rejected') { errors.push(r.reason instanceof Error ? r.reason.message : String(r.reason)); continue; }
      const id = randomBytes(6).toString('hex');
      const ext = r.value.mime.includes('jpeg') ? 'jpg' : 'png';
      const path = `postGenerator/images/${ref.id}/${id}.${ext}`;
      const url = await saveImage(path, Buffer.from(r.value.b64, 'base64'), r.value.mime);
      fresh.push({ id, path, url, model, createdAtISO: nowISO });
      bufs.push(r.value);
    }
    if (!fresh.length) throw new HttpsError('internal', errors[0] || 'No images were generated.');

    // Claude reviews the new candidates (best effort — never blocks the images).
    try {
      const small = bufs.map((b, i) => ({ b, i })).filter(({ b }) => b.b64.length < 4_800_000);
      if (small.length) {
        const content: Block[] = [{ type: 'text', text: critiquePrompt(post.pitch, small.length) }];
        small.forEach(({ b }) => content.push({ type: 'image', source: { type: 'base64', media_type: b.mime, data: b.b64 } }));
        const txt = await claude({ system: 'You review images for quality. Respond with JSON only.', messages: [{ role: 'user', content }], maxTokens: 1500, mode: 'critique', by });
        const parsed = critiqueSchema.safeParse(extractJson(txt));
        if (parsed.success) {
          for (const rv of parsed.data.reviews) {
            const target = small[rv.index];
            if (target) fresh[target.i].review = { score: rv.score, wallMatch: rv.wallMatch, issues: rv.issues };
          }
        }
      }
    } catch (e) { console.warn('pg.critique.skip', e); }

    const images = [...(post.images || []), ...fresh].slice(-MAX_IMAGES_PER_POST);
    await ref.update({ images, stage: 'production', updatedAtISO: nowISO, decisions: decision('generate', by, `${fresh.length} image(s) · ${model}`) });
    return { ok: true, images: fresh, errors };
  },

  async imageData(data) {
    const path = String(data.path || '');
    if (!/^postGenerator\/(images|references|final)\/[A-Za-z0-9_\-/.]+$/.test(path) || path.includes('..')) {
      throw new HttpsError('invalid-argument', 'Bad path.');
    }
    const f = await readFile(path);
    return { mime: f.mime, b64: f.buf.toString('base64') };
  },

  async approveCreative(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    requireStage('approveCreative', post.stage);
    const finalPath = String(data.finalPath || '');
    if (!finalPath.startsWith(`postGenerator/final/${ref.id}`)) throw new HttpsError('invalid-argument', 'Bad final image path.');
    const [exists] = await bucket().file(finalPath).exists();
    if (!exists) throw new HttpsError('failed-precondition', 'Upload the final image first.');
    const designJson = (data.design && typeof data.design === 'object') ? JSON.stringify(data.design) : '{}';
    if (designJson.length > 20000) throw new HttpsError('invalid-argument', 'Design settings too large.');
    const design = JSON.parse(designJson);
    await ref.update({
      stage: 'ready', finalPath, finalUrl: String(data.finalUrl || '').slice(0, 1000), design,
      selectedImageId: String(data.imageId || ''), updatedAtISO: new Date().toISOString(), decisions: decision('approveCreative', by),
    });
    return { ok: true };
  },

  async schedule(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    requireStage('schedule', post.stage);
    if (!post.finalPath) throw new HttpsError('failed-precondition', 'Approve a final design first.');
    const destination = String(data.destination || '');
    if (!(DESTINATIONS as readonly string[]).includes(destination)) throw new HttpsError('invalid-argument', 'Pick where to post.');
    const at = new Date(String(data.atISO || ''));
    if (isNaN(at.getTime())) throw new HttpsError('invalid-argument', 'Pick a date and time.');
    if (at.getTime() < Date.now() - 5 * 60 * 1000) throw new HttpsError('invalid-argument', 'That time is in the past.');
    const boardId = String(data.boardId || '').slice(0, 80);
    if (destination === 'pinterest' && !boardId) throw new HttpsError('invalid-argument', 'Pick a Pinterest board.');
    const schedule = { destination, boardId, boardName: String(data.boardName || '').slice(0, 120), atISO: at.toISOString() };
    await ref.update({
      stage: 'scheduled', schedule, 'publish.attempts': 0, updatedAtISO: new Date().toISOString(),
      decisions: decision('schedule', by, `${destination}${schedule.boardName ? ' · ' + schedule.boardName : ''} · ${schedule.atISO}`),
    });
    return { ok: true, schedule };
  },

  async unschedule(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    requireStage('unschedule', post.stage);
    await ref.update({ stage: 'ready', schedule: FieldValue.delete(), updatedAtISO: new Date().toISOString(), decisions: decision('unschedule', by) });
    return { ok: true };
  },

  async postNow(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    requireStage('postNow', post.stage);
    if (!post.schedule || post.schedule.destination !== 'pinterest') throw new HttpsError('failed-precondition', 'Schedule it to a Pinterest board first.');
    await ref.update({ decisions: decision('postNow', by) });
    const r = await publishOne(ref, true);
    if (!r.ok) throw new HttpsError('failed-precondition', r.message);
    return r;
  },

  async markPosted(data, by) {
    const { ref, post } = await loadPost(idArg(data.postId));
    requireStage('markPosted', post.stage);
    const url = String(data.url || '').trim().slice(0, 500);
    const nowISO = new Date().toISOString();
    await ref.update({
      stage: 'posted', 'publish.manual': true, 'publish.url': url, 'publish.postedAtISO': nowISO,
      updatedAtISO: nowISO, decisions: decision('markPosted', by, url),
    });
    return { ok: true };
  },

  async pinterestStatus() {
    const cfg = pinterestCfg();
    const configured = pin.isConfigured(cfg);
    const st = configured ? await pin.status() : { connected: false, username: '', connectedAtISO: '' };
    let boards: Array<{ id: string; name: string; privacy: string }> = [];
    let error = '';
    if (st.connected) {
      try { boards = await pin.listBoards(cfg); } catch (e) { error = e instanceof Error ? e.message : String(e); }
    }
    return { configured, ...st, boards, error, redirectUri: cfg.redirectUri };
  },

  async pinterestConnect(_data, by) {
    const cfg = pinterestCfg();
    if (!pin.isConfigured(cfg)) throw new HttpsError('failed-precondition', 'Pinterest app not configured yet (PINTEREST_APP_ID / PINTEREST_APP_SECRET).');
    const state = randomBytes(18).toString('hex');
    await db().doc('integrations/pinterestOAuthState').set({ state, by, expiresAtISO: new Date(Date.now() + 15 * 60 * 1000).toISOString() });
    return { url: pin.authorizeUrl(cfg, state) };
  },

  async pinterestDisconnect(_data, by) {
    await pin.disconnect();
    console.info('pg.pinterest.disconnected', { by });
    return { ok: true };
  },
};

export const postGenerator = onCall(
  // invoker 'public' = the browser may reach it; the handler itself still requires the admin claim.
  { region: REGION, invoker: 'public', secrets: [anthropicKey, geminiKey, pinterestSecret], timeoutSeconds: 540, memory: '1GiB' },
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
      console.error('pg.action.error', { action, err });
      throw new HttpsError('internal', err instanceof Error ? err.message : 'Something went wrong.');
    }
  },
);

// Nightly scout — 4:00 AM Pacific, so fresh pitches are waiting each morning.
export const postGeneratorScout = onSchedule(
  { schedule: '0 4 * * *', timeZone: 'America/Los_Angeles', region: REGION, secrets: [anthropicKey, pinterestSecret], timeoutSeconds: 540, memory: '1GiB' },
  async () => {
    const settings = await loadSettings();
    if (!settings.nightly) { console.info('pg.scout.nightly.disabled'); return; }
    const pending = await db().collection(COL).where('stage', '==', 'pitch').count().get();
    const waiting = pending.data().count;
    const room = settings.maxPendingPitches - waiting;
    if (room <= 0) { console.info('pg.scout.nightly.skip', { waiting }); return; }
    const r = await runScout(Math.min(settings.pitchesPerNight, room), 'nightly', 'scout');
    console.info('pg.scout.nightly.done', { created: r.created.length, errors: r.errors.length });
  },
);

// Publisher — every 10 minutes, posts anything scheduled for Pinterest that is due.
export const postGeneratorPublisher = onSchedule(
  { schedule: 'every 10 minutes', region: REGION, secrets: [pinterestSecret], timeoutSeconds: 300 },
  async () => {
    const due = await db().collection(COL)
      .where('stage', '==', 'scheduled')
      .where('schedule.destination', '==', 'pinterest')
      .where('schedule.atISO', '<=', new Date().toISOString())
      .orderBy('schedule.atISO', 'asc').limit(5).get();
    for (const d of due.docs) {
      const r = await publishOne(d.ref);
      console.info('pg.publish', { id: d.id, ok: r.ok, message: r.message });
    }
  },
);

// Pinterest OAuth redirect target. Register this exact URL in the Pinterest app.
export const pinterestOAuth = onRequest({ region: REGION, secrets: [pinterestSecret] }, async (req, res) => {
  const back = (q: string) => res.redirect(302, `${ADMIN_URL}/post-generator.html?${q}#settings`);
  try {
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    if (!code || !state) return back('pinterest=error&msg=' + encodeURIComponent('Missing code or state.'));
    const ref = db().doc('integrations/pinterestOAuthState');
    const snap = await ref.get();
    const s = snap.data() as { state?: string; by?: string; expiresAtISO?: string } | undefined;
    if (!s || s.state !== state || !s.expiresAtISO || s.expiresAtISO < new Date().toISOString()) {
      return back('pinterest=error&msg=' + encodeURIComponent('Connection link expired — try Connect again.'));
    }
    await ref.delete();
    await pin.exchangeCode(pinterestCfg(), code, s.by || 'admin');
    return back('pinterest=connected');
  } catch (err) {
    console.error('pg.oauth.error', err);
    return back('pinterest=error&msg=' + encodeURIComponent(err instanceof Error ? err.message.slice(0, 200) : 'failed'));
  }
});
