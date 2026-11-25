import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { getAuth } from 'firebase-admin/auth';
import { allowRequest } from './ratelimit';
import { z } from 'zod';
import { escapeHtml, headerSafe } from './util';
import { isAdminToken, painterIdOf, setRoleClaims, type ClaimToken } from './roles';

/**
 * Painter portal backend (redbrushleads.com).
 *
 *   painterRegister          signed-in account → role:'painter' + a
 *                            painters/{uid} doc in onboarding stage 'draft'.
 *   painterSaveApplication   save draft sections; { submit:true } validates the
 *                            whole application and moves it to 'submitted'.
 *   adminReviewApplication   admin: approve | request_changes | reject.
 *
 * Data layout
 *   painters/{id}                       public-profile fields (rendered by `pages`
 *                                       only once vetted) + onboarding state.
 *   painters/{id}/private/application   the full application: license, insurance,
 *                                       references, documents. Never public.
 *   billing/{id}                        created on approval: free first lead,
 *                                       credits, discounts, fee waiver. Admin-only
 *                                       writes; Stripe ids land here later.
 *
 * Painters never write Firestore directly — every write goes through these
 * callables so validation and the onboarding state machine can't be bypassed.
 */

const db = () => getFirestore();
const PORTAL_URL = (process.env.PORTAL_URL || 'https://redbrushleads.com').replace(/\/+$/, '');
const ADMIN_URL = (process.env.ADMIN_URL || 'https://red-brush-admin.web.app').replace(/\/+$/, '');
const SITE_URL = (process.env.PUBLIC_URL || 'https://redbrushpainting.com').replace(/\/+$/, '');
const DEFAULT_EMAIL_TO = (process.env.LEADS_EMAIL_TO || 'info@redbrushpainting.com')
  .split(',').map((s) => s.trim()).filter(Boolean);
const TERMS_VERSION = '2026-09';
// Default bucket comes from FIREBASE_CONFIG; STORAGE_BUCKET overrides (emulator/tests).
const bucket = () => getStorage().bucket(process.env.STORAGE_BUCKET || undefined);
const FREE_FIRST_LEADS = 1; // policy: every newly approved painter's first referral is free

export type Stage = 'draft' | 'submitted' | 'changes_requested' | 'approved' | 'rejected';
const EDITABLE: Stage[] = ['draft', 'changes_requested'];

// ── Schemas ──────────────────────────────────────────────────────────────────
const s = (max: number) => z.string().trim().max(max);
const dateStr = z.string().trim().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Use YYYY-MM-DD');
const phoneStr = s(30).regex(/^[\d\s()+.\-]*$/, 'Invalid phone number');
const fileRef = z.object({
  path: s(300),
  name: s(200).optional(),
  contentType: s(100).optional(),
  size: z.number().int().nonnegative().max(25 * 1024 * 1024).optional(),
  url: s(1200).optional(),
}).strict();
const reference = z.object({
  name: s(80), phone: phoneStr, email: s(120), relationship: s(60), project: s(300),
}).partial().strict();

export const draftSchema = z.object({
  business: z.object({
    displayName: s(80), legalName: s(120), contactName: s(80), phone: phoneStr, website: s(200),
    yearsInBusiness: z.number().int().min(0).max(100).nullable(),
    crewSize: z.number().int().min(1).max(500).nullable(),
    bio: s(1500),
  }).partial().strict(),
  license: z.object({
    number: s(20), classification: s(60), expires: dateStr, doc: fileRef.nullable(),
  }).partial().strict(),
  insurance: z.object({
    carrier: s(100), policyNumber: s(60), coverage: s(40), expires: dateStr, doc: fileRef.nullable(),
    workersComp: z.enum(['policy', 'exempt', '']), workersCompPolicy: s(60),
  }).partial().strict(),
  services: z.array(s(80)).max(40),
  serviceAreas: z.array(s(80)).max(150),
  references: z.array(reference).max(3),
  portfolio: z.object({ photos: z.array(fileRef).max(20), links: z.array(s(300)).max(8) }).partial().strict(),
  agreements: z.object({ terms: z.boolean(), accuracy: z.boolean(), verification: z.boolean() }).partial().strict(),
}).partial().strict();
export type Application = z.infer<typeof draftSchema>;
const SECTIONS = ['business', 'license', 'insurance', 'services', 'serviceAreas', 'references', 'portfolio', 'agreements'] as const;

export function slugify(v: string): string {
  return String(v || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}
const digits = (v?: string) => String(v || '').replace(/\D/g, '');
const today = () => new Date().toISOString().slice(0, 10);

/** Everything a complete application needs. Returns human-readable gaps. */
export function missingForSubmit(a: Application, now = today()): string[] {
  const m: string[] = [];
  const b = a.business || {};
  if (!b.displayName) m.push('Business name (shown to homeowners)');
  if (!b.legalName) m.push('Legal business name');
  if (!b.contactName) m.push('Primary contact name');
  if (digits(b.phone).length < 10) m.push('Business phone');
  if (!b.bio || b.bio.length < 40) m.push('About your business (at least 40 characters)');
  const l = a.license || {};
  if (!/^\d{5,8}$/.test(l.number || '')) m.push('CSLB license number');
  if (!l.expires || l.expires < now) m.push('License expiration date (must be current)');
  if (!l.doc?.path) m.push('License document upload');
  const i = a.insurance || {};
  if (!i.carrier) m.push('Insurance carrier');
  if (!i.policyNumber) m.push('Insurance policy number');
  if (!i.expires || i.expires < now) m.push('Insurance expiration date (must be current)');
  if (!i.doc?.path) m.push('Certificate of insurance upload');
  if (!a.services?.length) m.push('At least one service');
  if (!a.serviceAreas?.length) m.push('At least one service area');
  const refs = (a.references || []).filter((r) => r.name && digits(r.phone).length >= 10);
  if (refs.length < 2) m.push('Two references with name and phone');
  if ((a.portfolio?.photos || []).length < 3) m.push('At least 3 portfolio photos');
  const ag = a.agreements || {};
  if (!ag.terms || !ag.accuracy || !ag.verification) m.push('Accept all agreements');
  return m;
}

/** A client-supplied download URL must point at exactly the stored object. */
function validDownloadUrl(url: string | undefined, path: string, bucket: string): boolean {
  if (!url) return true;
  try {
    const u = new URL(url);
    const hostOk = u.hostname === 'firebasestorage.googleapis.com'
      || (process.env.FUNCTIONS_EMULATOR === 'true' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost'));
    if (!hostOk || (u.protocol !== 'https:' && process.env.FUNCTIONS_EMULATOR !== 'true')) return false;
    return u.pathname === `/v0/b/${bucket}/o/${encodeURIComponent(path)}`;
  } catch { return false; }
}

function checkFiles(a: Application, painterId: string, bucket: string): void {
  const docPrefix = `painters/${painterId}/documents/`;
  const photoPrefix = `painters/${painterId}/portfolio/`;
  const bad = (msg: string) => { throw new HttpsError('invalid-argument', msg); };
  for (const f of [a.license?.doc, a.insurance?.doc]) {
    if (f && (!f.path.startsWith(docPrefix) || f.path.includes('..'))) bad('Invalid document reference.');
    if (f?.url) bad('Document links are not stored.');
  }
  for (const p of a.portfolio?.photos || []) {
    if (!p.path.startsWith(photoPrefix) || p.path.includes('..')) bad('Invalid portfolio photo reference.');
    if (!validDownloadUrl(p.url, p.path, bucket)) bad('Invalid portfolio photo link.');
  }
  if (a.business?.website && !/^https?:\/\//i.test(a.business.website)) bad('Website must start with http:// or https://');
  for (const link of a.portfolio?.links || []) {
    if (link && !/^https?:\/\//i.test(link)) bad('Portfolio links must start with http:// or https://');
  }
}

async function taxonomySlugs(): Promise<{ services: Set<string>; cities: Set<string> }> {
  const [ss, cs] = await Promise.all([db().collection('services').get(), db().collection('cities').get()]);
  const on = (d: FirebaseFirestore.QueryDocumentSnapshot) => (d.data() as { active?: boolean }).active !== false;
  return {
    services: new Set(ss.docs.filter(on).map((d) => d.id)),
    cities: new Set(cs.docs.filter(on).map((d) => d.id)),
  };
}

async function teamEmails(): Promise<string[]> {
  try {
    const d = (await db().doc('settings/notifications').get()).data() as { emailTo?: string[] } | undefined;
    return Array.isArray(d?.emailTo) && d!.emailTo.length ? d!.emailTo : DEFAULT_EMAIL_TO;
  } catch { return DEFAULT_EMAIL_TO; }
}

// ── Email templates ──────────────────────────────────────────────────────────
const BRAND = '#c0392b';
function emailShell(title: string, bodyHtml: string, cta?: { href: string; label: string }): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#1a0a0a;">
  <div style="background:${BRAND};padding:22px 30px;border-radius:8px 8px 0 0;">
    <div style="color:rgba(255,255,255,.85);font-size:12px;letter-spacing:.08em;text-transform:uppercase;">Red Brush Painter Network</div>
    <h1 style="color:#fff;margin:6px 0 0;font-size:21px;">${escapeHtml(title)}</h1>
  </div>
  <div style="background:#fff;border:1px solid #f0e4e4;border-top:none;padding:28px 30px;border-radius:0 0 8px 8px;font-size:15px;line-height:1.6;">
    ${bodyHtml}
    ${cta ? `<p style="margin:24px 0 4px;"><a href="${escapeHtml(cta.href)}" style="display:inline-block;background:${BRAND};color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px;">${escapeHtml(cta.label)}</a></p>` : ''}
    <p style="margin-top:24px;font-size:12px;color:#8a7a7a;">Red Brush · redbrushleads.com</p>
  </div></div>`;
}
function mail(to: string | string[], subject: string, html: string, text: string, extra: Record<string, unknown>) {
  return { to, message: { subject: headerSafe(subject), html, text }, ...extra };
}

// ── Helpers ──────────────────────────────────────────────────────────────────
// Applicants don't have to confirm their email before applying: they sign up,
// fill in the application and submit. The "application received" email carries
// the confirm-your-email link, and admins see the confirmation status while
// reviewing. (Admin access still requires a verified email — see admin.ts.)
function requireUser(req: CallableRequest): { uid: string; email: string; emailVerified: boolean; token: ClaimToken } {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const email = String(req.auth.token.email || '').toLowerCase();
  if (!email) throw new HttpsError('failed-precondition', 'Your account needs an email address.');
  return { uid: req.auth.uid, email, emailVerified: req.auth.token.email_verified === true, token: req.auth.token as ClaimToken };
}

/** Email-confirmation link that lands back on the portal (plain link if the domain isn't authorized yet). */
async function confirmLink(email: string, origin = PORTAL_URL, next = '/dashboard'): Promise<string> {
  try { return await getAuth().generateEmailVerificationLink(email, { url: `${origin}/login?next=${encodeURIComponent(next)}` }); }
  catch (err) {
    console.warn('portal.verify.continueUrl', String((err as Error)?.message || err));
    return getAuth().generateEmailVerificationLink(email);
  }
}

async function uniqueSlug(base: string, selfId: string): Promise<string> {
  let root = slugify(base) || 'painter';
  const city = await db().collection('cities').doc(root).get();
  if (city.exists) root = `${root}-painting`;
  for (let n = 1; n < 50; n++) {
    const cand = n === 1 ? root : `${root}-${n}`;
    const hit = await db().collection('painters').where('slug', '==', cand).limit(2).get();
    if (hit.docs.every((d) => d.id === selfId)) return cand;
  }
  return `${root}-${selfId.slice(0, 6).toLowerCase()}`;
}

// ── painterRegister ──────────────────────────────────────────────────────────
export const painterRegister = onCall({ region: 'us-central1' }, async (req) => {
  const { uid, email, token } = requireUser(req);
  if (isAdminToken(token)) {
    throw new HttpsError('failed-precondition',
      'This is a Red Brush admin account. Use a separate email address to apply as a painter.');
  }
  const existing = painterIdOf(token);
  if (existing) return { ok: true, painterId: existing, created: false };

  // New applicants' painter doc id == their uid → idempotent, no duplicates.
  const ref = db().collection('painters').doc(uid);
  const nowISO = new Date().toISOString();
  let created = false;
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      const owner = (snap.data() as { ownerUid?: string }).ownerUid;
      if (owner && owner !== uid) throw new HttpsError('permission-denied', 'Account mismatch.');
      return;
    }
    created = true;
    tx.create(ref, {
      name: '', slug: '', bio: '', photos: [],
      status: 'pending', active: false,
      services: [], serviceAreas: [],
      contactEmail: email, contactPhone: '', contactName: '',
      badges: { licenseNo: '', insurance: false, backgroundCheck: false, vettingDate: '' },
      reviewCount: 0, avgRating: 0,
      ownerUid: uid,
      onboarding: { stage: 'draft', startedAtISO: nowISO },
      createdAtISO: nowISO, source: 'portal',
    });
  });
  await setRoleClaims(uid, 'painter', uid);
  console.log('portal.register', { uid, created });
  return { ok: true, painterId: uid, created };
});

// ── painterSaveApplication ───────────────────────────────────────────────────
export const painterSaveApplication = onCall({ region: 'us-central1' }, async (req) => {
  const { uid, email, emailVerified, token } = requireUser(req);
  const painterId = painterIdOf(token);
  if (!painterId) throw new HttpsError('permission-denied', 'Painter account required.');

  const raw = (req.data || {}) as { application?: unknown; submit?: unknown };
  const parsed = draftSchema.safeParse(raw.application || {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new HttpsError('invalid-argument', `${first.path.join('.') || 'application'}: ${first.message}`);
  }
  const incoming = parsed.data;
  checkFiles(incoming, painterId, bucket().name);

  const pRef = db().collection('painters').doc(painterId);
  const aRef = pRef.collection('private').doc('application');
  const [pSnap, aSnap] = await Promise.all([pRef.get(), aRef.get()]);
  if (!pSnap.exists) throw new HttpsError('not-found', 'Painter record not found.');
  const painter = pSnap.data() as { onboarding?: { stage?: Stage }; slug?: string; name?: string };
  // Painters created by an admin (no onboarding record) are never "applications".
  const stage = painter.onboarding?.stage as Stage | undefined;
  if (!stage || !EDITABLE.includes(stage)) {
    throw new HttpsError('failed-precondition',
      stage === 'submitted' ? 'Your application is under review and can’t be edited right now.' : 'This application can no longer be edited here.');
  }

  // Services / areas must exist in the live taxonomy.
  const taxo = await taxonomySlugs();
  if (incoming.services) incoming.services = [...new Set(incoming.services)].filter((x) => taxo.services.has(x));
  if (incoming.serviceAreas) incoming.serviceAreas = [...new Set(incoming.serviceAreas)].filter((x) => taxo.cities.has(x));

  const nowISO = new Date().toISOString();
  const provided = SECTIONS.filter((k) => incoming[k] !== undefined);
  const merged: Application = { ...((aSnap.data() || {}) as Application) };
  for (const k of provided) (merged as Record<string, unknown>)[k] = incoming[k];

  const submit = raw.submit === true;
  if (submit) {
    const missing = missingForSubmit(merged);
    if (missing.length) {
      throw new HttpsError('failed-precondition', 'Your application is incomplete.', { missing });
    }
    // The uploaded files must really exist in Storage.
    const paths = [merged.license!.doc!.path, merged.insurance!.doc!.path, ...(merged.portfolio!.photos || []).map((p) => p.path)];
    const exists = await Promise.all(paths.map((p) => bucket().file(p).exists().then((r) => r[0]).catch(() => false)));
    if (exists.some((e) => !e)) throw new HttpsError('failed-precondition', 'One of your uploads is missing — please upload it again.');
  }

  const appWrite: Record<string, unknown> = { updatedAtISO: nowISO, accountEmail: email };
  for (const k of provided) appWrite[k] = incoming[k];
  if (submit) appWrite.agreementsAcceptedAtISO = nowISO;
  if (submit) appWrite.termsVersion = TERMS_VERSION;

  // Mirror the public-profile fields onto the painter doc (not public until approved).
  const b = merged.business || {};
  const painterWrite: Record<string, unknown> = {
    name: b.displayName || '',
    bio: b.bio || '',
    contactName: b.contactName || '',
    contactPhone: b.phone || '',
    services: merged.services || [],
    serviceAreas: merged.serviceAreas || [],
    updatedAtISO: nowISO,
  };
  if (submit) {
    painterWrite.slug = painter.slug || await uniqueSlug(b.displayName || '', painterId);
    painterWrite['onboarding.stage'] = 'submitted';
    painterWrite['onboarding.submittedAtISO'] = nowISO;
    painterWrite['onboarding.decisionNote'] = FieldValue.delete();
  }

  const batch = db().batch();
  batch.set(aRef, appWrite, { mergeFields: Object.keys(appWrite) });
  batch.update(pRef, painterWrite);

  if (submit) {
    const name = b.displayName || 'A painter';
    const resub = stage === 'changes_requested';
    // One email to every team recipient (keeps us inside the provider's quota).
    const team = await teamEmails();
    if (team.length) {
      batch.set(db().collection('mail').doc(), mail(team,
        `${resub ? 'Updated' : 'New'} painter application: ${name}`,
        emailShell(`${resub ? 'Updated' : 'New'} painter application`,
          `<p><strong>${escapeHtml(name)}</strong> (${escapeHtml(b.contactName || '')}, ${escapeHtml(email)}) ${resub ? 're-submitted their application after changes were requested' : 'applied to join the Red Brush painter network'}.</p>
           <p>CSLB #${escapeHtml(merged.license?.number || '')} · ${escapeHtml((merged.serviceAreas || []).length)} service areas · ${escapeHtml((merged.services || []).length)} services</p>`,
          { href: `${ADMIN_URL}/applications.html#${painterId}`, label: 'Review application' }),
        `${name} submitted a painter application. Review it at ${ADMIN_URL}/applications.html#${painterId}`,
        { kind: 'painter-application', painterId }));
    }
    // One email does both jobs: confirms receipt and (if needed) confirms the address.
    let verifyLink = '';
    if (!emailVerified) {
      try { verifyLink = await confirmLink(email); } catch (err) { console.error('portal.verify.link.error', { uid, err: String(err) }); }
    }
    batch.set(db().collection('mail').doc(), mail(email,
      'We received your Red Brush application',
      emailShell('Application received',
        `<p>Hi ${escapeHtml(b.contactName || 'there')},</p>
         <p>Thanks for applying to the Red Brush painter network. Your application is now with our team for review — we verify your CSLB license, insurance and references, usually within 2–3 business days. We’ll email you as soon as there’s a decision.</p>
         ${verifyLink ? `<p style="background:#fdf6f6;border-left:3px solid ${BRAND};padding:12px 16px;"><strong>Please confirm your email address</strong> so we can reach you about your application and send you leads once you’re approved:<br><a href="${escapeHtml(verifyLink)}" style="color:${BRAND};font-weight:700;">Confirm my email address</a></p>` : ''}`,
        { href: `${PORTAL_URL}/dashboard`, label: 'View application status' }),
      `Thanks for applying to Red Brush. Our team will review your license, insurance and references, usually within 2-3 business days, and email you with a decision.\n` +
      (verifyLink ? `\nPlease confirm your email address: ${verifyLink}\n` : '') +
      `\nApplication status: ${PORTAL_URL}/dashboard`,
      { kind: 'painter-application-received', painterId }));
  }
  await batch.commit();
  console.log('portal.save', { painterId, sections: provided, submit });
  return { ok: true, stage: submit ? 'submitted' : stage };
});

// ── adminReviewApplication ───────────────────────────────────────────────────
const reviewSchema = z.object({
  painterId: s(128).min(1),
  decision: z.enum(['approve', 'request_changes', 'reject']),
  note: s(2000).optional(),
}).strict();

export const adminReviewApplication = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (!isAdminToken(req.auth.token as ClaimToken)) throw new HttpsError('permission-denied', 'Admin access is required.');
  const adminEmail = String(req.auth.token.email || '');
  const parsed = reviewSchema.safeParse(req.data || {});
  if (!parsed.success) throw new HttpsError('invalid-argument', parsed.error.issues[0].message);
  const { painterId, decision } = parsed.data;
  const note = parsed.data.note || '';
  if (decision !== 'approve' && !note) throw new HttpsError('invalid-argument', 'Add a note explaining what the applicant should know.');

  const pRef = db().collection('painters').doc(painterId);
  const [pSnap, aSnap] = await Promise.all([pRef.get(), pRef.collection('private').doc('application').get()]);
  if (!pSnap.exists) throw new HttpsError('not-found', 'Painter not found.');
  const p = pSnap.data() as { onboarding?: { stage?: Stage }; contactEmail?: string; contactName?: string; name?: string; slug?: string; photos?: string[]; badges?: Record<string, unknown> };
  const stage = p.onboarding?.stage;
  const allowed: Record<string, Stage[]> = {
    approve: ['submitted'],
    request_changes: ['submitted'],
    reject: ['submitted', 'changes_requested'],
  };
  if (!stage || !allowed[decision].includes(stage)) {
    throw new HttpsError('failed-precondition', `Can't ${decision.replace('_', ' ')} an application that is "${stage || 'unknown'}".`);
  }
  const app = (aSnap.data() || {}) as Application;
  const nowISO = new Date().toISOString();
  const batch = db().batch();
  const who = p.contactName || 'there';
  const to = p.contactEmail;

  if (decision === 'approve') {
    const photos = (p.photos && p.photos.length) ? p.photos
      : (app.portfolio?.photos || []).map((x) => x.url).filter((u): u is string => !!u).slice(0, 12);
    batch.update(pRef, {
      status: 'vetted', active: true, photos,
      badges: {
        ...(p.badges || {}),
        licenseNo: app.license?.number || '',
        insurance: true,
        backgroundCheck: (p.badges as { backgroundCheck?: boolean } | undefined)?.backgroundCheck === true,
        vettingDate: nowISO.slice(0, 10),
      },
      'onboarding.stage': 'approved',
      'onboarding.decidedAtISO': nowISO,
      'onboarding.decidedBy': adminEmail,
      'onboarding.decisionNote': note || FieldValue.delete(),
      updatedAtISO: nowISO,
    });
    const billRef = db().collection('billing').doc(painterId);
    const bill = await billRef.get();
    if (!bill.exists) {
      batch.set(billRef, {
        painterId,
        freeLeadCredits: FREE_FIRST_LEADS,
        creditBalanceCents: 0,
        discountPct: 0,
        feeWaived: false,
        paymentMethodOnFile: false,
        stripeCustomerId: null,
        ledger: [{ atISO: nowISO, type: 'grant', freeLeads: FREE_FIRST_LEADS, reason: 'New painter welcome — first referral free', by: adminEmail }],
        createdAtISO: nowISO,
      });
    }
    if (to) batch.set(db().collection('mail').doc(), mail(to,
      'You’re approved — welcome to Red Brush',
      emailShell('Welcome to the Red Brush network',
        `<p>Hi ${escapeHtml(who)},</p>
         <p>Your application is approved. Your profile is now live for homeowners in your service areas, and you’ll start receiving matched leads by email.</p>
         <p><strong>Your first referral is on us</strong> — no payment method needed to get started.</p>
         ${note ? `<p style="background:#fdf6f6;border-left:3px solid ${BRAND};padding:10px 14px;">${escapeHtml(note)}</p>` : ''}
         ${p.slug ? `<p>Your public profile: <a href="${SITE_URL}/painters/${escapeHtml(p.slug)}">${SITE_URL}/painters/${escapeHtml(p.slug)}</a></p>` : ''}`,
        { href: `${PORTAL_URL}/dashboard`, label: 'Open your painter portal' }),
      `You're approved for the Red Brush painter network. Your first referral is free. Portal: ${PORTAL_URL}/dashboard`,
      { kind: 'painter-approved', painterId }));
  } else if (decision === 'request_changes') {
    batch.update(pRef, {
      'onboarding.stage': 'changes_requested',
      'onboarding.decidedAtISO': nowISO,
      'onboarding.decidedBy': adminEmail,
      'onboarding.decisionNote': note,
      updatedAtISO: nowISO,
    });
    if (to) batch.set(db().collection('mail').doc(), mail(to,
      'Action needed on your Red Brush application',
      emailShell('A few changes needed',
        `<p>Hi ${escapeHtml(who)},</p><p>We reviewed your application and need a few updates before we can approve it:</p>
         <p style="background:#fdf6f6;border-left:3px solid ${BRAND};padding:10px 14px;white-space:pre-line;">${escapeHtml(note)}</p>`,
        { href: `${PORTAL_URL}/apply`, label: 'Update my application' }),
      `We need a few changes to your Red Brush application:\n\n${note}\n\nUpdate it at ${PORTAL_URL}/apply`,
      { kind: 'painter-changes-requested', painterId }));
  } else {
    batch.update(pRef, {
      status: 'pending', active: false,
      'onboarding.stage': 'rejected',
      'onboarding.decidedAtISO': nowISO,
      'onboarding.decidedBy': adminEmail,
      'onboarding.decisionNote': note,
      updatedAtISO: nowISO,
    });
    if (to) batch.set(db().collection('mail').doc(), mail(to,
      'Update on your Red Brush application',
      emailShell('Application update',
        `<p>Hi ${escapeHtml(who)},</p><p>Thank you for your interest in Red Brush. We’re not able to approve your application at this time.</p>
         <p style="background:#fdf6f6;border-left:3px solid ${BRAND};padding:10px 14px;white-space:pre-line;">${escapeHtml(note)}</p>
         <p>If you have questions, reply to this email.</p>`),
      `Thank you for applying to Red Brush. We're not able to approve your application at this time.\n\n${note}`,
      { kind: 'painter-rejected', painterId }));
  }
  await batch.commit();
  console.log('portal.review', { painterId, decision, by: adminEmail });
  return { ok: true };
});

// ── portalSendVerification ───────────────────────────────────────────────────
// Branded verification email sent through our own mail pipeline (Trigger Email
// → the same SMTP provider as lead notifications) instead of Firebase Auth's
// default noreply@<project>.firebaseapp.com mailer, which often lands in spam
// or is silently throttled. Delivery status is visible in the `mail` collection.
const PORTAL_ORIGINS = new Set([PORTAL_URL, 'https://www.redbrushleads.com', 'https://red-brush-portal.web.app', 'https://red-brush-portal.firebaseapp.com']);

export const portalSendVerification = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const uid = req.auth.uid;
  const user = await getAuth().getUser(uid);
  if (!user.email) throw new HttpsError('failed-precondition', 'This account has no email address.');
  if (user.emailVerified) return { ok: true, alreadyVerified: true };
  if (!(await allowRequest(db(), uid, { max: 5, windowMs: 60 * 60 * 1000, bucket: 'verify-email' }))) {
    throw new HttpsError('resource-exhausted', 'Too many verification emails — please wait a while and try again.');
  }
  const d = (req.data || {}) as { origin?: unknown; next?: unknown };
  const origin = typeof d.origin === 'string' && PORTAL_ORIGINS.has(d.origin) ? d.origin : PORTAL_URL;
  const next = typeof d.next === 'string' && /^\/(?!\/)[\w\-/?=&.%]*$/.test(d.next) ? d.next : '/dashboard';
  const link = await confirmLink(user.email, origin, next);
  const name = (user.displayName || '').split(' ')[0];
  await db().collection('mail').doc().set(mail(user.email,
    'Confirm your email for Red Brush',
    emailShell('Confirm your email',
      `<p>Hi ${escapeHtml(name || 'there')},</p><p>Confirm this email address for your Red Brush painter account. The link expires in about an hour.</p>
       <p style="font-size:13px;color:#8a7a7a;">If you didn’t create a Red Brush account, you can ignore this email.</p>`,
      { href: link, label: 'Confirm my email' }),
    `Confirm your email for your Red Brush painter account:\n${link}\n\nIf you didn't create a Red Brush account, ignore this email.`,
    { kind: 'portal-verify-email', uid }));
  console.log('portal.verify.queued', { uid });
  return { ok: true };
});
