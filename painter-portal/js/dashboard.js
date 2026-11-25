// Painter portal home: application status now; lead inbox, quotes and jobs next.
import { db, functions } from './firebase.js';
import { requirePainter, esc, toast, callErr } from './session.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const root = document.getElementById('root');
const STAGE_LABEL = {
  draft: 'Application in progress', submitted: 'Under review', changes_requested: 'Changes requested',
  approved: 'Approved', rejected: 'Not approved',
};
const fmt = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };

(async () => {
  let ctx;
  try { ctx = await requirePainter(); }
  catch (e) { root.innerHTML = `<div class="loading-screen"><div class="alert err">Could not open your portal: ${esc(e.message || e)}. Refresh to try again.</div></div>`; return; }
  const { user, painterId } = ctx;
  try { await user.reload(); } catch { /* keep cached state */ }
  const pSnap = await getDoc(doc(db, 'painters', painterId));
  const p = pSnap.exists() ? pSnap.data() : {};
  // Painters created by an admin (no onboarding record) are active members.
  const stage = (p.onboarding && p.onboarding.stage) || (pSnap.exists() ? 'approved' : 'draft');
  let billing = null;
  if (stage === 'approved') {
    try { const b = await getDoc(doc(db, 'billing', painterId)); billing = b.exists() ? b.data() : null; } catch { /* optional */ }
  }
  document.getElementById('nav-apply').hidden = stage === 'approved';
  render({ user, p, stage, billing });
})();

function render({ user, p, stage, billing }) {
  const ob = p.onboarding || {};
  const first = (p.contactName || user.displayName || '').split(' ')[0];
  const steps = [
    { t: 'Account created', d: fmt(ob.startedAtISO || p.createdAtISO), done: true },
    { t: 'Application submitted', d: ob.submittedAtISO ? fmt(ob.submittedAtISO) : 'Business details, license, insurance, references and portfolio', done: !!ob.submittedAtISO || stage === 'approved' },
    { t: 'Verification', d: 'We check your CSLB license, insurance and references (2–3 business days)', done: stage === 'approved', now: stage === 'submitted' },
    { t: 'Approved — start receiving leads', d: stage === 'approved' ? fmt(ob.decidedAtISO) : 'Your profile goes live and matched leads start arriving', done: stage === 'approved' },
  ];
  if (stage === 'draft') steps[1].now = true;

  let headline = ''; let body = ''; let cta = '';
  if (stage === 'draft') {
    headline = `Let’s finish your application${first ? ', ' + esc(first) : ''}`;
    body = '<p>Your progress is saved as you go. Once you submit, our team reviews it within 2–3 business days.</p>';
    cta = '<a class="btn primary" href="/apply">Continue application</a>';
  } else if (stage === 'submitted') {
    headline = 'Thanks — your application is under review';
    body = `<p>Submitted ${esc(fmt(ob.submittedAtISO))}. We’re verifying your license, insurance and references and will email <strong>${esc(user.email)}</strong> as soon as there’s a decision.</p>`;
  } else if (stage === 'changes_requested') {
    headline = 'A few changes are needed';
    body = `<p>Our team reviewed your application and asked for the following:</p><div class="note">${esc(ob.decisionNote || '')}</div>`;
    cta = '<a class="btn primary" href="/apply">Update my application</a>';
  } else if (stage === 'rejected') {
    headline = 'We couldn’t approve your application';
    body = `${ob.decisionNote ? `<div class="note">${esc(ob.decisionNote)}</div>` : ''}<p>If you have questions or your situation changes, email <a href="mailto:support@redbrushpainting.com">support@redbrushpainting.com</a>.</p>`;
  } else {
    headline = `Welcome to the network${first ? ', ' + esc(first) : ''}`;
    body = `<p>You’re approved. Homeowners in your service areas are now matched to you, and each new lead arrives by email right away — respond fast, the first painter to reach out usually wins the job.</p>
      ${p.slug ? `<p>Your public profile: <a href="https://redbrushpainting.com/painters/${esc(p.slug)}" target="_blank" rel="noopener">redbrushpainting.com/painters/${esc(p.slug)}</a></p>` : ''}
      <div class="soon">
        <div><b>Lead inbox</b>Accept or pass on matched homeowners.</div>
        <div><b>Quotes &amp; jobs</b>Send quotes, mark jobs complete.</div>
        <div><b>Reviews</b>Request verified reviews from customers.</div>
        <div><b>Profile &amp; territory</b>Edit services, cities and photos.</div>
      </div>
      <p class="small muted" style="margin-top:12px">These tools are rolling out in your portal soon.</p>`;
  }

  const free = billing ? Number(billing.freeLeadCredits || 0) : null;
  // Email confirmation is not a gate — just a nudge once the application is in.
  const confirmNote = !user.emailVerified && ['submitted', 'changes_requested'].includes(stage)
    ? `<div class="alert warn" style="margin:24px 0 0">Please confirm your email address — we sent a link to <strong>${esc(user.email)}</strong> with your application confirmation.
        <button class="btn ghost small" id="resend-confirm" style="margin-left:8px">Resend link</button></div>` : '';
  root.innerHTML = `${confirmNote}
  <div class="dash">
    <div>
      <div class="card status-card">
        <span class="badge ${esc(stage)}">${esc(STAGE_LABEL[stage] || stage)}</span>
        <h1 style="font-size:2rem;margin-top:14px">${headline}</h1>
        ${body}
        ${cta ? `<div style="margin-top:20px">${cta}</div>` : ''}
        <ul class="timeline">
          ${steps.map((s) => `<li class="${s.done ? 'done' : ''} ${s.now ? 'now' : ''}"><span class="dot"></span><b>${esc(s.t)}</b><span>${esc(s.d)}</span></li>`).join('')}
        </ul>
      </div>
    </div>
    <aside>
      <div class="card side-card">
        <h3>Your business</h3>
        <div class="kv">
          <div><span>Business</span><b>${esc(p.name || '—')}</b></div>
          <div><span>Contact</span><b>${esc(p.contactName || user.displayName || '—')}</b></div>
          <div><span>Services</span><b>${(p.services || []).length}</b></div>
          <div><span>Service areas</span><b>${(p.serviceAreas || []).length}</b></div>
          ${stage === 'approved' ? `<div><span>CSLB license</span><b>${esc((p.badges && p.badges.licenseNo) || '—')}</b></div>` : ''}
        </div>
      </div>
      ${stage === 'approved' ? `<div class="card side-card">
        <h3>Account</h3>
        <div class="kv">
          <div><span>Free referrals remaining</span><b>${free == null ? '—' : free}</b></div>
          <div><span>Payment method</span><b>${billing && billing.paymentMethodOnFile ? 'On file' : 'Not needed yet'}</b></div>
        </div>
        <p class="small muted" style="margin:10px 0 0">Your first referral is on us. We’ll ask for a payment method before your first paid lead.</p>
      </div>` : `<div class="card side-card">
        <h3>Need help?</h3>
        <p class="small muted" style="margin:0">Questions about your application? Email <a href="mailto:support@redbrushpainting.com">support@redbrushpainting.com</a>.</p>
      </div>`}
    </aside>
  </div>`;
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('#resend-confirm');
  if (!b) return;
  b.disabled = true; b.textContent = 'Sending…';
  try {
    await httpsCallable(functions, 'portalSendVerification')({ origin: location.origin, next: '/dashboard' });
    b.textContent = 'Sent — check your inbox';
  } catch (err) { b.disabled = false; b.textContent = 'Resend link'; toast(callErr(err), 4000); }
});
