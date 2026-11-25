// terminal.js — Terminal chat page. Talks to the admin-only `terminal` callable
// (functions/src/terminal.ts), a Claude agent with read-only access to the
// marketing systems. The whole conversation is sent each turn; the agent fetches
// data via tools server-side and returns a reply.
import { whenAdmin } from './auth-gate.js';
import { functions } from './firebase-init.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';

const ask = httpsCallable(functions, 'terminal', { timeout: 300000 });

function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
const $ = (id) => document.getElementById(id);

const messages = [];   // { role: 'user'|'assistant', content }
let busy = false;

function bubble(role, text, cls = '') {
  const kind = role === 'user' ? 'user' : 'bot';
  return `<div class="tx-msg ${kind} ${cls}"><div class="tx-bubble">${esc(text)}</div></div>`;
}
function render(thinking) {
  const log = $('tx-log');
  log.innerHTML = messages.map((m) => bubble(m.role, m.content)).join('')
    + (thinking ? bubble('assistant', 'Thinking…', 'thinking') : '');
  log.scrollIntoView(false);
  window.scrollTo(0, document.body.scrollHeight);
}

async function send(text) {
  const q = (text || $('tx-input').value).trim();
  if (!q || busy) return;
  busy = true;
  $('tx-error').hidden = true;
  $('tx-starters').style.display = 'none';
  $('tx-input').value = '';
  $('tx-send').disabled = true;
  messages.push({ role: 'user', content: q });
  render(true);
  try {
    const res = await ask({ messages });
    const reply = (res && res.data && res.data.reply) ? res.data.reply : '(no response)';
    messages.push({ role: 'assistant', content: reply });
    render(false);
  } catch (e) {
    const el = $('tx-error');
    el.textContent = 'Terminal error: ' + (e && e.message ? e.message : e);
    el.hidden = false;
    render(false);
  } finally {
    busy = false;
    $('tx-send').disabled = false;
    $('tx-input').focus();
  }
}

whenAdmin.then(() => {
  $('tx-send').addEventListener('click', () => send());
  $('tx-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
  document.querySelectorAll('.tx-starter').forEach((b) => b.addEventListener('click', () => send(b.textContent)));
  $('tx-input').focus();
});
