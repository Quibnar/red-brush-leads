// Content Studio — AI writing assistant for the News system (draft-only).
// Chats with the `contentStudio` callable (Claude proxy), then saves a finished
// draft into the `articles` collection and hands off to the News editor. It never
// publishes — that's a human click in the editor.
import { whenAdmin } from './auth-gate.js';
import { functions, db } from './firebase-init.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';
import { collection, addDoc } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const call = httpsCallable(functions, 'contentStudio');
const $ = (id) => document.getElementById(id);

let MESSAGES = [];        // [{role:'user'|'assistant', content}]
let ADMIN_EMAIL = 'admin';
let busy = false;

function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
function slugify(s) { return String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80); }

let _md = null;
async function ensureMd() {
  if (_md) return _md;
  const [mk, dp] = await Promise.all([
    import('https://cdn.jsdelivr.net/npm/marked@12.0.2/lib/marked.esm.js'),
    import('https://cdn.jsdelivr.net/npm/dompurify@3.1.6/dist/purify.es.mjs'),
  ]);
  _md = { marked: mk.marked, DOMPurify: dp.default };
  return _md;
}
async function mdToHtml(text) {
  try { const { marked, DOMPurify } = await ensureMd(); return DOMPurify.sanitize(marked.parse(text || '', { async: false })); }
  catch { return esc(text).replace(/\n/g, '<br>'); }
}

whenAdmin.then((user) => {
  ADMIN_EMAIL = (user && user.email) || 'admin';
  wire();
});

function wire() {
  $('cs-send').addEventListener('click', send);
  $('cs-save').addEventListener('click', saveDraft);
  $('cs-reset').addEventListener('click', reset);
  $('cs-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
  });
}

function reset() {
  if (busy) return;
  if (MESSAGES.length && !confirm('Start a new article? The current conversation will be cleared.')) return;
  MESSAGES = [];
  $('cs-chat').innerHTML = '<div class="cs-empty" id="cs-empty">Describe the article you want — a topic, a target city or service, an angle.<span class="ex">e.g. "Write a cost guide for interior painting in Folsom, aimed at homeowners planning a repaint this fall."</span></div>';
  $('cs-save').disabled = true;
  setStatus('Draft-only · a human reviews & publishes in the News editor.');
}

async function renderChat() {
  const chat = $('cs-chat');
  const empty = $('cs-empty');
  if (empty && MESSAGES.length) empty.remove();
  // Render any messages not yet in the DOM (simple full re-render for reliability).
  const parts = [];
  for (const m of MESSAGES) {
    const who = m.role === 'user' ? 'You' : 'Assistant';
    const bodyHtml = m.role === 'assistant' ? await mdToHtml(m.content) : esc(m.content).replace(/\n/g, '<br>');
    parts.push(`<div class="cs-msg ${m.role}"><div class="who">${who}</div><div class="bubble">${bodyHtml}</div></div>`);
  }
  chat.innerHTML = parts.join('');
  chat.scrollTop = chat.scrollHeight;
}

function setStatus(html, spinning) {
  $('cs-status').innerHTML = (spinning ? '<span class="cs-spin"></span> ' : '') + html;
}
function setBusy(b) {
  busy = b;
  $('cs-send').disabled = b;
  $('cs-save').disabled = b || MESSAGES.filter((m) => m.role === 'assistant').length === 0;
  $('cs-input').disabled = b;
}

async function send() {
  if (busy) return;
  const input = $('cs-input');
  const text = input.value.trim();
  if (!text) return;
  MESSAGES.push({ role: 'user', content: text });
  input.value = '';
  await renderChat();
  setBusy(true);
  setStatus('Writing…', true);
  try {
    const res = await call({ mode: 'chat', messages: MESSAGES });
    const reply = (res.data && res.data.reply) || '(no response)';
    MESSAGES.push({ role: 'assistant', content: reply });
    await renderChat();
    setStatus('Draft-only · when it looks right, Save as draft.');
  } catch (err) {
    MESSAGES.pop(); // remove the user turn that failed so they can retry
    await renderChat();
    setStatus('⚠ ' + friendly(err));
  } finally {
    setBusy(false);
  }
}

async function saveDraft() {
  if (busy) return;
  if (!MESSAGES.some((m) => m.role === 'assistant')) { setStatus('Draft with the assistant first, then save.'); return; }
  setBusy(true);
  setStatus('Finalizing the draft…', true);
  try {
    const res = await call({ mode: 'finalize', messages: MESSAGES });
    const a = (res.data && res.data.article) || null;
    if (!a || !a.title || !a.body) throw new Error('The assistant did not return a complete article. Ask it to finish the draft, then try again.');
    const nowISO = new Date().toISOString();
    const doc = {
      title: String(a.title).slice(0, 200),
      slug: slugify(a.slug || a.title),
      metaDescription: String(a.metaDescription || '').slice(0, 300),
      body: String(a.body || ''),
      category: String(a.category || 'Guides').slice(0, 60),
      tags: Array.isArray(a.tags) ? a.tags.slice(0, 8).map((t) => String(t).slice(0, 40)) : [],
      heroImage: '',
      heroAlt: String(a.heroAlt || '').slice(0, 200),
      author: 'Red Brush Painting',
      status: 'draft',
      source: 'content-studio',
      createdBy: ADMIN_EMAIL,
      createdAtISO: nowISO,
      updatedAtISO: nowISO,
    };
    const ref = await addDoc(collection(db, 'articles'), doc);
    setStatus('Draft saved — opening the editor…');
    window.location.href = `news.html?edit=${encodeURIComponent(ref.id)}`;
  } catch (err) {
    setStatus('⚠ ' + friendly(err));
    setBusy(false);
  }
}

function friendly(err) {
  const msg = (err && err.message) || 'Something went wrong.';
  if (/api key|configured/i.test(msg)) return 'The writing service isn’t configured yet (Anthropic API key). Ask an admin to set it.';
  if (/permission|unauth/i.test(msg)) return 'You need admin access to use the studio.';
  if (/rate|exhausted/i.test(msg)) return 'Rate limited — wait a moment and try again.';
  return msg;
}
