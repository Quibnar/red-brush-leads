import { z } from 'zod';

/**
 * SERVER copy of the /api/leads contract (requirement G-11).
 *
 * This MUST stay in sync with the client's src/shared/lead-schema.ts — the two
 * validate the same shape so the client and server agree. The honeypot is NOT
 * part of this schema (it can never block a real lead); it is read separately
 * from the raw request body in the handler.
 */

export const PROJECT_TYPES = [
  'interior',
  'exterior',
  'interior-exterior',
  'cabinets',
  'deck-fence',
  'commercial',
  'other',
] as const;

export const TIMELINES = ['asap', '2-4-weeks', '1-3-months', 'flexible'] as const;

export const BUDGETS = ['under-1k', '1k-3k', '3k-5k', '5k-10k', 'over-10k', 'not-sure'] as const;

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const leadSchema = z.object({
  firstName: trimmed(60),
  lastName: trimmed(60),
  phone: z.string().trim().regex(/^\+?[0-9()\-.\s]{7,20}$/, 'Enter a valid phone number'),
  email: z.string().trim().email('Enter a valid email address').max(254),
  zipCode: z.string().trim().regex(/^\d{5}(-\d{4})?$/, 'Enter a valid US ZIP code'),
  projectType: z.enum(PROJECT_TYPES),
  timeline: z.enum(TIMELINES).optional().or(z.literal('')),
  budget: z.enum(BUDGETS).optional().or(z.literal('')),
  description: z.string().trim().max(2000).optional().or(z.literal('')),
  /** Optional, unchecked-by-default SMS opt-in (A2P 10DLC). Only `true` permits texting the homeowner. */
  smsConsent: z.boolean().optional(),
  source: z
    .object({
      page: z.string().max(200).optional(),
      utm: z.record(z.string().max(200)).optional(),
      // First-party attribution that stitches the lead to its visitor story
      // (kept in sync with src/shared/lead-schema.ts). All optional.
      sessionId: z.string().max(64).optional(),
      visitorId: z.string().max(64).optional(),
      gclid: z.string().max(200).optional(),
      referrer: z.string().max(300).optional(),
      landingPage: z.string().max(200).optional(),
      // Matrix/hub attribution — drives painter matching (rapid-response v1).
      serviceSlug: z.string().max(80).optional(),
      citySlug: z.string().max(80).optional(),
    })
    .optional(),
});

export type LeadInput = z.infer<typeof leadSchema>;

export function zodErrorToFields(err: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.') || '_';
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}

// Human-readable labels for notifications.
export const PROJECT_TYPE_LABELS: Record<string, string> = {
  interior: 'Interior Painting',
  exterior: 'Exterior Painting',
  'interior-exterior': 'Interior + Exterior',
  cabinets: 'Cabinet Painting',
  'deck-fence': 'Deck / Fence Staining',
  commercial: 'Commercial',
  other: 'Other',
};
export const TIMELINE_LABELS: Record<string, string> = {
  asap: 'As soon as possible',
  '2-4-weeks': 'In 2–4 weeks',
  '1-3-months': 'In 1–3 months',
  flexible: 'Flexible / planning',
};
export const BUDGET_LABELS: Record<string, string> = {
  'under-1k': 'Under $1,000',
  '1k-3k': '$1,000 – $3,000',
  '3k-5k': '$3,000 – $5,000',
  '5k-10k': '$5,000 – $10,000',
  'over-10k': 'Over $10,000',
  'not-sure': 'Not sure yet',
};

export const label = (map: Record<string, string>, v: string | undefined): string =>
  (v && map[v]) || 'Not specified';
