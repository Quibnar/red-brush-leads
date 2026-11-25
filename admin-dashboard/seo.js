// seo.js — SEO Monitor page. Raw Search Console data from the latest snapshot
// written by the `seoMonitor` Cloud Function (functions/src/seo-assistant.ts),
// Firestore collection `seoSnapshots`. No AI here — interpretation lives in
// Terminal. Read-only.
import { whenAdmin } from './auth-gate.js';
import { db } from './firebase-init.js';
import {
  collection, query, orderBy, limit, getDocs,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
const $ = (id) => document.getElementById(id);

const fmtInt = (n) => (n == null ? '—' : Math.round(n).toLocaleString());
const fmtPct = (n) => (n == null ? '—' : (n * 100).toFixed(1) + '%');
const fmtPos = (n) => (n == null ? '—' : n.toFixed(1));
const shortUrl = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '') || '/';

function showError(msg) { const el = $('sx-error'); el.textContent = msg; el.hidden = false; }

function indexPill(row) {
  if (row.error) return `<span class="pill redacted">Error</span>`;
  const c = (row.coverageState || '').toLowerCase();
  if (c.includes('indexed') && !c.includes('not')) return `<span class="pill on">Indexed</span>`;
  if (c.includes('unknown') || c.includes('not indexed') || c.includes('excluded') || c.includes('crawled')) {
    return `<span class="pill off">Not indexed</span>`;
  }
  return `<span class="pill off">${esc(row.coverageState || '—')}</span>`;
}
function renderIndex(rows) {
  if (!rows || !rows.length) { $('sx-index').innerHTML = '<div class="sx-empty">No index data in this snapshot.</div>'; return; }
  const body = rows.map((r) => `<tr>
    <td>${esc(shortUrl(r.url))}</td>
    <td>${indexPill(r)}</td>
    <td class="sx-muted hide-sm">${esc(r.coverageState || r.error || '—')}</td>
    <td class="sx-muted hide-sm">${r.lastCrawlTime ? esc(new Date(r.lastCrawlTime).toLocaleDateString()) : '—'}</td>
  </tr>`).join('');
  $('sx-index').innerHTML =
    `<table class="sx-table">
      <thead><tr><th>Page</th><th>Status</th><th class="hide-sm">Detail</th><th class="hide-sm">Last crawl</th></tr></thead>
      <tbody>${body}</tbody></table>`;
}

function renderPerf(elId, rows, firstCol) {
  const el = $(elId);
  if (rows && rows.error) { el.innerHTML = `<div class="sx-empty">${esc(firstCol)} data unavailable: ${esc(rows.error)}</div>`; return; }
  if (!Array.isArray(rows) || !rows.length) { el.innerHTML = '<div class="sx-empty">No data yet — fills in as Google reports impressions.</div>'; return; }
  const body = rows.map((r) => {
    const key = (r.keys && r.keys[0]) || '';
    const label = firstCol === 'Page' ? shortUrl(key) : key;
    return `<tr>
      <td>${esc(label)}</td>
      <td>${fmtInt(r.clicks)}</td>
      <td>${fmtInt(r.impressions)}</td>
      <td class="hide-sm">${fmtPct(r.ctr)}</td>
      <td>${fmtPos(r.position)}</td>
    </tr>`;
  }).join('');
  el.innerHTML =
    `<table class="sx-table">
      <thead><tr><th>${esc(firstCol)}</th><th>Clicks</th><th>Impr.</th><th class="hide-sm">CTR</th><th>Pos.</th></tr></thead>
      <tbody>${body}</tbody></table>`;
}

function oppActionPill(action) {
  return action === 'write-guide'
    ? '<span class="pill on">Write guide</span>'
    : '<span class="pill off">Strengthen page</span>';
}
function renderOpps(rows) {
  const el = $('sx-opps');
  if (!Array.isArray(rows) || !rows.length) {
    el.innerHTML = '<div class="sx-empty">No opportunities yet — fills in once Google reports impressions for queries you don’t yet win clicks on.</div>';
    return;
  }
  const body = rows.map((r) => `<tr>
    <td>${esc(r.query)}</td>
    <td>${oppActionPill(r.action)}</td>
    <td>${fmtInt(r.impressions)}</td>
    <td>${fmtInt(r.clicks)}</td>
    <td>${fmtPos(r.position)}</td>
    <td class="hide-sm">${fmtInt(r.score)}</td>
  </tr>`).join('');
  el.innerHTML =
    `<table class="sx-table">
      <thead><tr><th>Query</th><th>Action</th><th>Impr.</th><th>Clicks</th><th>Pos.</th><th class="hide-sm">Score</th></tr></thead>
      <tbody>${body}</tbody></table>`;
}

async function load() {
  $('sx-error').hidden = true;
  try {
    const q = query(collection(db, 'seoSnapshots'), orderBy('generatedAt', 'desc'), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) {
      $('sx-updated').textContent = 'no snapshot yet';
      ['sx-opps', 'sx-index', 'sx-pages', 'sx-queries'].forEach((id) => { $(id).innerHTML = '<div class="sx-empty">No snapshot yet. The monitor runs daily at 7:00 PT; the first run will appear here.</div>'; });
      return;
    }
    const d = snap.docs[0].data();
    $('sx-updated').textContent = d.generatedAt ? `updated ${new Date(d.generatedAt).toLocaleString()}` : '';
    renderOpps(d.opportunities);
    renderIndex(d.index);
    renderPerf('sx-pages', d.topPages, 'Page');
    renderPerf('sx-queries', d.topQueries, 'Query');
  } catch (e) {
    showError('Could not load SEO data: ' + (e && e.message ? e.message : e));
  }
}

whenAdmin.then(() => {
  $('sx-reload').addEventListener('click', load);
  load();
});
