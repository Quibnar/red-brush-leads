import type { Firestore } from 'firebase-admin/firestore';
import { hashIp } from './util';

/**
 * Fixed-window per-IP rate limiter backed by Firestore (Cloud Functions are
 * stateless, so an in-memory counter would not hold across instances).
 * Returns true if the request is allowed. Fails OPEN on Firestore errors so a
 * transient datastore blip can never block a legitimate lead.
 */
export async function allowRequest(
  db: Firestore,
  ip: string,
  opts: { max: number; windowMs: number; bucket?: string },
): Promise<boolean> {
  // Namespacing the counter keeps distinct endpoints (leads vs events) from
  // sharing one budget — a chatty events stream must not rate-limit a lead.
  const key = opts.bucket ? `${opts.bucket}|${ip}` : ip;
  const ref = db.collection('ratelimits').doc(hashIp(key));
  const now = Date.now();
  try {
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.data() as { count?: number; windowStart?: number } | undefined;
      if (!data || now - (data.windowStart ?? 0) > opts.windowMs) {
        tx.set(ref, { count: 1, windowStart: now });
        return true;
      }
      if ((data.count ?? 0) >= opts.max) return false;
      tx.update(ref, { count: (data.count ?? 0) + 1 });
      return true;
    });
  } catch (err) {
    console.error('ratelimit.error', err);
    return true; // fail open
  }
}
