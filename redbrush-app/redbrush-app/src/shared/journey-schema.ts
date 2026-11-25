/**
 * Journey analytics — shared types (requirement: first-party visitor stories).
 *
 * The visitor-story pipeline is 100% first-party: events are collected in the
 * browser and POSTed to /api/events on our own Cloud Function, which writes them
 * to our own Firestore project. No third-party vendor ever receives a copy — this
 * is the Red Brush customer promise ("your info is never resold").
 *
 * Two-tier capture (the "middle path"):
 *  - ALWAYS-ON (safe default, no consent needed): session_start + page_view +
 *    first-party attribution (gclid/UTM). Uses an EPHEMERAL per-tab session id
 *    (sessionStorage), never a persistent cross-visit identifier.
 *  - CONSENT-GATED (cookies accepted): the full clickstream — click, rage_click,
 *    scroll, and form_* interaction events — plus a persistent visitorId
 *    (localStorage) that stitches sessions across visits.
 *
 * This module is the single source of truth for the event shape shared by the
 * client tracker (src/lib/journey.ts) and, mirrored, the server validator
 * (functions/src/events.ts). Keep the two in sync (same pattern as lead-schema).
 */

export const EVENT_TYPES = [
  'session_start',
  'page_view',
  'click',
  'rage_click',
  'scroll',
  'form_start',
  'form_field',
  'form_abandon',
  'form_submit',
  'form_error',
] as const;

export type JourneyEventType = (typeof EVENT_TYPES)[number];

/** Which event types are allowed WITHOUT analytics consent (always-on tier). */
export const ALWAYS_ON_EVENTS: ReadonlySet<JourneyEventType> = new Set<JourneyEventType>([
  'session_start',
  'page_view',
]);

/** A single captured interaction. `data` never contains input values or PII. */
export interface JourneyEvent {
  type: JourneyEventType;
  /** Client epoch ms at capture time. */
  ts: number;
  /** Monotonic per-session sequence number (dedupe + ordering). */
  seq: number;
  /** Route path at capture time (no query string — stripped client-side). */
  path: string;
  /** Event-specific, non-PII detail (element text is truncated, no field values). */
  data?: Record<string, string | number | boolean>;
}

/**
 * Human-vs-machine signals, collected first-party in the browser. These exist so
 * the server can classify a visitor along a SPECTRUM (engaged human → automated
 * agent → crawler) with evidence, instead of a blunt user-agent guess. None of
 * these are PII; they are coarse capability + interaction facts. `webdriver` and
 * real interaction are the strongest tells — automation frameworks (Playwright,
 * Puppeteer, Selenium, most agent browsers) set navigator.webdriver, and genuine
 * humans produce pointer/touch/scroll/key events that headless clients rarely do.
 */
export interface VisitorSignals {
  /** navigator.webdriver — true under browser automation. */
  wd?: boolean;
  /** navigator.hardwareConcurrency. */
  hc?: number;
  /** navigator.deviceMemory (GB). */
  mem?: number;
  /** navigator.maxTouchPoints. */
  touch?: number;
  /** "WxH" from screen. */
  screen?: string;
  /** devicePixelRatio. */
  dpr?: number;
  /** WebGL unmasked renderer, truncated — headless often reports SwiftShader/llvmpipe. */
  webgl?: string;
  /** navigator.languages length (headless often 0–1). */
  langs?: number;
  /** matchMedia('(pointer:fine)') — a real mouse-class pointer is present. */
  finePointer?: boolean;
  /** Any genuine pointer/touch/scroll/keyboard/click fired this session. */
  interacted?: boolean;
  /** Count of pointer-move samples (capped) — humans move the cursor. */
  moves?: number;
  /** Time to first interaction in ms (-1 if none yet). */
  ttfi?: number;
}

/** First-touch attribution + coarse environment, sent once per batch envelope. */
export interface JourneyMeta {
  landingPage: string;
  referrer: string;
  gclid?: string;
  utm?: Record<string, string>;
  viewport?: string;
  lang?: string;
  tz?: string;
  /** Human-vs-machine evidence; updated as interaction accrues (latest sent each batch). */
  signals?: VisitorSignals;
}

/** The POST /api/events request body. */
export interface JourneyBatch {
  sessionId: string;
  /** Present only after analytics consent (persistent cross-visit id). */
  visitorId?: string;
  consent: boolean;
  meta: JourneyMeta;
  events: JourneyEvent[];
}

/** Attribution attached to a lead so the story stitches click → session → lead. */
export interface LeadAttribution {
  page?: string;
  utm?: Record<string, string>;
  sessionId?: string;
  visitorId?: string;
  gclid?: string;
  referrer?: string;
  landingPage?: string;
}

/** Max events accepted in one batch (server rejects larger). */
export const MAX_EVENTS_PER_BATCH = 50;
/** Truncate captured element text to this many chars. */
export const MAX_TEXT_LEN = 80;
/** Scroll-depth milestones (percent) emitted at most once each per page. */
export const SCROLL_MILESTONES = [25, 50, 75, 100] as const;
