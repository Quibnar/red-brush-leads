import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { getFirestore, FieldValue, type DocumentReference } from 'firebase-admin/firestore';

import { isAdminToken } from './roles';
import {
  approvalValid, checkChosenTime, missingForPublish, nextOpenSlot, normalizeScheduleSettings, publishDecision,
  upcomingSlots, versionKey, type ArticleData, type ScheduleSettings,
} from './news-schedule-lib';

/**
 * NEWS PUBLISHING TIMER.
 *
 *   newsScheduler (callable)  approve · schedule · unschedule · revoke · settings · calendar
 *   newsPublisher (every 10 min)  publishes approved articles whose time has come
 *   newsApprovalGuard (trigger)   clears an approval as soon as the article is edited
 *
 * A person approves the SAVED version of an article; the approval stores that
 * version's fingerprint. The publisher re-checks the fingerprint at publish
 * time, so text nobody approved can never go live. Approve/schedule only touch
 * the workflow fields (approval, scheduledForISO, publishBlocked,
 * approvalCleared), never the content; publishing sets status/publishedAtISO.
 * Every change to an article is still recorded by articleHistory.
 */

const REGION = 'us-central1';
const db = () => getFirestore();

async function loadSettings(): Promise<ScheduleSettings> {
  try { return normalizeScheduleSettings((await db().doc('settings/newsSchedule').get()).data()); } catch { return normalizeScheduleSettings(undefined); }
}

function assertAdmin(req: CallableRequest): string {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (!isAdminToken(req.auth.token)) throw new HttpsError('permission-denied', 'Admin access required.');
  return String(req.auth.token.email || req.auth.uid);
}
function idArg(v: unknown): string {
  const s = String(v || '');
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(s)) throw new HttpsError('invalid-argument', 'Bad article id.');
  return s;
}
async function loadArticle(id: string): Promise<{ ref: DocumentReference; a: ArticleData }> {
  const ref = db().collection('articles').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Article not found.');
  return { ref, a: snap.data() as ArticleData };
}

/** Times other approved articles already hold. */
async function takenSlots(exceptId: string): Promise<string[]> {
  const snap = await db().collection('articles').where('scheduledForISO', '>=', '2000').get();
  return snap.docs.filter((d) => d.id !== exceptId).map((d) => String(d.get('scheduledForISO')));
}

async function slugTakenByOther(slug: string, id: string, liveOnly: boolean): Promise<boolean> {
  if (!slug) return false;
  const snap = await db().collection('articles').where('slug', '==', slug).get();
  return snap.docs.some((d) => d.id !== id && (!liveOnly || d.get('status') === 'published'));
}

/** 'next' → the next open slot; an ISO time → that time; 'none' → no time. */
async function resolveWhen(when: unknown, id: string, now: Date): Promise<string | null> {
  if (when === 'none') return null;
  if (when === 'next' || when === undefined || when === '') {
    const slot = nextOpenSlot(await loadSettings(), now, await takenSlots(id));
    if (!slot) throw new HttpsError('failed-precondition', 'No open publishing slot in the next six months — add publishing days in the schedule settings.');
    return slot;
  }
  const t = checkChosenTime(when, now);
  if (!t.ok) throw new HttpsError('invalid-argument', t.error);
  return t.iso;
}

type Handler = (data: Record<string, unknown>, by: string) => Promise<unknown>;

const handlers: Record<string, Handler> = {
  /** Approve the saved version and (optionally) give it a publish time. */
  async approve(data, by) {
    const id = idArg(data.articleId);
    const { ref, a } = await loadArticle(id);
    if (a.status === 'published') throw new HttpsError('failed-precondition', 'This article is already published.');
    // Approve only what the person was looking at: refuse if a newer save landed meanwhile.
    if (typeof data.expectUpdatedAtISO === 'string' && data.expectUpdatedAtISO && data.expectUpdatedAtISO !== String(a.updatedAtISO ?? '')) {
      throw new HttpsError('failed-precondition', 'The article was saved again since you opened it — reload it, review, then approve.');
    }
    const missing = missingForPublish(a);
    if (missing) throw new HttpsError('failed-precondition', missing);
    if (await slugTakenByOther(String(a.slug), id, false)) throw new HttpsError('failed-precondition', 'Another article uses the same URL slug — change it first.');
    const now = new Date();
    const at = await resolveWhen(data.when, id, now);
    const approval = { versionKey: versionKey(a), approvedAtISO: now.toISOString(), approvedBy: by };
    await ref.update({
      approval,
      scheduledForISO: at ?? FieldValue.delete(),
      publishBlocked: FieldValue.delete(),
      approvalCleared: FieldValue.delete(),
    });
    return { ok: true, approval, scheduledForISO: at };
  },

  /** Move an approved article to another time (or the next open slot). */
  async schedule(data) {
    const id = idArg(data.articleId);
    const { ref, a } = await loadArticle(id);
    if (a.status === 'published') throw new HttpsError('failed-precondition', 'This article is already published.');
    if (!approvalValid(a)) throw new HttpsError('failed-precondition', 'Approve the current version first.');
    const at = await resolveWhen(data.when ?? 'next', id, new Date());
    await ref.update({ scheduledForISO: at ?? FieldValue.delete(), publishBlocked: FieldValue.delete() });
    return { ok: true, scheduledForISO: at };
  },

  async unschedule(data) {
    const { ref } = await loadArticle(idArg(data.articleId));
    await ref.update({ scheduledForISO: FieldValue.delete(), publishBlocked: FieldValue.delete() });
    return { ok: true };
  },

  async revoke(data) {
    const { ref } = await loadArticle(idArg(data.articleId));
    await ref.update({ approval: FieldValue.delete(), scheduledForISO: FieldValue.delete(), publishBlocked: FieldValue.delete() });
    return { ok: true };
  },

  async saveSettings(data, by) {
    const s = normalizeScheduleSettings((data.settings || {}) as Record<string, unknown>);
    await db().doc('settings/newsSchedule').set({ ...s, updatedBy: by, updatedAtISO: new Date().toISOString() });
    return { ok: true, settings: s };
  },

  /** Settings + the next two weeks of slots + the next open slot. */
  async calendar() {
    const s = await loadSettings();
    const now = new Date();
    return { settings: s, slots: upcomingSlots(s, now, 14), nextOpen: nextOpenSlot(s, now, await takenSlots('')) };
  },
};

export const newsScheduler = onCall({ region: REGION, invoker: 'public' }, async (req) => {
  const by = assertAdmin(req);
  const data = (req.data || {}) as Record<string, unknown>;
  const action = String(data.action || '');
  const h = handlers[action];
  if (!h) throw new HttpsError('invalid-argument', `Unknown action "${action}".`);
  try {
    return await h(data, by);
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error('news.schedule.error', { action, err });
    throw new HttpsError('internal', err instanceof Error ? err.message : 'Something went wrong.');
  }
});

/** Publish one due article if — and only if — its approval still matches. */
export async function publishDue(ref: DocumentReference, nowISO = new Date().toISOString()): Promise<string> {
  const pre = (await ref.get()).data() as ArticleData | undefined;
  const liveClash = pre ? await slugTakenByOther(String(pre.slug || ''), ref.id, true) : false;
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const a = snap.data() as ArticleData | undefined;
    if (!a || !a.scheduledForISO || String(a.scheduledForISO) > nowISO) return 'skip';
    const d = publishDecision(a, liveClash);
    if (d.action === 'clear') { tx.update(ref, { scheduledForISO: FieldValue.delete() }); return 'clear'; }
    if (d.action === 'block') {
      tx.update(ref, {
        scheduledForISO: FieldValue.delete(),
        publishBlocked: { reason: d.reason, atISO: nowISO, wasScheduledForISO: String(a.scheduledForISO) },
      });
      return 'block: ' + d.reason;
    }
    tx.update(ref, {
      status: 'published',
      publishedAtISO: a.publishedAtISO || nowISO,
      updatedAtISO: nowISO,
      publishedBy: 'timer',
      scheduledForISO: FieldValue.delete(),
      publishBlocked: FieldValue.delete(),
    });
    return 'published';
  });
}

// Every 10 minutes: publish what is due (the timer's master switch can pause it).
export const newsPublisher = onSchedule({ schedule: 'every 10 minutes', region: REGION, timeoutSeconds: 120 }, async () => {
  const s = await loadSettings();
  const nowISO = new Date().toISOString();
  const due = await db().collection('articles').where('scheduledForISO', '<=', nowISO).orderBy('scheduledForISO', 'asc').limit(5).get();
  if (!due.docs.length) return;
  if (!s.enabled) { console.info('news.publisher.paused', { due: due.docs.length }); return; }
  for (const d of due.docs) {
    try {
      const r = await publishDue(d.ref, nowISO);
      console.info('news.publisher', { id: d.id, result: r });
    } catch (e) { console.error('news.publisher.error', { id: d.id, e }); }
  }
});

/**
 * The moment an approved article's content changes, its approval no longer
 * applies: clear it (and its publish time) so the editor sees "needs approval"
 * instead of a schedule that would be blocked at publish time.
 * Idempotent — after clearing there is no approval left to check.
 */
export const newsApprovalGuard = onDocumentWritten({ document: 'articles/{articleId}', retry: true }, async (event) => {
  const after = event.data?.after?.exists ? (event.data.after.data() as ArticleData) : null;
  if (!after || !after.approval || after.status === 'published' || approvalValid(after)) return;
  const ref = event.data!.after.ref;
  // Re-check the CURRENT document: a late or retried event must not clear an
  // approval someone has given since, and a deleted article needs nothing.
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const cur = snap.data() as ArticleData | undefined;
    if (!cur || !cur.approval || cur.status === 'published' || approvalValid(cur)) return;
    tx.update(ref, {
      approval: FieldValue.delete(),
      scheduledForISO: FieldValue.delete(),
      approvalCleared: {
        atISO: new Date().toISOString(),
        reason: 'Edited after approval',
        wasScheduledForISO: typeof cur.scheduledForISO === 'string' ? cur.scheduledForISO : '',
      },
    });
  });
});
