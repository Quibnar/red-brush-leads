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

/** Extract the client IP from behind Firebase Hosting / the load balancer. */
export function clientIp(headers: Record<string, unknown>, fallback?: string): string {
  const xff = headers['x-forwarded-for'];
  const raw = Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff : '';
  const first = raw.split(',')[0]?.trim();
  return first || fallback || 'unknown';
}

/** Hash an IP so it can be used as a doc id without storing raw PII. */
export function hashIp(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 32);
}
