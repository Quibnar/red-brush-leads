// google-ads.js — Google Ads Monitor page. Raw campaign + search-terms data
// from the latest `adsSnapshots` doc (written by the `adsMonitor` function,
// functions/src/ads-monitor.ts). No AI here — interpretation lives in Terminal.
import { whenAdmin } from './auth-gate.js';
import { db } from './firebase-init.js';
import {
  collection, query, orderBy, limit, getDocs,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
const $ = (id) => document.getElementById(id);

const usd = (n) => (n == null ? '—' : '$' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmtInt = (n) => (n == null ? '—' : Math.round(n).toLocaleString());
const fmtPct = (n) => (n == null ? '—' : (n * 100).toFixed(1) + '%');
const fmtDec = (n) => (n == null ? '—' : Number(n).toFixed(2));

function showError(msg) { const el = $('gx-error'); el.textContent = msg; el.hidden = false; }

function renderCampaigns(rows) {
  const el = $('gx-campaigns');
  if (rows && rows.error) { el.innerHTML = `<div class="sx-empty">Campaign data unavailable: ${esc(rows.error)}</div>`; return; }
  if (!Array.isArray(rows) || !rows.length) { el.innerHTML = '<div class="sx-empty">No campaign data in this snapshot.</div>'; return; }
  const body = rows.map((c) => `<tr>
    <td>${esc(c.name)}</td>
    <td>${usd(c.cost)}</td>
    <td>${fmtInt(c.clicks)}</td>
    <td class="hide-sm">${fmtInt(c.impressions)}</td>
    <td class="hide-sm">${fmtPct(c.ctr)}</td>
    <td class="hide-sm">${usd(c.avgCpc)}</td>
    <td>${fmtDec(c.conversions)}</td>
  </tr>`).join('');
  el.innerHTML =
    `<table class="sx-table">
      <thead><tr><th>Campaign</th><th>Cost</th><th>Clicks</th><th class="hide-sm">Impr.</th><th class="hide-sm">CTR</th><th class="hide-sm">Avg CPC</th><th>Conv.</th></tr></thead>
      <tbody>${body}</tbody></table>`;
}

function renderTerms(rows) {
  const el = $('gx-terms');
  if (rows && rows.error) { el.innerHTML = `<div class="sx-empty">Search-terms data unavailable: ${esc(rows.error)}</div>`; return; }
  if (!Array.isArray(rows) || !rows.length) { el.innerHTML = '<div class="sx-empty">No search-terms data in this snapshot.</div>'; return; }
  const body = rows.map((t) => `<tr>
    <td>${esc(t.term)}</td>
    <td>${fmtInt(t.clicks)}</td>
    <td class="hide-sm">${fmtInt(t.impressions)}</td>
    <td>${usd(t.cost)}</td>
    <td>${fmtDec(t.conversions)}</td>
  </tr>`).join('');
  el.innerHTML =
    `<table class="sx-table">
      <thead><tr><th>Search term</th><th>Clicks</th><th class="hide-sm">Impr.</th><th>Cost</th><th>Conv.</th></tr></thead>
      <tbody>${body}</tbody></table>`;
}

async function load() {
  $('gx-error').hidden = true; $('gx-notice').hidden = true;
  try {
    const q = query(collection(db, 'adsSnapshots'), orderBy('generatedAt', 'desc'), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) {
      $('gx-updated').textContent = 'no snapshot yet';
      ['gx-campaigns', 'gx-terms'].forEach((id) => { $(id).innerHTML = '<div class="sx-empty">No snapshot yet. The monitor runs daily at 7:10 PT once Google Ads API access is configured.</div>'; });
      return;
    }
    const d = snap.docs[0].data();
    $('gx-updated').textContent = d.generatedAt ? `updated ${new Date(d.generatedAt).toLocaleString()}` : '';
    if (d.configured === false) {
      const n = $('gx-notice'); n.hidden = false; n.textContent = d.note || 'Google Ads API not configured yet.';
      ['gx-campaigns', 'gx-terms'].forEach((id) => { $(id).innerHTML = '<div class="sx-empty">Awaiting Google Ads API setup (OAuth credentials).</div>'; });
      return;
    }
    renderCampaigns(d.campaigns);
    renderTerms(d.searchTerms);
  } catch (e) {
    showError('Could not load Google Ads data: ' + (e && e.message ? e.message : e));
  }
}

whenAdmin.then(() => {
  $('gx-reload').addEventListener('click', load);
  load();
});
