// Red Brush Admin Dashboard — Alerts & Phone page.
// Telegram lead alerts go through the `telegramAdmin` callable (admin claim
// required). Phone forwarding lives in Firestore settings/phone, which the
// `phone` function reads on every call. Importing auth-gate.js runs the sign-in gate.
import { whenAdmin } from './auth-gate.js';
import { functions, db } from './firebase-init.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';
import { doc, getDoc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const tgCall = httpsCallable(functions, 'telegramAdmin');
const $ = (id) => document.getElementById(id);
function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
const errMsg = (e) => (e && e.message) || 'Something went wrong.';

// ── Telegram ──────────────────────────────────────────────────────────────────
let TG = null;
let busy = false;

async function tg(action, extra = {}) {
  busy = true; renderTelegram();
  try {
    const res = await tgCall({ action, ...extra });
    TG = res.data;
    return res.data;
  } finally { busy = false; renderTelegram(); }
}

function renderTelegram(note = '') {
  const card = $('tg-card');
  const head = `<div class="card-head"><div><h2>Telegram lead alerts</h2>
    <p class="hint lead-sub">Free, instant phone notifications for every new quote request and estimate-line voicemail. Only people who open the private invite link receive them.</p></div></div>`;
  if (!TG) { card.innerHTML = head + '<div class="lead-sub">Loading…</div>'; return; }

  if (TG.unreachable) {
    card.innerHTML = head + `<p class="err">Couldn't reach the Telegram service (${esc(TG.error)}).</p>
      <p class="hint">Usually this means the <code>telegramAdmin</code> function isn't deployed yet. From <code>redbrush-app/redbrush-app</code> run
      <code>firebase deploy --only functions:telegramAdmin</code>, then reload this page.</p>`;
    return;
  }

  if (!TG.configured || TG.tokenValid === false) {
    card.innerHTML = head + `
      ${TG.tokenValid === false ? `<p class="err">Telegram rejected the bot token: ${esc(TG.error)}</p>` : ''}
      <p><strong>One-time setup</strong></p>
      <ol class="setup-steps">
        <li>In Telegram, message <strong>@BotFather</strong>, send <code>/newbot</code>, and copy the token it gives you.</li>
        <li>On your computer run <code>firebase functions:secrets:set TELEGRAM_BOT_TOKEN</code> and paste the token.</li>
        <li>Redeploy the functions, then reload this page.</li>
      </ol>`;
    return;
  }

  const chats = TG.chats || [];
  card.innerHTML = head + `
    <div class="settings-block">
      <div class="toggle-row">
        <div><h3>Bot: @${esc(TG.botUsername)}
          ${TG.connected ? '<span class="badge ok">Connected</span>' : '<span class="badge warn">Not connected</span>'}</h3>
          ${TG.webhookError ? `<p class="hint err">Last delivery error: ${esc(TG.webhookError)}</p>` : '<p class="hint">Press Connect once; press it again any time alerts seem stuck.</p>'}</div>
        <button class="lead-btn ${TG.connected ? '' : 'primary'}" id="tg-setup" ${busy ? 'disabled' : ''}>${TG.connected ? 'Reconnect bot' : 'Connect bot'}</button>
      </div>
    </div>
    ${TG.inviteLink ? `
    <div class="settings-block">
      <h3>Team invite link</h3>
      <p class="hint">Send this privately to each team member. They open it on their phone (Telegram installed) and tap <strong>Start</strong>. Anyone with the link can join — Rotate it to stop new joins through the old link.</p>
      <div class="invite"><code title="${esc(TG.inviteLink)}">${esc(TG.inviteLink)}</code>
        <button class="lead-btn" id="tg-copy">Copy</button>
        <button class="lead-btn" id="tg-rotate" ${busy ? 'disabled' : ''}>Rotate</button></div>
    </div>` : ''}
    <div class="settings-block">
      <h3>Receiving alerts</h3>
      <ul class="chip-list">${chats.length ? chats.map((c) => `<li class="chip"><span>${esc(c.name)}${c.username ? ` <span class="lead-sub">@${esc(c.username)}</span>` : ''}${c.active ? '' : ' <span class="lead-sub">(alerts off)</span>'}</span>
        <button data-chat="${esc(c.chatId)}" title="Remove" ${busy ? 'disabled' : ''}>×</button></li>`).join('') : '<li class="lead-sub">Nobody yet.</li>'}</ul>
      <button class="lead-btn" id="tg-refresh" ${busy ? 'disabled' : ''}>Refresh list</button>
    </div>
    <button class="lead-btn primary" id="tg-test" ${busy || !TG.connected ? 'disabled' : ''}>Send test alert</button>
    <span class="lead-sub" id="tg-status" style="margin-left:10px;">${esc(note)}</span>`;

  const on = (id, fn) => { const el = card.querySelector('#' + id); if (el) el.addEventListener('click', fn); };
  on('tg-setup', () => tg('setup').then(() => renderTelegram('Bot connected.')).catch((e) => renderTelegram(errMsg(e))));
  on('tg-rotate', () => { if (confirm('Create a new invite link? The old link stops working for new sign-ups; people already connected stay connected.')) tg('rotateCode').then(() => renderTelegram('New invite link created.')).catch((e) => renderTelegram(errMsg(e))); });
  on('tg-copy', () => navigator.clipboard.writeText(TG.inviteLink).then(() => renderTelegram('Invite link copied.')));
  on('tg-refresh', () => tg('status').catch((e) => renderTelegram(errMsg(e))));
  on('tg-test', () => tg('test').then((d) => {
    const r = d.testResults || [];
    if (!r.length) renderTelegram('Nobody is connected yet — share the invite link first.');
    else if (r.every((x) => x.ok)) renderTelegram(`Test alert sent to ${r.length} ${r.length === 1 ? 'person' : 'people'}.`);
    else renderTelegram('Some failed: ' + r.filter((x) => !x.ok).map((x) => x.error).join('; '));
  }).catch((e) => renderTelegram(errMsg(e))));
  card.querySelectorAll('[data-chat]').forEach((b) => b.addEventListener('click', () => {
    if (confirm('Stop sending alerts to this person?')) tg('removeChat', { chatId: b.getAttribute('data-chat') }).then(() => renderTelegram('Removed.')).catch((e) => renderTelegram(errMsg(e)));
  }));
}

// ── Phone line (settings/phone) ───────────────────────────────────────────────
function toE164(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const d = s.replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d.startsWith('1')) return '+' + d;
  return null;
}
const hourLabel = (h) => (h === 24 ? 'Midnight' : `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`);

async function renderPhone() {
  const card = $('phone-card');
  let p = { repNumber: '', openHour: 8, closeHour: 20 };
  try {
    const d = (await getDoc(doc(db, 'settings', 'phone'))).data() || {};
    p = {
      repNumber: typeof d.repNumber === 'string' ? d.repNumber : '',
      openHour: Number.isFinite(d.openHour) ? d.openHour : 8,
      closeHour: Number.isFinite(d.closeHour) ? d.closeHour : 20,
    };
  } catch (e) { card.innerHTML = `<p class="err">Could not load phone settings: ${esc(errMsg(e))}</p>`; return; }

  const opts = (from, to, sel) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
    .map((h) => `<option value="${h}" ${h === sel ? 'selected' : ''}>${hourLabel(h)}</option>`).join('');
  card.innerHTML = `
    <div class="card-head"><div><h2>Phone line — (839) 888-2388</h2>
      <p class="hint lead-sub">Callers who press 1 to book an estimate are forwarded to this number during business hours. No answer, after hours, or no number → voicemail (emailed and sent to Telegram).</p></div></div>
    <div class="settings-block">
      <h3>Forward estimate calls to</h3>
      <p class="hint">US mobile or office number. Leave blank to send every call to voicemail.</p>
      <input class="fld-input" type="tel" id="ph-rep" placeholder="(916) 555-0100" value="${esc(p.repNumber)}">
    </div>
    <div class="settings-block row">
      <label>Opens (Pacific)<select id="ph-open">${opts(0, 23, p.openHour)}</select></label>
      <label>Closes (Pacific)<select id="ph-close">${opts(1, 24, p.closeHour)}</select></label>
    </div>
    <button class="lead-btn primary" id="ph-save">Save phone settings</button>
    <span class="lead-sub" id="ph-status" style="margin-left:10px;"></span>`;

  card.querySelector('#ph-save').addEventListener('click', async () => {
    const status = card.querySelector('#ph-status');
    const rep = toE164(card.querySelector('#ph-rep').value);
    const openHour = Number(card.querySelector('#ph-open').value);
    const closeHour = Number(card.querySelector('#ph-close').value);
    if (rep === null) { status.textContent = 'Enter a valid 10-digit US phone number.'; return; }
    if (openHour >= closeHour) { status.textContent = 'Closing time must be after opening time.'; return; }
    try {
      await setDoc(doc(db, 'settings', 'phone'), { repNumber: rep, openHour, closeHour, updatedAt: serverTimestamp() }, { merge: true });
      card.querySelector('#ph-rep').value = rep;
      status.textContent = 'Saved. Takes effect on the next call.';
    } catch (e) { status.textContent = 'Save failed: ' + errMsg(e); }
  });
}

whenAdmin.then(() => {
  renderTelegram();
  tg('status').catch((e) => { TG = { unreachable: true, error: errMsg(e) }; renderTelegram(); });
  renderPhone();
});
