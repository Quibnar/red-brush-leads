import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getCountFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  Timestamp as FsTimestamp,
  type Timestamp,
  type Query,
  type QueryConstraint,
} from 'firebase/firestore';
import { db } from './firebase';

/**
 * Visitor-journey data layer for the admin dashboard.
 *
 * Reads the first-party `sessions` collection (and each session's `events`
 * subcollection) written by /api/events. All data is our own — no third party.
 * Mirrors the live-subscription pattern used by data.ts (useLeads/useLead).
 */

export interface SessionDoc {
  id: string;
  visitorId?: string | null;
  consent?: boolean;
  status?: 'active' | 'converted';
  landingPage?: string | null;
  referrer?: string | null;
  gclid?: string | null;
  utm?: Record<string, string>;
  viewport?: string | null;
  lang?: string | null;
  tz?: string | null;
  geo?: string | null;
  ua?: string | null;
  ipHash?: string;
  leadId?: string | null;
  firstSeenAtISO?: string;
  lastSeenAtISO?: string;
  convertedAtISO?: string | null;
  firstSeenAt?: Timestamp;
  lastSeenAt?: Timestamp;
  eventCount?: number;
  pageCount?: number;
}

export interface SessionEvent {
  id: string;
  type: string;
  ts: number;
  seq: number;
  path: string;
  data?: Record<string, string | number | boolean>;
  tsServer?: Timestamp;
}

const SESSIONS_LIMIT = 250;

/** Live subscription to recent sessions, most-recently-active first. */
export function useSessions() {
  const [sessions, setSessions] = useState<SessionDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = query(
      collection(db, 'sessions'),
      orderBy('lastSeenAt', 'desc'),
      limit(SESSIONS_LIMIT),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSessions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as SessionDoc));
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, []);

  return { sessions, loading, error };
}

/**
 * Time windows for the dashboard metrics. `all` applies no date filter.
 */
export type RangeKey = 'all' | '7d' | '30d' | '90d';

export const RANGE_LABELS: Record<RangeKey, string> = {
  all: 'All time', '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days',
};

const RANGE_DAYS: Record<RangeKey, number | null> = { all: null, '7d': 7, '30d': 30, '90d': 90 };

export interface SessionCounts {
  total: number | null;
  converted: number | null;
  fromAds: number | null;
  rate: number | null;
}

/**
 * TRUE totals via server-side aggregation.
 *
 * The table below subscribes to only the most recent SESSIONS_LIMIT sessions —
 * deliberately, because an unbounded realtime listener on a growing collection
 * is slow and expensive. Counting client-side over that window is what made the
 * "Sessions" tile stick at 250 forever, so the headline numbers come from
 * getCountFromServer instead: computed by Firestore, billed at roughly one read
 * per 1,000 documents rather than one per document.
 *
 * Each count runs independently (allSettled): a query that needs a composite
 * index Firestore has not built yet degrades to `null` (shown as "—") instead of
 * breaking the whole page.
 */
export function useSessionCounts(range: RangeKey) {
  const [counts, setCounts] = useState<SessionCounts>({ total: null, converted: null, fromAds: null, rate: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const col = collection(db, 'sessions');
    const days = RANGE_DAYS[range];
    const since = days === null
      ? null
      : FsTimestamp.fromMillis(Date.now() - days * 24 * 60 * 60 * 1000);
    const scoped = (...extra: QueryConstraint[]): Query =>
      since ? query(col, where('lastSeenAt', '>=', since), ...extra) : query(col, ...extra);

    const run = async () => {
      const [total, converted, fromAds] = await Promise.allSettled([
        getCountFromServer(scoped()),
        getCountFromServer(scoped(where('status', '==', 'converted'))),
        getCountFromServer(scoped(where('gclid', '!=', null))),
      ]);
      if (cancelled) return;
      const val = (r: PromiseSettledResult<{ data: () => { count: number } }>) =>
        r.status === 'fulfilled' ? r.value.data().count : null;
      const t = val(total); const c = val(converted);
      const firstError = [total, converted, fromAds].find((r) => r.status === 'rejected');
      setCounts({
        total: t,
        converted: c,
        fromAds: val(fromAds),
        rate: t !== null && c !== null && t > 0 ? Math.round((c / t) * 100) : null,
      });
      if (firstError && firstError.status === 'rejected') {
        setError(String((firstError.reason as Error)?.message ?? firstError.reason));
      }
      setLoading(false);
    };

    run().catch((err) => { if (!cancelled) { setError(String(err?.message ?? err)); setLoading(false); } });
    return () => { cancelled = true; };
  }, [range]);

  return { counts, loading, error };
}

/** Live subscription to a single session document. */
export function useSession(id: string | undefined) {
  const [session, setSession] = useState<SessionDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    const unsub = onSnapshot(
      doc(db, 'sessions', id),
      (snap) => {
        setSession(snap.exists() ? ({ id: snap.id, ...(snap.data() as object) } as SessionDoc) : null);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [id]);

  return { session, loading, error };
}

/** Live subscription to a session's events, in capture order. */
export function useSessionEvents(id: string | undefined) {
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    const q = query(collection(db, 'sessions', id, 'events'), orderBy('seq', 'asc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setEvents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as SessionEvent));
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [id]);

  return { events, loading, error };
}

// ── Presentation helpers ─────────────────────────────────────────────────────

/** Derive a human-readable acquisition source from a session's attribution. */
export function sourceLabel(s: SessionDoc): { label: string; detail?: string } {
  if (s.gclid) return { label: 'Google Ads', detail: s.utm?.campaign };
  if (s.utm?.source) return { label: s.utm.source, detail: s.utm.medium };
  if (s.referrer) {
    try {
      return { label: new URL(s.referrer).hostname.replace(/^www\./, '') };
    } catch {
      return { label: 'Referral' };
    }
  }
  return { label: 'Direct' };
}

/** Coarse device summary from the (server-captured) user-agent string. */
export function deviceLabel(ua?: string | null): string {
  if (!ua) return 'Unknown device';
  const mobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  let browser = 'Browser';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua)) browser = 'Safari';
  return `${mobile ? 'Mobile' : 'Desktop'} · ${browser}`;
}

/** ISO string (preferred) or Firestore Timestamp → Date. */
export function sessionTime(iso?: string, ts?: Timestamp): Date | null {
  if (iso) {
    const d = new Date(iso);
    if (!isNaN(d.getTime())) return d;
  }
  if (ts && typeof ts.toDate === 'function') return ts.toDate();
  return null;
}

/** A compact "3m 12s" style duration between two epoch-ms values. */
export function formatDuration(ms: number): string {
  if (!isFinite(ms) || ms < 0) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${rem}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

/** One-line, non-PII description of an event for the timeline. */
export function describeEvent(e: SessionEvent): string {
  const d = e.data ?? {};
  switch (e.type) {
    case 'session_start':
      return 'Session started';
    case 'page_view':
      return `Viewed ${String(d.to ?? e.path)}`;
    case 'click': {
      const what = d.text || d.label || d.href || `${d.tag ?? 'element'}`;
      return `Clicked “${String(what)}”`;
    }
    case 'rage_click':
      return `Rage click ×${Number(d.count ?? 0)}${d.text ? ` on “${String(d.text)}”` : ''}`;
    case 'scroll':
      return `Scrolled ${Number(d.depth ?? 0)}%`;
    case 'form_start':
      return 'Started the quote form';
    case 'form_field':
      return `Field “${String(d.field ?? 'field')}” ${d.filled ? 'filled' : 'left empty'}`;
    case 'form_abandon':
      return `Abandoned form (${Number(d.fields ?? 0)} field${Number(d.fields) === 1 ? '' : 's'}${
        d.lastField ? `, last: ${String(d.lastField)}` : ''
      })`;
    case 'form_submit':
      return 'Submitted the quote form';
    case 'form_error':
      return `Form error (${String(d.kind ?? 'unknown')})`;
    default:
      return e.type;
  }
}
