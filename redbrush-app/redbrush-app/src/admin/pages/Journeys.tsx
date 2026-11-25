import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Loader2, Footprints, Megaphone } from 'lucide-react';
import {
  useSessions,
  useSessionCounts,
  RANGE_LABELS,
  type RangeKey,
  sourceLabel,
  deviceLabel,
  sessionTime,
  type SessionDoc,
} from '../journeys';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border bg-background p-4">
      <div className="text-2xl font-semibold tabular-nums text-foreground">{value}</div>
      <div className="mt-1 text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
    </div>
  );
}

function fmtDate(d: Date | null): string {
  if (!d) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function StatusPill({ converted }: { converted: boolean }) {
  return converted ? (
    <span className="inline-flex rounded-full border border-green-200 bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
      Converted
    </span>
  ) : (
    <span className="inline-flex rounded-full border border-gray-200 bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
      Browsing
    </span>
  );
}

function SourceCell({ s }: { s: SessionDoc }) {
  const { label, detail } = sourceLabel(s);
  const isAd = !!s.gclid;
  return (
    <div className="flex items-center gap-1.5">
      {isAd && <Megaphone className="h-3.5 w-3.5 text-violet-600" />}
      <div>
        <div className="font-medium text-foreground">{label}</div>
        {detail && <div className="text-xs text-muted-foreground">{detail}</div>}
      </div>
    </div>
  );
}

export function JourneysPage() {
  const { sessions, loading, error } = useSessions();
  const navigate = useNavigate();
  const [sourceFilter, setSourceFilter] = useState<'all' | 'ads' | 'organic' | 'direct'>('all');
  const [search, setSearch] = useState('');
  const [range, setRange] = useState<RangeKey>('all');
  // Headline numbers are server-side aggregates over the whole collection, NOT
  // the capped live table below — counting the table is what pinned this at 250.
  const { counts, loading: countsLoading, error: countsError } = useSessionCounts(range);

  const show = (n: number | null) => (countsLoading ? '…' : n === null ? '—' : n.toLocaleString());

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sessions.filter((s) => {
      if (sourceFilter === 'ads' && !s.gclid) return false;
      if (sourceFilter === 'organic' && (s.gclid || !s.referrer)) return false;
      if (sourceFilter === 'direct' && (s.gclid || s.referrer)) return false;
      if (term) {
        const hay = `${s.landingPage ?? ''} ${s.referrer ?? ''} ${s.geo ?? ''} ${
          s.utm?.campaign ?? ''
        } ${s.utm?.source ?? ''} ${s.id}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [sessions, sourceFilter, search]);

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
        Could not load visitor journeys: {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Visitor Journeys</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every visit to the site, first-party — how they arrived, what they did, and whether they
          became a lead.
        </p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          {RANGE_LABELS[range]}
        </p>
        <Select value={range} onValueChange={(v) => setRange(v as RangeKey)}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(Object.keys(RANGE_LABELS) as RangeKey[]).map((k) => (
              <SelectItem key={k} value={k}>{RANGE_LABELS[k]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="Sessions" value={show(counts.total)} />
        <Metric label="From Google Ads" value={show(counts.fromAds)} />
        <Metric label="Converted" value={show(counts.converted)} />
        <Metric label="Conversion rate" value={counts.rate === null ? (countsLoading ? '…' : '—') : `${counts.rate}%`} />
      </div>
      {countsError && (
        <p className="text-xs text-destructive">
          Some totals could not be counted: {countsError}
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search landing page, campaign, referrer, location…"
            className="pl-9"
          />
        </div>
        <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v as typeof sourceFilter)}>
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue placeholder="Source" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sources</SelectItem>
            <SelectItem value="ads">Google Ads</SelectItem>
            <SelectItem value="organic">Referral / organic</SelectItem>
            <SelectItem value="direct">Direct</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-lg border bg-background">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center text-muted-foreground">
            <Footprints className="h-8 w-8" />
            <p className="text-sm">
              {sessions.length === 0 ? 'No visitor sessions yet.' : 'No sessions match these filters.'}
            </p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2 font-medium">Last active</th>
                <th className="px-4 py-2 font-medium">Source</th>
                <th className="hidden px-4 py-2 font-medium md:table-cell">Landing</th>
                <th className="hidden px-4 py-2 font-medium lg:table-cell">Device</th>
                <th className="px-4 py-2 text-right font-medium">Pages</th>
                <th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Events</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr
                  key={s.id}
                  onClick={() => navigate(`/journeys/${s.id}`)}
                  className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                >
                  <td className="px-4 py-3 text-muted-foreground">
                    {fmtDate(sessionTime(s.lastSeenAtISO, s.lastSeenAt))}
                    {s.geo && <div className="text-xs">{s.geo}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <SourceCell s={s} />
                  </td>
                  <td className="hidden px-4 py-3 text-muted-foreground md:table-cell">
                    {s.landingPage ?? '—'}
                  </td>
                  <td className="hidden px-4 py-3 text-muted-foreground lg:table-cell">
                    {deviceLabel(s.ua)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{s.pageCount ?? 0}</td>
                  <td className="hidden px-4 py-3 text-right tabular-nums text-muted-foreground sm:table-cell">
                    {s.eventCount ?? 0}
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill converted={s.status === 'converted' || !!s.leadId} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Showing {filtered.length} of {sessions.length} session{sessions.length === 1 ? '' : 's'} in the
        live feed{sessions.length >= 250 ? ' (most recent 250)' : ''}. Totals above cover{' '}
        {RANGE_LABELS[range].toLowerCase()}.
      </p>
    </div>
  );
}
