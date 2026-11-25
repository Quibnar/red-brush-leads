// news-ideas.js — "Article ideas" on the News page (the topic scout).
//
// The scout (nightly at 4:30 AM Pacific, or "Find ideas now") suggests topics
// with the evidence behind each one. Nothing is written until a person clicks
// "Draft it" — then the assistant writes a NEW draft for review. Ideas are
// stored in `articleIdeas`, which the page can read but only the server writes.
import { db } from './firebase-init.js';
import { collection, onSnapshot, query, where, orderBy, limit } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { $, esc, fmtWhen, assistantCall, friendly } from './news-shared.js';

const SOURCE_LABEL = { 'search-console': 'Google search', internal: 'Our data', web: 'Web', seasonal: 'Season' };
let api = null;
let NEW = [];
let REJECTED = [];
let STATUS = null;
const working = new Set();   // idea ids being drafted
const rejecting = new Set(); // idea ids showing the reason box

export function initIdeas(editorApi) {
  api = editorApi;
  $('ideas-find').addEventListener('click', findNow);
  $('ideas-settings-btn').addEventListener('click', () => { $('ideas-form').hidden = !$('ideas-form').hidden; fillForm(); });
  $('ideas-form').addEventListener('submit', saveSettings);

  onSnapshot(query(collection(db, 'articleIdeas'), where('status', '==', 'new'), orderBy('createdAtISO', 'desc'), limit(30)),
    (snap) => { NEW = snap.docs.map((d) => ({ id: d.id, ...d.data() })); render(); },
    (err) => { $('ideas-list').innerHTML = `<div class="nw-rev-empty">Could not load ideas: ${esc(err.message)}</div>`; });
  onSnapshot(query(collection(db, 'articleIdeas'), where('status', '==', 'rejected'), orderBy('createdAtISO', 'desc'), limit(10)),
    (snap) => { REJECTED = snap.docs.map((d) => ({ id: d.id, ...d.data() })); renderRejected(); },
    () => { /* the index may still be building; the list just stays empty */ });
  loadStatus();
}

async function loadStatus() {
  try { STATUS = (await assistantCall({ action: 'scoutStatus' })).data; } catch (err) {
    $('ideas-status').textContent = 'Scout status unavailable: ' + friendly(err);
    return;
  }
  renderStatus();
}

function renderStatus() {
  if (!STATUS) return;
  const s = STATUS.settings;
  const sc = STATUS.searchConsole;
  $('ideas-status').innerHTML = `${s.nightly ? `Nightly scout on · up to ${s.ideasPerNight} ideas a night (holds at ${s.maxPending} waiting)` : 'Nightly scout off'} ·
    Google Search Console: ${sc.connected ? `<span class="ok">connected</span>` : '<span class="warn">not connected</span> <button type="button" class="nw-link" id="sc-help-btn">How to connect</button>'}`;
  const help = $('sc-help');
  help.innerHTML = sc.connected ? '' : `<p>Search Console tells the scout which searches the site already shows up for. To connect it (one time):</p>
    <ol><li>In Google Cloud Shell or PowerShell: <code>gcloud services enable searchconsole.googleapis.com --project red-brush</code></li>
    <li>In <a href="https://search.google.com/search-console/users" target="_blank" rel="noopener">Search Console → Settings → Users and permissions</a>, click <strong>Add user</strong>, enter <code>${esc(STATUS.serviceAccount || '851957983797-compute@developer.gserviceaccount.com')}</code> and choose <strong>Restricted</strong>.</li>
    <li>Reload this page.</li></ol>
    <p class="side-note">Current message: ${esc(sc.error || '')}</p>`;
  const b = $('sc-help-btn');
  if (b) b.addEventListener('click', () => { help.hidden = !help.hidden; });
}

function render() {
  const box = $('ideas-list');
  $('ideas-count').textContent = NEW.length ? String(NEW.length) : '';
  if (!NEW.length) {
    box.innerHTML = '<div class="nw-rev-empty">No ideas waiting. The scout runs nightly, or click “Find ideas now”.</div>';
    return;
  }
  box.innerHTML = NEW.map((x) => {
    const ev = (x.evidence || []).map((e) => `<li><span class="ev-src ev-${esc(e.source)}">${esc(SOURCE_LABEL[e.source] || e.source)}</span> ${esc(e.signal)}${e.url ? ` <a href="${esc(e.url)}" target="_blank" rel="noopener">source ↗</a>` : ''}</li>`).join('');
    const busy = working.has(x.id);
    const askReason = rejecting.has(x.id);
    return `<div class="idea" data-id="${esc(x.id)}">
      <div class="idea-title">${esc(x.title)}</div>
      <div class="idea-meta">${esc(x.category || 'Guides')}${x.targetQuery ? ` · target search: “${esc(x.targetQuery)}”` : ''} · ${esc(fmtWhen(x.createdAtISO))}${x.source === 'nightly' ? ' · nightly' : ''}</div>
      <p class="idea-angle">${esc(x.angle)}</p>
      <ul class="idea-ev">${ev}</ul>
      ${x.differsFrom ? `<div class="side-note">Differs from existing: ${esc(x.differsFrom)}</div>` : ''}
      <details class="idea-outline"><summary>Outline (${(x.outline || []).length} sections)</summary><ol>${(x.outline || []).map((o) => `<li>${esc(o)}</li>`).join('')}</ol></details>
      ${askReason ? `<div class="idea-reject"><input type="text" placeholder="Why not? (helps the scout learn — optional)" data-reason="${esc(x.id)}" maxlength="400">
          <button type="button" class="nw-btn small" data-act="reject-confirm">Reject idea</button>
          <button type="button" class="nw-link" data-act="reject-cancel">Cancel</button></div>`
        : `<div class="idea-actions">
          <button type="button" class="nw-btn small primary" data-act="draft"${busy ? ' disabled' : ''}>${busy ? 'Writing the draft… (about a minute)' : 'Draft it'}</button>
          <button type="button" class="nw-btn small" data-act="reject"${busy ? ' disabled' : ''}>Reject</button></div>`}
    </div>`;
  }).join('');
  box.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => onAct(b)));
}

function renderRejected() {
  const wrap = $('ideas-rejected');
  if (!REJECTED.length) { wrap.hidden = true; return; }
  wrap.hidden = false;
  $('ideas-rejected-list').innerHTML = REJECTED.map((x) => `<div class="idea-rej">
      <span>${esc(x.title)}${x.rejectReason ? ` — <em>${esc(x.rejectReason)}</em>` : ''}</span>
      <button type="button" class="nw-link" data-restore="${esc(x.id)}">Restore</button></div>`).join('');
  $('ideas-rejected-list').querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await assistantCall({ action: 'restoreIdea', ideaId: b.dataset.restore }); } catch (err) { b.disabled = false; alert(friendly(err)); }
  }));
}

async function onAct(btn) {
  const id = btn.closest('.idea').dataset.id;
  const act = btn.dataset.act;
  if (act === 'reject') { rejecting.add(id); render(); const i = document.querySelector(`[data-reason="${CSS.escape(id)}"]`); if (i) i.focus(); return; }
  if (act === 'reject-cancel') { rejecting.delete(id); render(); return; }
  if (act === 'reject-confirm') {
    const reason = (document.querySelector(`[data-reason="${CSS.escape(id)}"]`) || {}).value || '';
    btn.disabled = true;
    try { await assistantCall({ action: 'rejectIdea', ideaId: id, reason }); rejecting.delete(id); } catch (err) { btn.disabled = false; alert(friendly(err)); }
    return;
  }
  if (act === 'draft') {
    working.add(id); render();
    try {
      const r = (await assistantCall({ action: 'draftIdea', ideaId: id })).data;
      api.openEditor(r.articleId);
    } catch (err) {
      alert('Could not draft it: ' + friendly(err));
    } finally { working.delete(id); render(); }
  }
}

async function findNow() {
  const btn = $('ideas-find');
  btn.disabled = true;
  btn.textContent = 'Researching… (1–2 minutes)';
  try {
    const r = (await assistantCall({ action: 'scout', count: 3 })).data;
    $('ideas-msg').textContent = r.created.length
      ? `Added ${r.created.length} idea${r.created.length === 1 ? '' : 's'}.`
      : 'No new ideas this time' + (r.errors && r.errors.length ? ` (${r.errors[0]})` : '') + '.';
  } catch (err) {
    $('ideas-msg').textContent = friendly(err);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Find ideas now';
    setTimeout(() => { $('ideas-msg').textContent = ''; }, 8000);
  }
}

function fillForm() {
  if (!STATUS) return;
  const s = STATUS.settings;
  $('ideas-nightly').checked = s.nightly;
  $('ideas-per-night').value = s.ideasPerNight;
  $('ideas-max').value = s.maxPending;
  $('ideas-guidance').value = s.guidance;
}

async function saveSettings(e) {
  e.preventDefault();
  $('ideas-form-msg').textContent = 'Saving…';
  try {
    const r = (await assistantCall({ action: 'saveScoutSettings', settings: {
      nightly: $('ideas-nightly').checked, ideasPerNight: Number($('ideas-per-night').value), maxPending: Number($('ideas-max').value), guidance: $('ideas-guidance').value,
    } })).data;
    if (STATUS) STATUS.settings = r.settings;
    renderStatus();
    $('ideas-form-msg').textContent = 'Saved.';
    setTimeout(() => { $('ideas-form').hidden = true; $('ideas-form-msg').textContent = ''; }, 1500);
  } catch (err) { $('ideas-form-msg').textContent = friendly(err); }
}
