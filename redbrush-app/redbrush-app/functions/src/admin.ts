import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { setRoleClaims } from './roles';

/**
 * grantAdmin — self-service admin provisioning for the /admin dashboard.
 *
 * A signed-in user calls this once; if their verified email is on the
 * ADMIN_EMAILS allowlist (a comma-separated deploy-time env var), we set the
 * `admin: true` custom claim on their account. The dashboard then force-refreshes
 * its ID token to pick up the claim, which is what firestore.rules checks.
 *
 * This avoids handling a service-account key just to bootstrap the first admin.
 * To revoke access, remove the email from ADMIN_EMAILS and clear the claim in
 * the Firebase console (Authentication → user → custom claims) or via the CLI.
 */
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

export const grantAdmin = onCall({ region: 'us-central1' }, async (req) => {
  const auth = req.auth;
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Sign in before requesting access.');
  }

  const email = String(auth.token.email || '').toLowerCase();
  const emailVerified = auth.token.email_verified === true;
  if (!email || !emailVerified) {
    throw new HttpsError('failed-precondition', 'A verified email address is required.');
  }

  if (!ADMIN_EMAILS.includes(email)) {
    console.warn('grantAdmin.denied', { email });
    throw new HttpsError('permission-denied', 'This account is not on the admin allowlist.');
  }

  // Preserve unrelated claims; set role 'admin' (+ legacy admin:true). Idempotent.
  // An allowlisted email always wins: any painter role on this account is replaced.
  await setRoleClaims(auth.uid, 'admin');
  console.log('grantAdmin.granted', { email, uid: auth.uid });

  return { ok: true, admin: true };
});
