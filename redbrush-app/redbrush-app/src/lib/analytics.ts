import { getAnalyticsConsent } from './analytics-consent';

/**
 * GA4 wrapper (requirements A-FUN-04, G-08).
 *
 * gtag.js is injected by CookieBanner only after consent (Consent Mode v2
 * baseline: everything denied until the visitor accepts). Events fired
 * before consent/load are silently dropped — no queueing of personal data.
 *
 * VITE_GA4_MEASUREMENT_ID selects the stream: unset in dev, the test
 * stream on Phase A/B preview channels, the production stream at cutover.
 */

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    pintrk?: ((...args: unknown[]) => void) & { queue?: unknown[]; version?: string };
    uetq?: unknown[];
    UET?: new (o: unknown) => unknown;
  }
}

export const GA4_ID: string | undefined = import.meta.env.VITE_GA4_MEASUREMENT_ID;

/**
 * Google Ads conversion tag. Loaded on the same gtag instance as GA4 (after
 * consent) so paid-search leads can be measured. The account never changes,
 * so this is a constant rather than an env var.
 */
export const ADS_ID = 'AW-18466399102';

/**
 * send_to for the "Submit lead form" conversion action (from the Google Ads
 * event snippet). Fired once per real, server-confirmed lead — see
 * trackLeadConversion below.
 */
const LEAD_CONVERSION_SEND_TO = 'AW-18466399102/2DEKCN7DpIAdEP7Gu-VE';

/**
 * Pinterest Tag. Measures conversions from Pinterest (paid and, where
 * attributable, organic pins). Loaded on the same consent gate as GA4 and the
 * Google Ads tag — never before the visitor accepts the cookie banner.
 */
export const PINTEREST_TAG_ID = '2612843428354';

/**
 * Microsoft Advertising (Bing) UET tag. Measures conversions from the Bing
 * campaign (imported from Google Ads). Loaded on the same consent gate as GA4,
 * the Google Ads tag and Pinterest — never before the visitor accepts the
 * cookie banner. No homeowner PII is sent (enhanced conversions is off), so
 * this is a first-party measurement cookie only.
 */
export const UET_TAG_ID = '97273832';

/** Idempotently inject gtag.js. Call only after the visitor consents. */
export function loadGA4(): void {
  if (!GA4_ID || typeof document === 'undefined' || window.gtag) return;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag(...args: unknown[]) {
    window.dataLayer!.push(args);
  };
  window.gtag('js', new Date());
  window.gtag('consent', 'default', {
    // Granted so Google can OBSERVE (not model) conversions from our own ad
    // clicks — a first-party measurement cookie only. No homeowner PII is sent
    // and no remarketing audiences are built (see the two denied signals below).
    ad_storage: 'granted',
    // Denied: we never send homeowner personal data (email/phone) to Google.
    // This keeps enhanced conversions OFF and honors "we don't share your data."
    ad_user_data: 'denied',
    // Denied: no remarketing / audience lists — honors "no lists, no behavioral targeting."
    ad_personalization: 'denied',
    analytics_storage: 'granted', // only ever called post-consent
  });
  window.gtag('config', GA4_ID, { anonymize_ip: true });
  window.gtag('config', ADS_ID);
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${GA4_ID}`;
  document.head.appendChild(s);
}

/**
 * Idempotently inject the Pinterest Tag. Call only after the visitor consents.
 * No user-provided data (enhanced match) is sent — measurement only.
 */
export function loadPinterestTag(): void {
  if (typeof document === 'undefined' || window.pintrk) return;
  const pintrk = function (...args: unknown[]) {
    pintrk.queue.push(args);
  } as ((...args: unknown[]) => void) & { queue: unknown[]; version: string };
  pintrk.queue = [];
  pintrk.version = '3.0';
  window.pintrk = pintrk;

  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://s.pinimg.com/ct/core.js';
  document.head.appendChild(s);

  window.pintrk('load', PINTEREST_TAG_ID);
  window.pintrk('page');
}

/**
 * Idempotently inject the Microsoft Advertising UET tag. Call only after the
 * visitor consents. enableAutoSpaTracking fires a pageLoad on every SPA route
 * change, so the /thank-you destination goal registers conversions without a
 * custom event; trackLeadConversion also pushes an explicit event for
 * robustness.
 */
export function loadUET(): void {
  if (typeof document === 'undefined' || window.uetq) return;
  window.uetq = window.uetq || [];
  const n = document.createElement('script');
  n.src = 'https://bat.bing.net/bat.js';
  n.async = true;
  n.onload = () => {
    const o = { ti: UET_TAG_ID, enableAutoSpaTracking: true };
    window.UET && (window.uetq = new (window.UET as new (o: unknown) => unknown)(o) as unknown as unknown[]);
    (window.uetq as unknown[]).push('pageLoad');
  };
  document.head.appendChild(n);
}

/**
 * Single entry point for every consent-gated tag. CookieBanner calls this once
 * the visitor accepts; adding a platform means adding a loader here, not
 * touching the banner.
 */
export function loadAnalytics(): void {
  loadGA4();
  loadPinterestTag();
  loadUET();
}

export type FunnelEvent =
  | 'funnel_type'      // a project-type button was tapped (opens the quote overlay)
  | 'funnel_step_1'
  | 'funnel_step_2'
  | 'funnel_step_3'
  | 'funnel_complete'
  | 'form_start'
  | 'form_error';

export function trackEvent(name: FunnelEvent, params?: Record<string, string | number>): void {
  if (typeof window === 'undefined') return;
  if (!getAnalyticsConsent() || !window.gtag) return;
  window.gtag('event', name, params ?? {});
}

/**
 * Fires the Google Ads "Submit lead form" conversion. Call ONLY on a real,
 * server-confirmed lead (never on the honeypot/bot path). Gated on analytics
 * consent and a loaded gtag, exactly like trackEvent, so nothing fires before
 * the visitor accepts the cookie banner.
 */
export function trackLeadConversion(): void {
  if (typeof window === 'undefined') return;
  // The dev server (`npm run dev`) answers quote submissions with a fake
  // /api/leads that creates no lead. Without this guard, every test run there
  // would still report a conversion to Google Ads and Pinterest.
  if (import.meta.env.DEV) return;
  if (!getAnalyticsConsent()) return;
  if (window.gtag) {
    window.gtag('event', 'conversion', {
      send_to: LEAD_CONVERSION_SEND_TO,
      value: 1.0,
      currency: 'USD',
    });
  }
  if (window.pintrk) {
    window.pintrk('track', 'lead', { value: 1.0, currency: 'USD' });
  }
  // Microsoft Advertising (Bing). The /thank-you destination goal also fires
  // via SPA auto-tracking; this explicit event is a redundant, harmless signal.
  // After bat.js loads, window.uetq is a UET instance (not a plain array) that
  // still exposes .push, so probe for the method rather than Array.isArray.
  const uetq = window.uetq as { push?: (...a: unknown[]) => void } | undefined;
  if (uetq && typeof uetq.push === 'function') {
    uetq.push('event', 'submit_lead_form', { revenue_value: 1.0, currency: 'USD' });
  }
}
