/**
 * bots.ts — crawler / automation detection for the first-party journey stream.
 *
 * Why this exists: on 23 Sep 2026 the `sessions` collection held 324 documents,
 * of which 213 were robots — 161 of them AdsBot-Google checking the paused
 * campaign's landing pages. Every figure on the analytics dashboard was diluted
 * roughly threefold, and the visit→lead funnel was being read as 6% when the
 * human number was 11%. Optimising a funnel against a bot-padded denominator is
 * worse than having no numbers at all, so the stream is filtered at the source:
 * /api/events drops a batch whose user-agent matches, and no session document
 * is ever created for it.
 *
 * This is the ONLY definition of "is a bot" in the codebase. The cleanup script
 * (scripts/clean-bot-sessions.mjs) imports the compiled copy of this file rather
 * than keeping its own list, so historical purges and live filtering can never
 * drift apart.
 *
 * Kept deliberately conservative: a missed crawler costs a little noise, but a
 * misclassified homeowner costs a lead we never learn about.
 */

/** Crawlers, previewers, AI fetchers, SEO tools, monitors and HTTP clients. */
const NAMED = new RegExp([
  // Google — AdsBot and AdWords-Express carry no "bot" token of their own.
  'AdsBot', 'Googlebot', 'Google-AdWords', 'Google-InspectionTool', 'GoogleOther',
  'Storebot-Google', 'Mediapartners-Google', 'APIs-Google', 'FeedFetcher-Google',
  'Google Favicon', 'Google-Read-Aloud', 'Google-Site-Verification',
  'Chrome-Lighthouse', 'Lighthouse', 'PageSpeed',
  // Other search engines
  'bingbot', 'BingPreview', 'adidxbot', 'MicrosoftPreview', 'DuckDuckBot',
  'Baiduspider', 'YandexBot', 'Sogou', 'Exabot', 'SeznamBot', 'Qwantify',
  // Social / link unfurlers. "Pinterest/" is slashed so the Pinterest iOS app's
  // in-app browser (a real person) is not caught by it.
  'facebookexternalhit', 'facebookcatalog', 'meta-webindexer', 'Meta-External',
  'Twitterbot', 'LinkedInBot', 'Slackbot', 'Discordbot', 'TelegramBot', 'WhatsApp',
  'redditbot', 'Pinterest/', 'Pinterestbot', 'Embedly', 'Iframely', 'SkypeUriPreview',
  // AI crawlers
  'GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-Web', 'anthropic-ai',
  'PerplexityBot', 'Amazonbot', 'Applebot', 'Bytespider', 'CCBot', 'cohere-ai',
  'Diffbot', 'ImagesiftBot', 'Omgilibot', 'YouBot', 'Timpibot',
  // SEO / competitive-intel crawlers
  'AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'DataForSeoBot', 'BLEXBot',
  'PetalBot', 'Screaming Frog', 'SerpstatBot', 'rogerbot', 'Barkrowler',
  'ZoominfoBot', 'Bytedance',
  // Uptime monitors and synthetic testing
  'UptimeRobot', 'Pingdom', 'StatusCake', 'Site24x7', 'PTST', 'WebPageTest', 'GTmetrix',
  // Headless browsers and automation
  'HeadlessChrome', 'PhantomJS', 'Puppeteer', 'Playwright',
  // Raw HTTP clients
  'curl/', 'Wget', 'python-requests', 'python-urllib', 'aiohttp', 'httpx',
  'Go-http-client', 'okhttp', 'axios', 'node-fetch', 'libwww-perl', 'Java/',
  'Apache-HttpClient', 'Scrapy', 'masscan', 'zgrab',
].map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');

/**
 * Anything self-identifying as a bot/crawler/spider that the list above misses.
 * Written with boundaries so it cannot fire on an ordinary token — "Ubuntu",
 * "robots" in a path, or a product name that merely contains the letters.
 */
const GENERIC = /(^|[^a-z])(bot|crawler|spider|crawl)([^a-z]|$)|(bot|crawler|spider)[/;)\]]|[-_](bot|crawler|spider)/i;

/**
 * Impossible browser fingerprints — a spoofed UA, i.e. a scraper trying to look
 * like a person. Legacy Edge (EdgeHTML) used the `Edge/` token and topped out at
 * version 18; Chromium Edge uses `Edg/`. A string claiming Chrome 125 *and*
 * Edge 12 was assembled by hand and never came out of a browser. Twenty-one
 * sessions in the collection matched exactly this shape.
 *
 * Narrow by design. If a real visitor is ever caught here, delete this rule —
 * it is the only heuristic in the file, everything above is self-declared.
 */
const SPOOFED = /Chrome\/\d{3,}[\d.]*\s+Safari\/537\.36\s+Edge\/1[0-8]\./i;

/**
 * Returns a short reason string when the user-agent is not a human browser,
 * or null when it looks like a real visitor. An absent UA counts as a bot:
 * every browser sends one, and our own beacon always carries it.
 */
export function botReason(ua: string | null | undefined): string | null {
  if (!ua || !ua.trim()) return 'no-user-agent';
  const named = NAMED.exec(ua);
  if (named) return named[0].replace(/\/$/, '');
  if (GENERIC.test(ua)) return 'self-declared-bot';
  if (SPOOFED.test(ua)) return 'spoofed-user-agent';
  return null;
}

export function isBot(ua: string | null | undefined): boolean {
  return botReason(ua) !== null;
}

/**
 * Serviceable countries. Red Brush matches homeowners with painters in the
 * greater Sacramento area (US-only for now; it may later expand within the US).
 * A visit from outside this set is effectively never a customer, so for the
 * analytics "real local demand" view it is treated like a crawler: still stored,
 * just flagged so the dashboard's humans-only filter excludes it.
 *
 * This is NOT literally automation detection — it is traffic-quality filtering.
 * Only applied when a country is actually known: an absent/unknown geo is left
 * unflagged (many legitimate requests carry no country header), and a session
 * that converts to a lead is forced back to human elsewhere, so a real
 * homeowner on a foreign VPN can never lose a lead to this rule.
 */
export const ALLOWED_COUNTRIES = new Set(['US']);

/** 'geo-out-of-area' when the country is known and not serviceable, else null. */
export function outOfAreaReason(geo: string | null | undefined): string | null {
  if (!geo || !geo.trim()) return null; // unknown country → don't guess
  return ALLOWED_COUNTRIES.has(geo.trim().toUpperCase()) ? null : 'geo-out-of-area';
}

/**
 * Visitor classification along a spectrum, from the user-agent plus in-page
 * signals (see VisitorSignals). Deliberately CONSERVATIVE about calling
 * something a bot: only a named crawler UA or navigator.webdriver (which
 * automation frameworks set, and which real browsers never do) mark isBot.
 * Everything else is LABELLED, never hidden — an engaged human when real
 * interaction was observed, otherwise 'passive-unknown' (could be a human who
 * didn't move yet, or a quiet headless client; the stored signals let a person
 * judge). Geography is handled separately (outOfAreaReason) and never sets
 * isBot, so a real but out-of-area visitor is filtered, not erased.
 */
export interface ClassifierSignals {
  wd?: boolean;
  interacted?: boolean;
  webgl?: string;
  finePointer?: boolean;
  langs?: number;
}

/** 'webdriver' when the client is under browser automation, else null. */
export function isAutomation(s: ClassifierSignals | null | undefined): string | null {
  return s && s.wd === true ? 'webdriver' : null;
}

export interface Classification {
  /** verified-crawler | automation | engaged-human | passive-unknown */
  visitorClass: string;
  /** true ONLY for confirmed crawler/automation — never for geo or "quiet". */
  isBot: boolean;
  botReason: string | null;
}

export function classifyVisitor(input: {
  ua: string | null | undefined;
  signals: ClassifierSignals | null | undefined;
}): Classification {
  const crawler = botReason(input.ua);
  if (crawler) return { visitorClass: 'verified-crawler', isBot: true, botReason: crawler };
  const auto = isAutomation(input.signals);
  if (auto) return { visitorClass: 'automation', isBot: true, botReason: auto };
  if (input.signals && input.signals.interacted === true) {
    return { visitorClass: 'engaged-human', isBot: false, botReason: null };
  }
  return { visitorClass: 'passive-unknown', isBot: false, botReason: null };
}
