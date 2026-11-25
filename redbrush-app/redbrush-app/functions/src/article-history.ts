import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

/**
 * article-history.ts — automatic version history for News articles.
 *
 * WHY: the dashboard writes articles straight from the browser. Every save
 * replaced the whole article with no copy of what was there before, and Delete
 * was permanent. Before any AI assistant is allowed to touch articles, every
 * change must be recoverable.
 *
 * HOW: a Firestore trigger on articles/{id}. Whenever an article is changed or
 * deleted — by the News editor, by the assistant, by a script, by anything — the
 * version that was REPLACED is copied into `articleRevisions` first-class. It runs
 * on the server for every write, so no screen or tool can skip it.
 *
 *  - update → the previous version is saved (changeType 'update')
 *  - delete → the deleted article is saved (changeType 'delete') → restorable
 *  - create → nothing to save: nothing was overwritten
 *  - a save that changed nothing (or only the updatedAtISO stamp) → skipped
 *
 * `articleRevisions` is written ONLY by this trigger (Admin SDK). Security rules
 * let admins read it and let no client write or delete it, so the history
 * itself can't be edited or wiped from the browser.
 *
 * Idempotent: the revision's document id is the trigger event id, so if Cloud
 * Functions retries a delivery the same revision is simply rewritten.
 */

export type ArticleData = Record<string, unknown>;

export interface ArticleRevision {
  articleId: string;
  changeType: 'update' | 'delete';
  /** When the change happened (the write time), ISO. */
  savedAtISO: string;
  /** The complete article as it was before this change. */
  before: ArticleData;
  /** Fields that differ between before and after (empty for deletes). */
  changedFields: string[];
  /** Small summary so the History list doesn't need to read whole bodies. */
  summary: { title: string; slug: string; status: string; words: number };
}

// Bookkeeping that isn't content: save stamps, and the publishing timer's
// workflow fields (approval / schedule — see news-schedule-lib.ts
// WORKFLOW_FIELDS; kept in sync by a test). A write that touched only these
// isn't a content change worth a revision.
export const IGNORED = new Set(['updatedAtISO', 'updatedAt', 'approval', 'scheduledForISO', 'publishBlocked', 'approvalCleared']);

/** Key-order-independent JSON, so {a,b} and {b,a} compare equal. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'undefined';
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  // Firestore Timestamps and similar: compare by their JSON form.
  const asJson = (v as { toJSON?: () => unknown }).toJSON;
  if (typeof asJson === 'function' && !Object.keys(v as object).length) return stableStringify(asJson.call(v));
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + stableStringify(o[k])).join(',') + '}';
}

export function changedFields(before: ArticleData, after: ArticleData): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys]
    .filter((k) => !IGNORED.has(k))
    .filter((k) => stableStringify(before[k]) !== stableStringify(after[k]))
    .sort();
}

export function wordCount(body: unknown): number {
  return typeof body === 'string' ? body.split(/\s+/).filter(Boolean).length : 0;
}

/**
 * The revision to record for one write, or null when nothing needs saving.
 * Pure — no Firestore — so it is unit-tested directly.
 */
export function revisionFor(
  articleId: string,
  before: ArticleData | null,
  after: ArticleData | null,
  atISO: string,
): ArticleRevision | null {
  if (!before) return null; // create: nothing was overwritten
  const fields = after ? changedFields(before, after) : [];
  if (after && fields.length === 0) return null; // no content change
  return {
    articleId,
    changeType: after ? 'update' : 'delete',
    savedAtISO: atISO,
    before,
    changedFields: fields,
    summary: {
      title: String(before.title ?? ''),
      slug: String(before.slug ?? ''),
      status: String(before.status ?? 'draft'),
      words: wordCount(before.body),
    },
  };
}

export const articleHistory = onDocumentWritten(
  { document: 'articles/{articleId}', retry: true },
  async (event) => {
    const before = event.data?.before?.exists ? (event.data.before.data() as ArticleData) : null;
    const after = event.data?.after?.exists ? (event.data.after.data() as ArticleData) : null;
    const rev = revisionFor(event.params.articleId, before, after, event.time || new Date().toISOString());
    if (!rev) return;
    await getFirestore()
      .collection('articleRevisions')
      .doc(event.id)
      .set({ ...rev, savedAt: FieldValue.serverTimestamp() });
  },
);
