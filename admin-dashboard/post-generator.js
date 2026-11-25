// Post Generator — AI-scouted Pinterest posts with operator approval.
//
// Flow (each arrow is an operator decision):
//   pitch ─approve→ production ─approve final design→ ready ─schedule (where+when)→ scheduled → posted
//         └reject (reason feeds the next scout run)
//
// All state changes go through the `postGenerator` callable (server validates
// every stage transition); this page only READS generatedPosts directly.
// Settings + style references are plain admin-writable docs.
import { whenAdmin } from './auth-gate.js';
import { db, functions, storage } from './firebase-init.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';
import {
  collection, query, orderBy, limit, onSnapshot, doc, getDoc, setDoc, addDoc, deleteDoc, getDocs, where,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { ref as sref, uploadBytes, getDownloadURL, deleteObject } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js';
import { renderPin, loadPinFonts, chipTextColor } from './pin-composer.js';

const call = httpsCallable(functions, 'postGenerator', { timeout: 540000 });
async function act(action, data = {}) {
  const r = await call({ action, ...data });
  return r.data;
}

const $ = (id) => document.getElementById(id);
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function safeHref(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }
function errMsg(e) {
  const raw = (e && (e.message || e.code)) ? String(e.message || e.code).replace(/^.*?:\s*/, '') : '';
  // A bare "internal" means the request never reached our code (e.g. the function isn't deployed or isn't publicly invokable).
  if (!raw || raw === 'internal') return "Couldn't reach the Post Generator service. Check that the postGenerator function is deployed and allows public access in Cloud Run.";
  return raw;
}
function fmtDate(iso, withTime = true) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleString('en-US', withTime
    ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { weekday: 'short', month: 'short', day: 'numeric' });
}
function localDateKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function slugify(s) { return String(s || 'pin').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'pin'; }

// ── State ────────────────────────────────────────────────────────────────────
let POSTS = [];
let REFS = [];
let SETTINGS = {};
let PIN = null;               // pinterestStatus result
let TAB = 'pitches';
let OPEN = null;              // open post id
let OPEN_VERSION = '';        // updatedAtISO last rendered in the workspace
let LEADS_BY_POST = null;     // lazily loaded attribution
const BUSY = new Set();       // `${postId}:${action}`
const COMPOSE = {};           // postId → design state
const IMG = new Map();        // storage path → Promise<HTMLImageElement>

const STAGE_LABEL = {
  pitch: 'Pitch', production: 'In production', ready: 'Ready to schedule', scheduled: 'Scheduled',
  posting: 'Posting…', posted: 'Posted', failed: 'Failed', rejected: 'Rejected', archived: 'Archived',
};
const SRC_LABEL = { internal: 'Our data', pinterest: 'Pinterest trend', web: 'Web', seasonal: 'Seasonal' };
const IMAGE_MODELS = ['gemini-2.5-flash-image', 'gemini-3-pro-image-preview'];

const byId = (id) => POSTS.find((p) => p.id === id);
const inStages = (...s) => POSTS.filter((p) => s.includes(p.stage));

// ── Toast / banner / modal ───────────────────────────────────────────────────
let toastT = 0;
function toast(msg, kind = 'ok') {
  const t = $('pg-toast');
  t.textContent = msg; t.className = `pg-toast ${kind}`; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, kind === 'err' ? 7000 : 3500);
}
function banner(html) { const b = $('pg-banner'); b.innerHTML = html || ''; b.hidden = !html; }

function ask({ title, help = '', value = '', placeholder = '', ok = 'OK', required = false }) {
  return new Promise((resolve) => {
    $('pg-modal-title').textContent = title;
    $('pg-modal-help').textContent = help;
    const inp = $('pg-modal-input');
    inp.value = value; inp.placeholder = placeholder;
    $('pg-modal-ok').textContent = ok;
    $('pg-modal').hidden = false;
    setTimeout(() => inp.focus(), 30);
    const done = (v) => {
      $('pg-modal').hidden = true;
      $('pg-modal-ok').onclick = null; $('pg-modal-cancel').onclick = null;
      resolve(v);
    };
    $('pg-modal-ok').onclick = () => {
      const v = inp.value.trim();
      if (required && !v) { inp.focus(); return; }
      done(v);
    };
    $('pg-modal-cancel').onclick = () => done(null);
  });
}

async function run(postId, action, data, okMsg) {
  const key = `${postId || '-'}:${action}`;
  if (BUSY.has(key)) return null;
  BUSY.add(key); refreshBusy();
  try {
    const r = await act(action, { postId, ...data });
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) {
    toast(errMsg(e), 'err');
    return null;
  } finally {
    BUSY.delete(key); refreshBusy();
  }
}
function refreshBusy() {
  document.querySelectorAll('[data-busy-key]').forEach((el) => {
    const on = BUSY.has(el.dataset.busyKey);
    el.disabled = on;
    el.classList.toggle('is-busy', on);
  });
}
const busyAttr = (postId, action) => `data-busy-key="${esc(`${postId || '-'}:${action}`)}"`;

// ── Shared bits ──────────────────────────────────────────────────────────────
function swatches(palette, big = false) {
  return `<div class="pg-swatches${big ? ' big' : ''}">${(palette || []).map((c) => `
    <div class="pg-sw" title="${esc(`${c.brand} ${c.name} ${c.code}`)}">
      <span class="pg-sw-chip" style="background:${esc(c.hex)};color:${chipTextColor(c.hex)}">${big ? esc(c.hex) : ''}</span>
      <span class="pg-sw-name">${esc(c.name)}</span>
      <span class="pg-sw-code">${esc(c.code || c.brand)}</span>
    </div>`).join('')}</div>`;
}
function whyList(why) {
  return `<ul class="pg-why">${(why || []).map((w) => {
    const href = safeHref(w.url);
    return `<li><span class="pg-src src-${esc(w.source)}">${esc(SRC_LABEL[w.source] || w.source)}</span>
      ${esc(w.signal)}${href ? ` <a href="${esc(href)}" target="_blank" rel="noopener noreferrer">source ↗</a>` : ''}</li>`;
  }).join('')}</ul>`;
}
function linkPath(link) { try { const u = new URL(link); return u.pathname || '/'; } catch { return link || '/'; } }
function thumbOf(p) {
  if (p.finalUrl) return p.finalUrl;
  const imgs = p.images || [];
  const sel = imgs.find((i) => i.id === p.selectedImageId) || imgs[imgs.length - 1];
  return sel ? sel.url : '';
}
function stagePill(stage) { return `<span class="pill pg-stage st-${esc(stage)}">${esc(STAGE_LABEL[stage] || stage)}</span>`; }

// ── Tabs ─────────────────────────────────────────────────────────────────────
function counts() {
  return {
    pitches: inStages('pitch').length,
    production: inStages('production').length,
    schedule: inStages('ready', 'scheduled', 'posting', 'failed').length,
    posted: inStages('posted').length,
  };
}
function renderCounts() {
  const c = counts();
  document.querySelectorAll('[data-count]').forEach((el) => { const n = c[el.dataset.count]; el.textContent = n ? n : ''; });
}
function setTab(tab) {
  TAB = tab;
  document.querySelectorAll('#pg-tabs .sx-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  closeWork(false);
  renderView();
}

function renderView() {
  renderCounts();
  const v = $('pg-view');
  if (TAB === 'pitches') v.innerHTML = viewPitches();
  else if (TAB === 'production') v.innerHTML = viewProduction();
  else if (TAB === 'schedule') v.innerHTML = viewSchedule();
  else if (TAB === 'posted') { v.innerHTML = viewPosted(); loadAttribution(); }
  else if (TAB === 'archive') v.innerHTML = viewArchive();
  else if (TAB === 'settings') { v.innerHTML = viewSettings(); wireSettings(); }
  refreshBusy();
}

// ── Pitches ──────────────────────────────────────────────────────────────────
function pitchCard(p) {
  const x = p.pitch || {};
  return `<article class="pg-card" data-id="${esc(p.id)}">
    <div class="pg-card-meta">
      <span class="pill off">${x.template === 'headline' ? 'Headline pin' : 'Palette pin'}</span>
      <span class="sx-muted">${esc(fmtDate(p.createdAtISO))} · ${p.source === 'nightly' ? 'nightly scout' : 'on demand'}</span>
    </div>
    <h3 class="pg-card-title">${esc(x.idea)}</h3>
    <p class="pg-card-headline">“${esc(x.headline)}”</p>
    ${swatches(x.palette)}
    <p class="pg-card-angle">${esc(x.angle)}</p>
    <div class="pg-card-sub">Why now</div>
    ${whyList(x.whyNow)}
    <div class="pg-card-link">Links to <code>${esc(linkPath(x.link))}</code></div>
    <div class="row-actions">
      <button class="sx-btn small danger" data-act="reject" data-id="${esc(p.id)}" ${busyAttr(p.id, 'rejectPitch')}>Reject</button>
      <button class="sx-btn small" data-act="open" data-id="${esc(p.id)}">Discuss &amp; edit</button>
      <button class="sx-btn small primary" data-act="approve" data-id="${esc(p.id)}" ${busyAttr(p.id, 'approvePitch')}>Approve pitch</button>
    </div>
  </article>`;
}
function viewPitches() {
  const list = inStages('pitch');
  if (!list.length) {
    return `<div class="sx-panel pg-empty"><h2>No pitches waiting</h2>
      <p class="sx-muted">The scout runs every night at 4 AM${SETTINGS.nightly === false ? ' (currently <b>off</b> in Settings)' : ''}. Click <b>Scout now</b> to get fresh ideas right away — it reads your leads, site traffic and current trends, which takes a minute or two.</p></div>`;
  }
  return `<div class="pg-grid">${list.map(pitchCard).join('')}</div>`;
}

// ── Production ───────────────────────────────────────────────────────────────
function prodCard(p) {
  const x = p.pitch || {};
  const t = thumbOf(p);
  const n = (p.images || []).length;
  return `<article class="pg-card pg-card-prod" data-id="${esc(p.id)}">
    <div class="pg-thumb">${t ? `<img src="${esc(t)}" alt="" loading="lazy">` : '<span>No images yet</span>'}</div>
    <div class="pg-card-body">
      <h3 class="pg-card-title">${esc(x.idea)}</h3>
      <p class="pg-card-headline">“${esc(x.headline)}”</p>
      ${swatches(x.palette)}
      <p class="sx-muted">${n ? `${n} image${n === 1 ? '' : 's'} generated` : 'Ready to generate images'}</p>
      <div class="row-actions"><button class="sx-btn small primary" data-act="open" data-id="${esc(p.id)}">Open studio</button></div>
    </div>
  </article>`;
}
function viewProduction() {
  const list = inStages('production');
  if (!list.length) return `<div class="sx-panel pg-empty"><h2>Nothing in production</h2><p class="sx-muted">Approve a pitch to start generating images for it.</p></div>`;
  return `<div class="pg-grid">${list.map(prodCard).join('')}</div>`;
}

// ── Schedule ─────────────────────────────────────────────────────────────────
function occupiedDays() {
  const m = new Map();
  for (const p of POSTS) {
    const iso = p.stage === 'posted' ? (p.publish && p.publish.postedAtISO) : (['scheduled', 'posting', 'failed'].includes(p.stage) && p.schedule ? p.schedule.atISO : '');
    if (!iso) continue;
    const k = localDateKey(new Date(iso));
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(p);
  }
  return m;
}
function nextOpenSlot() {
  const [hh, mm] = String(SETTINGS.postTime || '09:00').split(':').map(Number);
  const occ = occupiedDays();
  const d = new Date(); d.setSeconds(0, 0);
  const today = new Date(d); today.setHours(hh, mm, 0, 0);
  const start = today.getTime() > Date.now() + 10 * 60000 ? today : new Date(today.getTime() + 86400000);
  for (let i = 0; i < 90; i++) {
    const c = new Date(start.getTime() + i * 86400000);
    c.setHours(hh, mm, 0, 0);
    if (!occ.has(localDateKey(c))) return c;
  }
  return start;
}
function toLocalInput(d) {
  return `${localDateKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function dayStrip() {
  const occ = occupiedDays();
  const cells = [];
  const base = new Date(); base.setHours(12, 0, 0, 0);
  for (let i = 0; i < 14; i++) {
    const d = new Date(base.getTime() + i * 86400000);
    const posts = occ.get(localDateKey(d)) || [];
    const p = posts[0];
    const t = p ? thumbOf(p) : '';
    cells.push(`<div class="pg-day${posts.length ? ' has' : ''}${posts.length > 1 ? ' multi' : ''}" ${p ? `data-act="open" data-id="${esc(p.id)}" role="button" tabindex="0"` : ''} title="${esc(p ? (p.pitch || {}).headline : 'Open slot')}">
      <div class="pg-day-lbl">${esc(fmtDate(d.toISOString(), false))}</div>
      <div class="pg-day-img">${t ? `<img src="${esc(t)}" alt="">` : '<span>open</span>'}</div>
      ${p ? `<div class="pg-day-st">${p.stage === 'posted' ? 'posted' : esc(fmtDate(p.schedule && p.schedule.atISO).split(', ').pop())}${posts.length > 1 ? ` +${posts.length - 1}` : ''}</div>` : ''}
    </div>`);
  }
  return `<div class="pg-strip">${cells.join('')}</div>`;
}
function schedRow(p) {
  const x = p.pitch || {};
  const s = p.schedule || {};
  const t = thumbOf(p);
  const where = !s.destination ? '—' : s.destination === 'pinterest' ? `Pinterest · ${esc(s.boardName || s.boardId || 'board')}` : 'Manual (download)';
  const warn = p.stage === 'failed' ? `<div class="pg-warn">Failed: ${esc((p.publish || {}).lastError || 'unknown error')}</div>`
    : s.blocked ? `<div class="pg-warn">${esc(s.blocked)}</div>`
    : (p.publish && p.publish.lastError) ? `<div class="pg-warn">Last try: ${esc(p.publish.lastError)}</div>` : '';
  return `<tr>
    <td class="pg-td-thumb">${t ? `<img src="${esc(t)}" alt="">` : ''}</td>
    <td><b>${esc(x.headline)}</b><div class="sx-muted">${esc(x.idea)}</div>${warn}</td>
    <td class="hide-sm">${where}</td>
    <td>${s.atISO ? esc(fmtDate(s.atISO)) : '<span class="sx-muted">not scheduled</span>'}</td>
    <td>${stagePill(p.stage)}</td>
    <td class="row-actions"><button class="sx-btn small ${p.stage === 'ready' ? 'primary' : ''}" data-act="open" data-id="${esc(p.id)}">${p.stage === 'ready' ? 'Schedule…' : 'Open'}</button></td>
  </tr>`;
}
function viewSchedule() {
  const ready = inStages('ready');
  const sched = inStages('scheduled', 'posting', 'failed').sort((a, b) => String((a.schedule || {}).atISO).localeCompare(String((b.schedule || {}).atISO)));
  const pinNote = PIN && !PIN.connected ? `<p class="pg-warn">Pinterest isn't connected yet — Pinterest posts will wait in the queue until you connect it in <a href="#settings" data-tab-link="settings">Settings</a>. Manual posts work now.</p>` : '';
  return `<div class="sx-panel"><h2>Next two weeks</h2>${dayStrip()}${pinNote}</div>
    <div class="sx-panel"><h2>Ready to schedule</h2>${ready.length
      ? `<table class="sx-table">${ready.map(schedRow).join('')}</table>`
      : '<p class="sx-muted">Nothing waiting. Approve a final design in the studio to get it here.</p>'}</div>
    <div class="sx-panel"><h2>Queue</h2>${sched.length
      ? `<table class="sx-table"><thead><tr><th></th><th>Post</th><th class="hide-sm">Where</th><th>When</th><th>Status</th><th></th></tr></thead><tbody>${sched.map(schedRow).join('')}</tbody></table>`
      : '<p class="sx-muted">No posts scheduled.</p>'}</div>`;
}

// ── Posted ───────────────────────────────────────────────────────────────────
async function loadAttribution() {
  if (LEADS_BY_POST) return;
  LEADS_BY_POST = {};
  try {
    const since = new Date(Date.now() - 180 * 86400000).toISOString();
    const snap = await getDocs(query(collection(db, 'leads'), where('createdAtISO', '>=', since)));
    snap.forEach((d) => {
      const utm = ((d.data().source || {}).utm) || {};
      if (utm.utm_campaign === 'post-generator' && utm.utm_content) LEADS_BY_POST[utm.utm_content] = (LEADS_BY_POST[utm.utm_content] || 0) + 1;
    });
  } catch (e) { console.warn('attribution', e); }
  if (TAB === 'posted') $('pg-view').innerHTML = viewPosted();
}
function viewPosted() {
  const list = inStages('posted').sort((a, b) => String((b.publish || {}).postedAtISO).localeCompare(String((a.publish || {}).postedAtISO)));
  if (!list.length) return `<div class="sx-panel pg-empty"><h2>Nothing posted yet</h2></div>`;
  return `<div class="sx-panel"><table class="sx-table">
    <thead><tr><th></th><th>Post</th><th>Posted</th><th class="hide-sm">Where</th><th>Leads</th><th></th></tr></thead><tbody>
    ${list.map((p) => {
      const x = p.pitch || {}; const pub = p.publish || {}; const s = p.schedule || {};
      const href = safeHref(pub.url);
      const leads = LEADS_BY_POST ? (LEADS_BY_POST[p.id] || 0) : '…';
      return `<tr>
        <td class="pg-td-thumb">${thumbOf(p) ? `<img src="${esc(thumbOf(p))}" alt="">` : ''}</td>
        <td><b>${esc(x.headline)}</b><div class="sx-muted">${esc(x.idea)}</div></td>
        <td>${esc(fmtDate(pub.postedAtISO))}</td>
        <td class="hide-sm">${pub.manual ? 'Manual' : `Pinterest · ${esc(s.boardName || '')}`}</td>
        <td title="Leads that arrived through this pin's tracked link">${leads}</td>
        <td class="row-actions">${href ? `<a class="sx-btn small" href="${esc(href)}" target="_blank" rel="noopener noreferrer">View pin ↗</a>` : ''}
          <button class="sx-btn small" data-act="open" data-id="${esc(p.id)}">Details</button></td>
      </tr>`;
    }).join('')}</tbody></table>
    <p class="sx-muted">Leads are counted from the tracked link on each pin (last 180 days). They feed the next scout run.</p></div>`;
}

// ── Archive ──────────────────────────────────────────────────────────────────
function viewArchive() {
  const list = inStages('rejected', 'archived');
  if (!list.length) return `<div class="sx-panel pg-empty"><h2>Nothing here</h2><p class="sx-muted">Rejected pitches (and your reasons) show up here. The scout reads them so it doesn't pitch the same thing again.</p></div>`;
  return `<div class="sx-panel"><table class="sx-table"><thead><tr><th>Idea</th><th>Status</th><th class="hide-sm">Reason</th><th>Date</th><th></th></tr></thead><tbody>
    ${list.map((p) => `<tr><td><b>${esc((p.pitch || {}).idea)}</b><div class="sx-muted">“${esc((p.pitch || {}).headline)}”</div></td>
      <td>${stagePill(p.stage)}</td><td class="hide-sm">${esc(p.rejectReason || '')}</td><td>${esc(fmtDate(p.updatedAtISO || p.createdAtISO))}</td>
      <td class="row-actions"><button class="sx-btn small" data-act="reopen" data-id="${esc(p.id)}" ${busyAttr(p.id, 'reopen')}>Reopen</button></td></tr>`).join('')}
  </tbody></table></div>`;
}

// ── Settings ─────────────────────────────────────────────────────────────────
function viewSettings() {
  const s = SETTINGS;
  const pin = PIN;
  const boards = (pin && pin.boards) || [];
  const pinPanel = !pin ? '<p class="sx-muted">Checking Pinterest…</p>'
    : !pin.configured ? `<p>Pinterest app not set up yet. Create a developer app at <a href="https://developers.pinterest.com/apps/" target="_blank" rel="noopener noreferrer">developers.pinterest.com</a>, then set <code>PINTEREST_APP_ID</code> and the <code>PINTEREST_APP_SECRET</code> secret on the functions and redeploy.</p>
       <p class="sx-muted">Redirect URI to register in the Pinterest app: <code>${esc(pin.redirectUri || '')}</code></p>`
    : !pin.connected ? `<p>The Pinterest app is configured but no account is connected.</p>
       <button class="sx-btn primary" id="pg-pin-connect" ${busyAttr('-', 'pinterestConnect')}>Connect Pinterest account</button>
       <p class="sx-muted">Redirect URI registered in the app must be: <code>${esc(pin.redirectUri || '')}</code></p>`
    : `<p>Connected as <b>${esc(pin.username || 'Pinterest account')}</b>${pin.connectedAtISO ? ` since ${esc(fmtDate(pin.connectedAtISO))}` : ''}.</p>
       ${pin.error ? `<p class="pg-warn">${esc(pin.error)}</p>` : ''}
       <div class="fld"><span class="fld-lbl">Default board</span><select id="pg-set-board"><option value="">— choose —</option>${boards.map((b) => `<option value="${esc(b.id)}" ${b.id === s.defaultBoardId ? 'selected' : ''}>${esc(b.name)}${b.privacy && b.privacy !== 'PUBLIC' ? ` (${esc(b.privacy.toLowerCase())})` : ''}</option>`).join('')}</select></div>
       <button class="sx-btn danger small" id="pg-pin-disconnect" ${busyAttr('-', 'pinterestDisconnect')}>Disconnect</button>`;

  return `<div class="pg-settings">
    <div class="sx-panel"><h2>Scout</h2>
      <label class="chk"><input type="checkbox" id="pg-set-nightly" ${s.nightly !== false ? 'checked' : ''}> Pitch new ideas every night at 4 AM</label>
      <div class="fld-row" style="margin-top:14px">
        <div class="fld"><span class="fld-lbl">Pitches per night</span><input type="number" id="pg-set-ppn" min="1" max="8" value="${esc(s.pitchesPerNight || 4)}"></div>
        <div class="fld"><span class="fld-lbl">Pause when this many are waiting</span><input type="number" id="pg-set-max" min="1" max="30" value="${esc(s.maxPendingPitches || 10)}"></div>
      </div>
      <div class="fld"><span class="fld-lbl">Guidance for the scout <span class="fld-hint">— your taste, rules, what to push or avoid. Read on every run.</span></span>
        <textarea id="pg-set-guidance" rows="5" placeholder="e.g. Favor warm neutrals and greens. More exteriors in spring. Avoid all-white rooms. Our best cities are Roseville and Folsom.">${esc(s.guidance || '')}</textarea></div>
    </div>
    <div class="sx-panel"><h2>Images &amp; posting</h2>
      <div class="fld-row">
        <div class="fld"><span class="fld-lbl">Image model <span class="fld-hint">(Nano Banana)</span></span>
          <input type="text" id="pg-set-model" list="pg-models" placeholder="default: ${esc(IMAGE_MODELS[0])}" value="${esc(s.imageModel || '')}">
          <datalist id="pg-models">${IMAGE_MODELS.map((m) => `<option value="${esc(m)}">`).join('')}</datalist></div>
        <div class="fld"><span class="fld-lbl">Images per run</span><input type="number" id="pg-set-ipr" min="1" max="4" value="${esc(s.imagesPerRun || 3)}"></div>
      </div>
      <div class="fld-row">
        <div class="fld"><span class="fld-lbl">Default posting time <span class="fld-hint">(one post a day)</span></span><input type="time" id="pg-set-time" value="${esc(s.postTime || '09:00')}"></div>
        <div></div>
      </div>
      <div class="sx-actions"><button class="sx-btn primary" id="pg-set-save">Save settings</button></div>
    </div>
    <div class="sx-panel" id="settings"><h2>Pinterest</h2>${pinPanel}</div>
    <div class="sx-panel"><h2>Style references</h2>
      <p class="sx-muted">Upload example pins or photos whose look you like. Pick up to three when generating images and Nano Banana matches their style (it won't copy them).</p>
      <label class="sx-btn"><input type="file" id="pg-ref-upload" accept="image/*" multiple hidden> Upload images</label>
      <div class="pg-refs">${REFS.length ? REFS.map((r) => `<figure class="pg-ref"><img src="${esc(r.url)}" alt=""><figcaption>${esc(r.name || '')}</figcaption>
        <button class="sx-link" data-act="delref" data-id="${esc(r.id)}">Remove</button></figure>`).join('') : '<p class="sx-muted">No references yet.</p>'}</div>
    </div>
  </div>`;
}
function wireSettings() {
  $('pg-set-save').onclick = async () => {
    const next = {
      nightly: $('pg-set-nightly').checked,
      pitchesPerNight: Number($('pg-set-ppn').value) || 4,
      maxPendingPitches: Number($('pg-set-max').value) || 10,
      guidance: $('pg-set-guidance').value.slice(0, 4000),
      imageModel: $('pg-set-model').value.trim(),
      imagesPerRun: Number($('pg-set-ipr').value) || 3,
      postTime: $('pg-set-time').value || '09:00',
    };
    const board = $('pg-set-board');
    if (board) {
      next.defaultBoardId = board.value;
      next.defaultBoardName = board.value ? board.options[board.selectedIndex].text : '';
    }
    try {
      await setDoc(doc(db, 'settings', 'postGenerator'), next, { merge: true });
      SETTINGS = { ...SETTINGS, ...next };
      toast('Settings saved');
    } catch (e) { toast(errMsg(e), 'err'); }
  };
  const c = $('pg-pin-connect');
  if (c) c.onclick = async () => { const r = await run('-', 'pinterestConnect', {}); if (r && r.url) window.location.href = r.url; };
  const dc = $('pg-pin-disconnect');
  if (dc) dc.onclick = async () => { if (await run('-', 'pinterestDisconnect', {}, 'Pinterest disconnected')) await loadPinterest(); };
  $('pg-ref-upload').onchange = async (ev) => {
    const files = [...ev.target.files].slice(0, 12);
    for (const f of files) {
      if (!/^image\//.test(f.type) || f.size > 12 * 1024 * 1024) { toast(`${f.name}: images under 12 MB only`, 'err'); continue; }
      const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
      const path = `postGenerator/references/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      try {
        await uploadBytes(sref(storage, path), f, { contentType: f.type });
        const url = await getDownloadURL(sref(storage, path));
        await addDoc(collection(db, 'postReferences'), { path, url, name: f.name.slice(0, 120), createdAtISO: new Date().toISOString() });
      } catch (e) { toast(`${f.name}: ${errMsg(e)}`, 'err'); }
    }
    toast('References uploaded');
  };
}

async function loadPinterest() {
  try { PIN = await act('pinterestStatus'); } catch (e) { PIN = { configured: false, connected: false, boards: [], error: errMsg(e) }; }
  if (TAB === 'settings' && !OPEN) renderView();
  if (OPEN) renderWork(true);
}

// ── Workspace ────────────────────────────────────────────────────────────────
function openWork(id) {
  OPEN = id;
  $('pg-view').hidden = true;
  $('pg-tabs').hidden = true;
  $('pg-work').hidden = false;
  renderWork(true);
  window.scrollTo({ top: 0 });
  history.replaceState(null, '', `#post=${encodeURIComponent(id)}`);
}
function closeWork(render = true) {
  if (!OPEN) return;
  OPEN = null;
  $('pg-work').hidden = true; $('pg-work').innerHTML = '';
  $('pg-view').hidden = false; $('pg-tabs').hidden = false;
  history.replaceState(null, '', location.pathname);
  if (render) renderView();
}

function composeState(p) {
  if (!COMPOSE[p.id]) {
    const x = p.pitch || {};
    const d = p.design || {};
    const imgs = p.images || [];
    const best = [...imgs].sort((a, b) => ((b.review || {}).score || 0) - ((a.review || {}).score || 0))[0];
    let footer = 'redbrushpainting.com';
    try { footer = new URL(x.link).hostname.replace(/^www\./, ''); } catch { /* keep default */ }
    COMPOSE[p.id] = {
      template: d.template || x.template || 'palette',
      imageId: d.imageId || p.selectedImageId || (best && best.id) || '',
      kicker: d.kicker != null ? d.kicker : (x.kicker || ''),
      headline: d.headline || x.headline || '',
      focusY: typeof d.focusY === 'number' ? d.focusY : 0.5,
      footer: d.footer || footer,
    };
  }
  return COMPOSE[p.id];
}

function renderWork(force = false) {
  const p = byId(OPEN);
  const w = $('pg-work');
  if (!p) { w.innerHTML = '<div class="sx-panel">This post no longer exists. <button class="sx-btn small" data-act="back">Back</button></div>'; return; }
  // Don't clobber what the operator is typing when a live update arrives.
  if (!force && w.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    const n = $('pg-stale'); if (n) n.hidden = false;
    return;
  }
  OPEN_VERSION = p.updatedAtISO || '';
  const x = p.pitch || {};
  const editable = ['pitch', 'production', 'ready'].includes(p.stage);
  const showStudio = ['production', 'ready'].includes(p.stage);
  const showPublish = ['ready', 'scheduled', 'posting', 'failed', 'posted'].includes(p.stage);

  w.innerHTML = `
    <div class="pg-work-head">
      <button class="sx-btn small" data-act="back">← Back</button>
      <div class="pg-work-title"><h2>${esc(x.idea)}</h2>${stagePill(p.stage)}</div>
      <div class="row-actions">
        ${['pitch', 'production', 'ready'].includes(p.stage) ? `<button class="sx-btn small danger" data-act="reject" data-id="${esc(p.id)}" ${busyAttr(p.id, 'rejectPitch')}>Reject</button>` : ''}
        ${['pitch', 'production', 'ready', 'failed', 'posted'].includes(p.stage) ? `<button class="sx-btn small" data-act="archive" data-id="${esc(p.id)}" ${busyAttr(p.id, 'archive')}>Archive</button>` : ''}
        ${['rejected', 'archived', 'failed'].includes(p.stage) ? `<button class="sx-btn small" data-act="reopen" data-id="${esc(p.id)}" ${busyAttr(p.id, 'reopen')}>Reopen</button>` : ''}
      </div>
    </div>
    <p class="pg-stale" id="pg-stale" hidden>This post changed. <button class="sx-link" data-act="refresh">Refresh</button></p>

    ${p.stage === 'pitch' ? `<div class="pg-decide">
      <div><b>Your call on this pitch.</b> Discuss or edit it below, then approve to start making images — or reject with a reason so the scout learns.</div>
      <div class="row-actions">
        <button class="sx-btn danger" data-act="reject" data-id="${esc(p.id)}" ${busyAttr(p.id, 'rejectPitch')}>Reject…</button>
        <button class="sx-btn primary" data-act="approve" data-id="${esc(p.id)}" ${busyAttr(p.id, 'approvePitch')}>Approve pitch</button>
      </div></div>` : ''}

    <div class="pg-work-grid">
      <div class="pg-col">
        <div class="sx-panel"><h2>Why now</h2>${whyList(x.whyNow)}<p class="pg-card-angle">${esc(x.angle)}</p></div>
        ${editable ? chatPanel(p) : ''}
        ${pitchForm(p, editable)}
      </div>
      <div class="pg-col">
        ${showStudio ? studioPanel(p) : ''}
        ${showPublish ? publishPanel(p) : ''}
        ${!showStudio && !showPublish && p.stage === 'pitch' ? `<div class="sx-panel"><h2>Palette</h2>${swatches(x.palette, true)}<p class="sx-muted">Images are generated after you approve the pitch.</p></div>` : ''}
        ${activityPanel(p)}
      </div>
    </div>`;
  wireWork(p);
  refreshBusy();
  if (showStudio) drawCompose(p);
}

function chatPanel(p) {
  const msgs = p.chat || [];
  return `<div class="sx-panel pg-chat-panel"><h2>Discuss with Claude</h2>
    <div class="pg-chat" id="pg-chat">${msgs.length ? msgs.map((m) => `<div class="pg-msg ${m.role === 'user' ? 'me' : 'ai'}"><div class="who">${m.role === 'user' ? 'You' : 'Claude'}</div><div class="bubble">${esc(m.content).replace(/\n/g, '<br>')}</div></div>`).join('')
      : '<p class="sx-muted">Ask for changes in plain words — “make it an exterior”, “swap the green for something warmer”, “link to the Folsom cabinet page”. Claude updates the pitch when you agree.</p>'}</div>
    <div class="pg-chat-in"><textarea id="pg-chat-input" rows="2" placeholder="Talk about this post…"></textarea>
      <button class="sx-btn primary" id="pg-chat-send" ${busyAttr(p.id, 'chat')}>Send</button></div>
  </div>`;
}

function pitchForm(p, editable) {
  const x = p.pitch || {};
  const dis = editable ? '' : 'disabled';
  const pal = (x.palette || []).map((c, i) => `<div class="pg-pal-row" data-i="${i}">
      <input type="color" value="${esc(c.hex)}" data-f="hex" ${dis} aria-label="Color">
      <input type="text" value="${esc(c.brand)}" data-f="brand" placeholder="Brand" ${dis}>
      <input type="text" value="${esc(c.name)}" data-f="name" placeholder="Color name" ${dis}>
      <input type="text" value="${esc(c.code)}" data-f="code" placeholder="Code" ${dis}>
      ${editable ? `<button class="sx-link" data-act="pal-del" data-i="${i}" aria-label="Remove color">✕</button>` : ''}
    </div>`).join('');
  return `<details class="sx-panel pg-form" ${p.stage === 'pitch' ? 'open' : ''}><summary><h2>Pitch details</h2></summary>
    <div class="fld-row">
      <div class="fld"><span class="fld-lbl">Template</span><select id="pf-template" ${dis}>
        <option value="palette" ${x.template !== 'headline' ? 'selected' : ''}>Palette card</option>
        <option value="headline" ${x.template === 'headline' ? 'selected' : ''}>Headline over photo</option></select></div>
      <div class="fld"><span class="fld-lbl">Kicker</span><input type="text" id="pf-kicker" maxlength="40" value="${esc(x.kicker)}" ${dis}></div>
    </div>
    <div class="fld"><span class="fld-lbl">Headline</span><input type="text" id="pf-headline" maxlength="60" value="${esc(x.headline)}" ${dis}></div>
    <div class="fld"><span class="fld-lbl">Palette <span class="fld-hint">— double-check names and codes against the paint brand's site</span></span><div id="pf-palette">${pal}</div>
      ${editable ? '<button class="sx-link" data-act="pal-add">+ Add color</button>' : ''}</div>
    <div class="fld"><span class="fld-lbl">Scene brief for the image model</span><textarea id="pf-scene" rows="4" ${dis}>${esc(x.scene)}</textarea></div>
    <div class="fld"><span class="fld-lbl">Pin title</span><input type="text" id="pf-title" maxlength="100" value="${esc(x.pinTitle)}" ${dis}></div>
    <div class="fld"><span class="fld-lbl">Pin description</span><textarea id="pf-desc" rows="3" maxlength="800" ${dis}>${esc(x.pinDescription)}</textarea></div>
    <div class="fld"><span class="fld-lbl">Alt text</span><textarea id="pf-alt" rows="2" maxlength="500" ${dis}>${esc(x.altText)}</textarea></div>
    <div class="fld"><span class="fld-lbl">Links to <span class="fld-hint">— must be a page on your site; tracking tags are added when posted</span></span><input type="text" id="pf-link" value="${esc(x.link)}" ${dis}></div>
    <div class="fld"><span class="fld-lbl">Keywords <span class="fld-hint">(comma-separated)</span></span><input type="text" id="pf-keywords" value="${esc((x.keywords || []).join(', '))}" ${dis}></div>
    ${editable ? `<div class="sx-actions"><button class="sx-btn primary" id="pf-save" ${busyAttr(p.id, 'updatePitch')}>Save changes</button></div>` : ''}
  </details>`;
}
function readPitchForm() {
  const palette = [...document.querySelectorAll('#pf-palette .pg-pal-row')].map((row) => {
    const g = (f) => row.querySelector(`[data-f="${f}"]`).value.trim();
    return { brand: g('brand'), name: g('name'), code: g('code'), hex: g('hex').toUpperCase() };
  });
  return {
    template: $('pf-template').value, kicker: $('pf-kicker').value.trim(), headline: $('pf-headline').value.trim(),
    palette, scene: $('pf-scene').value.trim(), pinTitle: $('pf-title').value.trim(),
    pinDescription: $('pf-desc').value.trim(), altText: $('pf-alt').value.trim(), link: $('pf-link').value.trim(),
    keywords: $('pf-keywords').value.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12),
  };
}

function studioPanel(p) {
  const imgs = p.images || [];
  const c = composeState(p);
  const refs = REFS.length ? `<div class="pg-refpick">${REFS.slice(0, 24).map((r) => `<label class="pg-refchk" title="${esc(r.name || '')}">
      <input type="checkbox" value="${esc(r.id)}" class="pg-ref-cb"><img src="${esc(r.url)}" alt=""></label>`).join('')}</div>`
    : '<p class="sx-muted">No style references yet — add some in Settings.</p>';
  return `<div class="sx-panel"><h2>Images</h2>
      <div class="pg-gen">
        <div class="fld-row">
          <div class="fld"><span class="fld-lbl">How many</span><select id="pg-gen-count">${[1, 2, 3, 4].map((n) => `<option ${n === (SETTINGS.imagesPerRun || 3) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          <div class="fld"><span class="fld-lbl">Model</span><input type="text" disabled value="${esc(SETTINGS.imageModel || IMAGE_MODELS[0])}"></div>
        </div>
        <div class="fld"><span class="fld-lbl">Extra direction <span class="fld-hint">(optional, this run only)</span></span><input type="text" id="pg-gen-note" placeholder="e.g. wider shot, add a window seat, morning light"></div>
        <div class="fld"><span class="fld-lbl">Style references <span class="fld-hint">(up to 3)</span></span>${refs}</div>
        <button class="sx-btn primary" id="pg-gen-go" ${busyAttr(p.id, 'generate')}>${imgs.length ? 'Generate more' : 'Generate images'}</button>
        <span class="sx-muted pg-gen-hint" id="pg-gen-hint">Takes about 20–60 seconds.</span>
      </div>
      ${imgs.length ? `<div class="pg-imgs">${[...imgs].reverse().map((im) => {
        const rv = im.review || {};
        return `<button class="pg-img${im.id === c.imageId ? ' sel' : ''}" data-act="pick" data-img="${esc(im.id)}" title="Use this image">
          <img src="${esc(im.url)}" alt="" loading="lazy">
          ${rv.score != null ? `<span class="pg-score s${rv.score >= 8 ? 'hi' : rv.score >= 6 ? 'mid' : 'lo'}">${esc(rv.score)}/10 · walls ${esc(rv.wallMatch || '?')}</span>` : ''}
          ${(rv.issues || []).length ? `<span class="pg-issues">${esc(rv.issues.join(' · '))}</span>` : ''}
        </button>`;
      }).join('')}</div>` : ''}
    </div>
    ${imgs.length ? `<div class="sx-panel"><h2>Design</h2>
      <div class="pg-compose">
        <div class="pg-canvas-wrap"><canvas id="pg-canvas" width="1000" height="1500"></canvas><div class="pg-canvas-loading" id="pg-canvas-loading" hidden>Loading image…</div></div>
        <div class="pg-compose-ctl">
          <div class="fld"><span class="fld-lbl">Template</span><select id="pc-template">
            <option value="palette" ${c.template !== 'headline' ? 'selected' : ''}>Palette card</option>
            <option value="headline" ${c.template === 'headline' ? 'selected' : ''}>Headline over photo</option></select></div>
          <div class="fld"><span class="fld-lbl">Kicker</span><input type="text" id="pc-kicker" maxlength="40" value="${esc(c.kicker)}"></div>
          <div class="fld"><span class="fld-lbl">Headline</span><input type="text" id="pc-headline" maxlength="60" value="${esc(c.headline)}"></div>
          <div class="fld"><span class="fld-lbl">Photo crop</span><input type="range" id="pc-focus" min="0" max="1" step="0.01" value="${esc(c.focusY)}"></div>
          <div class="fld"><span class="fld-lbl">Footer</span><input type="text" id="pc-footer" maxlength="40" value="${esc(c.footer)}"></div>
          <div class="pg-compose-actions">
            <button class="sx-btn" id="pc-download">Download PNG</button>
            <button class="sx-btn primary" id="pc-approve" ${busyAttr(p.id, 'approveCreative')}>${p.stage === 'ready' ? 'Replace final design' : 'Approve final design'}</button>
          </div>
          <p class="sx-muted">Paint names, codes and swatch colors come from the pitch — edit them in Pitch details.</p>
        </div>
      </div></div>` : ''}`;
}

function publishPanel(p) {
  const s = p.schedule || {};
  const pub = p.publish || {};
  const boards = (PIN && PIN.boards) || [];
  const canSchedule = ['ready', 'scheduled', 'failed'].includes(p.stage);
  const dest = s.destination || (PIN && PIN.connected ? 'pinterest' : 'manual');
  const boardId = s.boardId || SETTINGS.defaultBoardId || '';
  const when = s.atISO ? toLocalInput(new Date(s.atISO)) : toLocalInput(nextOpenSlot());
  const final = p.finalUrl ? `<img class="pg-final" src="${esc(p.finalUrl)}" alt="${esc((p.pitch || {}).altText || '')}">` : '';

  if (p.stage === 'posted') {
    const href = safeHref(pub.url);
    return `<div class="sx-panel"><h2>Posted</h2>${final}
      <p>${pub.manual ? 'Marked as posted by hand' : `Posted to Pinterest${s.boardName ? ` · ${esc(s.boardName)}` : ''}`} on ${esc(fmtDate(pub.postedAtISO))}.</p>
      ${href ? `<a class="sx-btn" href="${esc(href)}" target="_blank" rel="noopener noreferrer">View pin ↗</a>` : ''}</div>`;
  }
  const pinOpt = PIN && PIN.connected
    ? `<select id="ps-board"><option value="">— choose board —</option>${boards.map((b) => `<option value="${esc(b.id)}" ${b.id === boardId ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`
    : `<p class="pg-warn">Pinterest isn't connected — you can still schedule it; it will post once you connect in Settings.</p>
       ${s.boardId ? `<input type="hidden" id="ps-board" value="${esc(s.boardId)}">` : '<input type="text" id="ps-board" placeholder="Board id (connect Pinterest to pick from a list)">'}`;
  return `<div class="sx-panel"><h2>Publish</h2>
    <div class="pg-pub">
      <div>${final}<a class="sx-link" href="${esc(p.finalUrl || '#')}" download="${esc(slugify((p.pitch || {}).headline))}.png" target="_blank" rel="noopener">Open full size</a></div>
      <div>
        ${p.stage === 'failed' ? `<p class="pg-warn">Posting failed: ${esc(pub.lastError || 'unknown error')}. Fix the cause and schedule again.</p>` : ''}
        ${s.blocked && p.stage === 'scheduled' ? `<p class="pg-warn">${esc(s.blocked)}</p>` : ''}
        ${p.stage === 'scheduled' ? `<p><b>Scheduled</b> for ${esc(fmtDate(s.atISO))} → ${s.destination === 'pinterest' ? `Pinterest · ${esc(s.boardName || s.boardId)}` : 'manual posting'}.</p>` : ''}
        ${canSchedule ? `
        <div class="fld"><span class="fld-lbl">Where</span>
          <label class="chk"><input type="radio" name="ps-dest" value="pinterest" ${dest === 'pinterest' ? 'checked' : ''}> Pinterest (posted automatically)</label>
          <label class="chk"><input type="radio" name="ps-dest" value="manual" ${dest === 'manual' ? 'checked' : ''}> Manual — I'll download and post it myself</label>
        </div>
        <div class="fld" id="ps-board-wrap" ${dest === 'pinterest' ? '' : 'hidden'}><span class="fld-lbl">Board</span>${pinOpt}</div>
        <div class="fld"><span class="fld-lbl">When <span class="fld-hint">(your local time — first open day is suggested)</span></span><input type="datetime-local" id="ps-when" value="${esc(when)}"></div>
        <div class="row-actions pg-pub-actions">
          ${p.stage === 'scheduled' ? `<button class="sx-btn" data-act="unschedule" data-id="${esc(p.id)}" ${busyAttr(p.id, 'unschedule')}>Unschedule</button>` : ''}
          <button class="sx-btn" data-act="markposted" data-id="${esc(p.id)}" ${busyAttr(p.id, 'markPosted')}>Mark as posted</button>
          ${p.stage === 'scheduled' && s.destination === 'pinterest' ? `<button class="sx-btn" data-act="postnow" data-id="${esc(p.id)}" ${busyAttr(p.id, 'postNow')}>Post now</button>` : ''}
          <button class="sx-btn primary" id="ps-save" ${busyAttr(p.id, 'schedule')}>${p.stage === 'scheduled' ? 'Update schedule' : 'Schedule'}</button>
        </div>` : ''}
      </div>
    </div></div>`;
}

function activityPanel(p) {
  const d = [...(p.decisions || [])].reverse().slice(0, 30);
  if (!d.length) return '';
  return `<details class="sx-panel"><summary><h2>Activity</h2></summary><ul class="pg-log">${d.map((e) =>
    `<li><span class="sx-muted">${esc(fmtDate(e.atISO))}</span> ${esc(e.action)} <span class="sx-muted">· ${esc(e.by)}</span>${e.note ? `<div class="pg-log-note">${esc(e.note)}</div>` : ''}</li>`).join('')}</ul></details>`;
}

// ── Composer ─────────────────────────────────────────────────────────────────
function imageEl(path) {
  if (!IMG.has(path)) {
    IMG.set(path, act('imageData', { path }).then((r) => new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = `data:${r.mime};base64,${r.b64}`; // data: URL keeps the canvas exportable
    })).catch((e) => { IMG.delete(path); throw e; }));
  }
  return IMG.get(path);
}
let drawSeq = 0;
async function drawCompose(p) {
  const canvas = $('pg-canvas');
  if (!canvas) return;
  const c = composeState(p);
  const seq = ++drawSeq;
  const im = (p.images || []).find((i) => i.id === c.imageId) || (p.images || [])[0];
  const spec = { ...c, palette: (p.pitch || {}).palette || [], image: null };
  await loadPinFonts();
  renderPin(canvas, spec);
  if (!im) return;
  const loading = $('pg-canvas-loading');
  if (loading) loading.hidden = false;
  try {
    const el = await imageEl(im.path);
    if (seq !== drawSeq || !$('pg-canvas')) return;
    renderPin($('pg-canvas'), { ...spec, image: el });
  } catch (e) {
    toast('Could not load that image: ' + errMsg(e), 'err');
  } finally {
    const l = $('pg-canvas-loading'); if (l) l.hidden = true;
  }
}
function canvasBlob() {
  return new Promise((resolve, reject) => $('pg-canvas').toBlob((b) => (b ? resolve(b) : reject(new Error('Could not export the design.'))), 'image/png'));
}

// ── Workspace wiring ─────────────────────────────────────────────────────────
function wireWork(p) {
  const w = $('pg-work');
  // Chat
  const send = $('pg-chat-send');
  if (send) {
    const go = async () => {
      const inp = $('pg-chat-input');
      const message = inp.value.trim();
      if (!message) return;
      const chat = $('pg-chat');
      chat.insertAdjacentHTML('beforeend', `<div class="pg-msg me"><div class="who">You</div><div class="bubble">${esc(message)}</div></div><div class="pg-msg ai pending"><div class="who">Claude</div><div class="bubble"><span class="pg-spin"></span></div></div>`);
      chat.scrollTop = chat.scrollHeight;
      inp.value = '';
      const r = await run(p.id, 'chat', { message });
      if (r && r.pitch) { delete COMPOSE[p.id]; toast('Pitch updated'); }
      if (!r) inp.value = message;
      renderWork(true);
    };
    send.onclick = go;
    $('pg-chat-input').onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go(); };
    const chat = $('pg-chat'); chat.scrollTop = chat.scrollHeight;
  }
  // Pitch form
  const save = $('pf-save');
  if (save) save.onclick = async () => {
    const r = await run(p.id, 'updatePitch', { pitch: readPitchForm() }, 'Pitch saved');
    if (r) { delete COMPOSE[p.id]; renderWork(true); }
  };
  // Generate
  const gen = $('pg-gen-go');
  if (gen) gen.onclick = async () => {
    const referenceIds = [...w.querySelectorAll('.pg-ref-cb:checked')].map((cb) => cb.value).slice(0, 3);
    $('pg-gen-hint').textContent = 'Generating… this can take up to a minute.';
    const r = await run(p.id, 'generate', { count: Number($('pg-gen-count').value), note: $('pg-gen-note').value.trim(), referenceIds });
    if (r) {
      const best = [...(r.images || [])].sort((a, b) => ((b.review || {}).score || 0) - ((a.review || {}).score || 0))[0];
      if (best) composeState(p).imageId = best.id;
      toast(`${(r.images || []).length} image(s) ready${(r.errors || []).length ? ` · ${r.errors.length} failed` : ''}`);
    }
    const h = $('pg-gen-hint'); if (h) h.textContent = 'Takes about 20–60 seconds.';
  };
  w.querySelectorAll('.pg-ref-cb').forEach((cb) => cb.addEventListener('change', () => {
    const on = w.querySelectorAll('.pg-ref-cb:checked');
    if (on.length > 3) { cb.checked = false; toast('Up to 3 references', 'err'); }
  }));
  // Compose controls
  const c = COMPOSE[p.id];
  const bind = (id, key, num = false) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('input', () => { c[key] = num ? Number(el.value) : el.value; drawCompose(p); });
  };
  bind('pc-template', 'template'); bind('pc-kicker', 'kicker'); bind('pc-headline', 'headline');
  bind('pc-focus', 'focusY', true); bind('pc-footer', 'footer');
  const dl = $('pc-download');
  if (dl) dl.onclick = async () => {
    try {
      const blob = await canvasBlob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `${slugify(c.headline)}.png`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { toast(errMsg(e), 'err'); }
  };
  const ap = $('pc-approve');
  if (ap) ap.onclick = async () => {
    const key = `${p.id}:approveCreative`;
    if (BUSY.has(key)) return;
    BUSY.add(key); refreshBusy();
    try {
      await drawCompose(p);
      const blob = await canvasBlob();
      const finalPath = `postGenerator/final/${p.id}-${Date.now()}.png`;
      await uploadBytes(sref(storage, finalPath), blob, { contentType: 'image/png' });
      const finalUrl = await getDownloadURL(sref(storage, finalPath));
      await act('approveCreative', { postId: p.id, finalPath, finalUrl, imageId: c.imageId, design: { ...c } });
      toast('Final design approved — now choose where and when');
    } catch (e) { toast(errMsg(e), 'err'); }
    finally { BUSY.delete(key); refreshBusy(); }
  };
  // Publish controls
  w.querySelectorAll('input[name="ps-dest"]').forEach((r) => r.addEventListener('change', () => {
    $('ps-board-wrap').hidden = r.value !== 'pinterest' || !r.checked;
  }));
  const ps = $('ps-save');
  if (ps) ps.onclick = async () => {
    const dest = (w.querySelector('input[name="ps-dest"]:checked') || {}).value;
    const boardEl = $('ps-board');
    const boardId = dest === 'pinterest' && boardEl ? boardEl.value.trim() : '';
    let boardName = '';
    if (boardEl && boardEl.tagName === 'SELECT' && boardEl.selectedIndex > 0) boardName = boardEl.options[boardEl.selectedIndex].text;
    const whenVal = $('ps-when').value;
    if (!whenVal) { toast('Pick a date and time', 'err'); return; }
    const at = new Date(whenVal); // datetime-local is parsed as local time
    const clash = POSTS.find((o) => o.id !== p.id && ['scheduled', 'posted'].includes(o.stage)
      && localDateKey(new Date(o.stage === 'posted' ? (o.publish || {}).postedAtISO : (o.schedule || {}).atISO)) === localDateKey(at));
    if (clash && !confirm(`"${(clash.pitch || {}).headline}" is already on that day. Schedule anyway?`)) return;
    const r = await run(p.id, 'schedule', { destination: dest, boardId, boardName, atISO: at.toISOString() },
      `Scheduled for ${fmtDate(at.toISOString())}`);
    if (r) renderWork(true);
  };
}

// ── Global click handling ────────────────────────────────────────────────────
document.addEventListener('click', async (e) => {
  const tabBtn = e.target.closest('#pg-tabs .sx-tab');
  if (tabBtn) { setTab(tabBtn.dataset.tab); return; }
  const tabLink = e.target.closest('[data-tab-link]');
  if (tabLink) { e.preventDefault(); setTab(tabLink.dataset.tabLink); return; }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const a = el.dataset.act;
  const id = el.dataset.id;
  if (a === 'open') { openWork(id); return; }
  if (a === 'back') { closeWork(); return; }
  if (a === 'refresh') { renderWork(true); return; }
  if (a === 'approve') {
    const r = await run(id, 'approvePitch', {}, 'Pitch approved — it’s in production');
    if (r && OPEN === id) renderWork(true);
    return;
  }
  if (a === 'reject') {
    const reason = await ask({ title: 'Reject this pitch?', help: 'Say why in a few words — the scout reads this so it stops pitching things like it.', placeholder: 'e.g. too similar to last week, colors too cold, not our market', ok: 'Reject' });
    if (reason === null) return;
    const r = await run(id, 'rejectPitch', { reason }, 'Rejected');
    if (r && OPEN === id) closeWork();
    return;
  }
  if (a === 'archive') { if (await run(id, 'archive', {}, 'Archived')) closeWork(); return; }
  if (a === 'reopen') { const r = await run(id, 'reopen', {}, 'Reopened'); if (r && OPEN === id) renderWork(true); return; }
  if (a === 'unschedule') { if (await run(id, 'unschedule', {}, 'Unscheduled')) renderWork(true); return; }
  if (a === 'postnow') {
    if (!confirm('Post this to Pinterest right now?')) return;
    if (await run(id, 'postNow', {}, 'Posted to Pinterest')) renderWork(true);
    return;
  }
  if (a === 'markposted') {
    const url = await ask({ title: 'Mark as posted', help: 'Paste the link to the live post (optional).', placeholder: 'https://…', ok: 'Mark posted' });
    if (url === null) return;
    if (await run(id, 'markPosted', { url }, 'Marked as posted')) renderWork(true);
    return;
  }
  if (a === 'pick') {
    const p = byId(OPEN); if (!p) return;
    composeState(p).imageId = el.dataset.img;
    document.querySelectorAll('.pg-img').forEach((b) => b.classList.toggle('sel', b === el));
    drawCompose(p);
    return;
  }
  if (a === 'pal-add') {
    e.preventDefault();
    const wrap = $('pf-palette');
    if (wrap.children.length >= 6) { toast('Up to 6 colors', 'err'); return; }
    wrap.insertAdjacentHTML('beforeend', `<div class="pg-pal-row"><input type="color" value="#CCCCCC" data-f="hex"><input type="text" data-f="brand" placeholder="Brand" value="Sherwin-Williams"><input type="text" data-f="name" placeholder="Color name"><input type="text" data-f="code" placeholder="Code"><button class="sx-link" data-act="pal-del" aria-label="Remove color">✕</button></div>`);
    return;
  }
  if (a === 'pal-del') { e.preventDefault(); el.closest('.pg-pal-row').remove(); return; }
  if (a === 'delref') {
    const r = REFS.find((x) => x.id === id);
    if (!r || !confirm('Remove this reference?')) return;
    try {
      await deleteDoc(doc(db, 'postReferences', id));
      await deleteObject(sref(storage, r.path)).catch(() => {});
      toast('Removed');
    } catch (err) { toast(errMsg(err), 'err'); }
  }
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('pg-day') && e.target.dataset.id) {
    e.preventDefault(); openWork(e.target.dataset.id);
  }
});

$('pg-scout').onclick = async () => {
  const count = Number($('pg-scout-count').value) || 4;
  const btn = $('pg-scout');
  btn.disabled = true; btn.textContent = 'Scouting…';
  banner('<span class="pg-spin"></span> Reading your leads, site traffic and current trends… this usually takes 1–3 minutes.');
  try {
    const r = await act('scout', { count });
    const n = (r.created || []).length;
    banner('');
    toast(n ? `${n} new pitch${n === 1 ? '' : 'es'}` : 'The scout came back empty — try again', n ? 'ok' : 'err');
    if (n) setTab('pitches');
  } catch (e) {
    banner(''); toast(errMsg(e), 'err');
  } finally { btn.disabled = false; btn.textContent = 'Scout now'; }
};

// ── Boot ─────────────────────────────────────────────────────────────────────
whenAdmin.then(async () => {
  const params = new URLSearchParams(location.search);
  if (params.get('pinterest') === 'connected') { toast('Pinterest connected'); TAB = 'settings'; }
  if (params.get('pinterest') === 'error') { toast('Pinterest: ' + (params.get('msg') || 'connection failed'), 'err'); TAB = 'settings'; }
  if (location.hash === '#settings') TAB = 'settings';
  if (params.has('pinterest')) history.replaceState(null, '', location.pathname);
  document.querySelectorAll('#pg-tabs .sx-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === TAB));

  try { const s = await getDoc(doc(db, 'settings', 'postGenerator')); SETTINGS = s.exists() ? s.data() : {}; } catch (e) { console.warn(e); }

  onSnapshot(query(collection(db, 'postReferences'), orderBy('createdAtISO', 'desc'), limit(60)), (snap) => {
    REFS = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (TAB === 'settings' && !OPEN) renderView();
  }, (e) => console.warn('refs', e));

  let first = true;
  onSnapshot(query(collection(db, 'generatedPosts'), orderBy('createdAtISO', 'desc'), limit(300)), (snap) => {
    POSTS = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (first) {
      first = false;
      const m = location.hash.match(/^#post=(.+)$/);
      if (m && byId(decodeURIComponent(m[1]))) { renderView(); openWork(decodeURIComponent(m[1])); return; }
    }
    if (OPEN) {
      renderCounts();
      const p = byId(OPEN);
      if (!p || (p.updatedAtISO || '') !== OPEN_VERSION) renderWork(false);
    } else if (TAB !== 'settings') renderView();
    else renderCounts();
  }, (e) => { $('pg-view').innerHTML = `<div class="sx-err">Could not load posts: ${esc(errMsg(e))}</div>`; });

  loadPinterest();
});
