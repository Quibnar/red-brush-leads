import { getAuth } from 'firebase-admin/auth';

/**
 * Role model shared by the admin dashboard (red-brush-admin) and the painter
 * portal (redbrushleads.com). Both sign in against the SAME Firebase Auth
 * project; what a user may do is decided by custom claims set ONLY here, on the
 * server:
 *
 *   role: 'admin'    → dashboard access. `admin: true` is kept alongside it for
 *                      backward compatibility with existing rules/callables.
 *   role: 'painter'  → portal access, scoped to exactly one painters/{painterId}.
 *   (no role)        → signed in, nothing granted yet (e.g. a fresh applicant).
 *
 * A user holds ONE role. Admins can't also be painters — use a second email.
 */
export type Role = 'admin' | 'painter';

export interface ClaimToken { admin?: unknown; role?: unknown; painterId?: unknown; [k: string]: unknown }

export function isAdminToken(t: ClaimToken | undefined | null): boolean {
  return !!t && (t.admin === true || t.role === 'admin');
}

export function painterIdOf(t: ClaimToken | undefined | null): string | null {
  if (!t || t.role !== 'painter') return null;
  return typeof t.painterId === 'string' && t.painterId ? t.painterId : null;
}

/** Replace the role-related claims on a user, preserving any unrelated claims. */
export async function setRoleClaims(uid: string, role: Role | null, painterId?: string | null): Promise<Record<string, unknown>> {
  const auth = getAuth();
  const u = await auth.getUser(uid);
  const claims: Record<string, unknown> = { ...(u.customClaims || {}) };
  delete claims.admin;
  delete claims.role;
  delete claims.painterId;
  if (role === 'admin') {
    claims.admin = true;
    claims.role = 'admin';
  } else if (role === 'painter') {
    if (!painterId) throw new Error('painterId is required for the painter role');
    claims.role = 'painter';
    claims.painterId = painterId;
  }
  await auth.setCustomUserClaims(uid, claims);
  return claims;
}
