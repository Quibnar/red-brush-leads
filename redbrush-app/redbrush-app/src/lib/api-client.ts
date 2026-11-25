import {
  leadSchema,
  zodErrorToFields,
  type LeadInput,
  type LeadValidationError,
} from '@/shared/lead-schema';
import { appCheckHeaders } from '@/lib/app-check';

/**
 * Lead submission client — the ONLY place the front-end talks to /api/leads.
 *
 * Modes (VITE_API_MODE):
 *  - "stub": validates locally with the shared schema and fakes the network
 *    round-trip. Used on Phase A/B preview channels where no Cloud Function
 *    exists. Never sends personal data anywhere (A-STB-02).
 *  - anything else (default): POSTs to /api/leads — the dev-server stub
 *    middleware locally, the real Cloud Function after Phase C.
 *
 * Both paths implement the same G-11 contract, so swapping stub → live is a
 * config change only.
 */

export type SubmitLeadResult =
  | { ok: true }
  | { ok: false; kind: 'validation'; fields: Record<string, string> }
  | { ok: false; kind: 'network' };

const STUB = import.meta.env.VITE_API_MODE === 'stub';

export async function submitLead(input: LeadInput): Promise<SubmitLeadResult> {
  if (STUB) {
    const parsed = leadSchema.safeParse(input);
    await new Promise((r) => setTimeout(r, 500));
    if (!parsed.success) {
      return { ok: false, kind: 'validation', fields: zodErrorToFields(parsed.error) };
    }
    // Simulated failure hook for reviewing error states in Phase B:
    // submit with description "TEST-FAILURE" to see the failure UI.
    if (parsed.data.description === 'TEST-FAILURE') {
      return { ok: false, kind: 'network' };
    }
    return { ok: true };
  }

  try {
    // App Check token (proves the request came from our site). Never blocks a
    // lead: if no token can be had in time, the request goes without one.
    const appCheck = await appCheckHeaders();
    const res = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...appCheck },
      body: JSON.stringify(input),
    });
    if (res.ok) return { ok: true };
    if (res.status === 400) {
      const body = (await res.json().catch(() => null)) as LeadValidationError | null;
      if (body?.error === 'validation') {
        return { ok: false, kind: 'validation', fields: body.fields };
      }
    }
    return { ok: false, kind: 'network' };
  } catch {
    return { ok: false, kind: 'network' };
  }
}
