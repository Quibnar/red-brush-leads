// analytics.js — Analytics page. First-party lead + visitor analytics, straight
// from our own Firestore. No third-party analytics vendor is involved.
//
// Two rules this file exists to enforce:
//
//  1. ONE date range scopes the whole page (see range.js). Every tile, chart and
//     table below the filter row reads the same slice, so the two halves of the
//     page can never disagree again.
//  2. TOTALS ARE COUNTED ON THE SERVER (getCountFromServer). They are never
//     derived from a capped stream of documents. That was the old bug: the
//     visitor tiles counted a `limit(250)` array, so they froze at 250 while the
//     real total kept climbing. Anything that IS drawn from a capped sample says
//     so on screen.
import { whenAdmin } from './auth-gate.js';
import { db } from './firebase-init.js';
import {
  collection, query, orderBy, onSnapshot, limit, where, getDocs, getCountFromServer,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { sourceLabel, timelineHtml, fetchSessionEvents } from './journeys-view.js';
import {
  rangeStart, rangeLabel, mountRangePicker, onRangeChange,
  includeBots, trafficLabel, mountBotToggle, classVisible,
} from './range.js';
import { initTimeline, setTimelineData } from './timeline.js';

const PROJECT_TYPE_LABELS = {
  interior: 'Interior', exterior: 'Exterior', 'interior-exterior': 'Interior + Exterior',
  cabinets: 'Cabinets', 'deck-fence': 'Deck / Fence', commercial: 'Commercial', other: 'Other',
};
const LEAD_STATUSES = ['new', 'contacted', 'reached', 'quoted', 'won', 'lost'];
const STATUS_LABELS = { new: 'New', contacted: 'Contacted', reached: 'Reached', quoted: 'Quoted', won: 'Won', lost: 'Lost' };
const STATUS_COLORS = { new: '#2f6fd6', contacted: '#c07a00', reached: '#0e8a9a', quoted: '#7a3fce', won: '#2f7a3d', lost: '#8a8078' };

const RECENT_LIMIT = 250;   // live feed only — never a source of totals
const HISTORY_CAP = 10000;  // safety valve on the one-shot history read

function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }

function tsToDate(iso, ts) {
  if (iso) { const d = new Date(iso); if (!isNaN(d)) return d; }
  if (ts && typeof ts.toDate === 'function') return ts.toDate();
  return null;
}
function leadDate(l) { return tsToDate(l.createdAtISO, l.createdAt); }
// ONE timestamp rule for the whole page: a session is dated by when it was LAST
// active. That is the field every server-side count filters on (lastSeenAt),
// so the chart, the tiles and the funnel all include exactly the same visits.
// (Dating the chart by first-seen made it disagree with the tiles at the edge
// of the range — 83 vs 82 for the last 30 days — because some visits span days.)
function sessionDate(s) { return tsToDate(s.lastSeenAtISO || s.firstSeenAtISO, s.lastSeenAt || s.firstSeenAt); }

function inRange(d) { const since = rangeStart(); return !!d && (!since || d >= since); }

// ── state ────────────────────────────────────────────────────────────────────
let LEADS = [];                    // every lead (there are few; all-time is cheap)
let SESSIONS = [];                 // most recent RECENT_LIMIT sessions (live)
const SESSION_TIMES = new Map();   // id -> { t: Date, bot: true|false|undefined, pages: number }, full history + live merge
let COUNTS = null;
let COUNTS_ERR = '';
const jExpanded = {};
const jEvents = {};

// ═══ boot ════════════════════════════════════════════════════════════════════
whenAdmin.then(() => {
  mountRangePicker('page-range');
  mountBotToggle('page-bots');
  initTimeline({ rangeStart: rangeStart, rangeLabel: () => rangeLabel() + ' \u00b7 ' + trafficLabel() });

  // Either filter changed: every section re-renders against the same slice.
  onRangeChange(() => {
    renderLeads();
    pushTimeline();
    renderStream();
    refreshCounts();
  });

  // Leads — small collection, streamed whole.
  onSnapshot(query(collection(db, 'leads'), orderBy('createdAt', 'desc')), (snap) => {
    LEADS = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderLeads();
    pushTimeline();
  }, (err) => {
    document.getElementById('an-metrics').innerHTML =
      '<div class="an-empty">Could not load lead data: ' + esc(err.message) + '</div>';
  });

  // Sessions — three separate jobs, deliberately kept apart:
  //   · server counts  -> the tiles and the funnel (true totals, no ceiling)
  //   · one-shot history -> the timeline card (needs every timestamp, not 250)
  //   · live stream    -> Recent journeys, sources, landing pages
  refreshCounts();
  loadSessionHistory();

  onSnapshot(query(collection(db, 'sessions'), orderBy('lastSeenAt', 'desc'), limit(RECENT_LIMIT)), (snap) => {
    SESSIONS = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    // Merge the live head onto the history so the timeline stays current
    // without ever re-reading the archive.
    SESSIONS.forEach((s) => { const d = sessionDate(s); if (d) SESSION_TIMES.set(s.id, { t: d, bot: s.isBot, cls: sessionCategory(s), pages: Number(s.pageCount) || 0 }); });
    renderStream();
    pushTimeline();
    scheduleCountRefresh();
  }, (err) => {
    SESSIONS = [];
    renderStream();
    const el = document.getElementById('recent-journeys');
    if (el) el.innerHTML = '<div class="an-empty">Could not load the live visit feed: ' + esc(err.message) + '</div>';
  });
});

// ═══ leads ═══════════════════════════════════════════════════════════════════
function scopedLeads() { return LEADS.filter((l) => inRange(leadDate(l))); }

function renderLeads() {
  const leads = scopedLeads();
  renderLeadMetrics(leads);
  renderByType(leads);
  renderByStatus(leads);
  renderByRegion(leads);
}

/** Median minutes from lead arrival to our first response, or null. */
function medianResponseMinutes(leads) {
  const mins = [];
  leads.forEach((l) => {
    const a = leadDate(l);
    const b = tsToDate(l.firstResponseAtISO, l.firstResponseAt);
    if (a && b && b > a) mins.push((b - a) / 60000);
  });
  if (!mins.length) return null;
  mins.sort((x, y) => x - y);
  const m = Math.floor(mins.length / 2);
  return mins.length % 2 ? mins[m] : (mins[m - 1] + mins[m]) / 2;
}

function fmtMinutes(m) {
  if (m == null) return '—';
  if (m < 60) return Math.round(m) + 'm';
  if (m < 1440) return Math.round(m / 60 * 10) / 10 + 'h';
  return Math.round(m / 1440 * 10) / 10 + 'd';
}

function renderLeadMetrics(leads) {
  let open = 0, won = 0, lost = 0;
  leads.forEach((l) => {
    if (l.status === 'new' || l.status === 'contacted' || l.status === 'reached' || l.status === 'quoted') open++;
    if (l.status === 'won') won++;
    if (l.status === 'lost') lost++;
  });
  const decided = won + lost;
  const tiles = [
    ['Leads', leads.length],
    ['Open', open],
    ['Won', won],
    ['Win rate', decided ? Math.round((won / decided) * 100) + '%' : '—'],
    ['Median response', fmtMinutes(medianResponseMinutes(leads))],
  ];
  document.getElementById('an-metrics').innerHTML = tiles.map(
    (t) => '<div class="an-metric"><div class="num">' + t[1] + '</div><div class="lbl">' + t[0] + '</div></div>'
  ).join('');
}

function hbars(rows, colorFn) {
  if (!rows.length) return '<div class="an-empty">No data in this range.</div>';
  const max = Math.max.apply(null, [1].concat(rows.map((r) => r.value)));
  return rows.map((r) => {
    const w = Math.round((r.value / max) * 100);
    const color = colorFn ? colorFn(r) : 'var(--rb-red)';
    return '<div class="hbar-row">' +
      '<div class="hbar-label" title="' + esc(r.label) + '">' + esc(r.label) + '</div>' +
      '<div class="hbar-track"><div class="hbar-fill" style="width:' + w + '%;background:' + color + '"></div></div>' +
      '<div class="hbar-val">' + r.value + '</div></div>';
  }).join('');
}

function renderByType(leads) {
  const counts = {};
  leads.forEach((l) => { counts[l.projectType] = (counts[l.projectType] || 0) + 1; });
  const rows = Object.keys(counts)
    .map((k) => ({ label: PROJECT_TYPE_LABELS[k] || k, value: counts[k] }))
    .sort((a, b) => b.value - a.value);
  document.getElementById('chart-type').innerHTML = hbars(rows);
}

function renderByStatus(leads) {
  const counts = {};
  LEAD_STATUSES.forEach((s) => { counts[s] = 0; });
  leads.forEach((l) => { if (l.status in counts) counts[l.status]++; });
  const rows = LEAD_STATUSES.map((s) => ({ label: STATUS_LABELS[s], value: counts[s], status: s }));
  document.getElementById('chart-status').innerHTML =
    leads.length ? hbars(rows, (r) => STATUS_COLORS[r.status]) : '<div class="an-empty">No data in this range.</div>';
}

function renderByRegion(leads) {
  const counts = {};
  leads.forEach((l) => { const z = (l.zipCode || '').trim(); if (z) counts[z] = (counts[z] || 0) + 1; });
  const rows = Object.keys(counts)
    .map((k) => ({ label: k, value: counts[k] }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
  document.getElementById('chart-region').innerHTML = hbars(rows);
}

// ═══ the "Demand over time" card ═════════════════════════════════════════════
// The card needs every timestamp in the range, not the newest 250 — so it gets
// its own one-shot read of the history, merged with the live head above. The
// archive never changes, so this runs once per page load.
async function loadSessionHistory() {
  try {
    const snap = await getDocs(query(collection(db, 'sessions'), orderBy('lastSeenAt', 'desc'), limit(HISTORY_CAP)));
    snap.docs.forEach((d) => {
      const data = d.data();
      const t = sessionDate(data);
      if (t) SESSION_TIMES.set(d.id, { t: t, bot: data.isBot, cls: sessionCategory(data), pages: Number(data.pageCount) || 0 });
    });
  } catch (err) {
    // Non-fatal: the card falls back to whatever the live stream has given us.
    console.warn('[analytics] session history unavailable:', err.message);
  }
  pushTimeline();
}

/**
 * The one rule for "is this session in scope" when bots are excluded: its
 * isBot label must be exactly false. An UNLABELLED session (written before the
 * label existed) is left out too — that matches the server-side counts, which
 * use where('isBot', '==', false) and cannot see unlabelled documents. The
 * labelling banner says when any are left.
 */
// Collapse the fine-grained visitorClass into the three user-facing categories
// the filter controls expose. Legacy docs (no visitorClass) fall back to isBot.
function sessionCategory(s) {
  switch (s.visitorClass) {
    case 'verified-crawler': return 'crawler';
    case 'automation': return 'agent';
    case 'engaged-human':
    case 'passive-unknown': return 'human';
    default:
      if (s.isBot) return s.botReason === 'crawler-sweep' ? 'agent' : 'crawler';
      return 'human';
  }
}
function trafficOk(cat) { return classVisible(cat); }

function pushTimeline() {
  const scoped = Array.from(SESSION_TIMES.values()).filter((v) => trafficOk(v.cls) && inRange(v.t));
  setTimelineData({
    visits: scoped.map((v) => v.t),
    leads: LEADS.map(leadDate).filter((d) => inRange(d)),
    // Navigation view: how many pages each visit viewed (every page view counts,
    // repeats included — the pageCount the events endpoint keeps per session).
    navigation: scoped.map((v) => ({ t: v.t, pages: v.pages })),
  });
}

// ═══ visitor totals (server-counted) ═════════════════════════════════════════
/**
 * Every server-side count the traffic section needs, for the CURRENT filters.
 * Returns a fresh object — it never writes the shared state itself, so a slow
 * response from an older filter setting can be thrown away (see refreshCounts).
 */
async function loadCounts() {
  const col = collection(db, 'sessions');
  const since = rangeStart();
  const humansOnly = !includeBots();
  const inRangeOnly = (...f) => (since ? [...f, where('lastSeenAt', '>=', since)] : f);
  const scoped = (...extra) =>
    query(col, ...inRangeOnly(...(humansOnly ? [where('isBot', '==', false)] : []), ...extra));

  const jobs = {
    total: scoped(),
    ads: scoped(where('gclid', '!=', null)),
    converted: scoped(where('status', '==', 'converted')),
    reached: scoped(where('reachedContact', '==', true)),
    rage: scoped(where('hadRageClick', '==', true)),
    // Bots in the selected range, whichever mode is on — this is what makes the
    // toggle legible: it says how much the switch actually hides or adds.
    botsInRange: query(col, ...inRangeOnly(where('isBot', '==', true))),
    // Labelling health — all-time, unscoped. Non-zero unlabelled means
    // classify-bot-sessions.mjs hasn't been run since the label was added.
    allTime: query(col),
    labelledHuman: query(col, where('isBot', '==', false)),
    labelledBot: query(col, where('isBot', '==', true)),
  };

  const keys = Object.keys(jobs);
  const settled = await Promise.allSettled(keys.map((k) => getCountFromServer(jobs[k])));
  const out = {};
  const failed = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') out[keys[i]] = r.value.data().count;
    else { out[keys[i]] = null; failed.push({ key: keys[i], err: r.reason }); }
  });
  if (out.allTime != null && out.labelledHuman != null && out.labelledBot != null) {
    out.unlabelled = Math.max(0, out.allTime - out.labelledHuman - out.labelledBot);
  }
  let error = '';
  if (failed.length) {
    const indexing = failed.some((f) => f.err && f.err.code === 'failed-precondition');
    error = indexing
      ? 'Some totals are unavailable while Firestore finishes building an index — this clears by itself within a few minutes of a deploy. Figures shown as — are the affected ones.'
      : 'Some totals could not be counted (' + (failed[0].err && (failed[0].err.code || failed[0].err.message)) + '). Figures shown as — are the affected ones.';
    console.warn('[analytics] count failures:', failed.map((f) => f.key + ': ' + (f.err && f.err.message)));
  }
  return { counts: out, error: error };
}

// Filters can change faster than the server answers. Each refresh takes a
// ticket; a response is only applied if no newer refresh has started since, so
// a slow answer for the OLD toggle position can never overwrite the new one.
let countTicket = 0;

async function refreshCounts() {
  const ticket = ++countTicket;
  // Keep the frame: dim the previous figures rather than blanking them, so the
  // tiles don't flash "Counting…" every time a visit lands or a filter flips.
  setCountsLoading(true);
  let result;
  try { result = await loadCounts(); }
  catch (err) { result = { counts: null, error: 'Could not count visitor totals: ' + err.message }; }
  if (ticket !== countTicket) return; // superseded by a newer refresh
  COUNTS = result.counts;
  COUNTS_ERR = result.error;
  setCountsLoading(false);
  renderSessMetrics();
  renderFunnel();
  renderStatusBanner();
  renderBotReadout();
}

function setCountsLoading(on) {
  ['sess-metrics', 'chart-funnel'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('is-refreshing', on && !!COUNTS);
  });
  if (on && !COUNTS) { renderSessMetrics(); renderFunnel(); } // first load only
}

/**
 * The one place problems with the counts are reported — at the TOP of the page,
 * under the filters, where it can't be missed. (Previously a failure left the
 * tiles showing — with the explanation below the fold.)
 */
function renderStatusBanner() {
  const el = document.getElementById('classify-banner');
  if (!el) return;
  const parts = [];
  if (COUNTS_ERR) parts.push(esc(COUNTS_ERR));
  const n = COUNTS && COUNTS.unlabelled;
  if (n) {
    parts.push('<strong>' + n.toLocaleString() + ' of ' + COUNTS.allTime.toLocaleString() +
      ' sessions have no bot/human label yet</strong>, so \u201cHumans only\u201d leaves them out. ' +
      'Run <code>node scripts/classify-bot-sessions.mjs --apply</code> once to label them.');
  }
  el.hidden = parts.length === 0;
  el.innerHTML = parts.join('<br>');
}

/** Next to the toggle: how many bot sessions the switch hides or adds. */
function renderBotReadout() {
  const el = document.getElementById('bot-readout');
  if (!el) return;
  const b = COUNTS && COUNTS.botsInRange;
  if (b == null) { el.textContent = ''; return; }
  const where = rangeLabel() === 'all time' ? 'across all time' : 'in the ' + rangeLabel();
  const n = b.toLocaleString() + ' bot session' + (b === 1 ? '' : 's');
  if (b === 0) el.textContent = 'No bot sessions ' + where + ' \u2014 both settings show the same data.';
  else if (includeBots()) el.textContent = 'Includes ' + n + ' ' + where + '.';
  else el.textContent = n + ' hidden ' + where + '.';
}

// Coalesce bursts of snapshot updates into at most one recount every 30s.
let countTimer = null;
function scheduleCountRefresh() {
  if (countTimer) return;
  countTimer = setTimeout(() => { countTimer = null; refreshCounts(); }, 30000);
}

function num(v) { return v == null ? '—' : v.toLocaleString(); }

function renderSessMetrics() {
  const el = document.getElementById('sess-metrics');
  if (!el) return;
  if (!COUNTS) { el.innerHTML = '<div class="an-empty">' + (COUNTS_ERR ? esc(COUNTS_ERR) : 'Counting visits…') + '</div>'; return; }
  const t = COUNTS.total;
  const c = COUNTS.converted;
  const rate = (t && c != null) ? Math.round((c / t) * 1000) / 10 + '%' : '—';
  const tiles = [
    [includeBots() ? 'All sessions' : 'Human sessions', num(t)],
    ['From Google Ads', num(COUNTS.ads)],
    ['Converted', num(c)],
    ['Conversion rate', rate],
    ['Rage-click visits', num(COUNTS.rage)],
  ];
  el.innerHTML = tiles.map(
    (x) => '<div class="an-metric"><div class="num">' + x[1] + '</div><div class="lbl">' + x[0] + '</div></div>'
  ).join('');
}

function funnelRow(label, value, total, color) {
  const pct = (total && value != null) ? Math.round((value / total) * 100) : 0;
  return '<div class="fn-row">' +
    '<div class="fn-label">' + esc(label) + '</div>' +
    '<div class="fn-track"><div class="fn-fill" style="width:' + pct + '%;background:' + (color || 'var(--rb-red)') + '"></div></div>' +
    '<div class="fn-val">' + num(value) + ' <span class="fn-pct">' + pct + '%</span></div></div>';
}

function renderFunnel() {
  const el = document.getElementById('chart-funnel');
  if (!el) return;
  if (!COUNTS) { el.innerHTML = '<div class="an-empty">Counting visits…</div>'; return; }
  const total = COUNTS.total;
  if (!total) { el.innerHTML = '<div class="an-empty">No visitor data in this range.</div>'; return; }
  el.innerHTML =
    funnelRow('Visited the site', total, total, '#2f6fd6') +
    funnelRow('Reached the contact page', COUNTS.reached, total, '#7a3fce') +
    funnelRow('Became a lead', COUNTS.converted, total, '#2f7a3d') +
    '<p class="fn-note">True totals for ' + esc(rangeLabel()) + ', ' + esc(trafficLabel()) + ', counted across every visit — not a sample. ' +
    'The biggest drop is where to focus: reaching the contact page but not converting points at the form itself; ' +
    'not reaching it points at the pages before it.</p>';
}

// ═══ live stream: sources, landing pages, recent journeys ════════════════════
function isConverted(s) { return s.status === 'converted' || !!s.leadId; }

function renderStream() {
  renderSources();
  renderLanding();
  renderVisitorClass();
  renderRecent();
}

function scopedSessions() {
  return SESSIONS.filter((s) => trafficOk(sessionCategory(s)) && inRange(tsToDate(s.lastSeenAtISO, s.lastSeenAt)));
}

/** Footnote for any chart drawn from the capped live stream. */
function sampleNote(n) {
  const mode = trafficLabel();
  return '<p class="fn-note">' + (SESSIONS.length >= RECENT_LIMIT
    ? 'From the ' + n + ' most recent visits in this range (' + mode + ') — the live feed holds the latest ' + RECENT_LIMIT + '. The tiles and funnel above use full totals.'
    : 'From all ' + n + ' visits in this range (' + mode + ').') + '</p>';
}

function bucketSource(s) {
  if (s.gclid) return 'Google Ads';
  if (s.utm && s.utm.source) return s.utm.source;
  if (s.referrer) { try { return new URL(s.referrer).hostname.replace(/^www\./, ''); } catch (_) { return 'Referral'; } }
  return 'Direct';
}

// Ranked lists show a short top-N by default, with a "Show all" toggle. The
// cut-off used to be a hard .slice(0, 6), which silently hid any page outside
// the top six — /news sat 8th and simply never appeared — and ties at the
// cut-off fell whichever way the object keys happened to iterate.
const TOP_N = 6;
const EXPANDED = {};   // element id -> showing the full list?

function rankedBars(id, counts, noun) {
  const all = Object.keys(counts)
    .map((k) => ({ label: k, value: counts[k] }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)); // stable ties
  const open = !!EXPANDED[id];
  let html = hbars(open ? all : all.slice(0, TOP_N));
  if (all.length > TOP_N) {
    html += '<button type="button" class="an-more" data-more="' + id + '">' +
      (open ? 'Show top ' + TOP_N : 'Show all ' + all.length + ' ' + noun) + '</button>';
  }
  return html;
}

document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.an-more');
  if (!b) return;
  const id = b.getAttribute('data-more');
  EXPANDED[id] = !EXPANDED[id];
  renderStream();
});

function renderSources() {
  const list = scopedSessions();
  const counts = {};
  list.forEach((s) => { const k = bucketSource(s); counts[k] = (counts[k] || 0) + 1; });
  document.getElementById('chart-sources').innerHTML = rankedBars('chart-sources', counts, 'sources') + sampleNote(list.length);
}

function renderLanding() {
  const list = scopedSessions();
  const counts = {};
  list.forEach((s) => { const k = s.landingPage || '—'; counts[k] = (counts[k] || 0) + 1; });
  document.getElementById('chart-landing').innerHTML = rankedBars('chart-landing', counts, 'pages') + sampleNote(list.length);
}

// Human-vs-machine spectrum. Unlike the other charts, this one shows EVERY
// visit in range regardless of the humans/bots toggle — the whole point is to
// see the distribution across classes, not hide part of it.
const VCLASS_LABELS = {
  'engaged-human': 'Engaged human',
  'passive-unknown': 'Passive / unknown',
  'automation': 'Automation (agent)',
  'verified-crawler': 'Verified crawler',
};
function visitorClassLabel(s) {
  if (s.visitorClass) {
    let lbl = VCLASS_LABELS[s.visitorClass] || s.visitorClass;
    if (s.geoOutOfArea && s.visitorClass !== 'verified-crawler' && s.visitorClass !== 'automation') {
      lbl += ' · out-of-area';
    }
    return lbl;
  }
  // Documents written before signals existed have no class — label them so the
  // mix is honest rather than silently bucketed.
  if (s.isBot) return s.botReason === 'crawler-sweep' ? 'Automation (agent)' : 'Verified crawler';
  return 'Legacy (pre-signals)';
}
function renderVisitorClass() {
  const el = document.getElementById('chart-visitorclass');
  if (!el) return;
  const list = SESSIONS.filter((s) => inRange(tsToDate(s.lastSeenAtISO, s.lastSeenAt)));
  const counts = {};
  list.forEach((s) => { const k = visitorClassLabel(s); counts[k] = (counts[k] || 0) + 1; });
  el.innerHTML = rankedBars('chart-visitorclass', counts, 'classes') +
    '<p class="fn-note">Every visit in range, all classes — this chart always shows the full mix, ' +
    'regardless of the Show filter (which scopes the other charts). ' +
    'Engaged = real interaction observed; passive = loaded, no interaction yet; ' +
    'automation = navigator.webdriver set; crawler = known bot user-agent. ' +
    'Out-of-area is a tag, not a class — a real visitor outside the service area.</p>';
}

function fmtWhen(s) {
  const d = tsToDate(s.lastSeenAtISO, s.lastSeenAt);
  return d ? d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
}

function renderRecent() {
  const el = document.getElementById('recent-journeys');
  if (!el) return;
  const list = scopedSessions();
  if (!list.length) { el.innerHTML = '<div class="an-empty">No visitor sessions in this range.</div>'; return; }
  el.innerHTML = list.slice(0, 15).map((s) => {
    const src = sourceLabel(s);
    const conv = isConverted(s);
    const open = !!jExpanded[s.id];
    const body = open ? (jEvents[s.id] ? timelineHtml(jEvents[s.id]) : '<div class="an-empty">Loading…</div>') : '';
    return '<div class="rj-item' + (open ? ' open' : '') + '" data-id="' + esc(s.id) + '">' +
      '<div class="rj-head">' +
        '<span class="rj-arrow">' + (open ? '▾' : '▸') + '</span>' +
        '<span class="rj-src">' + (s.gclid ? '<span class="rj-ad">Ads</span> ' : '') + esc(src.label) + (src.detail ? ' · ' + esc(src.detail) : '') + '</span>' +
        '<span class="rj-land">' + esc(s.landingPage || '—') + '</span>' +
        '<span class="rj-pages">' + (s.pageCount || 0) + ' pg</span>' +
        '<span class="rj-when">' + esc(fmtWhen(s)) + '</span>' +
        '<span class="rj-status' + (conv ? ' conv' : '') + '">' + (conv ? 'Converted' : 'Browsing') + '</span>' +
      '</div>' +
      '<div class="rj-body">' + body + '</div>' +
    '</div>';
  }).join('');

  el.querySelectorAll('.rj-head').forEach((head) => {
    head.addEventListener('click', async () => {
      const item = head.closest('.rj-item');
      const id = item.getAttribute('data-id');
      jExpanded[id] = !jExpanded[id];
      renderRecent();
      if (jExpanded[id] && !jEvents[id]) {
        try { jEvents[id] = await fetchSessionEvents(id); } catch (_) { jEvents[id] = []; }
        renderRecent();
      }
    });
  });
}
