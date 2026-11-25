// Red Brush Admin Dashboard — shared visitor-journey view helpers.
//
// Reads the first-party `sessions` collection (+ each session's `events`
// subcollection) written by /api/events. All data is our own Firestore — no
// third-party analytics vendor is involved. Imported by analytics.js (traffic
// section) and leads.js (the journey panel on a lead).
import { db } from './firebase-init.js';
import {
  collection, doc, getDoc, getDocs, query, orderBy,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

export function esc(s) {
  const d = document.createElement('div');
  d.textContent = s == null ? '' : String(s);
  return d.innerHTML;
}

/** Human-readable acquisition source from a session's attribution. */
export function sourceLabel(s) {
  if (s.gclid) return { label: 'Google Ads', detail: s.utm && s.utm.campaign };
  if (s.utm && s.utm.source) return { label: s.utm.source, detail: s.utm.medium };
  if (s.referrer) {
    try {
      return { label: new URL(s.referrer).hostname.replace(/^www\./, '') };
    } catch (_) {
      return { label: 'Referral' };
    }
  }
  return { label: 'Direct' };
}

/** Coarse device summary from the server-captured user-agent. */
export function deviceLabel(ua) {
  if (!ua) return 'Unknown device';
  const mobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  let browser = 'Browser';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua)) browser = 'Safari';
  return (mobile ? 'Mobile' : 'Desktop') + ' · ' + browser;
}

/** ISO string (preferred) or Firestore Timestamp → Date, else null. */
export function sessionTime(iso, ts) {
  if (iso) { const d = new Date(iso); if (!isNaN(d)) return d; }
  if (ts && typeof ts.toDate === 'function') return ts.toDate();
  return null;
}

/** One-line, non-PII description of an event for the timeline. */
export function describeEvent(e) {
  const d = e.data || {};
  switch (e.type) {
    case 'session_start': return 'Session started';
    case 'page_view': return 'Viewed ' + (d.to || e.path);
    case 'click': return 'Clicked “' + (d.text || d.label || d.href || d.tag || 'element') + '”';
    case 'rage_click': return 'Rage click ×' + (d.count || 0) + (d.text ? ' on “' + d.text + '”' : '');
    case 'scroll': return 'Scrolled ' + (d.depth || 0) + '%';
    case 'form_start': return 'Started the quote form';
    case 'form_field': return 'Field “' + (d.field || 'field') + '” ' + (d.filled ? 'filled' : 'left empty');
    case 'form_abandon': return 'Abandoned form (' + (d.fields || 0) + ' field' + (Number(d.fields) === 1 ? '' : 's') + (d.lastField ? ', last: ' + d.lastField : '') + ')';
    case 'form_submit': return 'Submitted the quote form';
    case 'form_error': return 'Form error (' + (d.kind || 'unknown') + ')';
    default: return e.type;
  }
}

/** Severity class for the timeline dot (red = friction, green = success). */
function dotClass(type) {
  if (type === 'rage_click' || type === 'form_error') return 'jr-friction';
  if (type === 'form_submit') return 'jr-good';
  if (type === 'page_view') return 'jr-nav';
  if (type === 'form_start' || type === 'form_field' || type === 'form_abandon') return 'jr-form';
  return 'jr-default';
}

/** Render an array of events (assumed seq-ordered) as a timeline HTML string. */
export function timelineHtml(events) {
  if (!events || events.length === 0) {
    return '<div class="an-empty">No events recorded for this session.</div>';
  }
  return '<ul class="jr-timeline">' + events.map((e) => {
    const t = new Date(e.ts);
    const time = isNaN(t) ? '' : t.toLocaleTimeString();
    return '<li class="jr-row">' +
      '<span class="jr-dot ' + dotClass(e.type) + '"></span>' +
      '<div class="jr-cell">' +
        '<div class="jr-text">' + esc(describeEvent(e)) + '</div>' +
        '<div class="jr-meta">' + esc(time) + (e.path ? ' · ' + esc(e.path) : '') + '</div>' +
      '</div></li>';
  }).join('') + '</ul>';
}

export async function fetchSession(id) {
  const snap = await getDoc(doc(db, 'sessions', id));
  return snap.exists() ? Object.assign({ id: snap.id }, snap.data()) : null;
}

export async function fetchSessionEvents(id) {
  const q = query(collection(db, 'sessions', id, 'events'), orderBy('seq', 'asc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => Object.assign({ id: d.id }, d.data()));
}
