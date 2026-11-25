import { z } from 'zod';

/**
 * The /api/leads contract — fixed for the whole project (requirement G-11).
 *
 * This module is the single source of truth for lead validation. It is used
 * by: the client funnel (per-step validation), the Phase A/B stub, and the
 * Phase C Cloud Function. Do not fork copies of it.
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

export const TIMELINES = [
  'flexible',
  'asap',
  '2-4-weeks',
  '1-3-months',
] as const;

export const BUDGETS = [
  'not-sure',
  'under-1k',
  '1k-3k',
  '3k-5k',
  '5k-10k',
  'over-10k',
] as const;

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const leadSchema = z.object({
  firstName: trimmed(60),
  lastName: trimmed(60),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9()\-.\s]{7,20}$/, 'Enter a valid phone number'),
  email: z.string().trim().email('Enter a valid email address').max(254),
  zipCode: z
    .string()
    .trim()
    .regex(/^\d{5}(-\d{4})?$/, 'Enter a valid US ZIP code'),
  projectType: z.enum(PROJECT_TYPES),
  timeline: z.enum(TIMELINES).optional().or(z.literal('')),
  budget: z.enum(BUDGETS).optional().or(z.literal('')),
  description: z.string().trim().max(2000).optional().or(z.literal('')),
  /** Optional, unchecked-by-default SMS opt-in (A2P 10DLC). Only `true` permits texting the homeowner. */
  smsConsent: z.boolean().optional(),
  /**
   * Source attribution, filled by the client.
   * NOTE: the spam honeypot is intentionally NOT part of this schema. It was
   * previously modelled as `company: max(0)`, which caused a silent failure:
   * when a browser autofilled the hidden "Company" field, a fully-completed
   * form failed validation and the submit handler returned with no feedback.
   * The honeypot is now handled separately in the funnel (and, in Phase C,
   * read server-side from the raw body), so it can never block a real lead.
   */
  source: z
    .object({
      page: z.string().max(200).optional(),
      utm: z.record(z.string().max(200)).optional(),
      // First-party attribution that stitches the lead to its visitor story
      // (see src/shared/journey-schema.ts). All optional, all first-party.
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

/** Field-level error map shape shared by stub and real API (G-11). */
export interface LeadValidationError {
  error: 'validation';
  fields: Record<string, string>;
}

export interface LeadSuccess {
  ok: true;
}

export function zodErrorToFields(err: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.') || '_';
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}
