import type { Timestamp } from 'firebase/firestore';
import {
  PROJECT_TYPES,
  TIMELINES,
  BUDGETS,
  type LeadInput,
} from '@/shared/lead-schema';

/** Human-readable labels for the coded funnel values. */
export const PROJECT_TYPE_LABELS: Record<(typeof PROJECT_TYPES)[number], string> = {
  interior: 'Interior Painting',
  exterior: 'Exterior Painting',
  'interior-exterior': 'Interior + Exterior',
  cabinets: 'Cabinet Painting',
  'deck-fence': 'Deck / Fence Staining',
  commercial: 'Commercial',
  other: 'Something Else',
};

export const TIMELINE_LABELS: Record<(typeof TIMELINES)[number], string> = {
  asap: 'As soon as possible',
  '2-4-weeks': 'In 2–4 weeks',
  '1-3-months': 'In 1–3 months',
  flexible: 'Flexible / just exploring',
};

export const BUDGET_LABELS: Record<(typeof BUDGETS)[number], string> = {
  'under-1k': 'Under $1,000',
  '1k-3k': '$1,000 – $3,000',
  '3k-5k': '$3,000 – $5,000',
  '5k-10k': '$5,000 – $10,000',
  'over-10k': 'Over $10,000',
  'not-sure': 'Not sure yet',
};

export function projectLabel(v: string): string {
  return (PROJECT_TYPE_LABELS as Record<string, string>)[v] ?? v ?? '—';
}
export function timelineLabel(v?: string): string {
  if (!v) return '—';
  return (TIMELINE_LABELS as Record<string, string>)[v] ?? v;
}
export function budgetLabel(v?: string): string {
  if (!v) return '—';
  return (BUDGET_LABELS as Record<string, string>)[v] ?? v;
}

/**
 * The sales pipeline. `new` is written by the Cloud Function on intake.
 * contacted = we called or texted; reached = we actually got through.
 */
export const LEAD_STATUSES = ['new', 'contacted', 'reached', 'quoted', 'won', 'lost'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  reached: 'Reached',
  quoted: 'Quoted',
  won: 'Won',
  lost: 'Lost',
};

/** Tailwind classes for each status pill (self-contained, no theme dependency). */
export const STATUS_CLASSES: Record<LeadStatus, string> = {
  new: 'bg-blue-100 text-blue-800 border-blue-200',
  contacted: 'bg-amber-100 text-amber-800 border-amber-200',
  reached: 'bg-cyan-100 text-cyan-800 border-cyan-200',
  quoted: 'bg-violet-100 text-violet-800 border-violet-200',
  won: 'bg-green-100 text-green-800 border-green-200',
  lost: 'bg-gray-100 text-gray-600 border-gray-200',
};

export interface LeadNote {
  text: string;
  at: string; // ISO
  by: string; // admin email
}

/** A lead document as stored by the Cloud Function + edited by the dashboard. */
export interface LeadArea {
  status: 'in' | 'out' | 'unknown';
  zip: string | null;
  place: string | null;
  miles: number | null;
  reason?: string;
  radiusMi?: number;
}

export interface LeadQuality {
  score: number;
  tier: 'good' | 'review' | 'junk' | 'test';
  disqualified: boolean;
  reasons: string[];
}

/** Plain-words labels for lead-quality reason codes (keep in sync with functions/src/lead-quality.ts). */
export const QUALITY_REASON_LABELS: Record<string, string> = {
  'phone-invalid': 'Phone is not a real US number',
  'phone-line-invalid': 'Carrier says the number does not exist',
  'phone-voip': 'Internet (VoIP) phone number',
  'out-of-area': 'Outside the service area',
  'area-answer-no': 'Said the home is not near Sacramento',
  'audience-network': 'Came from Audience Network',
  duplicate: 'Same phone as an earlier lead',
  'email-invalid': 'Email is malformed',
  'email-disposable': 'Throwaway email address',
  'name-junk': 'Name looks fake',
  'no-zip': 'No ZIP code',
};

export function qualityText(q?: LeadQuality | null): string {
  if (!q) return '';
  return q.reasons.map((r) => QUALITY_REASON_LABELS[r] ?? r).join(' · ');
}

/** "Stockton, 38 mi" / "ZIP 10001, over 150 mi" / "" when untagged. */
export function areaText(a?: LeadArea | null): string {
  if (!a) return '';
  if (a.place && a.miles != null) return `${a.place}, ${Math.round(a.miles)} mi`;
  if (a.zip && a.reason === 'outside-table') return `ZIP ${a.zip}, over 150 mi`;
  return a.zip ? `ZIP ${a.zip}` : '';
}

export interface LeadDoc extends LeadInput {
  id: string;
  status: LeadStatus;
  notes?: LeadNote[];
  flags?: Record<string, boolean>;
  /** Service-area tag written by the lead pipeline (functions/src/service-area.ts). */
  area?: LeadArea;
  /** Pipeline stage, e.g. "matched", "out-of-area", "needs-review" (held as likely junk). */
  stage?: string;
  /** Lead-quality score (functions/src/lead-quality.ts), when scoring is on. */
  quality?: LeadQuality;
  createdAtISO?: string;
  createdAt?: Timestamp;
  updatedAtISO?: string;
}

/** Best-effort creation Date from either the ISO string or the Timestamp. */
export function leadCreatedAt(lead: LeadDoc): Date | null {
  if (lead.createdAtISO) {
    const d = new Date(lead.createdAtISO);
    if (!isNaN(d.getTime())) return d;
  }
  if (lead.createdAt && typeof lead.createdAt.toDate === 'function') {
    return lead.createdAt.toDate();
  }
  return null;
}
