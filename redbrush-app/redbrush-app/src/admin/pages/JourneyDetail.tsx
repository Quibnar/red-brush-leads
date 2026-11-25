import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Loader2, ExternalLink, Megaphone } from 'lucide-react';
import {
  useSession,
  useSessionEvents,
  sourceLabel,
  deviceLabel,
  sessionTime,
  formatDuration,
  type SessionDoc,
} from '../journeys';
import { JourneyTimeline } from '../JourneyTimeline';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

function BackLink() {
  return (
    <Link
      to="/journeys"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" /> All journeys
    </Link>
  );
}

function utmSummary(s: SessionDoc): string {
  if (!s.utm || Object.keys(s.utm).length === 0) return '—';
  return Object.entries(s.utm)
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ');
}

export function JourneyDetailPage() {
  const { id } = useParams();
  const { session, loading, error } = useSession(id);
  const { events } = useSessionEvents(id);

  if (loading) {
    return (
      <div className="grid place-items-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Could not load this journey: {error}
      </div>
    );
  }

  if (!session) {
    return (
      <div className="space-y-4">
        <BackLink />
        <p className="text-sm text-muted-foreground">This session no longer exists.</p>
      </div>
    );
  }

  const src = sourceLabel(session);
  const first = sessionTime(session.firstSeenAtISO, session.firstSeenAt);
  const last = sessionTime(session.lastSeenAtISO, session.lastSeenAt);
  const duration = first && last ? formatDuration(last.getTime() - first.getTime()) : '—';
  const converted = session.status === 'converted' || !!session.leadId;

  return (
    <div className="space-y-6">
      <BackLink />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-foreground">
            {session.gclid && <Megaphone className="h-5 w-5 text-violet-600" />}
            {src.label}
            {src.detail && <span className="text-base font-normal text-muted-foreground">· {src.detail}</span>}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Session <code className="rounded bg-muted px-1">{session.id.slice(0, 8)}</code>
            {first && ` · started ${first.toLocaleString()}`}
          </p>
        </div>
        <span
          className={
            converted
              ? 'inline-flex rounded-full border border-green-200 bg-green-100 px-2.5 py-1 text-xs font-medium text-green-800'
              : 'inline-flex rounded-full border border-gray-200 bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600'
          }
        >
          {converted ? 'Converted to lead' : 'Browsing'}
        </span>
      </div>

      {converted && session.leadId && (
        <Link
          to={`/leads/${session.leadId}`}
          className="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800 hover:bg-green-100"
        >
          <span className="font-medium">This visit became a lead.</span>
          <span className="inline-flex items-center gap-1">
            View lead <ExternalLink className="h-3.5 w-3.5" />
          </span>
        </Link>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        <div className="space-y-4 md:col-span-2">
          <section className="rounded-lg border bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold text-foreground">Journey timeline</h2>
            <JourneyTimeline events={events} />
          </section>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold text-foreground">Acquisition</h2>
            <dl className="space-y-3">
              <Field label="Source">
                {src.label}
                {src.detail ? ` · ${src.detail}` : ''}
              </Field>
              <Field label="Landing page">{session.landingPage ?? '—'}</Field>
              <Field label="Google click ID (gclid)">{session.gclid ?? '—'}</Field>
              <Field label="UTM">{utmSummary(session)}</Field>
              <Field label="Referrer">{session.referrer || 'Direct / none'}</Field>
            </dl>
          </section>

          <section className="rounded-lg border bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold text-foreground">Visitor & device</h2>
            <dl className="space-y-3">
              <Field label="Device">{deviceLabel(session.ua)}</Field>
              <Field label="Viewport">{session.viewport ?? '—'}</Field>
              <Field label="Location">{session.geo ?? '—'}</Field>
              <Field label="Language">{session.lang ?? '—'}</Field>
              <Field label="Time zone">{session.tz ?? '—'}</Field>
              <Field label="Tracking">
                {session.consent ? 'Full (cookies accepted)' : 'Limited (page views only)'}
              </Field>
            </dl>
          </section>

          <section className="rounded-lg border bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold text-foreground">Activity</h2>
            <dl className="space-y-3">
              <Field label="Pages viewed">{session.pageCount ?? 0}</Field>
              <Field label="Events">{session.eventCount ?? 0}</Field>
              <Field label="Time on site">{duration}</Field>
              <Field label="Last active">{last ? last.toLocaleString() : '—'}</Field>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
