// news-assistant.js — the News assistant drawer (replaces Content Studio).
//
// Talks to the `newsAssistant` callable. What it can do to articles:
//  - create NEW drafts (server-side, always status 'draft'; can't touch others)
//  - PROPOSE changes to the article open in the editor. Accepting a change only
//    fills the editor form — nothing is saved until Save draft / Publish, and
//    every save is recorded in version history.
import { $, esc, mdToHtml, assistantCall, friendly } from './news-shared.js';

const FIELD_LABEL = {
  title: 'Title', slug: 'URL slug', metaDescription: 'Meta description', body: 'Article text',
  category: 'Category', tags: 'Tags', heroAlt: 'Image alt text',
};
const STORE_KEY = 'rb.newsAssistant.v1';
const PROMPTS = {
  list: [
    ['Suggest topics', 'Suggest 3 article topics we should write next, based on our library, the season and site data. Briefly say why for each.'],
    ['What to improve', 'Which of our existing articles should we improve first, and how?'],
    ['Draft an article…', null],
  ],
  edit: [
    ['Tighten the intro', 'Tighten the introduction of this article so it answers the main question in the first two sentences.'],
    ['Better meta description', 'Propose a better meta description (120–158 characters) for this article.'],
    ['Add internal links', 'Propose a few natural internal links in this article to our service, city, contact and published news pages.'],
    ['Check accuracy & compliance', 'Review this article for compliance issues (Red Brush connects homeowners with painters; it does not paint), unsupported numbers, and anything that sounds made up. Propose fixes.'],
    ['Suggest a title', 'Suggest a stronger title for this article and propose your best option.'],
  ],
};

let api = null;
let MESSAGES = load();   // [{ role, content, note?, drafts?, proposals?, error? }]
let busy = false;

function load() {
  try { return JSON.parse(sessionStorage.getItem(STORE_KEY) || '[]') || []; } catch { return []; }
}
function save() {
  try { sessionStorage.setItem(STORE_KEY, JSON.stringify(MESSAGES.slice(-60))); } catch { /* storage unavailable */ }
}

export function initAssistant(editorApi) {
  api = editorApi;
  document.querySelectorAll('[data-open-assistant]').forEach((b) => b.addEventListener('click', toggle));
  $('asst-close').addEventListener('click', () => setOpen(false));
  $('asst-new').addEventListener('click', resetChat);
  $('asst-send').addEventListener('click', send);
  $('asst-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  $('asst-input').addEventListener('input', autoGrow);
  api.on((type) => {
    if (type === 'view' || type === 'editor') renderContext();
    if (type === 'editor') reconcile();
  });
  if (new URLSearchParams(location.search).get('assistant') === 'open') setOpen(true);
  renderContext();
  render();
}

function toggle() { setOpen($('asst').hidden); }
function setOpen(open) {
  $('asst').hidden = !open;
  document.body.classList.toggle('asst-open', open);
  document.querySelectorAll('[data-open-assistant]').forEach((b) => b.setAttribute('aria-expanded', String(open)));
  if (open) { renderContext(); setTimeout(() => $('asst-input').focus(), 50); }
}

function autoGrow() {
  const t = $('asst-input');
  t.style.height = 'auto';
  t.style.height = Math.min(t.scrollHeight, 180) + 'px';
}

function renderContext() {
  const ctx = $('asst-context');
  const open = api.view() === 'edit';
  if (open) {
    const title = api.getField('title') || 'Untitled article';
    ctx.innerHTML = `Looking at <strong>${esc(title)}</strong> — I can suggest changes; you decide which to keep.`;
  } else {
    ctx.textContent = `Looking at your ${api.all().length} articles — I can suggest topics and write new drafts.`;
  }
  const chips = PROMPTS[open ? 'edit' : 'list'];
  $('asst-prompts').innerHTML = chips.map(([label], i) => `<button type="button" class="asst-chip" data-prompt="${i}">${esc(label)}</button>`).join('');
  $('asst-prompts').querySelectorAll('[data-prompt]').forEach((b) => b.addEventListener('click', () => {
    const [, text] = chips[Number(b.dataset.prompt)];
    const input = $('asst-input');
    if (text) { input.value = text; send(); } else { input.value = 'Draft an article about '; input.focus(); autoGrow(); }
  }));
}

function resetChat() {
  if (busy) return;
  MESSAGES = [];
  save();
  render();
  setStatus('');
}

function setStatus(html, spin) {
  $('asst-status').innerHTML = (spin ? '<span class="asst-spin" aria-hidden="true"></span>' : '') + html;
}
function setBusy(b) {
  busy = b;
  $('asst-send').disabled = b;
  $('asst-input').disabled = b;
  $('asst-new').disabled = b;
}

// ── Rendering ────────────────────────────────────────────────────────────────
async function render() {
  const box = $('asst-log');
  if (!MESSAGES.length) {
    box.innerHTML = `<div class="asst-empty">
      <p><strong>Ask me to write, improve or plan articles.</strong></p>
      <p>I know every article in your library, your aggregate lead and visit data, and I can search the web. I never publish or overwrite anything: new articles arrive as drafts, and changes to an open article are suggestions you accept one by one.</p>
    </div>`;
    return;
  }
  const parts = [];
  for (let i = 0; i < MESSAGES.length; i++) {
    const m = MESSAGES[i];
    if (m.role === 'user') {
      parts.push(`<div class="asst-msg user"><div class="asst-bubble">${esc(m.content).replace(/\n/g, '<br>')}</div></div>`);
      continue;
    }
    let html = `<div class="asst-msg bot"><div class="asst-bubble${m.error ? ' is-error' : ''}">${m.error ? esc(m.content) : await mdToHtml(m.content)}</div>`;
    (m.drafts || []).forEach((d) => {
      html += `<div class="asst-card"><div class="asst-card-kicker">New draft saved</div>
        <div class="asst-card-title">${esc(d.title)}</div>
        <div class="asst-card-sub">/news/${esc(d.slug)} · draft — not published</div>
        <button type="button" class="nw-btn small" data-open-draft="${esc(d.id)}">Open in editor</button></div>`;
    });
    (m.proposals || []).forEach((p, pi) => { html += renderProposal(p, i, pi); });
    html += '</div>';
    parts.push(html);
  }
  box.innerHTML = parts.join('');
  box.querySelectorAll('[data-open-draft]').forEach((b) => b.addEventListener('click', () => api.openEditor(b.dataset.openDraft)));
  box.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => onChangeAction(b)));
  box.scrollTop = box.scrollHeight;
}

function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; }

function renderProposal(p, mi, pi) {
  const target = (api.all().find((a) => a.id === p.articleId) || {}).title || 'the open article';
  const pending = p.changes.filter((c) => !c.state).length;
  const rows = p.changes.map((c, ci) => {
    const key = `${mi}:${pi}:${ci}`;
    const diff = c.kind === 'replace'
      ? `<div class="asst-diff"><del>${esc(clip(c.find, 600))}</del><ins>${esc(clip(c.replace, 1200))}</ins></div>`
      : `<div class="asst-diff"><div class="asst-diff-lbl">Now</div><del>${esc(clip(c.before, 600)) || '<em>(empty)</em>'}</del><div class="asst-diff-lbl">Suggested</div><ins>${esc(clip(c.replace, 1200))}</ins></div>`;
    let actions;
    if (c.state === 'accepted') actions = `<span class="asst-done ok">Applied to the editor (not saved yet)</span> <button type="button" class="nw-link" data-act="undo" data-key="${key}">Undo</button>`;
    else if (c.state === 'rejected') actions = '<span class="asst-done">Rejected</span>';
    else if (c.state === 'failed') actions = `<span class="asst-done warn">${esc(c.error || 'Could not apply')}</span>`;
    else actions = `<button type="button" class="nw-btn small primary" data-act="accept" data-key="${key}">Accept</button>
      <button type="button" class="nw-btn small" data-act="reject" data-key="${key}">Reject</button>`;
    return `<div class="asst-change${c.state ? ' is-' + c.state : ''}">
      <div class="asst-change-head"><span class="asst-field">${esc(FIELD_LABEL[c.field] || c.field)}</span>${c.reason ? ` <span class="asst-reason">— ${esc(c.reason)}</span>` : ''}</div>
      ${diff}<div class="asst-change-actions">${actions}</div></div>`;
  }).join('');
  return `<div class="asst-card asst-proposal">
    <div class="asst-card-kicker">Suggested changes to “${esc(target)}”</div>
    ${p.summary ? `<div class="asst-card-sub">${esc(p.summary)}</div>` : ''}
    ${rows}
    ${pending > 1 ? `<div class="asst-change-actions"><button type="button" class="nw-btn small" data-act="accept-all" data-key="${mi}:${pi}">Accept all ${pending}</button></div>` : ''}
  </div>`;
}

// ── Accept / reject / undo ───────────────────────────────────────────────────
function canApply(p) {
  if (api.view() !== 'edit') return 'Open the article in the editor first.';
  if (!p.articleId && api.currentId() !== null) {
    return 'These changes were suggested for an article that hadn’t been saved yet. Ask again for this article.';
  }
  if (p.articleId && api.currentId() !== p.articleId) {
    const t = (api.all().find((a) => a.id === p.articleId) || {}).title;
    return `These changes are for “${t || 'another article'}”. Open it to apply them.`;
  }
  return null;
}

function count(hay, needle) {
  if (!needle) return 0;
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) n++;
  return n;
}

function applyOne(p, c) {
  const why = canApply(p);
  if (why) { setStatus(esc(why)); return false; }
  const cur = api.getField(c.field);
  let next;
  if (c.kind === 'set') {
    // Don't overwrite edits made to this field after the suggestion.
    if (cur !== c.before) {
      c.state = 'failed';
      c.error = 'This field was changed after the suggestion — ask for a fresh one.';
      return false;
    }
    next = c.replace;
  } else {
    const n = count(cur, c.find);
    if (n !== 1) {
      c.state = 'failed';
      c.error = n === 0 ? 'The text this targets has changed — ask for a fresh suggestion.' : 'That text now appears more than once.';
      return false;
    }
    next = cur.replace(c.find, () => c.replace);
  }
  c.prev = cur;
  c.applied = next;
  api.setField(c.field, next);
  c.state = 'accepted';
  api.markAssisted();
  return true;
}

/**
 * When an article is (re)opened from what's saved, changes that were applied
 * but never saved are gone — show them as not applied again, so they can be
 * re-accepted. Changes that were saved stay marked as applied.
 */
function reconcile() {
  const id = api.currentId();
  let changed = false;
  for (const m of MESSAGES) for (const p of m.proposals || []) {
    if (p.articleId !== id) continue;
    for (const c of p.changes) {
      if (c.state !== 'accepted' && c.state !== 'failed') continue;
      const cur = api.getField(c.field);
      const stillThere = c.kind === 'set' ? cur === c.replace : cur.includes(c.replace) && !cur.includes(c.find);
      if (c.state === 'accepted' && !stillThere) { delete c.state; changed = true; }
      const fits = c.kind === 'set' ? cur === c.before : count(cur, c.find) === 1;
      if (c.state === 'failed' && fits) { delete c.state; delete c.error; changed = true; }
    }
  }
  if (changed) { save(); render(); }
}

function onChangeAction(btn) {
  const [mi, pi, ci] = btn.dataset.key.split(':').map(Number);
  const p = MESSAGES[mi] && MESSAGES[mi].proposals && MESSAGES[mi].proposals[pi];
  if (!p) return;
  const act = btn.dataset.act;
  if (act === 'accept-all') {
    for (const c of p.changes) if (!c.state) applyOne(p, c);
  } else {
    const c = p.changes[ci];
    if (!c) return;
    if (act === 'accept') applyOne(p, c);
    if (act === 'reject') c.state = 'rejected';
    if (act === 'undo') {
      if (api.getField(c.field) === c.applied) { api.setField(c.field, c.prev); delete c.state; }
      else setStatus('That field has changed since — undo it by hand, or use “Discard changes” in the editor.');
    }
  }
  save();
  render();
}

// ── Send ─────────────────────────────────────────────────────────────────────
async function send() {
  if (busy) return;
  const input = $('asst-input');
  const text = input.value.trim();
  if (!text) return;
  MESSAGES.push({ role: 'user', content: text });
  input.value = '';
  autoGrow();
  save();
  await render();
  setBusy(true);
  setStatus('Thinking… (research and full drafts can take a minute)', true);

  // History for Claude: text plus a short note of what tools did each turn.
  const history = MESSAGES.filter((m) => !m.error).map((m) => ({
    role: m.role,
    content: m.role === 'assistant' && m.note ? `${m.content}\n\n${m.note}` : m.content,
  }));
  try {
    const res = await assistantCall({ action: 'chat', messages: history, open: api.openPayload() });
    const d = res.data || {};
    MESSAGES.push({
      role: 'assistant', content: d.reply || '(no reply)', note: d.note || '',
      drafts: d.drafts || [], proposals: (d.proposals || []).map((p) => ({ ...p, changes: p.changes.map((c) => ({ ...c })) })),
    });
    setStatus(d.webSearch === false ? 'Web search is off for this account — answers use your data and Claude’s knowledge only.' : '');
  } catch (err) {
    MESSAGES.push({ role: 'assistant', content: friendly(err), error: true });
    setStatus('');
  } finally {
    save();
    setBusy(false);
    await render();
    input.focus();
  }
}
