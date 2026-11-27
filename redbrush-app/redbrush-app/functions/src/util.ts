import { createHash } from 'node:crypto';

/** HTML-escape a value before interpolating it into an email body (audit H3). */
export function escapeHtml(input: unknown): string {
  const s = String(input ?? '');
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Strip CR/LF (and collapse whitespace) from any value bound to an email
 *  header line such as the subject (prevents header injection). */
export function headerSafe(input: unknown): string {
  return String(input ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
}

/** Sanitize a value for a single-line SMS: no newlines, trimmed, length-capped. */
export function smsSafe(input: unknown, max = 40): string {
  const s = String(input ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

const headerValue = (v: unknown): string =>
  (Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '').trim();

export interface ClientAddress {
  /** Best estimate of the visitor's IP. Use for per-visitor rate limits. */
  ip: string;
  /** The address that actually connected to Cloud Run (cannot be forged).
   *  Behind Firebase Hosting this is a shared CDN edge; on a direct hit to the
   *  function URL it is the caller itself. Use for a coarse backstop limit. */
  edge: string;
}

/**
 * Where a request came from, without trusting anything the client can forge
 * (review finding H1).
 *
 *  - X-Forwarded-For: the FIRST entry is whatever the client sent, so it is
 *    never used. Cloud Run appends the connecting peer as the LAST entry; that
 *    one is real (the CDN edge behind Firebase Hosting, else the caller).
 *  - Fastly-Client-IP: Firebase Hosting serves through Fastly, which sets this
 *    to the visitor's address. A caller that skips Hosting and hits the
 *    function URL directly can send its own value, which is why `edge` exists
 *    as a second, unforgeable limit.
 */
export function clientAddress(headers: Record<string, unknown>, fallback?: string): ClientAddress {
  const hops = headerValue(headers['x-forwarded-for']).split(',').map((h) => h.trim()).filter(Boolean);
  const edge = hops[hops.length - 1] || (fallback ?? '').trim() || 'unknown';
  const fastly = headerValue(headers['fastly-client-ip']);
  return { ip: fastly || edge, edge };
}

/** Visitor IP for rate limiting (see clientAddress). */
export function clientIp(headers: Record<string, unknown>, fallback?: string): string {
  return clientAddress(headers, fallback).ip;
}

/** Hash an IP so it can be used as a doc id without storing raw PII. */
export function hashIp(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 32);
}
