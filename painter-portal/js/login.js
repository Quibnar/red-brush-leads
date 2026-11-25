// Sign in / create account for the painter portal.
import { auth, googleProvider } from './firebase.js';
import {
  onAuthStateChanged, signInWithPopup, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, updateProfile,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { esc } from './session.js';

const card = document.getElementById('card');
const params = new URLSearchParams(location.search);
const rawNext = params.get('next') || '';
// Only allow same-site relative redirects.
let mode = params.get('mode') === 'create' ? 'create' : 'signin';
const NEXT_OK = /^\/(?!\/)[\w\-/?=&.%]*$/.test(rawNext);
let NEXT = NEXT_OK ? rawNext : (mode === 'create' ? '/apply' : '/dashboard');
let busy = false;
let creating = false; // hold the redirect until the new account's name is saved
const G_ICON = `<svg class="g-ico" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

function authErr(err) {
  const c = (err && err.code) || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'Wrong email or password.';
  if (c.includes('invalid-email')) return 'That email address looks invalid.';
  if (c.includes('email-already-in-use')) return 'An account with that email already exists — sign in instead.';
  if (c.includes('weak-password')) return 'Use a password with at least 8 characters.';
  if (c.includes('too-many-requests')) return 'Too many attempts. Please wait a few minutes and try again.';
  if (c.includes('popup-blocked')) return 'Your browser blocked the Google sign-in window. Allow pop-ups and try again.';
  if (c.includes('unauthorized-domain')) return 'Google sign-in isn’t enabled for this site yet. Please use email and password.';
  return 'Something went wrong. Please try again.';
}

function render(err = '', info = '', prefill = '') {
  const create = mode === 'create';
  card.innerHTML = `
    <h1>${create ? 'Apply to Red Brush' : 'Painter sign in'}</h1>
    <p class="intro">${create ? 'Create your account to start your application. You can save and finish later.' : 'Welcome back. Sign in to your painter portal.'}</p>
    <div class="tabs" role="tablist">
      <button data-mode="signin" class="${create ? '' : 'on'}" role="tab">Sign in</button>
      <button data-mode="create" class="${create ? 'on' : ''}" role="tab">Create account</button>
    </div>
    ${err ? `<div class="alert err">${esc(err)}</div>` : ''}
    ${info ? `<div class="alert ok">${esc(info)}</div>` : ''}
    <button class="btn ghost block" id="google">${G_ICON} Continue with Google</button>
    <div class="or">or</div>
    <form id="f" novalidate>
      ${create ? `<div class="field"><label for="name">Your name</label><input id="name" autocomplete="name" required></div>` : ''}
      <div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="username" required value="${esc(prefill)}"></div>
      <div class="field"><label for="pass">Password ${create ? '<span class="hint">· at least 8 characters</span>' : ''}</label>
        <input id="pass" type="password" autocomplete="${create ? 'new-password' : 'current-password'}" required></div>
      <button class="btn primary block" type="submit" id="go">${create ? 'Create account' : 'Sign in'}</button>
    </form>
    <div class="auth-links">
      <a id="toggle">${create ? 'Already applied? Sign in' : 'New here? Create an account'}</a>
      ${create ? '' : '<a id="forgot">Forgot password?</a>'}
    </div>`;
  card.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.mode; render('', '', val('email')); }));
  card.querySelector('#toggle').addEventListener('click', () => { mode = create ? 'signin' : 'create'; render('', '', val('email')); });
  card.querySelector('#forgot')?.addEventListener('click', () => reset(val('email')));
  card.querySelector('#google').addEventListener('click', google);
  card.querySelector('#f').addEventListener('submit', (e) => { e.preventDefault(); create ? doCreate() : doSignIn(); });
  (card.querySelector(create ? '#name' : '#email'))?.focus();
}
const val = (id) => (card.querySelector('#' + id)?.value || '').trim();

async function google() {
  try { await signInWithPopup(auth, googleProvider); }
  catch (err) { const c = (err && err.code) || ''; if (!c.includes('popup-closed') && !c.includes('cancelled')) render(authErr(err)); }
}

async function doSignIn() {
  const email = val('email'); const pass = card.querySelector('#pass').value;
  if (!email || !pass) return render('Enter your email and password.', '', email);
  if (busy) return; busy = true;
  try { await signInWithEmailAndPassword(auth, email, pass); }
  catch (err) { render(authErr(err), '', email); }
  finally { busy = false; }
}

async function doCreate() {
  const name = val('name'); const email = val('email'); const pass = card.querySelector('#pass').value;
  if (!name) return render('Enter your name.', '', email);
  if (!email) return render('Enter your email address.', '', email);
  if (pass.length < 8) return render('Use a password with at least 8 characters.', '', email);
  if (busy) return; busy = true;
  if (!NEXT_OK) NEXT = '/apply'; // brand-new accounts go straight to the application
  creating = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    await updateProfile(cred.user, { displayName: name }).catch(() => {});
    location.replace(NEXT);
  } catch (err) { creating = false; render(authErr(err), '', email); }
  finally { busy = false; }
}

async function reset(email) {
  if (!email) return render('Enter your email above, then click “Forgot password.”');
  try { await sendPasswordResetEmail(auth, email); } catch { /* don't reveal whether the account exists */ }
  render('', `If an account exists for ${email}, a password-reset link is on its way.`, email);
}

// Signed in → straight into the portal. New accounts go to the application;
// email confirmation happens later, via the link in the application-received email.
onAuthStateChanged(auth, (user) => {
  if (!user) { render(); return; }
  if (!creating) location.replace(NEXT);
});
