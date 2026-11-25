// Session + role guard shared by every signed-in portal page.
import { auth, functions } from './firebase.js';
import { onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';

export const isAdminClaims = (c) => !!c && (c.admin === true || c.role === 'admin');

/** Resolves with the current Firebase user (or null) once auth has initialized. */
export function currentUser() {
  return new Promise((resolve) => {
    const off = onAuthStateChanged(auth, (u) => { off(); resolve(u); });
  });
}

function go(path) { location.replace(path); return new Promise(() => {}); }

/**
 * Guard for painter pages. Ensures: signed in → painter role (registering the
 * account as a painter on first visit). Email confirmation is NOT a gate — the
 * link arrives with the application-received email after submitting. Admin accounts are
 * stopped with an explanation — one account, one role.
 */
export async function requirePainter() {
  const next = encodeURIComponent(location.pathname + location.search);
  const user = await currentUser();
  if (!user) return go(`/login?next=${next}`);
  let tok = await user.getIdTokenResult();
  if (isAdminClaims(tok.claims)) { showAdminBlock(user); return new Promise(() => {}); }
  if (tok.claims.role !== 'painter' || !tok.claims.painterId) {
    await httpsCallable(functions, 'painterRegister')();
    tok = await user.getIdTokenResult(true);
  }
  mountAccount(user);
  return { user, claims: tok.claims, painterId: tok.claims.painterId };
}

export function mountAccount(user) {
  const nav = document.querySelector('.top nav');
  if (!nav || nav.querySelector('[data-signout]')) return;
  const who = document.createElement('span');
  who.className = 'who'; who.textContent = user.email || '';
  const out = document.createElement('button');
  out.className = 'link'; out.dataset.signout = '1'; out.textContent = 'Sign out';
  out.addEventListener('click', async () => { await signOut(auth); location.href = '/'; });
  nav.append(who, out);
}

function showAdminBlock(user) {
  const main = document.querySelector('main');
  main.innerHTML = `<div class="auth-shell"><div class="card auth-card">
    <h1>Admin account</h1>
    <p class="intro"><strong></strong> is a Red Brush admin account. Painter applications need their own
    account — sign out and use a different email address.</p>
    <a class="btn ghost block" href="https://red-brush-admin.web.app/">Go to the admin dashboard</a>
    <div style="height:10px"></div>
    <button class="btn primary block" id="sw">Use a different account</button></div></div>`;
  main.querySelector('strong').textContent = user.email || 'This';
  main.querySelector('#sw').addEventListener('click', async () => { await signOut(auth); location.href = '/login'; });
}

export function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

export function callErr(err) {
  const m = (err && err.message) || '';
  return m && !/^internal$/i.test(m) ? m : 'Something went wrong. Please try again.';
}
