import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Loader2, Mail, Phone, MapPin, Send, Footprints, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useLead, updateLeadStatus, addLeadNote } from '../data';
import { useSession, useSessionEvents, sourceLabel } from '../journeys';
import { JourneyTimeline } from '../JourneyTimeline';
import { useAuth } from '../auth';
import {
  LEAD_STATUSES,
  STATUS_LABELS,
  projectLabel,
  timelineLabel,
  budgetLabel,
  leadCreatedAt,
  type LeadStatus, areaText, qualityText } from '../labels';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm text-foreground">{children}</dd>
    </div>
  );
}

export function LeadDetailPage() {
  const { id } = useParams();
  const { lead, loading, error } = useLead(id);
  const { user } = useAuth();
  const [note, setNote] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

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
        Could not load this lead: {error}
      </div>
    );
  }

  if (!lead) {
    return (
      <div className="space-y-4">
        <BackLink />
        <p className="text-sm text-muted-foreground">This lead no longer exists.</p>
      </div>
    );
  }

  const created = leadCreatedAt(lead);
  const notes = [...(lead.notes ?? [])].sort((a, b) => (a.at < b.at ? 1 : -1));

  async function onStatusChange(next: string) {
    if (!id) return;
    setSavingStatus(true);
    try {
      await updateLeadStatus(id, next as LeadStatus);
      toast.success(`Status set to ${STATUS_LABELS[next as LeadStatus]}`);
    } catch {
      toast.error('Could not update status.');
    } finally {
      setSavingStatus(false);
    }
  }

  async function onAddNote() {
    const text = note.trim();
    if (!id || !text) return;
    setSavingNote(true);
    try {
      await addLeadNote(id, { text, at: new Date().toISOString(), by: user?.email ?? 'admin' });
      setNote('');
      toast.success('Note added');
    } catch {
      toast.error('Could not save note.');
    } finally {
      setSavingNote(false);
    }
  }

  return (
    <div className="space-y-6">
      <BackLink />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            {lead.firstName} {lead.lastName}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {projectLabel(lead.projectType)}
            {created && ` · received ${created.toLocaleString()}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Status</span>
          <Select value={lead.status} onValueChange={onStatusChange} disabled={savingStatus}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LEAD_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <div className="space-y-4 md:col-span-2">
          <section className="rounded-lg border bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold text-foreground">Project details</h2>
            <dl className="grid grid-cols-2 gap-4">
              <Field label="Project type">{projectLabel(lead.projectType)}</Field>
              <Field label="Timeline">{timelineLabel(lead.timeline)}</Field>
              <Field label="Budget">{budgetLabel(lead.budget)}</Field>
              <Field label="ZIP code">{lead.zipCode}</Field>
              <Field label="Service area">
                {lead.area?.status === 'out' ? (
                  <span className="font-medium text-amber-700">Out of area · {areaText(lead.area)}</span>
                ) : lead.area?.status === 'in' ? (
                  <span>In area · {areaText(lead.area)}</span>
                ) : lead.area ? (
                  'Unknown (no recognised ZIP)'
                ) : (
                  'Not tagged yet'
                )}
              </Field>
              {lead.quality && lead.quality.tier !== 'test' && (
                <Field label="Lead quality">
                  <span className={lead.quality.tier === 'junk' ? 'font-medium text-red-700' : lead.quality.tier === 'review' ? 'font-medium text-yellow-700' : ''}>
                    {lead.quality.tier === 'junk' ? 'Likely junk' : lead.quality.tier === 'review' ? 'Needs review' : 'Good'}
                    {' · '}{lead.quality.score}/100
                    {lead.stage === 'needs-review' ? ' · held (not sent to a painter)' : ''}
                  </span>
                  {lead.quality.reasons.length > 0 && (
                    <span className="mt-1 block text-xs text-muted-foreground">{qualityText(lead.quality)}</span>
                  )}
                </Field>
              )}
            </dl>
            {lead.description && (
              <div className="mt-4">
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  Description
                </dt>
                <dd className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                  {lead.description}
                </dd>
              </div>
            )}
          </section>

          {lead.source?.sessionId ? (
            <LeadJourneyPanel sessionId={lead.source.sessionId} />
          ) : (
            <section className="rounded-lg border bg-background p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Footprints className="h-4 w-4 text-muted-foreground" /> Visitor journey
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                No visitor session is linked to this lead — it predates journey tracking, or the
                visitor had tracking blocked.
              </p>
            </section>
          )}

          <section className="rounded-lg border bg-background p-5">
            <h2 className="mb-3 text-sm font-semibold text-foreground">Notes</h2>
            <div className="flex gap-2">
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add an internal note…"
                rows={2}
                className="resize-none"
              />
              <Button onClick={() => void onAddNote()} disabled={savingNote || !note.trim()}>
                {savingNote ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
            <ul className="mt-4 space-y-3">
              {notes.length === 0 && (
                <li className="text-sm text-muted-foreground">No notes yet.</li>
              )}
              {notes.map((n, i) => (
                <li key={i} className="rounded-md border bg-muted/30 p-3">
                  <p className="whitespace-pre-wrap text-sm text-foreground">{n.text}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {n.by} · {new Date(n.at).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold text-foreground">Contact</h2>
            <div className="space-y-3 text-sm">
              <a
                href={`mailto:${lead.email}`}
                className="flex items-center gap-2 text-foreground hover:underline"
              >
                <Mail className="h-4 w-4 text-muted-foreground" /> {lead.email}
              </a>
              <a
                href={`tel:${lead.phone}`}
                className="flex items-center gap-2 text-foreground hover:underline"
              >
                <Phone className="h-4 w-4 text-muted-foreground" /> {lead.phone}
              </a>
              <div className="flex items-center gap-2 text-foreground">
                <MapPin className="h-4 w-4 text-muted-foreground" /> {lead.zipCode}
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function BackLink() {
  return (
    <Link
      to="/"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" /> All leads
    </Link>
  );
}

/** The visitor's on-site story, stitched to this lead by source.sessionId. */
function LeadJourneyPanel({ sessionId }: { sessionId: string }) {
  const { session } = useSession(sessionId);
  const { events, loading } = useSessionEvents(sessionId);
  const src = session ? sourceLabel(session) : null;

  return (
    <section className="rounded-lg border bg-background p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Footprints className="h-4 w-4 text-muted-foreground" /> Visitor journey
        </h2>
        <Link
          to={`/journeys/${sessionId}`}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          Full journey <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>
      {src && (
        <p className="mb-4 text-sm text-muted-foreground">
          Arrived via{' '}
          <span className="font-medium text-foreground">
            {src.label}
            {src.detail ? ` · ${src.detail}` : ''}
          </span>
          {session?.landingPage ? ` on ${session.landingPage}` : ''}.
        </p>
      )}
      {loading ? (
        <div className="py-6 text-center">
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="max-h-96 overflow-y-auto pr-1">
          <JourneyTimeline events={events} />
        </div>
      )}
    </section>
  );
}
