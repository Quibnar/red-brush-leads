// Red Brush Admin Dashboard — Users panel.
// All privileged user operations go through the `manageAdmins` callable, which
// enforces that the caller already holds the admin claim. Importing auth-gate.js
// runs the whole-dashboard sign-in gate before any of this executes.
import { whenAdmin } from './auth-gate.js';
import { functions, db } from './firebase-init.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';
import { collection, getDocs } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const call = httpsCallable(functions, 'manageAdmins');
const $ = (id) => document.getElementById(id);

let USERS = [];
let CALLER_UID = null;
let ALLOWLIST = [];

function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }

function fmtDate(s) {
  if (!s) return '—';
  const d = new Date(s);
  return isNaN(d) ? '—' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function providerLabel(id) {
  if (id === 'google.com') return 'Google';
  if (id === 'password') return 'Email / password';
  if (id === 'phone') return 'Phone';
  return id;
}

function callErr(err) {
  // Firebase callable errors: err.message carries the HttpsError message.
  return (err && err.message) || 'Something went wrong. Please try again.';
}

// ── Boot ──────────────────────────────────────────────────────────────────────
whenAdmin.then(() => {
  wire();
  refresh();
});

async function refresh() {
  const loading = $('users-loading');
  const table = $('users-table');
  loading.hidden = false;
  loading.textContent = 'Loading users…';
  table.hidden = true;
  try {
    const res = await call({ action: 'list' });
    const data = res.data || {};
    USERS = Array.isArray(data.users) ? data.users : [];
    CALLER_UID = data.callerUid || null;
    ALLOWLIST = Array.isArray(data.allowlist) ? data.allowlist : [];
    // Sort: admins, then painters, then everyone else; by email within.
    const rank = (u) => (u.role === 'admin' || u.admin ? 0 : u.role === 'painter' ? 1 : 2);
    USERS.sort((a, b) => (rank(a) - rank(b)) || String(a.email).localeCompare(String(b.email)));
    render();
  } catch (err) {
    loading.hidden = false;
    loading.textContent = 'Could not load users: ' + callErr(err);
  }
}

function render() {
  const loading = $('users-loading');
  const table = $('users-table');
  const empty = $('users-empty');
  const rows = $('users-rows');

  loading.hidden = true;
  if (!USERS.length) {
    table.hidden = true;
    empty.hidden = false;
    empty.textContent = 'No users found.';
    return;
  }
  empty.hidden = true;
  table.hidden = false;

  rows.innerHTML = USERS.map((u) => {
    const you = u.uid === CALLER_UID;
    const provs = (u.providers || []).map(providerLabel);
    const provHtml = provs.length
      ? provs.map(esc).join('<span class="dot">·</span>')
      : '<span class="prov">—</span>';
    const verified = u.emailVerified
      ? '<span class="pill yes">Verified</span>'
      : '<span class="pill no">Unverified</span>';
    const isAdm = u.admin || u.role === 'admin';
    const adminPill = isAdm
      ? '<span class="pill admin">Admin</span>'
      : u.role === 'painter'
        ? `<span class="pill painter" title="Painter record ${esc(u.painterId || '')}">Painter</span>`
        : '<span class="pill member">No role</span>';
    const statusPill = u.disabled
      ? '<span class="pill disabled">Disabled</span>'
      : '<span class="pill active">Active</span>';

    const acts = [];
    if (isAdm) {
      if (!you) acts.push(`<button class="us-btn small" data-act="demote" data-uid="${esc(u.uid)}">Remove admin</button>`);
    } else if (u.role === 'painter') {
      acts.push(`<button class="us-btn small" data-act="unlink" data-uid="${esc(u.uid)}" data-email="${esc(u.email)}">Unlink painter</button>`);
    } else {
      acts.push(`<button class="us-btn small" data-act="promote" data-uid="${esc(u.uid)}">Make admin</button>`);
      acts.push(`<button class="us-btn small" data-act="link" data-uid="${esc(u.uid)}" data-email="${esc(u.email)}">Link painter</button>`);
    }
    if (!u.emailVerified) {
      acts.push(`<button class="us-btn small" data-act="verify" data-uid="${esc(u.uid)}">Verify</button>`);
    }
    if ((u.providers || []).includes('password')) {
      acts.push(`<button class="us-btn small" data-act="reset" data-email="${esc(u.email)}">Reset link</button>`);
    }
    if (!you) {
      acts.push(`<button class="us-btn small" data-act="${u.disabled ? 'enable' : 'disable'}" data-uid="${esc(u.uid)}">${u.disabled ? 'Enable' : 'Disable'}</button>`);
      acts.push(`<button class="us-btn small danger" data-act="delete" data-uid="${esc(u.uid)}" data-email="${esc(u.email)}">Delete</button>`);
    }

    return `<tr class="${you ? 'is-you' : ''}">
      <td>
        <div class="u-email">${esc(u.email || '(no email)')}${you ? '<span class="u-you">You</span>' : ''}</div>
        ${u.displayName ? `<div class="u-name">${esc(u.displayName)}</div>` : ''}
      </td>
      <td class="hide-sm"><span class="prov">${provHtml}</span></td>
      <td>${verified}</td>
      <td>${adminPill}</td>
      <td class="hide-sm">${statusPill}</td>
      <td><div class="row-actions">${acts.join('')}</div></td>
    </tr>`;
  }).join('');

  rows.querySelectorAll('button[data-act]').forEach((b) => b.addEventListener('click', onRowAction));

  // Allowlist footnote for transparency.
  const note = $('allow-note');
  if (ALLOWLIST.length) {
    note.hidden = false;
    note.innerHTML = 'Self-service allowlist (ADMIN_EMAILS): ' + ALLOWLIST.map(esc).join(', ')
      + '. Anyone on this list can also sign in with Google and be promoted automatically. '
      + 'Users you create here are granted directly and don’t need to be on the list.';
  } else {
    note.hidden = true;
  }
}

// ── Row actions ────────────────────────────────────────────────────────────────
async function onRowAction(e) {
  const btn = e.currentTarget;
  const act = btn.getAttribute('data-act');
  const uid = btn.getAttribute('data-uid');
  const email = btn.getAttribute('data-email');

  try {
    if (act === 'promote') { await call({ action: 'setAdmin', uid, admin: true }); await refresh(); }
    else if (act === 'demote') {
      if (!confirm('Remove admin access for this user? They will lose access to the dashboard.')) return;
      await call({ action: 'setAdmin', uid, admin: false }); await refresh();
    }
    else if (act === 'unlink') {
      if (!confirm('Remove painter access for ' + (email || 'this account') + '? They will lose access to the painter portal. The painter record itself is kept.')) return;
      await call({ action: 'setPainter', uid, painterId: '' }); await refresh();
    }
    else if (act === 'link') { await showLinkPainter(uid, email); }
    else if (act === 'verify') { await call({ action: 'setVerified', uid }); await refresh(); }
    else if (act === 'disable') {
      if (!confirm('Disable this account? They will not be able to sign in until re-enabled.')) return;
      await call({ action: 'setDisabled', uid, disabled: true }); await refresh();
    }
    else if (act === 'enable') { await call({ action: 'setDisabled', uid, disabled: false }); await refresh(); }
    else if (act === 'reset') {
      const res = await call({ action: 'resetLink', email });
      showModal('Password reset link', `<p>Send this one-time link to <strong>${esc(email)}</strong> so they can set a new password:</p>
        <div class="cred-box" id="reset-link">${esc(res.data.link)}</div>
        <div class="cred-row"><button class="us-btn small" id="copy-reset">Copy link</button></div>`);
      const c = $('copy-reset');
      if (c) c.addEventListener('click', () => copyText(res.data.link, c));
    }
    else if (act === 'delete') {
      if (!confirm('Permanently delete ' + (email || 'this account') + '? This cannot be undone.')) return;
      await call({ action: 'delete', uid }); await refresh();
    }
  } catch (err) {
    showModal('Action failed', `<p>${esc(callErr(err))}</p>`);
  }
}

// ── Add user ────────────────────────────────────────────────────────────────
function toggleAddPanel(open) {
  const p = $('add-panel');
  p.hidden = !open;
  if (open) {
    $('a-email').value = ''; $('a-name').value = ''; $('a-pass').value = '';
    $('a-admin').checked = true;
    $('add-result').hidden = true; $('add-err').hidden = true;
    $('a-email').focus();
  }
}

async function createUser() {
  const email = $('a-email').value.trim();
  const displayName = $('a-name').value.trim();
  const password = $('a-pass').value;
  const makeAdmin = $('a-admin').checked;
  const errBox = $('add-err');
  const resultBox = $('add-result');
  errBox.hidden = true; resultBox.hidden = true;

  if (!email) { errBox.hidden = false; errBox.textContent = 'Please enter an email address.'; return; }

  const createBtn = $('a-create');
  createBtn.disabled = true; createBtn.textContent = 'Creating…';
  try {
    const res = await call({ action: 'create', email, displayName, password, makeAdmin });
    const d = res.data || {};
    const pw = d.tempPassword || password;
    resultBox.hidden = false;
    resultBox.innerHTML = `<strong>${esc(email)}</strong> created${makeAdmin ? ' with admin access' : ''} and marked verified.
      They can sign in now at this dashboard with:
      <div class="cred-row">
        <span>Password:</span> <span class="cred-box" id="new-pw">${esc(pw)}</span>
        <button class="us-btn small" id="copy-pw">Copy</button>
      </div>
      <div style="margin-top:8px;font-size:.8rem;color:#3d6b48;">Share this once, then ask them to change it (Forgot password on the sign-in screen). It won’t be shown again.</div>`;
    const c = $('copy-pw');
    if (c) c.addEventListener('click', () => copyText(pw, c));
    // Clear the inputs but keep the panel open so the result stays visible.
    $('a-email').value = ''; $('a-name').value = ''; $('a-pass').value = '';
    await refresh();
  } catch (err) {
    errBox.hidden = false;
    const details = err && err.details;
    if (details && details.uid) {
      errBox.innerHTML = esc(callErr(err)) + ' It already exists in the list below — use “Make admin” there instead of creating a new one.';
    } else {
      errBox.textContent = callErr(err);
    }
  } finally {
    createBtn.disabled = false; createBtn.textContent = 'Create user';
  }
}

// ── Modal + clipboard ────────────────────────────────────────────────────────
// Give an existing painter record (e.g. one created in the Painters panel) a
// portal login: the account gets role 'painter' scoped to that record.
async function showLinkPainter(uid, email) {
  const snap = await getDocs(collection(db, 'painters'));
  const free = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .filter((p) => !p.ownerUid)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  if (!free.length) { showModal('Link painter', '<p>Every painter record is already linked to an account.</p>'); return; }
  showModal('Link painter account', `<p>Give <strong>${esc(email)}</strong> painter-portal access to:</p>
    <select class="link-select" id="link-pid">${free.map((p) => `<option value="${esc(p.id)}">${esc(p.name || p.id)}${p.status === 'vetted' ? ' · vetted' : ''}</option>`).join('')}</select>
    <p class="us-muted" style="font-size:.82rem">An account holds one role — this replaces any other access. The painter can then sign in at redbrushleads.com.</p>
    <div class="cred-row"><button class="us-btn primary small" id="link-go">Link painter</button></div>`);
  $('link-go').addEventListener('click', async () => {
    const painterId = $('link-pid').value;
    try { await call({ action: 'setPainter', uid, painterId }); hideModal(); await refresh(); }
    catch (err) { showModal('Link failed', `<p>${esc(callErr(err))}</p>`); }
  });
}

function showModal(title, bodyHtml) {
  $('us-modal-title').textContent = title;
  $('us-modal-body').innerHTML = bodyHtml;
  $('us-modal').hidden = false;
}
function hideModal() { $('us-modal').hidden = true; }

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    const prev = btn.textContent; btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = prev; }, 1500);
  } catch { /* clipboard blocked — user can select manually */ }
}

// ── Wiring ────────────────────────────────────────────────────────────────────
function wire() {
  $('btn-add').addEventListener('click', () => toggleAddPanel($('add-panel').hidden));
  $('a-cancel').addEventListener('click', () => toggleAddPanel(false));
  $('a-create').addEventListener('click', createUser);
  $('a-email').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('a-pass').focus(); });
  $('a-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') createUser(); });
  $('us-modal-close').addEventListener('click', hideModal);
  $('us-modal').addEventListener('click', (e) => { if (e.target === $('us-modal')) hideModal(); });
}
