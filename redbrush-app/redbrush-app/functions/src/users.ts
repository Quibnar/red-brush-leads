import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { isAdminToken, setRoleClaims, type ClaimToken } from './roles';

/**
 * manageAdmins — admin-only user management for the Red Brush dashboard.
 *
 * This is the SERVER side of the dashboard's "Users" panel. The Firebase client
 * SDK cannot create or inspect *other* people's accounts, so every privileged
 * user operation is funneled through this one callable, which runs with Admin SDK
 * privileges.
 *
 * SECURITY: every action requires the CALLER to already hold the `admin` custom
 * claim (the same claim firestore.rules checks). A non-admin — even one on the
 * ADMIN_EMAILS allowlist who hasn't provisioned yet — gets permission-denied.
 * The allowlist only gates self-service provisioning via grantAdmin; this panel
 * is the authoritative, admin-driven path and grants the claim directly.
 *
 * Actions (req.data.action):
 *   list        → every user with providers, verified/disabled state, admin claim
 *   create      → create an account (emailVerified:true), optionally admin
 *   setAdmin    → grant/revoke the admin claim on a uid
 *   setVerified → force emailVerified:true (rescues console-created accounts)
 *   setDisabled → disable/enable an account (reversible alternative to delete)
 *   resetLink   → generate a password-reset link to hand to a user
 *   delete      → permanently delete an account (guarded against self-delete)
 */

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

function assertAdmin(req: CallableRequest): { uid: string; email: string } {
  const auth = req.auth;
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Sign in before managing users.');
  }
  if (!isAdminToken(auth.token as ClaimToken)) {
    throw new HttpsError('permission-denied', 'Admin access is required to manage users.');
  }
  return { uid: auth.uid, email: String(auth.token.email || '').toLowerCase() };
}

// Reasonably strong temp password with mixed classes, easy enough to relay once.
function genPassword(): string {
  const upper = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digit = '23456789';
  const all = upper + lower + digit;
  const pick = (set: string) => set.charAt(Math.floor(Math.random() * set.length));
  let out = pick(upper) + pick(lower) + pick(digit);
  for (let i = 0; i < 9; i++) out += pick(all);
  // shuffle
  return out.split('').sort(() => Math.random() - 0.5).join('');
}

function normEmail(v: unknown): string {
  return String(v || '').trim().toLowerCase();
}

export const manageAdmins = onCall({ region: 'us-central1' }, async (req) => {
  const caller = assertAdmin(req);
  const auth = getAuth();
  const action = String((req.data && req.data.action) || '');
  const d = (req.data || {}) as Record<string, unknown>;

  switch (action) {
    case 'list': {
      const out: Array<Record<string, unknown>> = [];
      let pageToken: string | undefined;
      // Page through up to a few thousand users (dashboard scale is tiny; this is safe).
      do {
        const res = await auth.listUsers(1000, pageToken);
        for (const u of res.users) {
          const c = (u.customClaims || {}) as ClaimToken;
          // Backfill: legacy admins (admin:true only) get the explicit role label.
          if (c.admin === true && c.role !== 'admin') {
            await setRoleClaims(u.uid, 'admin').catch((e) => console.error('roles.backfill.error', u.uid, e));
            console.log('roles.backfill', { uid: u.uid });
          }
          out.push({
            role: isAdminToken(c) ? 'admin' : (c.role === 'painter' ? 'painter' : ''),
            painterId: typeof c.painterId === 'string' ? c.painterId : '',
            uid: u.uid,
            email: u.email || '',
            displayName: u.displayName || '',
            emailVerified: u.emailVerified,
            disabled: u.disabled,
            admin: u.customClaims?.admin === true,
            providers: u.providerData.map((p) => p.providerId),
            creationTime: u.metadata.creationTime || '',
            lastSignInTime: u.metadata.lastSignInTime || '',
          });
        }
        pageToken = res.pageToken;
      } while (pageToken && out.length < 5000);
      return { ok: true, users: out, allowlist: ADMIN_EMAILS, callerUid: caller.uid };
    }

    case 'create': {
      const email = normEmail(d.email);
      if (!email) throw new HttpsError('invalid-argument', 'An email address is required.');
      const displayName = String(d.displayName || '').trim() || undefined;
      const makeAdmin = d.makeAdmin === true;
      let password = String(d.password || '');
      const generated = !password;
      if (generated) password = genPassword();
      if (password.length < 6) {
        throw new HttpsError('invalid-argument', 'Password must be at least 6 characters.');
      }

      let user;
      try {
        user = await auth.createUser({ email, password, displayName, emailVerified: true });
      } catch (e: unknown) {
        const code = String((e as { code?: string })?.code || '');
        if (code.includes('email-already-exists')) {
          const existing = await auth.getUserByEmail(email).catch(() => null);
          throw new HttpsError(
            'already-exists',
            'An account with that email already exists.',
            existing ? { uid: existing.uid } : undefined,
          );
        }
        if (code.includes('invalid-password')) {
          throw new HttpsError('invalid-argument', 'Password must be at least 6 characters.');
        }
        throw new HttpsError('internal', (e as Error)?.message || 'Could not create the account.');
      }

      if (makeAdmin) {
        await setRoleClaims(user.uid, 'admin');
      }
      console.log('manageAdmins.create', { by: caller.email, email, makeAdmin });
      return { ok: true, uid: user.uid, email, tempPassword: generated ? password : undefined };
    }

    case 'setAdmin': {
      const uid = String(d.uid || '');
      const makeAdmin = d.admin === true;
      if (!uid) throw new HttpsError('invalid-argument', 'A user id is required.');
      if (uid === caller.uid && !makeAdmin) {
        throw new HttpsError('failed-precondition', 'You cannot remove your own admin access.');
      }
      await setRoleClaims(uid, makeAdmin ? 'admin' : null);
      console.log('manageAdmins.setAdmin', { by: caller.email, uid, makeAdmin });
      return { ok: true };
    }

    // Link an account to a painter record (role 'painter'), or clear its role.
    // Used to give an existing painter (e.g. one created in the Painters panel)
    // access to the painter portal.
    case 'setPainter': {
      const uid = String(d.uid || '');
      const painterId = String(d.painterId || '');
      if (!uid) throw new HttpsError('invalid-argument', 'A user id is required.');
      if (uid === caller.uid) throw new HttpsError('failed-precondition', 'You cannot change your own role.');
      const db = getFirestore();
      const u = await auth.getUser(uid);
      const prev = (u.customClaims || {}) as ClaimToken;
      if (!painterId) {
        if (prev.role !== 'painter') throw new HttpsError('failed-precondition', 'This account is not a painter.');
        await setRoleClaims(uid, null);
        if (typeof prev.painterId === 'string') {
          const pr = db.collection('painters').doc(prev.painterId);
          const ps = await pr.get();
          if (ps.exists && ps.get('ownerUid') === uid) await pr.update({ ownerUid: null });
        }
        console.log('manageAdmins.unlinkPainter', { by: caller.email, uid });
        return { ok: true };
      }
      const pRef = db.collection('painters').doc(painterId);
      const pSnap = await pRef.get();
      if (!pSnap.exists) throw new HttpsError('not-found', 'That painter record does not exist.');
      const owner = pSnap.get('ownerUid');
      if (owner && owner !== uid) throw new HttpsError('already-exists', 'That painter is already linked to another account.');
      if (isAdminToken(prev)) throw new HttpsError('failed-precondition', 'Remove admin access first — an account holds one role.');
      await setRoleClaims(uid, 'painter', painterId);
      await pRef.update({ ownerUid: uid, contactEmail: pSnap.get('contactEmail') || u.email || '' });
      console.log('manageAdmins.linkPainter', { by: caller.email, uid, painterId });
      return { ok: true };
    }

    // Single-account lookup (Applications page: is the applicant's email confirmed?).
    case 'getUser': {
      const uid = String(d.uid || '');
      if (!uid) throw new HttpsError('invalid-argument', 'A user id is required.');
      const u = await auth.getUser(uid);
      return { ok: true, user: { uid: u.uid, email: u.email || '', emailVerified: u.emailVerified, disabled: u.disabled, providers: u.providerData.map((p) => p.providerId), creationTime: u.metadata.creationTime || '' } };
    }

    case 'setVerified': {
      const uid = String(d.uid || '');
      if (!uid) throw new HttpsError('invalid-argument', 'A user id is required.');
      await auth.updateUser(uid, { emailVerified: true });
      console.log('manageAdmins.setVerified', { by: caller.email, uid });
      return { ok: true };
    }

    case 'setDisabled': {
      const uid = String(d.uid || '');
      const disabled = d.disabled === true;
      if (!uid) throw new HttpsError('invalid-argument', 'A user id is required.');
      if (uid === caller.uid && disabled) {
        throw new HttpsError('failed-precondition', 'You cannot disable your own account.');
      }
      await auth.updateUser(uid, { disabled });
      console.log('manageAdmins.setDisabled', { by: caller.email, uid, disabled });
      return { ok: true };
    }

    case 'resetLink': {
      const email = normEmail(d.email);
      if (!email) throw new HttpsError('invalid-argument', 'An email address is required.');
      const link = await auth.generatePasswordResetLink(email);
      return { ok: true, link };
    }

    case 'delete': {
      const uid = String(d.uid || '');
      if (!uid) throw new HttpsError('invalid-argument', 'A user id is required.');
      if (uid === caller.uid) {
        throw new HttpsError('failed-precondition', 'You cannot delete your own account.');
      }
      await auth.deleteUser(uid);
      console.log('manageAdmins.delete', { by: caller.email, uid });
      return { ok: true };
    }

    default:
      throw new HttpsError('invalid-argument', 'Unknown action: ' + action);
  }
});
