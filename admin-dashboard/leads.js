// Red Brush Admin Dashboard — functional Leads page.
// Live Firestore leads (read/updated under the admin custom claim), ported from
// the original React admin. Importing auth-gate.js runs the whole-dashboard sign-in gate.
import { whenAdmin } from './auth-gate.js';
import { db } from './firebase-init.js';
import {
  collection, query, orderBy, onSnapshot, doc, updateDoc, setDoc,
  arrayUnion, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { sourceLabel, timelineHtml, fetchSession, fetchSessionEvents } from './journeys-view.js';

// ── Labels / statuses (mirrors the shared lead schema) ───────────────────────
const PROJECT_TYPE_LABELS = {
  interior: 'Interior Painting', exterior: 'Exterior Painting',
  'interior-exterior': 'Interior + Exterior', cabinets: 'Cabinet Painting',
  'deck-fence': 'Deck / Fence Staining', commercial: 'Commercial', other: 'Something Else',
};
const TIMELINE_LABELS = {
  asap: 'As soon as possible', '2-4-weeks': 'In 2–4 weeks',
  '1-3-months': 'In 1–3 months', flexible: 'Flexible / planning',
};
const BUDGET_LABELS = {
  'under-1k': 'Under $1,000', '1k-3k': '$1,000 – $3,000', '3k-5k': '$3,000 – $5,000',
  '5k-10k': '$5,000 – $10,000', 'over-10k': 'Over $10,000', 'not-sure': 'Not sure yet',
};
const LEAD_STATUSES = ['new', 'contacted', 'reached', 'quoted', 'won', 'lost'];
const STATUS_LABELS = { new: 'New', contacted: 'Contacted', reached: 'Reached', quoted: 'Quoted', won: 'Won', lost: 'Lost' };

const projectLabel = (v) => PROJECT_TYPE_LABELS[v] || v || '—';
const timelineLabel = (v) => (v ? (TIMELINE_LABELS[v] || v) : '—');
const budgetLabel = (v) => (v ? (BUDGET_LABELS[v] || v) : '—');

function esc(s) {
  const d = document.createElement('div');
  d.textContent = s == null ? '' : String(s);
  return d.innerHTML;
}
function leadCreatedAt(l) {
  if (l.createdAtISO) { const d = new Date(l.createdAtISO); if (!isNaN(d)) return d; }
  if (l.createdAt && typeof l.createdAt.toDate === 'function') return l.createdAt.toDate();
  return null;
}
function fmtDate(d) {
  return d ? d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
}

// ── State ────────────────────────────────────────────────────────────────────
let ALL = [];
let ADMIN_EMAIL = 'admin';
const filters = { status: 'all', type: 'all', search: '' };
let openLeadId = null;

// ── Boot (only after admin verified) ─────────────────────────────────────────
whenAdmin.then((user) => {
  ADMIN_EMAIL = (user && user.email) || 'admin';
  initTabs();
  initFilters();
  subscribeLeads();
  subscribeSettings();
});

// ── Tabs ─────────────────────────────────────────────────────────────────────
function initTabs() {
  const tabLeads = document.getElementById('tab-leads');
  const tabSettings = document.getElementById('tab-settings');
  const viewLeads = document.getElementById('view-leads');
  const viewSettings = document.getElementById('view-settings');
  function show(which) {
    const leads = which === 'leads';
    viewLeads.hidden = !leads; viewSettings.hidden = leads;
    tabLeads.classList.toggle('active', leads);
    tabSettings.classList.toggle('active', !leads);
  }
  tabLeads.addEventListener('click', (e) => { e.preventDefault(); show('leads'); });
  tabSettings.addEventListener('click', (e) => { e.preventDefault(); show('settings'); });
}

// ── Filters ──────────────────────────────────────────────────────────────────
function initFilters() {
  const statusSel = document.getElementById('filter-status');
  statusSel.innerHTML = '<option value="all">All statuses</option>' +
    LEAD_STATUSES.map((s) => `<option value="${s}">${STATUS_LABELS[s]}</option>`).join('');
  const typeSel = document.getElementById('filter-type');
  typeSel.innerHTML = '<option value="all">All projects</option>' +
    Object.keys(PROJECT_TYPE_LABELS).map((t) => `<option value="${t}">${PROJECT_TYPE_LABELS[t]}</option>`).join('');

  statusSel.addEventListener('change', (e) => { filters.status = e.target.value; render(); });
  typeSel.addEventListener('change', (e) => { filters.type = e.target.value; render(); });
  document.getElementById('lead-search').addEventListener('input', (e) => { filters.search = e.target.value; render(); });
  document.getElementById('btn-export').addEventListener('click', exportCsv);
}

// ── Live data ────────────────────────────────────────────────────────────────
function subscribeLeads() {
  const q = query(collection(db, 'leads'), orderBy('createdAt', 'desc'));
  onSnapshot(q, (snap) => {
    ALL = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    render();
    if (openLeadId) renderModal(); // keep an open detail view in sync
  }, (err) => {
    document.getElementById('lead-rows').innerHTML = '';
    const empty = document.getElementById('lead-empty');
    empty.hidden = false;
    empty.textContent = 'Could not load leads: ' + err.message;
  });
}

function filtered() {
  const term = filters.search.trim().toLowerCase();
  return ALL.filter((l) => {
    if (filters.status !== 'all' && l.status !== filters.status) return false;
    if (filters.type !== 'all' && l.projectType !== filters.type) return false;
    if (term) {
      const hay = `${l.firstName} ${l.lastName} ${l.email} ${l.phone} ${l.zipCode}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });
}

function render() {
  renderMetrics();
  renderRows();
}

function renderMetrics() {
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let thisWeek = 0, open = 0, won = 0;
  for (const l of ALL) {
    const c = leadCreatedAt(l);
    if (c && c.getTime() >= weekAgo) thisWeek++;
    if (l.status === 'new' || l.status === 'contacted' || l.status === 'reached' || l.status === 'quoted') open++;
    if (l.status === 'won') won++;
  }
  const tiles = [
    ['Total leads', ALL.length], ['New this week', thisWeek], ['Open', open], ['Won', won],
  ];
  document.getElementById('lead-metrics').innerHTML = tiles.map(
    ([lbl, num]) => `<div class="lead-metric"><div class="num">${num}</div><div class="lbl">${lbl}</div></div>`
  ).join('');
}

function statusPill(status) {
  const s = LEAD_STATUSES.includes(status) ? status : 'new';
  return `<span class="status-pill status-${s}">${STATUS_LABELS[s]}</span>`;
}

function renderRows() {
  const rows = filtered();
  const tbody = document.getElementById('lead-rows');
  const empty = document.getElementById('lead-empty');
  if (rows.length === 0) {
    tbody.innerHTML = '';
    empty.hidden = false;
    empty.textContent = ALL.length === 0 ? 'No leads yet.' : 'No leads match these filters.';
  } else {
    empty.hidden = true;
    tbody.innerHTML = rows.map((l) => `
      <tr data-id="${esc(l.id)}">
        <td><div class="lead-name">${esc(l.firstName)} ${esc(l.lastName)}</div>
            <div class="lead-sub hide-sm-inline">${esc(projectLabel(l.projectType))}</div></td>
        <td class="hide-sm">${esc(projectLabel(l.projectType))}</td>
        <td class="hide-sm">${esc(l.email)}<div class="lead-sub">${esc(l.phone)}</div></td>
        <td class="hide-sm">${esc(fmtDate(leadCreatedAt(l)))}</td>
        <td>${statusPill(l.status)}</td>
      </tr>`).join('');
    tbody.querySelectorAll('tr').forEach((tr) => {
      tr.addEventListener('click', () => openModal(tr.getAttribute('data-id')));
    });
  }
  document.getElementById('lead-count').textContent =
    `Showing ${rows.length} of ${ALL.length} lead${ALL.length === 1 ? '' : 's'}.`;
}

// ── CSV ──────────────────────────────────────────────────────────────────────
function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function exportCsv() {
  const rows = filtered();
  const header = ['Created', 'Status', 'First', 'Last', 'Phone', 'Email', 'ZIP', 'Project', 'Timeline', 'Budget', 'Description'];
  const body = rows.map((l) => [
    leadCreatedAt(l) ? leadCreatedAt(l).toISOString() : '', l.status, l.firstName, l.lastName,
    l.phone, l.email, l.zipCode, l.projectType, l.timeline || '', l.budget || '', l.description || '',
  ]);
  const csv = [header, ...body].map((r) => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `redbrush-leads-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  URL.revokeObjectURL(url);
}

// ── Detail modal ─────────────────────────────────────────────────────────────
function openModal(id) { openLeadId = id; renderModal(); }
function closeModal() { openLeadId = null; document.getElementById('lead-modal').hidden = true; }

function renderModal() {
  const modal = document.getElementById('lead-modal');
  const inner = document.getElementById('lead-modal-inner');
  const l = ALL.find((x) => x.id === openLeadId);
  if (!l) { modal.hidden = true; return; }
  const created = leadCreatedAt(l);
  const notes = [...(l.notes || [])].sort((a, b) => (a.at < b.at ? 1 : -1));
  inner.innerHTML = `
    <div class="modal-head">
      <div>
        <h2>${esc(l.firstName)} ${esc(l.lastName)}</h2>
        <div class="sub">${esc(projectLabel(l.projectType))}${created ? ' · received ' + esc(created.toLocaleString()) : ''}</div>
      </div>
      <button class="modal-close" id="modal-close" aria-label="Close">×</button>
    </div>
    <div class="modal-body">
      <div class="status-row">
        <span class="field-row"><span class="k">Status</span></span>
        <select id="status-select">${LEAD_STATUSES.map((s) => `<option value="${s}"${s === l.status ? ' selected' : ''}>${STATUS_LABELS[s]}</option>`).join('')}</select>
      </div>

      <div class="modal-section">
        <div class="modal-grid">
          <div class="field-row"><div class="k">Email</div><div class="v"><a href="mailto:${esc(l.email)}">${esc(l.email)}</a></div></div>
          <div class="field-row"><div class="k">Phone</div><div class="v"><a href="tel:${esc(l.phone)}">${esc(l.phone)}</a></div></div>
          <div class="field-row"><div class="k">ZIP</div><div class="v">${esc(l.zipCode)}</div></div>
          <div class="field-row"><div class="k">Timeline</div><div class="v">${esc(timelineLabel(l.timeline))}</div></div>
          <div class="field-row"><div class="k">Budget</div><div class="v">${esc(budgetLabel(l.budget))}</div></div>
          <div class="field-row"><div class="k">Project</div><div class="v">${esc(projectLabel(l.projectType))}</div></div>
        </div>
        ${l.description ? `<div class="field-row" style="margin-top:14px;"><div class="k">Description</div><div class="v" style="white-space:pre-wrap;">${esc(l.description)}</div></div>` : ''}
      </div>

      ${(l.stage || l.matchedPainterName) ? `
      <div class="modal-section">
        <h3>Match &amp; response</h3>
        <div class="modal-grid">
          <div class="field-row"><div class="k">Stage</div><div class="v">${esc(l.stage || 'requested')}</div></div>
          <div class="field-row"><div class="k">Matched painter</div><div class="v">${l.matchedPainterName ? `<a href="https://redbrushpainting.com/painters/${esc(l.matchedPainterSlug || '')}" target="_blank" rel="noopener">${esc(l.matchedPainterName)}</a>${l.matchedCity === false ? ' <span class="lead-sub">(service match, not city)</span>' : ''}` : '<span class="lead-sub">No painter matched</span>'}</div></div>
          ${l.firstResponseAtISO ? `<div class="field-row"><div class="k">Auto-responded</div><div class="v">${esc(new Date(l.firstResponseAtISO).toLocaleString())}</div></div>` : ''}
        </div>
      </div>` : ''}

      ${l.source && l.source.sessionId ? `
      <div class="modal-section">
        <h3>Visitor journey</h3>
        <div class="lead-journey" id="lead-journey-body"><div class="lead-sub">Loading…</div></div>
      </div>` : `
      <div class="modal-section">
        <h3>Visitor journey</h3>
        <p class="lead-sub">No visitor session is linked to this lead — it predates journey tracking, or the visitor had tracking blocked.</p>
      </div>`}

      <div class="modal-section">
        <h3>Notes</h3>
        <textarea class="note-input" id="note-input" placeholder="Add an internal note…"></textarea>
        <div style="margin-top:8px;"><button class="lead-btn primary" id="note-add">Add note</button></div>
        <ul class="note-list">
          ${notes.length ? notes.map((n) => `<li class="note-item"><div class="txt">${esc(n.text)}</div><div class="by">${esc(n.by)} · ${esc(new Date(n.at).toLocaleString())}</div></li>`).join('') : '<li class="lead-sub">No notes yet.</li>'}
        </ul>
      </div>
    </div>`;
  modal.hidden = false;
  if (l.source && l.source.sessionId) renderLeadJourney(l.source.sessionId);

  inner.querySelector('#modal-close').addEventListener('click', closeModal);
  modal.onclick = (e) => { if (e.target === modal) closeModal(); };

  inner.querySelector('#status-select').addEventListener('change', async (e) => {
    const next = e.target.value;
    try {
      await updateDoc(doc(db, 'leads', l.id), { status: next, updatedAtISO: new Date().toISOString(), updatedAt: serverTimestamp() });
    } catch (err) { alert('Could not update status: ' + err.message); }
  });

  inner.querySelector('#note-add').addEventListener('click', async () => {
    const ta = inner.querySelector('#note-input');
    const text = ta.value.trim();
    if (!text) return;
    try {
      await updateDoc(doc(db, 'leads', l.id), {
        notes: arrayUnion({ text, at: new Date().toISOString(), by: ADMIN_EMAIL }),
        updatedAtISO: new Date().toISOString(), updatedAt: serverTimestamp(),
      });
      ta.value = '';
    } catch (err) { alert('Could not save note: ' + err.message); }
  });
}

// ── Settings ─────────────────────────────────────────────────────────────────
let SETTINGS = { emailTo: [], smsTo: [], sendHomeownerConfirmation: true };

function subscribeSettings() {
  onSnapshot(doc(db, 'settings', 'notifications'), (snap) => {
    const d = snap.data() || {};
    SETTINGS = {
      emailTo: Array.isArray(d.emailTo) ? d.emailTo : [],
      smsTo: Array.isArray(d.smsTo) ? d.smsTo : [],
      sendHomeownerConfirmation: d.sendHomeownerConfirmation !== false,
    };
    renderSettings();
  }, (err) => {
    document.getElementById('settings-card').innerHTML = `<div class="lead-empty">Could not load settings: ${esc(err.message)}</div>`;
  });
}

function renderSettings() {
  const card = document.getElementById('settings-card');
  const listHtml = (arr, kind) => arr.length
    ? arr.map((v) => `<li class="chip"><span>${esc(v)}</span><button data-kind="${kind}" data-val="${esc(v)}" title="Remove">×</button></li>`).join('')
    : '<li class="lead-sub">None configured.</li>';
  card.innerHTML = `
    <div class="settings-block">
      <h3>Team notification emails</h3>
      <p class="hint">Every address here receives an email for each new lead.</p>
      <ul class="chip-list" id="email-list">${listHtml(SETTINGS.emailTo, 'email')}</ul>
      <div class="add-row"><input type="email" id="email-add-input" placeholder="team@redbrushpainting.com"><button class="lead-btn" id="email-add">Add</button></div>
    </div>
    <div class="settings-block">
      <h3>SMS alert numbers</h3>
      <p class="hint">Text alerts for each new lead (requires the Twilio extension). E.164 format, e.g. +19165550100.</p>
      <ul class="chip-list" id="sms-list">${listHtml(SETTINGS.smsTo, 'sms')}</ul>
      <div class="add-row"><input type="tel" id="sms-add-input" placeholder="+19165550100"><button class="lead-btn" id="sms-add">Add</button></div>
    </div>
    <div class="settings-block">
      <div class="toggle-row">
        <div><h3>Send homeowner confirmation email</h3><p class="hint">Emails the homeowner a confirmation after they submit.</p></div>
        <label><input type="checkbox" id="conf-toggle" ${SETTINGS.sendHomeownerConfirmation ? 'checked' : ''}> On</label>
      </div>
    </div>
    <button class="lead-btn primary" id="settings-save">Save changes</button>
    <span id="settings-status" class="lead-sub" style="margin-left:10px;"></span>`;

  card.querySelectorAll('.chip button').forEach((b) => b.addEventListener('click', () => {
    const kind = b.getAttribute('data-kind'); const val = b.getAttribute('data-val');
    if (kind === 'email') SETTINGS.emailTo = SETTINGS.emailTo.filter((x) => x !== val);
    else SETTINGS.smsTo = SETTINGS.smsTo.filter((x) => x !== val);
    renderSettings();
  }));
  const addFrom = (inputId, kind) => {
    const inp = card.querySelector('#' + inputId);
    const v = inp.value.trim(); if (!v) return;
    if (kind === 'email') { if (!SETTINGS.emailTo.includes(v)) SETTINGS.emailTo.push(v); }
    else { if (!SETTINGS.smsTo.includes(v)) SETTINGS.smsTo.push(v); }
    renderSettings();
  };
  card.querySelector('#email-add').addEventListener('click', () => addFrom('email-add-input', 'email'));
  card.querySelector('#sms-add').addEventListener('click', () => addFrom('sms-add-input', 'sms'));
  card.querySelector('#conf-toggle').addEventListener('change', (e) => { SETTINGS.sendHomeownerConfirmation = e.target.checked; });
  card.querySelector('#settings-save').addEventListener('click', async () => {
    const status = card.querySelector('#settings-status');
    try {
      await setDoc(doc(db, 'settings', 'notifications'), { ...SETTINGS, updatedAt: serverTimestamp() }, { merge: true });
      status.textContent = 'Saved.';
    } catch (err) { status.textContent = 'Save failed: ' + err.message; }
  });
}

// ── Visitor journey (stitched to a lead by source.sessionId) ─────────────────
const journeyCache = {}; // sessionId -> { session, events }

function journeyHead(session) {
  if (!session) return '';
  const src = sourceLabel(session);
  return '<p class="lead-sub" style="margin:0 0 10px;">Arrived via <strong>' +
    esc(src.label) + (src.detail ? ' · ' + esc(src.detail) : '') + '</strong>' +
    (session.landingPage ? ' on ' + esc(session.landingPage) : '') + '.</p>';
}

function renderLeadJourney(sessionId) {
  const box = document.getElementById('lead-journey-body');
  if (!box) return;
  const cached = journeyCache[sessionId];
  if (cached) { box.innerHTML = journeyHead(cached.session) + timelineHtml(cached.events); return; }
  Promise.all([fetchSession(sessionId), fetchSessionEvents(sessionId)])
    .then(([session, events]) => {
      journeyCache[sessionId] = { session, events };
      const box2 = document.getElementById('lead-journey-body');
      if (box2) box2.innerHTML = journeyHead(session) + timelineHtml(events);
    })
    .catch((err) => {
      const box2 = document.getElementById('lead-journey-body');
      if (box2) box2.innerHTML = '<div class="lead-sub">Could not load the visitor journey: ' + esc(err.message) + '</div>';
    });
}
