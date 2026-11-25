import { z } from 'zod';
import { type Firestore, FieldValue } from 'firebase-admin/firestore';

/**
 * SERVER copy of the /api/events contract — first-party visitor-story capture.
 *
 * Mirrors src/shared/journey-schema.ts (kept in sync by hand, same pattern as
 * lead-schema). Writes land ONLY in our own Firestore `sessions` collection;
 * nothing here is forwarded to any third-party analytics vendor.
 *
 * Privacy: we store a HASHED ip (never raw), coarse geo/UA only, and event
 * `data` that by contract carries no input values or PII (element text is
 * truncated client-side). Session ids are ephemeral per-tab; a persistent
 * visitorId is present only when the visitor accepted analytics cookies.
 */

const MAX_EVENTS_PER_BATCH = 50;

const EVENT_TYPES = [
  'session_start',
  'page_view',
  'click',
  'rage_click',
  'scroll',
  'form_start',
  'form_field',
  'form_abandon',
  'form_submit',
  'form_error',
] as const;

const dataValue = z.union([z.string().max(200), z.number(), z.boolean()]);

const eventSchema = z.object({
  type: z.enum(EVENT_TYPES),
  ts: z.number().int().nonnegative(),
  seq: z.number().int().nonnegative(),
  path: z.string().max(200),
  data: z.record(dataValue).optional(),
});

/** Human-vs-machine evidence (mirror of VisitorSignals in journey-schema.ts). */
const signalsSchema = z
  .object({
    wd: z.boolean().optional(),
    hc: z.number().optional(),
    mem: z.number().optional(),
    touch: z.number().optional(),
    screen: z.string().max(20).optional(),
    dpr: z.number().optional(),
    webgl: z.string().max(80).optional(),
    langs: z.number().optional(),
    finePointer: z.boolean().optional(),
    interacted: z.boolean().optional(),
    moves: z.number().optional(),
    ttfi: z.number().optional(),
  })
  .optional();

const metaSchema = z.object({
  landingPage: z.string().max(200).optional().default(''),
  referrer: z.string().max(300).optional().default(''),
  gclid: z.string().max(200).optional(),
  utm: z.record(z.string().max(200)).optional(),
  viewport: z.string().max(20).optional(),
  lang: z.string().max(20).optional(),
  tz: z.string().max(64).optional(),
  signals: signalsSchema,
});

export type VisitorSignals = NonNullable<z.infer<typeof signalsSchema>>;

export const eventsBatchSchema = z.object({
  // Constrained so it is always a safe Firestore document id.
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  visitorId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional(),
  consent: z.boolean(),
  meta: metaSchema,
  events: z.array(eventSchema).min(1).max(MAX_EVENTS_PER_BATCH),
});

export type EventsBatch = z.infer<typeof eventsBatchSchema>;

export interface EventContext {
  ipHash: string;
  ua: string | null;
  geo: string | null;
  /** From bots.ts. Every session carries it, so the dashboard can include or
   *  exclude crawlers with an equality filter rather than guessing. isBot now
   *  means ONLY confirmed automation/crawler — NOT out-of-area humans. */
  isBot: boolean;
  botReason: string | null;
  /** Spectrum label: verified-crawler | automation | engaged-human |
   *  passive-unknown. Lets the dashboard segment rather than hide. */
  visitorClass: string;
  /** Orthogonal tag — a known non-serviceable country. A real visitor, just not
   *  a serviceable one; kept separate from isBot so it is filtered, not hidden. */
  geoOutOfArea: boolean;
}

/**
 * Upsert the session doc (first-touch attribution preserved) and append the
 * batch's events to sessions/{id}/events. A converted session's leadId is set
 * separately by the /api/leads handler.
 */
export async function writeJourneyBatch(
  db: Firestore,
  batch: EventsBatch,
  ctx: EventContext,
): Promise<void> {
  const sessionRef = db.collection('sessions').doc(batch.sessionId);
  const nowISO = new Date().toISOString();
  const pageViews = batch.events.filter((e) => e.type === 'page_view').length;

  const snap = await sessionRef.get();
  const exists = snap.exists;
  // If /api/leads stitched a lead onto this session before the first events
  // batch landed, the doc exists but has no first-touch data yet — backfill it.
  const hasFirstTouch = exists && !!snap.get('firstSeenAtISO');
  const writeBatch = db.batch();

  const firstTouch = {
    landingPage: batch.meta.landingPage || null,
    referrer: batch.meta.referrer || null,
    gclid: batch.meta.gclid ?? null,
    utm: batch.meta.utm ?? {},
    viewport: batch.meta.viewport ?? null,
    lang: batch.meta.lang ?? null,
    tz: batch.meta.tz ?? null,
    ipHash: ctx.ipHash,
    ua: ctx.ua,
    geo: ctx.geo,
    firstSeenAt: FieldValue.serverTimestamp(),
    firstSeenAtISO: nowISO,
  };

  const update: Record<string, unknown> = {
    // Written on every batch, not just first touch: a session's user-agent
    // never changes, and this keeps any doc written before the flag existed
    // self-healing on its next hit.
    isBot: ctx.isBot,
    botReason: ctx.botReason,
    // Spectrum label + evidence, refreshed every batch so late-accruing
    // interaction can upgrade a 'passive-unknown' to 'engaged-human'.
    visitorClass: ctx.visitorClass,
    geoOutOfArea: ctx.geoOutOfArea,
    signals: batch.meta.signals ?? null,
    consent: batch.consent,
    visitorId: batch.visitorId ?? (exists ? snap.get('visitorId') ?? null : null),
    // Never downgrade a converted session back to active.
    status: exists ? snap.get('status') ?? 'active' : 'active',
    lastSeenAt: FieldValue.serverTimestamp(),
    lastSeenAtISO: nowISO,
  };

  if (!exists) {
    Object.assign(update, firstTouch, {
      leadId: null,
      eventCount: batch.events.length,
      pageCount: pageViews,
    });
  } else {
    update.eventCount = FieldValue.increment(batch.events.length);
    update.pageCount = FieldValue.increment(pageViews);
    if (!hasFirstTouch) Object.assign(update, firstTouch);
  }

  // Derived funnel/friction flags — set true when first observed, never unset.
  // Storing these on the session doc lets the dashboard compute the visit→lead
  // funnel from session docs alone, without reading every event subcollection.
  const has = (t: string) => batch.events.some((e) => e.type === t);
  const reachedContact = batch.events.some(
    (e) => e.type === 'page_view' && (e.path === '/contact' || e.data?.to === '/contact'),
  );
  if (reachedContact) update.reachedContact = true;
  if (has('form_start')) update.startedForm = true;
  if (has('form_submit')) update.submittedForm = true;
  if (has('form_abandon')) update.abandonedForm = true;
  if (has('rage_click')) update.hadRageClick = true;

  writeBatch.set(sessionRef, update, { merge: true });

  const eventsCol = sessionRef.collection('events');
  for (const ev of batch.events) {
    writeBatch.set(eventsCol.doc(), {
      type: ev.type,
      ts: ev.ts,
      seq: ev.seq,
      path: ev.path,
      data: ev.data ?? {},
      tsServer: FieldValue.serverTimestamp(),
    });
  }

  await writeBatch.commit();
}
