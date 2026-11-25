// Red Brush Admin Dashboard — whole-dashboard auth gate.
//
// Imported (as a module) by every dashboard page. On load it drops an opaque
// sign-in overlay over the page and only removes it once the visitor is signed
// in AND carries the `admin` custom claim. Two sign-in methods are offered:
// Google, and email/password. Non-admins can self-provision via the grantAdmin
// callable if their email is on the server allowlist (ADMIN_EMAILS).
//
// SECURITY NOTE: grantAdmin requires a VERIFIED email. Google accounts are
// verified automatically; email/password accounts are NOT until the user clicks
// the verification link we email them. This is deliberate — without it, someone
// could register an allowlisted email they don't actually own and gain access.
import { auth, functions, googleProvider } from './firebase-init.js';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';

let resolveAdmin;
/** Resolves with the signed-in admin User once access is confirmed. */
export const whenAdmin = new Promise((res) => { resolveAdmin = res; });

// Tracks which users we've already auto-sent a verification email to this page
// load, so re-rendering the verify screen doesn't fire duplicate sends.
const _verifSent = new Set();

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ── Overlay styles ────────────────────────────────────────────────────────────
const style = document.createElement('style');
style.textContent = `
#rb-auth-overlay{position:fixed;inset:0;z-index:99999;background:var(--cream,#faf7f2);
  display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;}
#rb-auth-overlay .rb-auth-card{background:#fff;border:1px solid var(--line,#e8e0d6);border-radius:12px;
  padding:36px 32px;max-width:380px;width:calc(100% - 40px);text-align:center;box-shadow:0 16px 48px rgba(0,0,0,.14);}
#rb-auth-overlay .rb-auth-logo{height:44px;margin:0 auto 14px;display:block;}
#rb-auth-overlay h1{font-size:1.15rem;margin:0 0 6px;color:var(--ink,#262220);}
#rb-auth-overlay p{font-size:.9rem;color:var(--ink-muted,#8a8078);margin:0 0 18px;line-height:1.5;}
#rb-auth-overlay input{width:100%;box-sizing:border-box;font:inherit;font-size:.92rem;padding:11px 12px;
  border:1px solid var(--line,#e8e0d6);border-radius:8px;margin-bottom:10px;}
#rb-auth-overlay input:focus{outline:none;border-color:var(--rb-red,#b3261e);}
#rb-auth-overlay button{font:inherit;font-weight:700;font-size:.92rem;padding:12px 20px;border-radius:8px;
  border:none;cursor:pointer;background:var(--rb-red,#b3261e);color:#fff;width:100%;transition:background .15s;}
#rb-auth-overlay button:hover{background:var(--rb-red-dark,#7d1712);}
#rb-auth-overlay button.rb-auth-secondary{background:#fff;color:var(--ink,#262220);border:1px solid var(--line,#e8e0d6);}
#rb-auth-overlay button.rb-auth-secondary:hover{background:#f7f4ef;}
#rb-auth-overlay button + button{margin-top:10px;}
#rb-auth-overlay .rb-or{display:flex;align-items:center;gap:10px;margin:16px 0;color:var(--ink-muted,#8a8078);font-size:.78rem;text-transform:uppercase;letter-spacing:.06em;}
#rb-auth-overlay .rb-or::before,#rb-auth-overlay .rb-or::after{content:'';flex:1;height:1px;background:var(--line,#e8e0d6);}
#rb-auth-overlay .rb-auth-links{display:flex;justify-content:space-between;margin-top:14px;font-size:.82rem;}
#rb-auth-overlay .rb-auth-links a{color:var(--rb-red,#b3261e);cursor:pointer;text-decoration:none;}
#rb-auth-overlay .rb-auth-links a:hover{text-decoration:underline;}
#rb-auth-overlay .rb-auth-note{margin-top:16px;font-size:.8rem;}
#rb-auth-overlay .rb-auth-err{color:var(--rb-red-dark,#7d1712);background:#fbeceb;border:1px solid #f3cfcc;
  border-radius:8px;padding:8px 10px;font-size:.82rem;margin-bottom:14px;text-align:left;}
#rb-auth-overlay .rb-auth-msg{color:#2f7a3d;background:#e9f5ec;border:1px solid #bfe3c8;
  border-radius:8px;padding:8px 10px;font-size:.82rem;margin-bottom:14px;text-align:left;}
#rb-auth-overlay .rb-spin{display:inline-block;width:22px;height:22px;border:3px solid var(--line,#e8e0d6);
  border-top-color:var(--rb-red,#b3261e);border-radius:50%;animation:rb-spin 0.8s linear infinite;}
@keyframes rb-spin{to{transform:rotate(360deg)}}
.rb-signout{cursor:pointer;font:inherit;font-weight:600;font-size:.84rem;color:var(--ink,#3a3a3a);background:#fff;border:1px solid var(--line,#e6e6e6);border-radius:8px;padding:7px 12px;width:100%;text-align:center;transition:border-color .15s,color .15s;}
.rb-signout:hover{border-color:var(--rb-red,#b3261e);color:var(--rb-red-dark,#7d1712);}
`;
document.documentElement.appendChild(style);

const overlay = document.createElement('div');
overlay.id = 'rb-auth-overlay';
const card = document.createElement('div');
card.className = 'rb-auth-card';
overlay.appendChild(card);

function mountOverlay() {
  if (!document.body) { document.addEventListener('DOMContentLoaded', mountOverlay); return; }
  if (!overlay.isConnected) document.body.appendChild(overlay);
}
mountOverlay();

const LOGO = 'red-brush-icon-logo.svg';

// ── Friendly error text ───────────────────────────────────────────────────────
function authErr(err) {
  const c = (err && err.code) || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) {
    return 'Wrong email or password.';
  }
  if (c.includes('invalid-email')) return 'That email address looks invalid.';
  if (c.includes('email-already-in-use')) return 'An account with that email already exists — sign in instead.';
  if (c.includes('weak-password')) return 'Password should be at least 6 characters.';
  if (c.includes('too-many-requests')) return 'Too many attempts. Please wait a few minutes and try again.';
  if (c.includes('operation-not-allowed')) return 'Email/password sign-in is not enabled for this project yet.';
  return 'Something went wrong. Please try again.';
}

// ── Sign-in screen (Google + email/password) ─────────────────────────────────
// mode: 'signin' | 'create'
function showSignIn(errMsg, mode, prefillEmail) {
  mountOverlay();
  const m = mode === 'create' ? 'create' : 'signin';
  card.innerHTML = `
    <img src="${LOGO}" alt="Red Brush" class="rb-auth-logo">
    <h1>Red Brush Admin</h1>
    <p>${m === 'create' ? 'Create your admin account.' : 'Sign in to access the dashboard.'}</p>
    ${errMsg ? `<div class="rb-auth-err">${esc(errMsg)}</div>` : ''}
    <button class="rb-auth-secondary" id="rb-google">Continue with Google</button>
    <div class="rb-or">or</div>
    <input id="rb-email" type="email" placeholder="Email" autocomplete="username" value="${esc(prefillEmail || '')}">
    <input id="rb-pass" type="password" placeholder="Password"
           autocomplete="${m === 'create' ? 'new-password' : 'current-password'}">
    <button id="rb-submit">${m === 'create' ? 'Create account' : 'Sign in'}</button>
    <div class="rb-auth-links">
      <a id="rb-toggle">${m === 'create' ? 'Have an account? Sign in' : 'Create an account'}</a>
      <a id="rb-forgot">Forgot password?</a>
    </div>`;

  const emailEl = card.querySelector('#rb-email');
  const passEl = card.querySelector('#rb-pass');
  const submit = () => {
    const email = emailEl.value.trim();
    const pass = passEl.value;
    if (m === 'create') doEmailCreate(email, pass);
    else doEmailSignIn(email, pass);
  };

  card.querySelector('#rb-google').addEventListener('click', doSignIn);
  card.querySelector('#rb-submit').addEventListener('click', submit);
  passEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  emailEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') passEl.focus(); });
  card.querySelector('#rb-toggle').addEventListener('click', () =>
    showSignIn('', m === 'create' ? 'signin' : 'create', emailEl.value.trim()));
  card.querySelector('#rb-forgot').addEventListener('click', () => doPasswordReset(emailEl.value.trim()));
}

async function doSignIn() {
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = (err && err.code) || '';
    if (code.includes('popup-closed') || code.includes('cancelled')) return;
    showSignIn('Google sign-in failed. Please try again.', 'signin');
  }
}

async function doEmailSignIn(email, pass) {
  if (!email || !pass) { showSignIn('Enter your email and password.', 'signin', email); return; }
  try {
    await signInWithEmailAndPassword(auth, email, pass);
    // onAuthStateChanged → evaluateUser handles the rest (incl. verification).
  } catch (err) {
    showSignIn(authErr(err), 'signin', email);
  }
}

async function doEmailCreate(email, pass) {
  if (!email || !pass) { showSignIn('Enter an email and a password (at least 6 characters).', 'create', email); return; }
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    showVerifyEmail(cred.user); // sends the verification email itself
  } catch (err) {
    showSignIn(authErr(err), 'create', email);
  }
}

async function doPasswordReset(email) {
  if (!email) { showSignIn('Enter your email first, then click “Forgot password.”', 'signin', email); return; }
  try {
    await sendPasswordResetEmail(auth, email);
    card.innerHTML = `
      <img src="${LOGO}" alt="" class="rb-auth-logo">
      <h1>Check your email</h1>
      <div class="rb-auth-msg">If an account exists for <strong>${esc(email)}</strong>, a password-reset link is on its way.</div>
      <button class="rb-auth-secondary" id="rb-back">Back to sign in</button>`;
    card.querySelector('#rb-back').addEventListener('click', () => showSignIn('', 'signin', email));
  } catch (err) {
    showSignIn(authErr(err), 'signin', email);
  }
}

// ── Email verification gate (email/password accounts) ────────────────────────
function showVerifyEmail(user, note) {
  // Send a verification email the first time this screen appears for a user —
  // this covers accounts created outside the app (e.g. in the Firebase Console),
  // which otherwise never receive one. The guard prevents duplicate sends when
  // the screen re-renders (e.g. after a failed "Continue"). The Resend button
  // below always sends regardless of the guard.
  if (user && !_verifSent.has(user.uid)) {
    _verifSent.add(user.uid);
    sendEmailVerification(user).catch(() => {});
  }

  card.innerHTML = `
    <img src="${LOGO}" alt="" class="rb-auth-logo">
    <h1>Verify your email</h1>
    <p>We sent a verification link to <strong>${esc(user.email)}</strong>. Open it, then click Continue. If it isn’t in your inbox within a minute, check your spam folder.</p>
    ${note ? `<div class="rb-auth-err">${esc(note)}</div>` : ''}
    <button id="rb-continue">I’ve verified — continue</button>
    <button class="rb-auth-secondary" id="rb-resend">Resend email</button>
    <div class="rb-auth-links"><a id="rb-diff">Use a different account</a></div>`;

  card.querySelector('#rb-continue').addEventListener('click', async () => {
    try {
      await user.reload();
      evaluateUser(auth.currentUser || user);
    } catch {
      showVerifyEmail(user, 'Could not refresh — try again in a moment.');
    }
  });
  card.querySelector('#rb-resend').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true; b.textContent = 'Sending…';
    try {
      await sendEmailVerification(user);
      b.textContent = 'Sent — check your inbox (and spam)';
    } catch {
      b.disabled = false; b.textContent = 'Resend email';
      showVerifyEmail(user, 'Could not resend just now — wait a minute and try again.');
    }
  });
  card.querySelector('#rb-diff').addEventListener('click', () => signOut(auth));
}

// ── Other states ──────────────────────────────────────────────────────────────
function showProvisioning() {
  card.innerHTML = `<img src="${LOGO}" alt="" class="rb-auth-logo"><h1>Red Brush Admin</h1>
    <p><span class="rb-spin"></span></p><p>Verifying access…</p>`;
}

function showDenied(email) {
  card.innerHTML = `
    <img src="${LOGO}" alt="" class="rb-auth-logo">
    <h1>Access not granted</h1>
    <p><strong>${esc(email || 'This account')}</strong> isn't on the admin allowlist. Ask an
       administrator to add this address, or use an approved account.</p>
    <button class="rb-auth-secondary" id="rb-switch">Use a different account</button>`;
  card.querySelector('#rb-switch').addEventListener('click', () => signOut(auth));
}

function showPainterAccount(email) {
  card.innerHTML = `
    <img src="${LOGO}" alt="" class="rb-auth-logo">
    <h1>Painter account</h1>
    <p><strong>${esc(email || 'This account')}</strong> is a Red Brush painter account. Painters sign in
       to the painter portal instead.</p>
    <button id="rb-portal">Go to the painter portal</button>
    <button class="rb-auth-secondary" id="rb-switch">Use a different account</button>`;
  card.querySelector('#rb-portal').addEventListener('click', () => { location.href = 'https://redbrushleads.com/dashboard'; });
  card.querySelector('#rb-switch').addEventListener('click', () => signOut(auth));
}

function hideOverlay() {
  if (overlay.isConnected) overlay.remove();
}

// Account + Sign out live at the bottom of the sidebar (sidebar.js renders the
// #rb-side-account slot). The email is shown so it's obvious which Google or
// email account the dashboard is signed in as.
function addSignOut(email) {
  const slot = document.getElementById('rb-side-account');
  if (!slot || slot.querySelector('.rb-signout')) return;
  if (email) {
    const who = document.createElement('span');
    who.className = 'rb-side__email';
    who.title = email;
    who.textContent = email;
    slot.appendChild(who);
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'rb-signout';
  btn.textContent = 'Sign out';
  btn.addEventListener('click', () => signOut(auth));
  slot.appendChild(btn);
}

// ── Post-sign-in evaluation (shared by auth listener + verify screen) ─────────
async function evaluateUser(user) {
  // Email/password accounts must verify their email first (Google is auto-verified).
  if (!user.emailVerified) { showVerifyEmail(user); return; }
  try {
    let token = await user.getIdTokenResult();
    const isAdm = (c) => c.admin === true || c.role === 'admin';
    if (token.claims.role === 'painter') { showPainterAccount(user.email); return; }
    if (!isAdm(token.claims)) {
      showProvisioning();
      try {
        await httpsCallable(functions, 'grantAdmin')();
        token = await user.getIdTokenResult(true);
      } catch (err) {
        const code = (err && err.code) || '';
        if (code.includes('permission-denied')) { showDenied(user.email); return; }
        showSignIn('Could not verify access. Please try again.', 'signin', user.email);
        return;
      }
    }
    if (isAdm(token.claims)) {
      hideOverlay();
      addSignOut(user.email);
      resolveAdmin(user);
    } else {
      showDenied(user.email);
    }
  } catch {
    showSignIn('Could not read your session. Please sign in again.', 'signin', user.email);
  }
}

onAuthStateChanged(auth, (user) => {
  if (!user) { showSignIn('', 'signin'); return; }
  evaluateUser(user);
});
