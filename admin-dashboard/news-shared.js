// news-shared.js — small helpers shared by the News page modules
// (news.js, news-assistant.js, news-publishing.js, news-ideas.js).
import { functions } from './firebase-init.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';

// Claude with web search can take a while; the functions allow up to 9 minutes.
export const assistantCall = httpsCallable(functions, 'newsAssistant', { timeout: 540000 });
export const schedulerCall = httpsCallable(functions, 'newsScheduler', { timeout: 60000 });

export const $ = (id) => document.getElementById(id);

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Lazy-load the markdown renderer on first use, so a CDN hiccup never breaks the page.
let _md = null;
export async function ensureMd() {
  if (_md) return _md;
  const [mk, dp] = await Promise.all([
    import('https://cdn.jsdelivr.net/npm/marked@12.0.2/lib/marked.esm.js'),
    import('https://cdn.jsdelivr.net/npm/dompurify@3.1.6/dist/purify.es.mjs'),
  ]);
  _md = { marked: mk.marked, DOMPurify: dp.default };
  return _md;
}
export async function mdToHtml(text) {
  try {
    const { marked, DOMPurify } = await ensureMd();
    const html = DOMPurify.sanitize(marked.parse(text || '', { async: false }));
    return html.replace(/<a /g, '<a target="_blank" rel="noopener" ');
  } catch {
    return esc(text).replace(/\n/g, '<br>');
  }
}

export const SCHEDULE_TZ = 'America/Los_Angeles';

/** "Tue, Oct 27, 9:00 AM" in the publishing time zone. */
export function fmtSlot(iso, tz = SCHEDULE_TZ) {
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return d.toLocaleString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
export function fmtDay(iso, tz = SCHEDULE_TZ) {
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleDateString('en-US', { timeZone: tz, month: 'short', day: 'numeric' });
}
export function fmtWhen(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Turn a callable error into a sentence for the person. */
export function friendly(err) {
  const msg = (err && err.message) || 'Something went wrong.';
  if (/ANTHROPIC_API_KEY|api key/i.test(msg)) return 'The assistant isn’t configured yet (Anthropic API key).';
  if (/permission|unauth|Admin access|Sign in/i.test(msg)) return 'You need admin access for this.';
  if (/rate limit|exhausted/i.test(msg)) return 'Claude is busy — wait a moment and try again.';
  if (/deadline|timeout/i.test(msg)) return 'That took too long. Try a smaller request.';
  if (/not-found|NOT_FOUND/.test(msg) && /function/i.test(msg)) return 'The assistant function isn’t deployed yet.';
  return msg.replace(/^FirebaseError:\s*/, '');
}

/** The publishing state of an article, for pills and the Publishing card. */
export function pubState(a) {
  if (!a) return { key: 'draft', label: 'Draft' };
  if (a.status === 'published') return { key: 'published', label: 'Published' };
  if (a.approval && a.scheduledForISO) return { key: 'scheduled', label: 'Scheduled', when: a.scheduledForISO };
  if (a.approval) return { key: 'approved', label: 'Approved' };
  if (a.publishBlocked) return { key: 'held', label: 'Held back' };
  return { key: 'draft', label: 'Draft' };
}
