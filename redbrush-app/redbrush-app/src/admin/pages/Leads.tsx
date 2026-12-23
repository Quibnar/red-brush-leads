import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Search, Loader2, Inbox } from 'lucide-react';
import { useLeads } from '../data';
import {
  LEAD_STATUSES,
  STATUS_LABELS,
  STATUS_CLASSES,
  PROJECT_TYPE_LABELS,
  projectLabel,
  leadCreatedAt,
  type LeadDoc,
  type LeadStatus,
  areaText,
  qualityText,
} from '../labels';
import { PROJECT_TYPES } from '@/shared/lead-schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';

function StatusPill({ status }: { status: LeadStatus }) {
  const cls = STATUS_CLASSES[status] ?? STATUS_CLASSES.new;
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${cls}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

function OutOfAreaPill({ lead }: { lead: LeadDoc }) {
  if (lead.area?.status !== 'out') return null;
  return (
    <span
      title={`Outside the ${lead.area.radiusMi ?? 30}-mile service area`}
      className="ml-2 inline-flex rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
    >
      Out of area · {areaText(lead.area)}
    </span>
  );
}

function QualityPill({ lead }: { lead: LeadDoc }) {
  const q = lead.quality;
  if (!q || (q.tier !== 'junk' && q.tier !== 'review')) return null;
  // Out-of-area alone already has its own pill.
  if (q.reasons.length === 1 && q.reasons[0] === 'out-of-area') return null;
  const junk = q.tier === 'junk';
  return (
    <span
      title={`Quality score ${q.score}/100 — ${qualityText(q)}`}
      className={`ml-2 inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${
        junk ? 'border-red-300 bg-red-50 text-red-800' : 'border-yellow-300 bg-yellow-50 text-yellow-800'
      }`}
    >
      {junk ? (lead.stage === 'needs-review' ? 'Held · likely junk' : 'Likely junk') : 'Needs review'}
    </span>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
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

function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportCsv(leads: LeadDoc[]) {
  const header = [
    'Created',
    'Status',
    'First',
    'Last',
    'Phone',
    'Email',
    'ZIP',
    'Area',
    'Area detail',
    'Project',
    'Timeline',
    'Budget',
    'Description',
  ];
  const rows = leads.map((l) => [
    leadCreatedAt(l)?.toISOString() ?? '',
    l.status,
    l.firstName,
    l.lastName,
    l.phone,
    l.email,
    l.zipCode,
    l.area?.status ?? '',
    areaText(l.area),
    l.projectType,
    l.timeline ?? '',
    l.budget ?? '',
    l.description ?? '',
  ]);
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `redbrush-leads-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function LeadsPage() {
  const { leads, loading, error } = useLeads();
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState<'all' | LeadStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | string>('all');
  const [areaFilter, setAreaFilter] = useState<'all' | 'in' | 'out'>('all');
  const [search, setSearch] = useState('');

  const metrics = useMemo(() => {
    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    let thisWeek = 0;
    let open = 0;
    let won = 0;
    for (const l of leads) {
      const c = leadCreatedAt(l);
      if (c && c.getTime() >= weekAgo) thisWeek++;
      if (l.status === 'new' || l.status === 'contacted' || l.status === 'reached' || l.status === 'quoted') open++;
      if (l.status === 'won') won++;
    }
    return { total: leads.length, thisWeek, open, won };
  }, [leads]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (typeFilter !== 'all' && l.projectType !== typeFilter) return false;
      if (areaFilter === 'out' && l.area?.status !== 'out') return false;
      if (areaFilter === 'in' && l.area?.status === 'out') return false;
      if (term) {
        const hay = `${l.firstName} ${l.lastName} ${l.email} ${l.phone} ${l.zipCode}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [leads, statusFilter, typeFilter, areaFilter, search]);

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
        Could not load leads: {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="Total leads" value={metrics.total} />
        <Metric label="New this week" value={metrics.thisWeek} />
        <Metric label="Open" value={metrics.open} />
        <Metric label="Won" value={metrics.won} />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, phone, ZIP…"
            className="pl-9"
          />
        </div>
        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as 'all' | LeadStatus)}>
          <SelectTrigger className="w-full sm:w-40">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {LEAD_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v)}>
          <SelectTrigger className="w-full sm:w-48">
            <SelectValue placeholder="Project type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All projects</SelectItem>
            {PROJECT_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {PROJECT_TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={areaFilter} onValueChange={(v) => setAreaFilter(v as 'all' | 'in' | 'out')}>
          <SelectTrigger className="w-full sm:w-40">
            <SelectValue placeholder="Area" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All areas</SelectItem>
            <SelectItem value="in">In service area</SelectItem>
            <SelectItem value="out">Out of area</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          onClick={() => exportCsv(filtered)}
          disabled={!filtered.length}
          title="Export the current view to CSV"
        >
          <Download className="h-4 w-4" /> Export
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border bg-background">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center text-muted-foreground">
            <Inbox className="h-8 w-8" />
            <p className="text-sm">
              {leads.length === 0 ? 'No leads yet.' : 'No leads match these filters.'}
            </p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="hidden px-4 py-2 font-medium sm:table-cell">Project</th>
                <th className="hidden px-4 py-2 font-medium md:table-cell">Contact</th>
                <th className="hidden px-4 py-2 font-medium lg:table-cell">Created</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((l) => (
                <tr
                  key={l.id}
                  onClick={() => navigate(`/leads/${l.id}`)}
                  className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                >
                  <td className="px-4 py-3">
                    <div className="font-medium text-foreground">
                      {l.firstName} {l.lastName}
                      <OutOfAreaPill lead={l} />
                      <QualityPill lead={l} />
                    </div>
                    <div className="text-xs text-muted-foreground sm:hidden">
                      {projectLabel(l.projectType)}
                    </div>
                  </td>
                  <td className="hidden px-4 py-3 sm:table-cell">{projectLabel(l.projectType)}</td>
                  <td className="hidden px-4 py-3 md:table-cell">
                    <div>{l.email}</div>
                    <div className="text-xs text-muted-foreground">{l.phone}</div>
                  </td>
                  <td className="hidden px-4 py-3 text-muted-foreground lg:table-cell">
                    {fmtDate(leadCreatedAt(l))}
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={l.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Showing {filtered.length} of {leads.length} lead{leads.length === 1 ? '' : 's'}.
      </p>
    </div>
  );
}
