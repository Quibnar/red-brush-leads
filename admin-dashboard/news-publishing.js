// news-publishing.js — the publishing timer UI on the News page.
//
//  Editor → "Publishing" card: approve the SAVED version and pick when it goes
//           live (next open slot / a chosen time / no time yet).
//  List   → "Publishing schedule" card: the next two weeks, held-back articles,
//           and the rhythm settings (days, time, on/off).
//
// All changes go through the `newsScheduler` callable. Approval is tied to the
// exact saved text: editing the article afterwards clears it on the server.
import { $, esc, fmtSlot, fmtWhen, pubState, schedulerCall, friendly, SCHEDULE_TZ } from './news-shared.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let api = null;
let CAL = null;        // { settings, slots, nextOpen }
let picking = false;   // editor: showing the date/time picker
let busy = false;

export function initPublishing(editorApi) {
  api = editorApi;
  api.on((type) => {
    if (type === 'articles' || type === 'view') renderSchedule();
    if (type === 'editor') { picking = false; }
    if (type === 'editor' || type === 'articles' || type === 'form') renderPubCard();
  });
  $('sched-settings-btn').addEventListener('click', () => { $('sched-form').hidden = !$('sched-form').hidden; fillForm(); });
  $('sched-form').addEventListener('submit', saveSettings);
  loadCalendar();
}

async function loadCalendar() {
  try {
    CAL = (await schedulerCall({ action: 'calendar' })).data;
  } catch (err) {
    CAL = null;
    $('sched-body').innerHTML = `<div class="nw-rev-empty">Could not load the schedule: ${esc(friendly(err))}</div>`;
    return;
  }
  renderSchedule();
  renderPubCard();
}

function scheduled() {
  return api.all().filter((a) => a.status !== 'published' && a.approval && a.scheduledForISO)
    .sort((a, b) => (a.scheduledForISO < b.scheduledForISO ? -1 : 1));
}

/** First slot in the next two weeks nobody holds; else the server's answer. */
function nextOpen() {
  if (!CAL) return null;
  const taken = new Set(scheduled().map((a) => new Date(a.scheduledForISO).toISOString()));
  return CAL.slots.find((s) => !taken.has(s)) || CAL.nextOpen;
}

function rhythmText(s) {
  if (!s) return '';
  const [h, m] = s.time.split(':').map(Number);
  const t = new Date(Date.UTC(2026, 0, 1, h, m)).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  const days = s.days.map((d) => DAYS[d]);
  const list = days.length > 1 ? days.slice(0, -1).join(', ') + ' & ' + days[days.length - 1] : days[0];
  return `${list} at ${t} ${s.timeZone === SCHEDULE_TZ ? 'Pacific' : s.timeZone}`;
}

// ── List: two-week schedule ──────────────────────────────────────────────────
function localKey(iso, tz) {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: tz }); // YYYY-MM-DD
}

function renderSchedule() {
  if (!CAL) return;
  const s = CAL.settings;
  $('sched-chip').textContent = s.enabled ? 'Timer on' : 'Paused';
  $('sched-chip').className = 'nw-chip ' + (s.enabled ? 'on' : 'off');
  $('sched-rhythm').textContent = `${rhythmText(s)}. Approved articles take the next open slot.`;

  const items = scheduled();
  const tz = s.timeZone;
  const byDay = new Map();
  const add = (key, entry) => { if (!byDay.has(key)) byDay.set(key, []); byDay.get(key).push(entry); };
  const slotSet = new Set(CAL.slots);
  CAL.slots.forEach((iso) => add(localKey(iso, tz), { iso, slot: true }));
  items.forEach((a) => {
    const iso = new Date(a.scheduledForISO).toISOString();
    const key = localKey(iso, tz);
    const list = byDay.get(key) || [];
    const slot = list.find((e) => e.iso === iso && e.slot && !e.article);
    if (slot) slot.article = a; else add(key, { iso, article: a, slot: slotSet.has(iso) });
  });

  // 14 days from today, in the schedule's time zone.
  const today = new Date();
  const cells = [];
  for (let i = 0; i < 14; i++) {
    const d = new Date(today.getTime() + i * 86400000);
    const key = localKey(d.toISOString(), tz);
    const label = d.toLocaleDateString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' });
    const entries = (byDay.get(key) || []).sort((a, b) => (a.iso < b.iso ? -1 : 1));
    const inner = entries.map((e) => {
      const time = new Date(e.iso).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
      return e.article
        ? `<button type="button" class="cal-item is-booked" data-open="${esc(e.article.id)}"><span class="cal-time">${esc(time)}</span>${esc(e.article.title || '(untitled)')}</button>`
        : `<div class="cal-item is-open"><span class="cal-time">${esc(time)}</span>Open slot</div>`;
    }).join('');
    cells.push(`<div class="cal-day${entries.length ? '' : ' is-empty'}${i === 0 ? ' is-today' : ''}"><div class="cal-date">${esc(label)}</div>${inner}</div>`);
  }
  const later = items.filter((a) => new Date(a.scheduledForISO) > new Date(today.getTime() + 14 * 86400000));
  const held = api.all().filter((a) => a.status !== 'published' && a.publishBlocked && !a.approval);

  $('sched-body').innerHTML = `<div class="cal-grid">${cells.join('')}</div>
    ${later.length ? `<div class="sched-note">Later: ${later.map((a) => `<button type="button" class="nw-link" data-open="${esc(a.id)}">${esc(a.title)} (${esc(fmtSlot(a.scheduledForISO, tz))})</button>`).join(', ')}</div>` : ''}
    ${held.length ? `<div class="sched-held"><strong>Held back</strong>${held.map((a) => `<div><button type="button" class="nw-link" data-open="${esc(a.id)}">${esc(a.title || '(untitled)')}</button> — ${esc(a.publishBlocked.reason)}</div>`).join('')}</div>` : ''}
    ${!s.enabled ? '<div class="sched-held"><strong>The timer is paused.</strong> Nothing publishes automatically until you turn it back on in Settings.</div>' : ''}`;
  $('sched-body').querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => api.openEditor(b.dataset.open)));
}

function fillForm() {
  if (!CAL) return;
  const s = CAL.settings;
  $('sched-enabled').checked = s.enabled;
  $('sched-time').value = s.time;
  $('sched-days').innerHTML = DAYS.map((d, i) =>
    `<label class="day-box"><input type="checkbox" value="${i}"${s.days.includes(i) ? ' checked' : ''}> ${d}</label>`).join('');
}

async function saveSettings(e) {
  e.preventDefault();
  const days = [...$('sched-days').querySelectorAll('input:checked')].map((i) => Number(i.value));
  if (!days.length) { $('sched-msg').textContent = 'Pick at least one day.'; return; }
  $('sched-msg').textContent = 'Saving…';
  try {
    await schedulerCall({ action: 'saveSettings', settings: { enabled: $('sched-enabled').checked, days, time: $('sched-time').value, timeZone: CAL ? CAL.settings.timeZone : SCHEDULE_TZ } });
    $('sched-msg').textContent = 'Saved. Already-scheduled articles keep their times.';
    await loadCalendar();
    setTimeout(() => { $('sched-form').hidden = true; $('sched-msg').textContent = ''; }, 1800);
  } catch (err) { $('sched-msg').textContent = friendly(err); }
}

// ── Editor: Publishing card ──────────────────────────────────────────────────
function localInputValue(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderPubCard() {
  const card = $('pub-body');
  if (!card || api.view() !== 'edit') return;
  const a = api.current();
  const tz = CAL ? CAL.settings.timeZone : SCHEDULE_TZ;
  if (!a) { card.innerHTML = '<div class="side-note">Save the article as a draft first, then approve it here so the timer can publish it.</div>'; return; }
  const st = pubState(a);
  if (st.key === 'published') {
    card.innerHTML = `<div class="side-note">Live since ${esc(fmtWhen(a.publishedAtISO))}${a.publishedBy === 'timer' ? ' — published by the timer' : ''}.</div>`;
    return;
  }
  const dirty = api.isDirty();
  const slot = nextOpen();
  const lines = [];

  if (a.publishBlocked && !a.approval) {
    lines.push(`<div class="pub-warn">Held back ${esc(fmtWhen(a.publishBlocked.atISO))}: ${esc(a.publishBlocked.reason)}</div>`);
  }
  if (a.approvalCleared && !a.approval) {
    lines.push(`<div class="pub-info">Approval cleared ${esc(fmtWhen(a.approvalCleared.atISO))} because the article was edited${a.approvalCleared.wasScheduledForISO ? ` (it was set for ${esc(fmtSlot(a.approvalCleared.wasScheduledForISO, tz))})` : ''}. Review it and approve again.</div>`);
  }
  if (dirty) {
    lines.push(a.approval
      ? '<div class="pub-info">You have unsaved changes. Saving them clears this approval, because it covers only the version you approved — approve again after saving.</div>'
      : '<div class="pub-info">You have unsaved changes. <strong>Save draft</strong> first — approval applies to the saved version.</div>');
  }

  let actions = '';
  if (a.approval) {
    lines.unshift(`<div class="pub-state ok">Approved by ${esc(a.approval.approvedBy || 'an admin')} · ${esc(fmtWhen(a.approval.approvedAtISO))}</div>`);
    lines.push(a.scheduledForISO
      ? `<div class="pub-when">Publishes <strong>${esc(fmtSlot(a.scheduledForISO, tz))}</strong>${CAL && !CAL.settings.enabled ? ' — <em>timer paused</em>' : ''}</div>`
      : '<div class="side-note">Approved, but no publish time yet.</div>');
    actions = `${a.scheduledForISO ? '' : `<button type="button" class="nw-btn small primary" data-pub="schedule-next"${slot ? '' : ' disabled'}>Schedule ${slot ? esc(fmtSlot(slot, tz)) : 'next slot'}</button>`}
      <button type="button" class="nw-btn small" data-pub="pick">${a.scheduledForISO ? 'Change time' : 'Pick a time'}</button>
      ${a.scheduledForISO ? '<button type="button" class="nw-btn small" data-pub="unschedule">Unschedule</button>' : ''}
      <button type="button" class="nw-btn small" data-pub="revoke">Revoke approval</button>`;
  } else {
    lines.unshift('<div class="side-note">Approve this saved version to let the timer publish it. Any later edit clears the approval.</div>');
    actions = `<button type="button" class="nw-btn small primary" data-pub="approve-next"${dirty || !slot ? ' disabled' : ''}>Approve &amp; schedule ${slot ? esc(fmtSlot(slot, tz)) : ''}</button>
      <button type="button" class="nw-btn small" data-pub="pick"${dirty ? ' disabled' : ''}>Approve for a chosen time</button>
      <button type="button" class="nw-btn small" data-pub="approve-none"${dirty ? ' disabled' : ''}>Approve without a time</button>`;
  }
  const picker = picking ? `<div class="pub-pick">
      <input type="datetime-local" id="pub-time" value="${esc(localInputValue(a.scheduledForISO || slot || new Date(Date.now() + 86400000).toISOString()))}">
      <div class="side-note">Your computer’s local time.</div>
      <button type="button" class="nw-btn small primary" data-pub="pick-confirm">${a.approval ? 'Save time' : 'Approve for this time'}</button>
      <button type="button" class="nw-link" data-pub="pick-cancel">Cancel</button></div>` : '';
  card.innerHTML = lines.join('') + (actions ? `<div class="pub-actions">${actions}</div>` : '') + picker + '<div class="side-note" id="pub-msg"></div>';
  card.querySelectorAll('[data-pub]').forEach((b) => b.addEventListener('click', () => onPub(b.dataset.pub, a)));
}

async function onPub(act, a) {
  if (busy) return;
  if (act === 'pick') { picking = true; renderPubCard(); return; }
  if (act === 'pick-cancel') { picking = false; renderPubCard(); return; }
  if (act === 'revoke' && !confirm('Revoke approval? The article stays a draft and won’t be published by the timer.')) return;
  let req;
  if (act === 'approve-next') req = { action: 'approve', when: 'next' };
  if (act === 'approve-none') req = { action: 'approve', when: 'none' };
  if (act === 'schedule-next') req = { action: 'schedule', when: 'next' };
  if (act === 'unschedule') req = { action: 'unschedule' };
  if (act === 'revoke') req = { action: 'revoke' };
  if (act === 'pick-confirm') {
    const v = $('pub-time').value;
    const d = new Date(v);
    if (!v || isNaN(d)) { $('pub-msg').textContent = 'Pick a date and time.'; return; }
    req = { action: a.approval ? 'schedule' : 'approve', when: d.toISOString() };
  }
  if (!req) return;
  busy = true;
  $('pub-msg').textContent = 'Working…';
  try {
    // expectUpdatedAtISO: refuse if someone saved a newer version since this page loaded it.
    await schedulerCall({ ...req, articleId: a.id, expectUpdatedAtISO: a.updatedAtISO || '' });
    picking = false;
    $('pub-msg').textContent = '';
    loadCalendar(); // the article listener re-renders the card with the new state
  } catch (err) {
    $('pub-msg').textContent = friendly(err);
  } finally { busy = false; }
}
