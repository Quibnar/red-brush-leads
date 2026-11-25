/**
 * Journey tracker — first-party visitor-story capture client.
 *
 * All data collected here is POSTed to our OWN /api/events Cloud Function and
 * stored in our OWN Firestore project. Nothing is sent to any third-party
 * analytics vendor. (GA4, kept separately, only ever sees consent-gated
 * aggregate traffic — never this stream.)
 *
 * Tiers (see src/shared/journey-schema.ts):
 *  - Always-on: session_start + page_view + gclid/UTM attribution, keyed by an
 *    EPHEMERAL sessionStorage id. Runs for every visitor, no consent required.
 *  - Consent-gated: click / rage_click / scroll / form_* + a PERSISTENT
 *    localStorage visitorId. Activates only when analytics consent is granted,
 *    and detaches immediately if consent is revoked.
 *
 * SSR-safe: every browser API touch is guarded; init() only runs client-side.
 */

import {
  ALWAYS_ON_EVENTS,
  MAX_TEXT_LEN,
  SCROLL_MILESTONES,
  type JourneyBatch,
  type JourneyEvent,
  type JourneyEventType,
  type JourneyMeta,
  type LeadAttribution,
  type VisitorSignals,
} from '@/shared/journey-schema';
import { getAnalyticsConsent, onConsentChange } from '@/lib/analytics-consent';

const SID_KEY = 'rb_sid'; // ephemeral per-tab session id (sessionStorage)
const VID_KEY = 'rb_vid'; // persistent visitor id (localStorage, consent-only)
const ATTR_KEY = 'rb_attr'; // first-touch attribution for this session
const ENDPOINT = '/api/events';
const FLUSH_INTERVAL_MS = 5000;
const FLUSH_AT = 15; // buffer size that triggers an eager flush
const RAGE_WINDOW_MS = 800;
const RAGE_RADIUS_PX = 30;
const RAGE_MIN = 3;

let started = false;
let sessionId = '';
let visitorId: string | null = null;
let consent = false;
let seq = 0;
let buffer: JourneyEvent[] = [];
let meta: JourneyMeta = { landingPage: '', referrer: '' };

// Per-page scroll milestones already emitted, reset on each page_view.
let scrollHit = new Set<number>();
// Rage-click bookkeeping.
let recentClicks: { t: number; x: number; y: number }[] = [];
// Form bookkeeping (session scope).
let formStarted = false;
let interactedFields = 0;
let formSubmitted = false;
let lastField = '';
// Detach handles for consent-gated listeners.
let detachers: Array<() => void> = [];

// ── Human-vs-machine signals ────────────────────────────────────────────────
// Passive capability facts (read once) + live interaction evidence. These are
// non-PII and always-on (same tier as viewport/lang), so the server can classify
// a visitor along a spectrum with evidence rather than a user-agent guess.
let startTs = 0;
let passiveSignals: VisitorSignals = {};
const interaction = { interacted: false, moves: 0, ttfi: -1 };

/** WebGL unmasked renderer — headless browsers often report SwiftShader/llvmpipe. */
function webglRenderer(): string {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl') || c.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) return 'none';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return String(r || '').slice(0, 80);
  } catch {
    return '';
  }
}

function collectPassiveSignals(): VisitorSignals {
  const s: VisitorSignals = {};
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    s.wd = nav.webdriver === true;
    if (typeof nav.hardwareConcurrency === 'number') s.hc = nav.hardwareConcurrency;
    if (typeof nav.deviceMemory === 'number') s.mem = nav.deviceMemory;
    if (typeof nav.maxTouchPoints === 'number') s.touch = nav.maxTouchPoints;
    if (typeof screen !== 'undefined') s.screen = `${screen.width}x${screen.height}`;
    s.dpr = Math.round((window.devicePixelRatio || 1) * 100) / 100;
    s.webgl = webglRenderer();
    s.langs = Array.isArray(nav.languages) ? nav.languages.length : 0;
    s.finePointer = !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
  } catch {
    /* best-effort */
  }
  return s;
}

function noteInteraction(move: boolean): void {
  if (!interaction.interacted) {
    interaction.interacted = true;
    interaction.ttfi = Math.max(0, Date.now() - startTs);
  }
  if (move && interaction.moves < 255) interaction.moves += 1;
}

/** Lightweight, always-on interaction listeners — flip booleans only, no PII. */
function attachSignalCapture(): void {
  const onMove = () => noteInteraction(true);
  const onAct = () => noteInteraction(false);
  const opts: AddEventListenerOptions = { passive: true, capture: true };
  window.addEventListener('pointermove', onMove, opts);
  window.addEventListener('wheel', onMove, opts);
  window.addEventListener('pointerdown', onAct, opts);
  window.addEventListener('touchstart', onAct, opts);
  window.addEventListener('keydown', onAct, opts);
  window.addEventListener('scroll', onAct, opts);
}

/** Current signal snapshot: stable passive facts + accumulated interaction. */
function currentSignals(): VisitorSignals {
  return {
    ...passiveSignals,
    interacted: interaction.interacted,
    moves: interaction.moves,
    ttfi: interaction.ttfi,
  };
}

function uuid(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function currentPath(): string {
  if (typeof location === 'undefined') return '';
  return location.pathname || '/';
}

/** Parse gclid + utm_* from the landing URL; capture referrer + landing path. */
function readAttribution(): JourneyMeta {
  const m: JourneyMeta = { landingPage: currentPath(), referrer: '' };
  try {
    m.referrer = document.referrer || '';
    const p = new URLSearchParams(location.search);
    const gclid = p.get('gclid');
    if (gclid) m.gclid = gclid.slice(0, 200);
    const utm: Record<string, string> = {};
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
      const v = p.get(k);
      if (v) utm[k.replace('utm_', '')] = v.slice(0, 200);
    }
    if (Object.keys(utm).length) m.utm = utm;
    m.viewport = `${window.innerWidth}x${window.innerHeight}`;
    m.lang = navigator.language || '';
    m.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    /* best-effort */
  }
  return m;
}

/** First-touch: keep the attribution captured on the session's first page. */
function loadOrInitAttribution(): JourneyMeta {
  try {
    const raw = sessionStorage.getItem(ATTR_KEY);
    if (raw) return JSON.parse(raw) as JourneyMeta;
  } catch {
    /* ignore */
  }
  const fresh = readAttribution();
  try {
    sessionStorage.setItem(ATTR_KEY, JSON.stringify(fresh));
  } catch {
    /* ignore */
  }
  return fresh;
}

function getSessionId(): string {
  try {
    let sid = sessionStorage.getItem(SID_KEY);
    if (!sid) {
      sid = uuid();
      sessionStorage.setItem(SID_KEY, sid);
    }
    return sid;
  } catch {
    return uuid();
  }
}

/** Persistent visitor id — created/read ONLY when consent is granted. */
function ensureVisitorId(): string | null {
  if (!consent) return null;
  try {
    let vid = localStorage.getItem(VID_KEY);
    if (!vid) {
      vid = uuid();
      localStorage.setItem(VID_KEY, vid);
    }
    return vid;
  } catch {
    return null;
  }
}

function enqueue(type: JourneyEventType, data?: Record<string, string | number | boolean>): void {
  if (!started) return;
  // Consent gate: only always-on events may fire pre-consent.
  if (!consent && !ALWAYS_ON_EVENTS.has(type)) return;
  buffer.push({ type, ts: Date.now(), seq: seq++, path: currentPath(), data });
  if (buffer.length >= FLUSH_AT) flush();
}

function buildBatch(): JourneyBatch {
  return {
    sessionId,
    visitorId: visitorId ?? undefined,
    consent,
    // Latest signal snapshot travels with every batch so interaction that
    // accrues after the first flush still reaches the classifier.
    meta: { ...meta, signals: currentSignals() },
    events: buffer,
  };
}

function flush(useBeacon = false): void {
  if (!started || buffer.length === 0) return;
  const batch = buildBatch();
  buffer = [];
  const payload = JSON.stringify(batch);
  try {
    if (useBeacon && typeof navigator !== 'undefined' && navigator.sendBeacon) {
      const blob = new Blob([payload], { type: 'application/json' });
      const ok = navigator.sendBeacon(ENDPOINT, blob);
      if (!ok) buffer = batch.events.concat(buffer); // requeue on failure
      return;
    }
    void fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {
      buffer = batch.events.concat(buffer); // requeue on network error
    });
  } catch {
    buffer = batch.events.concat(buffer);
  }
}

// ── Consent-gated capture: click, rage, scroll, form ────────────────────────

function nearestActionable(el: Element | null): Element | null {
  let node: Element | null = el;
  for (let i = 0; node && i < 5; i++) {
    const tag = node.tagName;
    if (
      tag === 'A' ||
      tag === 'BUTTON' ||
      node.getAttribute('role') === 'button' ||
      node.hasAttribute('data-track')
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return el;
}

function onClick(e: MouseEvent): void {
  const target = nearestActionable(e.target as Element | null);
  const data: Record<string, string | number | boolean> = {};
  if (target) {
    data.tag = target.tagName.toLowerCase();
    const text = (target.textContent || '').replace(/\s+/g, ' ').trim();
    if (text) data.text = text.slice(0, MAX_TEXT_LEN);
    const id = target.getAttribute('id');
    if (id) data.id = id.slice(0, MAX_TEXT_LEN);
    const label = target.getAttribute('data-track');
    if (label) data.label = label.slice(0, MAX_TEXT_LEN);
    if (target.tagName === 'A') {
      const href = (target as HTMLAnchorElement).getAttribute('href') || '';
      if (href) data.href = href.slice(0, 200);
    }
  }
  enqueue('click', data);

  // Rage-click detection.
  const now = Date.now();
  recentClicks.push({ t: now, x: e.clientX, y: e.clientY });
  recentClicks = recentClicks.filter((c) => now - c.t <= RAGE_WINDOW_MS);
  if (recentClicks.length >= RAGE_MIN) {
    const first = recentClicks[0];
    const tight = recentClicks.every(
      (c) => Math.abs(c.x - first.x) <= RAGE_RADIUS_PX && Math.abs(c.y - first.y) <= RAGE_RADIUS_PX,
    );
    if (tight) {
      enqueue('rage_click', { count: recentClicks.length, text: (data.text as string) || '' });
      recentClicks = [];
    }
  }
}

function onScroll(): void {
  const doc = document.documentElement;
  const scrollable = doc.scrollHeight - window.innerHeight;
  if (scrollable <= 0) return;
  const pct = Math.min(100, Math.round(((window.scrollY || doc.scrollTop) / scrollable) * 100));
  for (const m of SCROLL_MILESTONES) {
    if (pct >= m && !scrollHit.has(m)) {
      scrollHit.add(m);
      enqueue('scroll', { depth: m });
    }
  }
}

function isFormField(el: Element | null): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  if (!el) return false;
  const t = el.tagName;
  return (t === 'INPUT' || t === 'SELECT' || t === 'TEXTAREA') && !!el.closest('form');
}

function onFocusIn(e: FocusEvent): void {
  const el = e.target as Element | null;
  if (!isFormField(el)) return;
  if (!formStarted) {
    formStarted = true;
    enqueue('form_start');
  }
}

function onFocusOut(e: FocusEvent): void {
  const el = e.target as Element | null;
  if (!isFormField(el)) return;
  const field = (el.getAttribute('name') || el.getAttribute('id') || 'field').slice(0, MAX_TEXT_LEN);
  const filled = 'value' in el ? String((el as HTMLInputElement).value || '').length > 0 : false;
  // Only the field NAME and whether it was filled — never the value.
  interactedFields += 1;
  lastField = field;
  enqueue('form_field', { field, filled });
}

let throttleScroll: ReturnType<typeof setTimeout> | null = null;
function scrollThrottled(): void {
  if (throttleScroll) return;
  throttleScroll = setTimeout(() => {
    throttleScroll = null;
    onScroll();
  }, 250);
}

function attachRichCapture(): void {
  if (detachers.length) return; // already attached
  document.addEventListener('click', onClick, true);
  window.addEventListener('scroll', scrollThrottled, { passive: true });
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
  detachers = [
    () => document.removeEventListener('click', onClick, true),
    () => window.removeEventListener('scroll', scrollThrottled),
    () => document.removeEventListener('focusin', onFocusIn, true),
    () => document.removeEventListener('focusout', onFocusOut, true),
  ];
}

function detachRichCapture(): void {
  detachers.forEach((d) => d());
  detachers = [];
}

function onHide(): void {
  if (consent && interactedFields > 0 && !formSubmitted) {
    enqueue('form_abandon', { fields: interactedFields, lastField });
  }
  flush(true);
}

// ── Public API ──────────────────────────────────────────────────────────────

/** Initialize the tracker once, client-side. Safe to call repeatedly. */
export function initJourney(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  startTs = Date.now();
  consent = getAnalyticsConsent();
  sessionId = getSessionId();
  visitorId = ensureVisitorId();
  meta = loadOrInitAttribution();
  passiveSignals = collectPassiveSignals();
  attachSignalCapture();

  enqueue('session_start');

  if (consent) attachRichCapture();

  // React to consent changes live.
  onConsentChange((granted) => {
    consent = granted;
    if (granted) {
      visitorId = ensureVisitorId();
      attachRichCapture();
    } else {
      visitorId = null;
      detachRichCapture();
    }
  });

  setInterval(() => flush(), FLUSH_INTERVAL_MS);
  window.addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush(true);
  });
}

/** Record a route change (always-on). Resets per-page scroll milestones. */
export function pageView(path?: string): void {
  scrollHit = new Set();
  enqueue('page_view', path ? { to: path } : undefined);
}

/** Mark the lead form as submitted so we don't log a false form_abandon. */
export function markFormSubmitted(): void {
  formSubmitted = true;
  enqueue('form_submit');
  flush();
}

/** Generic escape hatch for explicit events (e.g. form_error). */
export function trackJourney(
  type: JourneyEventType,
  data?: Record<string, string | number | boolean>,
): void {
  enqueue(type, data);
}

/**
 * Attribution to attach to a submitted lead — this is what stitches the story
 * (ad click → session → lead). Flushes the buffer so the session doc exists
 * server-side before the lead references it.
 */
export function getLeadSource(page: string): LeadAttribution {
  const src: LeadAttribution = { page };
  if (meta.utm) src.utm = meta.utm;
  if (sessionId) src.sessionId = sessionId;
  if (visitorId) src.visitorId = visitorId;
  if (meta.gclid) src.gclid = meta.gclid;
  if (meta.referrer) src.referrer = meta.referrer.slice(0, 200);
  if (meta.landingPage) src.landingPage = meta.landingPage;
  flush();
  return src;
}
