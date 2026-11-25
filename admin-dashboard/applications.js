// Painter applications — review queue for the painter portal (redbrushleads.com).
// Reads painters/{id} (+ private/application) under the admin claim; every
// decision goes through the adminReviewApplication callable so the onboarding
// state machine, billing welcome credit and notification emails stay server-side.
import { whenAdmin } from './auth-gate.js';
import { db, functions, storage } from './firebase-init.js';
import { $, esc, fmtDate, loadCities, loadServices } from './catalog.js';
import { collection, onSnapshot, doc, getDoc } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';
import { ref, getDownloadURL } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js';

const review = httpsCallable(functions, 'adminReviewApplication');
const manage = httpsCallable(functions, 'manageAdmins');
const TABS = [
  ['submitted', 'Awaiting review'], ['changes_requested', 'Changes requested'],
  ['approved', 'Approved'], ['rejected', 'Rejected'],
];
const LABEL = Object.fromEntries(TABS.map(([k, v]) => [k, v]));
let APPS = [];
let tab = 'submitted';
let SERVICES = []; let CITIES = [];
let openId = null;

whenAdmin.then(async () => {
  [SERVICES, CITIES] = await Promise.all([loadServices(), loadCities()]);
  $('btn-back').addEventListener('click', () => { history.replaceState(null, '', location.pathname); showList(); });
  onSnapshot(collection(db, 'painters'), (snap) => {
    APPS = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => p.onboarding && p.onboarding.stage && p.onboarding.stage !== 'draft')
      .sort((a, b) => String(b.onboarding.submittedAtISO || b.onboarding.startedAtISO || '').localeCompare(String(a.onboarding.submittedAtISO || a.onboarding.startedAtISO || '')));
    renderTabs(); renderList();
    const want = location.hash.slice(1);
    if (want && !openId && APPS.some((a) => a.id === want)) openDetail(want);
    else if (openId) { const a = APPS.find((x) => x.id === openId); if (a) $('detail-stage').innerHTML = pill(a.onboarding.stage); }
  }, (err) => { const e = $('empty'); e.hidden = false; e.textContent = 'Could not load applications: ' + err.message; });
});

const pill = (st) => `<span class="pill ${esc(st)}">${esc(LABEL[st] || st)}</span>`;

function renderTabs() {
  $('tabs').innerHTML = TABS.map(([k, l]) => {
    const n = APPS.filter((a) => a.onboarding.stage === k).length;
    return `<button class="sx-tab ${tab === k ? 'active' : ''}" data-tab="${k}">${esc(l)}<span class="ap-count">${n}</span></button>`;
  }).join('');
  $('tabs').querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; renderTabs(); renderList(); }));
}

function renderList() {
  const list = APPS.filter((a) => a.onboarding.stage === tab);
  const tb = $('rows'); const empty = $('empty');
  if (!list.length) { tb.innerHTML = ''; empty.hidden = false; empty.textContent = tab === 'submitted' ? 'No applications waiting for review.' : 'Nothing here.'; return; }
  empty.hidden = true;
  tb.innerHTML = list.map((a) => `<tr>
    <td><strong>${esc(a.name || '(no business name yet)')}</strong><div class="sx-muted">${esc(a.contactEmail || '')}</div></td>
    <td class="hide-sm">${esc(a.contactName || '—')}<div class="sx-muted">${esc(a.contactPhone || '')}</div></td>
    <td>${pill(a.onboarding.stage)}</td>
    <td class="hide-sm sx-muted">${esc(fmtDate(a.onboarding.submittedAtISO || a.onboarding.startedAtISO))}</td>
    <td><div class="row-actions"><button class="sx-btn small" data-open="${esc(a.id)}">${a.onboarding.stage === 'submitted' ? 'Review' : 'View'}</button></div></td>
  </tr>`).join('');
  tb.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openDetail(b.dataset.open)));
}

function showList() { openId = null; $('view-list').hidden = false; $('view-detail').hidden = true; }

async function openDetail(id) {
  const a = APPS.find((x) => x.id === id);
  if (!a) return;
  openId = id;
  history.replaceState(null, '', '#' + id);
  $('view-list').hidden = true; $('view-detail').hidden = false;
  $('detail-stage').innerHTML = pill(a.onboarding.stage);
  $('detail').innerHTML = '<div class="sx-panel sx-muted">Loading application…</div>';
  window.scrollTo(0, 0);
  let app = {};
  try { const s = await getDoc(doc(db, 'painters', id, 'private', 'application')); app = s.exists() ? s.data() : {}; }
  catch (e) { $('detail').innerHTML = `<div class="sx-err">Could not load application: ${esc(e.message)}</div>`; return; }
  renderDetail(a, app);
  // Live email-confirmation status of the applicant's account.
  const el = document.getElementById('ap-email-status');
  if (el && a.ownerUid) {
    try {
      const r = await manage({ action: 'getUser', uid: a.ownerUid });
      const ok = r.data && r.data.user && r.data.user.emailVerified;
      el.innerHTML = ok ? '<span class="pill approved">Confirmed</span>'
        : '<span class="pill changes_requested">Not confirmed yet</span> <span class="sx-muted">— the link is in their application-received email</span>';
    } catch (e) { el.textContent = 'Could not check (' + (e.message || 'error') + ')'; }
  } else if (el) { el.textContent = '—'; }
}

function renderDetail(a, app) {
  const b = app.business || {}; const l = app.license || {}; const i = app.insurance || {};
  const today = new Date().toISOString().slice(0, 10);
  const exp = (d) => d ? `${esc(d)}${d < today ? ' <span class="ap-flag">EXPIRED</span>' : ''}` : '—';
  const nm = (list, s) => (list.find((x) => x.slug === s) || {}).name || s;
  const dl = (rows) => `<dl class="ap-dl">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v == null || v === '' ? '—' : v}</dd>`).join('')}</dl>`;
  const cslb = l.number ? `<a href="https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/LicenseDetail.aspx?LicNum=${encodeURIComponent(l.number)}" target="_blank" rel="noopener">#${esc(l.number)} — check on CSLB ↗</a>` : '';
  const docBtn = (f, label) => f && f.path ? `<button class="sx-btn small" data-doc="${esc(f.path)}">Open ${esc(label)}</button> <span class="sx-muted">${esc(f.name || '')}</span>` : '<span class="ap-flag">Not uploaded</span>';
  const ob = a.onboarding || {};
  const st = ob.stage;
  const canDecide = st === 'submitted';
  const canReject = st === 'submitted' || st === 'changes_requested';

  $('detail').innerHTML = `
  <div class="sx-panel">
    <h2 style="font-size:1.35rem;margin-bottom:4px">${esc(b.displayName || a.name || '(no business name)')}</h2>
    <p class="sx-muted" style="margin:0 0 14px">Legal name: ${esc(b.legalName || '—')} · Account ${esc(app.accountEmail || a.contactEmail || '')}</p>
    ${ob.decisionNote ? `<div class="sx-ok" style="background:#fdf6f6;border-color:#f3dcd8;color:#3a2020;margin:0 0 14px"><strong>Last note to applicant (${esc(ob.decidedBy || '')}, ${esc(fmtDate(ob.decidedAtISO))}):</strong><br>${esc(ob.decisionNote)}</div>` : ''}
    <div class="ap-grid">
      ${dl([['Contact', esc(b.contactName)], ['Phone', esc(b.phone)], ['Website', /^https?:\/\//i.test(b.website || '') ? `<a href="${esc(b.website)}" target="_blank" rel="noopener nofollow">${esc(b.website)}</a>` : ''], ['Years in business', esc(b.yearsInBusiness)], ['Crew size', esc(b.crewSize)]])}
      ${dl([['Started', esc(fmtDate(ob.startedAtISO))], ['Submitted', esc(fmtDate(ob.submittedAtISO))], ['Terms accepted', app.agreementsAcceptedAtISO ? `${esc(fmtDate(app.agreementsAcceptedAtISO))} (v${esc(app.termsVersion || '')})` : ''], ['Public slug', esc(a.slug ? '/painters/' + a.slug : '')], ['Email confirmed', '<span id="ap-email-status" class="sx-muted">Checking…</span>']])}
    </div>
    <p style="margin:12px 0 0;white-space:pre-line;font-size:.9rem">${esc(b.bio || '')}</p>
  </div>

  <div class="sx-panel">
    <h2>License &amp; insurance</h2>
    <div class="ap-grid">
      ${dl([['CSLB license', cslb], ['Classification', esc(l.classification)], ['Expires', exp(l.expires)], ['Document', docBtn(l.doc, 'license')]])}
      ${dl([['Carrier', esc(i.carrier)], ['Policy #', esc(i.policyNumber)], ['Coverage', esc(i.coverage)], ['Expires', exp(i.expires)], ['Certificate', docBtn(i.doc, 'COI')], ['Workers’ comp', i.workersComp === 'exempt' ? 'Exempt (no employees)' : i.workersComp === 'policy' ? `Policy ${esc(i.workersCompPolicy || '')}` : '']])}
    </div>
  </div>

  <div class="sx-panel">
    <h2>Services &amp; areas</h2>
    ${dl([['Services', esc((app.services || []).map((s) => nm(SERVICES, s)).join(', '))], ['Cities', esc((app.serviceAreas || []).map((s) => nm(CITIES, s)).join(', '))]])}
  </div>

  <div class="sx-panel">
    <h2>References</h2>
    ${(app.references || []).map((r) => `<div class="ap-ref"><strong>${esc(r.name)}</strong> · ${esc(r.relationship || '')}<br>
      <a href="tel:${esc(r.phone)}">${esc(r.phone)}</a>${r.email ? ` · <a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : ''}${r.project ? `<div class="sx-muted">${esc(r.project)}</div>` : ''}</div>`).join('') || '<span class="sx-muted">None yet.</span>'}
  </div>

  <div class="sx-panel">
    <h2>Portfolio</h2>
    <div class="ap-photos">${((app.portfolio || {}).photos || []).map((p) => `<a href="${esc(p.url)}" target="_blank" rel="noopener"><img src="${esc(p.url)}" alt="" loading="lazy"></a>`).join('') || '<span class="sx-muted">No photos yet.</span>'}</div>
    ${((app.portfolio || {}).links || []).length ? `<p style="margin:12px 0 0;font-size:.88rem">${(app.portfolio.links).filter((u) => /^https?:\/\//i.test(u)).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener nofollow">${esc(u)}</a>`).join('<br>')}</p>` : ''}
  </div>

  ${canReject ? `<div class="sx-panel ap-decide">
    <h2>Decision</h2>
    <p class="sx-muted" style="margin-top:0">The applicant is emailed automatically. A note is required to request changes or reject, and is shown to the applicant.</p>
    <div class="fld"><span class="fld-lbl">Note to applicant <span class="fld-hint">optional when approving</span></span><textarea id="d-note" maxlength="2000" placeholder="e.g. Your certificate of insurance expired on 08/31 — please upload the renewed COI."></textarea></div>
    <div class="sx-actions" style="justify-content:flex-start">
      ${canDecide ? '<button class="sx-btn primary" data-decide="approve">Approve &amp; publish</button><button class="sx-btn" data-decide="request_changes">Request changes</button>' : ''}
      <button class="sx-btn danger" data-decide="reject">Reject</button>
    </div>
    <div id="d-msg" hidden></div>
  </div>` : st === 'approved' ? `<div class="sx-panel"><p style="margin:0">Approved ${esc(fmtDate(ob.decidedAtISO))} by ${esc(ob.decidedBy || '')}. Manage this painter in <a href="painters.html">Painters</a>.</p></div>` : ''}`;

  $('detail').querySelectorAll('[data-doc]').forEach((btn) => btn.addEventListener('click', async () => {
    const w = window.open('', '_blank');
    try { const url = await getDownloadURL(ref(storage, btn.dataset.doc)); if (w) w.location = url; else location.href = url; }
    catch (e) { if (w) w.close(); alert('Could not open document: ' + e.message); }
  }));
  $('detail').querySelectorAll('[data-decide]').forEach((btn) => btn.addEventListener('click', () => decide(a, btn.dataset.decide)));
}

async function decide(a, decision) {
  const note = ($('d-note').value || '').trim();
  const msg = $('d-msg');
  const say = (t, err) => { msg.hidden = false; msg.className = err ? 'sx-err' : 'sx-ok'; msg.textContent = t; };
  if (decision !== 'approve' && !note) return say('Add a note so the applicant knows what to fix or why.', true);
  const verb = { approve: 'Approve and publish', request_changes: 'Send the change request to', reject: 'Reject' }[decision];
  const unconfirmed = /Not confirmed/.test(($('ap-email-status') || {}).textContent || '');
  if (!confirm(`${verb} ${a.name || 'this applicant'}?${decision === 'approve' && unconfirmed ? '\n\nNote: they haven’t confirmed their email address yet.' : ''}`)) return;
  $('detail').querySelectorAll('[data-decide]').forEach((b) => { b.disabled = true; });
  try {
    await review({ painterId: a.id, decision, note: note || undefined });
    say(decision === 'approve' ? 'Approved — the painter is live and has been emailed.' : 'Done — the applicant has been emailed.');
    setTimeout(() => { history.replaceState(null, '', location.pathname); showList(); }, 1200);
  } catch (e) {
    say(e.message || 'Something went wrong.', true);
    $('detail').querySelectorAll('[data-decide]').forEach((b) => { b.disabled = false; });
  }
}
