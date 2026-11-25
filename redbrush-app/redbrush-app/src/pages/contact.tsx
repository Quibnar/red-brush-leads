import { useCallback, useEffect, useRef, useState } from 'react';
import { Helmet } from '@dr.pogodin/react-helmet';
import { useLocation, useNavigate } from 'react-router-dom';
import { Checklist, IconEmail, IconClock } from '@/components/rb/shared';
import { submitLead } from '@/lib/api-client';
import { warmAppCheckWhenIdle } from '@/lib/app-check';
import { trackEvent, trackLeadConversion } from '@/lib/analytics';
import { getLeadSource, markFormSubmitted, trackJourney } from '@/lib/journey';
import {
  leadSchema,
  zodErrorToFields,
  PROJECT_TYPES,
  TIMELINES,
  BUDGETS,
  type LeadInput,
} from '@/shared/lead-schema';

/**
 * Quote page — "one question per card" (Oct 2026 redesign, modelled on the
 * Networx quote experience; our own wording, questions and branding).
 *
 * The page IS the form: a single white card on a quiet background, nothing in
 * front of it. One question per screen, always in the same place:
 *     ZIP  →  Project type  →  When?  →  Budget?  →  Contact + optional note
 * ZIP comes first (as on Networx). The three choice screens are stacked
 * radio-style rows that move on by themselves a beat after a tap, with a
 * square ← back button and a wide Next button underneath. Once past the ZIP
 * screen, a progress band under the header shows how far along they are and
 * the header loses its navigation links, so there are no exits mid-flow.
 *
 * What did NOT change underneath (all inherited from the previous funnel):
 *  - Validation is the shared leadSchema, identical to the server.
 *  - Progress persists in sessionStorage (same key), so a reload or a wander
 *    to another page resumes where they left off ("Continue your quote").
 *  - The honeypot silently swallows bot submissions.
 *  - getLeadSource() stitches the lead to the visitor's session; ?service= and
 *    ?city= from painter/city pages are carried onto the lead. A ?service= link
 *    also pre-picks the project type, so that screen is skipped.
 *  - The Google Ads conversion fires ONLY on a server-confirmed lead.
 *  - Analytics event names are unchanged (form_start, funnel_type,
 *    funnel_step_1/2/3, funnel_complete, form_error).
 *
 * Steps live in router history (location.state.rbq), so the browser Back button
 * steps back through the questions — what people on phones expect Back to do.
 * No state = the first (ZIP) screen.
 */

const STORAGE_KEY = 'rb_quote_funnel_v1';

type ProjectType = (typeof PROJECT_TYPES)[number];
type Step = 'zip' | 'type' | 'timeline' | 'budget' | 'contact';
const STEPS: Step[] = ['zip', 'type', 'timeline', 'budget', 'contact'];

const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  interior: 'Interior Painting',
  exterior: 'Exterior Painting',
  'interior-exterior': 'Interior + Exterior',
  cabinets: 'Cabinet Painting',
  'deck-fence': 'Deck / Fence Staining',
  commercial: 'Commercial',
  other: 'Something Else',
};
const TYPE_ORDER: ProjectType[] = ['interior', 'exterior', 'interior-exterior', 'cabinets', 'deck-fence', 'commercial', 'other'];

const TIMELINE_LABELS: Record<(typeof TIMELINES)[number], string> = {
  asap: 'As soon as possible',
  '2-4-weeks': 'In 2–4 weeks',
  '1-3-months': 'In 1–3 months',
  flexible: "I'm flexible / still planning",
};
const TIMELINE_ORDER: (typeof TIMELINES)[number][] = ['asap', '2-4-weeks', '1-3-months', 'flexible'];

const BUDGET_LABELS: Record<(typeof BUDGETS)[number], string> = {
  'under-1k': 'Under $1,000',
  '1k-3k': '$1,000 – $3,000',
  '3k-5k': '$3,000 – $5,000',
  '5k-10k': '$5,000 – $10,000',
  'over-10k': 'Over $10,000',
  'not-sure': 'Not sure yet',
};
const BUDGET_ORDER: (typeof BUDGETS)[number][] = ['under-1k', '1k-3k', '3k-5k', '5k-10k', 'over-10k', 'not-sure'];

/**
 * Painter and city pages link here as /contact?service=<service slug>. Map each
 * marketplace service onto the project type it belongs to, so the type screen
 * can be skipped. (The exact service slug still travels with the lead as
 * serviceSlug — this only chooses the type.)
 */
const SERVICE_TO_TYPE: Record<string, ProjectType> = {
  'interior-painting': 'interior',
  'exterior-painting': 'exterior',
  'cabinet-painting-refinishing': 'cabinets',
  'deck-fence-staining': 'deck-fence',
  'commercial-painting': 'commercial',
  'stucco-painting': 'exterior',
  'pressure-washing': 'exterior',
  'drywall-repair-painting': 'interior',
  'popcorn-ceiling-removal': 'interior',
  'wallpaper-removal': 'interior',
};
function typeFromParam(v: string | null): ProjectType | null {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  if ((PROJECT_TYPES as readonly string[]).includes(s)) return s as ProjectType;
  return SERVICE_TO_TYPE[s] ?? null;
}

type FunnelData = {
  zipCode: string;
  projectType: string;
  timeline: string;
  budget: string;
  description: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
};

const EMPTY: FunnelData = {
  zipCode: '', projectType: '', timeline: '', budget: '', description: '',
  firstName: '', lastName: '', email: '', phone: '',
};

/** Reads saved progress. Understands the old numeric-step format (1–3) too. */
function loadSaved(): { step: Step; data: FunnelData } | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { step?: number | string; data?: Partial<FunnelData> };
    const legacy: Record<number, Step> = { 1: 'zip', 2: 'timeline', 3: 'contact' };
    const step = typeof parsed.step === 'number'
      ? legacy[parsed.step] ?? 'zip'
      : (STEPS as string[]).includes(String(parsed.step)) ? (parsed.step as Step) : 'zip';
    return { step, data: { ...EMPTY, ...parsed.data } };
  } catch {
    return null;
  }
}

const ZIP_ONLY = leadSchema.pick({ zipCode: true });
const STEP1 = leadSchema.pick({ zipCode: true, projectType: true });

/** Can this step be shown with the answers we have? */
function stepReady(step: Step, d: FunnelData): boolean {
  if (step === 'zip') return true;
  if (step === 'type') return ZIP_ONLY.safeParse(d).success;
  return STEP1.safeParse(d).success;
}

const ADVANCE_MS = 450; // how long a tapped answer shows as chosen before moving on

/** Glide (or jump) so a card's top sits just under the header + progress band. */
function scrollToCard(step: Step, smooth: boolean) {
  const el = document.getElementById(`rbq-card-${step}`);
  if (!el) return;
  const band = document.querySelector('.rbq-progress') ? 46 : 0;
  const top = el.getBoundingClientRect().top + window.scrollY - (84 + band + 14);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: Math.max(0, top), behavior: smooth && !reduce ? 'smooth' : 'auto' });
}

export default function QuoteFunnelPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname + location.search;

  // The current question lives in history state: { rbq: step, d: depth }. No
  // state means the ZIP screen. `d` counts how many question entries sit on top
  // of the page entry.
  const routeState = location.state as { rbq?: Step; d?: number } | null;
  const routeStep = routeState?.rbq && routeState.rbq !== 'zip' ? routeState.rbq : undefined;
  const routeDepth = routeState?.d ?? 0;

  const [data, setData] = useState<FunnelData>(EMPTY);
  // Browser-only state (history, storage) is applied after mount: the page is
  // prerendered to static HTML, which always shows the ZIP screen.
  const [mounted, setMounted] = useState(false);
  const [resumeStep, setResumeStep] = useState<Step | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<'idle' | 'submitting' | 'failed'>('idle');
  const [advancing, setAdvancing] = useState(false);
  const [advancingFrom, setAdvancingFrom] = useState<Step | null>(null);
  const [honeypot, setHoneypot] = useState('');
  const started = useRef(false);
  const linkedType = useRef(false); // project type came from a ?service= link
  const advanceTimer = useRef<number | undefined>(undefined);

  const step: Step = mounted && routeStep ? routeStep : 'zip';
  const idx = STEPS.indexOf(step);

  const startOnce = () => {
    if (!started.current) { started.current = true; trackEvent('form_start'); }
  };

  const open = useCallback((s: Step) => {
    navigate(path, { state: { rbq: s, d: routeDepth + 1 } });
  }, [navigate, path, routeDepth]);

  const back = useCallback(() => { navigate(-1); }, [navigate]);

  // Mount: restore saved progress, then honour a ?service= deep link.
  useEffect(() => {
    const saved = loadSaved();
    let next = saved?.data ?? EMPTY;
    if (saved && saved.step !== 'zip' && stepReady(saved.step, saved.data)) setResumeStep(saved.step);
    const params = new URLSearchParams(window.location.search);
    const linked = typeFromParam(params.get('service'));
    if (linked) {
      linkedType.current = true;
      next = { ...next, projectType: linked };
    }
    setData(next);
    setMounted(true);
    warmAppCheckWhenIdle(); // invisible bot check for the submit (see lib/app-check)
  }, []);

  // Persist progress (and the current step) on every change.
  useEffect(() => {
    if (!mounted) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ step: routeStep ?? resumeStep ?? 'zip', data }));
    } catch { /* storage unavailable — funnel still works, just won't survive reload */ }
  }, [mounted, data, routeStep, resumeStep]);

  // Guard: a step reached via Back/Forward/reload without the answers it needs
  // (e.g. Back from /thank-you after the saved data was cleared) falls back to
  // the earliest step that still needs an answer.
  useEffect(() => {
    if (!mounted || !routeStep || stepReady(routeStep, data)) return;
    const fallback: Step = ZIP_ONLY.safeParse(data).success ? 'type' : 'zip';
    navigate(path, { replace: true, state: fallback === 'zip' ? null : { rbq: fallback, d: routeDepth } });
  }, [mounted, routeStep, routeDepth, data, navigate, path]);

  // Cards stack down the page. When a new card appears (or Back removes one),
  // glide so the current card sits just under the header + progress band, and
  // move focus to its heading for screen readers and keyboards. On first load
  // (or a reload mid-quote) jump there without animating and without focus,
  // which would pop phone keyboards.
  const firstRender = useRef(true);
  useEffect(() => {
    window.clearTimeout(advanceTimer.current);
    setAdvancing(false);
    if (!mounted) return;
    const initial = firstRender.current;
    firstRender.current = false;
    if (initial && step === 'zip') return;
    // Wait a frame so the new card (and the progress band) are laid out.
    const raf = window.requestAnimationFrame(() => {
      scrollToCard(step, !initial);
      if (!initial) document.getElementById(`rbq-title-${step}`)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [step, mounted]);

  // While answering (past the ZIP screen) the header drops its links and the
  // footer hides, so the card is the only thing on the page.
  useEffect(() => {
    const on = step !== 'zip';
    document.body.classList.toggle('rbq-in-funnel', on);
    return () => document.body.classList.remove('rbq-in-funnel');
  }, [step]);

  const set = (patch: Partial<FunnelData>) => {
    startOnce();
    setData((d) => ({ ...d, ...patch }));
    // An edited field's old error disappears as soon as they fix it.
    setErrors((errs) => {
      const keys = Object.keys(patch).filter((k) => k in errs);
      if (!keys.length) return errs;
      const next = { ...errs };
      keys.forEach((k) => { delete next[k]; });
      return next;
    });
  };

  const resume = () => {
    if (!resumeStep) return;
    startOnce();
    open(stepReady(resumeStep, data) ? resumeStep : 'zip');
  };

  /** The card that follows `from` (a ?service= link skips the type card). */
  const nextAfter = (from: Step): Step => {
    const n = STEPS[STEPS.indexOf(from) + 1];
    return n === 'type' && linkedType.current && data.projectType ? 'timeline' : n;
  };

  /**
   * Move on from a card. From the newest card this adds the next card (a new
   * history entry). From an earlier card — someone scrolled back up and changed
   * an answer — the next card already exists, so just glide down to it.
   */
  const advanceFrom = (from: Step) => {
    const next = nextAfter(from);
    if (STEPS.indexOf(next) <= idx) { scrollToCard(next, true); return; }
    if (next === 'contact') trackEvent('funnel_step_2');
    open(next);
  };

  const submitZip = (e: React.FormEvent) => {
    e.preventDefault();
    startOnce();
    const r = ZIP_ONLY.safeParse(data);
    if (!r.success) { setErrors(zodErrorToFields(r.error)); return; }
    setErrors((errs) => { const n = { ...errs }; delete n.zipCode; return n; });
    trackEvent('funnel_step_1');
    advanceFrom('zip');
  };

  // A tapped answer shows as chosen (spinner in Next) for a beat, then moves on.
  const choose = (patch: Partial<FunnelData>, from: Step) => {
    set(patch);
    if (patch.projectType) trackEvent('funnel_type', { type: patch.projectType });
    setAdvancing(true);
    setAdvancingFrom(from);
    window.clearTimeout(advanceTimer.current);
    advanceTimer.current = window.setTimeout(() => {
      setAdvancing(false);
      advanceFrom(from);
    }, ADVANCE_MS);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Carry service/city from a painter/city page (/contact?service=…&city=…) so
    // the server can match this lead to the right painter. getLeadSource adds
    // first-party attribution and flushes the journey buffer so the session doc
    // exists before the lead references it.
    const params = new URLSearchParams(window.location.search);
    const svc = (params.get('service') || '').trim().slice(0, 80);
    const cty = (params.get('city') || '').trim().slice(0, 80);
    const source = {
      ...getLeadSource('/contact'),
      ...(svc ? { serviceSlug: svc } : {}),
      ...(cty ? { citySlug: cty } : {}),
    };
    const full = leadSchema.safeParse({ ...data, source });
    if (!full.success) {
      const fields = zodErrorToFields(full.error);
      setErrors(fields);
      // Earliest step that still has a problem, so the error is visible.
      if (fields.zipCode) navigate(path, { replace: true, state: null });
      else if (fields.projectType) navigate(path, { replace: true, state: { rbq: 'type', d: routeDepth } });
      return;
    }
    trackEvent('funnel_step_3');
    setStatus('submitting');
    // Honeypot: a real person never fills the hidden field. Accept silently
    // without sending, so a bot learns nothing — and a real user is never trapped.
    if (honeypot.trim() !== '') {
      trackEvent('funnel_complete');
      try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* noop */ }
      navigate('/thank-you');
      return;
    }
    const result = await submitLead(full.data as LeadInput);
    if (result.ok) {
      trackEvent('funnel_complete');
      trackLeadConversion(); // Google Ads: real, server-confirmed lead only
      markFormSubmitted(); // journey: real conversion (suppresses form_abandon)
      try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* noop */ }
      navigate('/thank-you');
      return;
    }
    if (result.kind === 'validation') {
      setErrors(result.fields);
      setStatus('idle');
      trackEvent('form_error', { kind: 'validation' });
      trackJourney('form_error', { kind: 'validation' });
      return;
    }
    setStatus('failed');
    trackEvent('form_error', { kind: 'network' });
    trackJourney('form_error', { kind: 'network' });
  };

  const pct = Math.round((idx / STEPS.length) * 100);
  // Every card answered so far stays on the page, plus the current one.
  const shown = (s: Step) => STEPS.indexOf(s) <= idx && !(s === 'type' && linkedType.current && step !== 'type' && !!data.projectType);
  const isBusy = (s: Step) => advancing && advancingFrom === s;

  return (
    <>
      <Helmet>
        <title>Get Your Free Painting Estimate — Red Brush</title>
        <meta name="description" content="Get your free painting estimate in two minutes. Up to 3–4 vetted local painters in Greater Sacramento will reach out with free quotes — no spam, no obligation." />
        <link rel="canonical" href="https://redbrushpainting.com/contact" />
        <meta property="og:title" content="Get Your Free Painting Estimate — Red Brush" />
        <meta property="og:description" content="Get your free painting estimate in two minutes. Up to 3–4 vetted local painters will reach out with free quotes." />
        <meta property="og:url" content="https://redbrushpainting.com/contact" />
        <meta property="og:type" content="website" />
      </Helmet>

      <div className={'rbq-page' + (step !== 'zip' ? ' is-funnel' : '')}>
        {step !== 'zip' && (
          <div className="rbq-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Quote progress">
            <div className="rbq-progress__track"><div className="rbq-progress__fill" style={{ width: `${pct}%` }} /></div>
            <span className="rbq-progress__pct" aria-hidden="true">{pct}%</span>
          </div>
        )}

        <main className="rbq-stage">
          {shown('zip') && (
            <form id="rbq-card-zip" className="rbq-card" onSubmit={submitZip} noValidate>
              <h1 id="rbq-title-zip" className="rbq-h1" tabIndex={-1}>Get Your Free Painting Estimate</h1>
              <label htmlFor="rbq-zip" className="rbq-q">Confirm your ZIP code to get started</label>
              <input
                id="rbq-zip"
                name="zipCode"
                className="rbq-zip"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={5}
                placeholder="ZIP code"
                value={data.zipCode}
                onChange={(e) => set({ zipCode: e.target.value.replace(/\D/g, '').slice(0, 5) })}
                aria-invalid={!!errors.zipCode}
                aria-describedby={errors.zipCode ? 'rbq-zip-err' : undefined}
              />
              {errors.zipCode && <div id="rbq-zip-err" role="alert" className="rbq-err">{errors.zipCode}</div>}
              <button type="submit" className="rbq-primary">Start my quote</button>
              {mounted && resumeStep && step === 'zip' && (
                <button type="button" className="rbq-link" onClick={resume}>Continue your quote</button>
              )}
            </form>
          )}

          {shown('type') && (
            <ChoiceCard
              step="type"
              title="What type of project is it?"
              options={TYPE_ORDER.map((t) => ({ value: t, label: PROJECT_TYPE_LABELS[t] }))}
              value={data.projectType}
              error={errors.projectType}
              busy={isBusy('type')}
              current={step === 'type'}
              onChoose={(v) => choose({ projectType: v }, 'type')}
              onNext={() => advanceFrom('type')}
              onBack={back}
            />
          )}

          {shown('timeline') && (
            <ChoiceCard
              step="timeline"
              title="When do you want it done?"
              options={TIMELINE_ORDER.map((t) => ({ value: t, label: TIMELINE_LABELS[t] }))}
              value={data.timeline}
              busy={isBusy('timeline')}
              current={step === 'timeline'}
              onChoose={(v) => choose({ timeline: v }, 'timeline')}
              onNext={() => advanceFrom('timeline')}
              onSkip={() => advanceFrom('timeline')}
              onBack={back}
            />
          )}

          {shown('budget') && (
            <ChoiceCard
              step="budget"
              title="What's your rough budget?"
              options={BUDGET_ORDER.map((b) => ({ value: b, label: BUDGET_LABELS[b] }))}
              value={data.budget}
              busy={isBusy('budget')}
              current={step === 'budget'}
              onChoose={(v) => choose({ budget: v }, 'budget')}
              onNext={() => advanceFrom('budget')}
              onSkip={() => advanceFrom('budget')}
              onBack={back}
            />
          )}

          {shown('contact') && (
            <form id="rbq-card-contact" className="rbq-card" onSubmit={submit} noValidate>
              <h2 id="rbq-title-contact" className="rbq-title" tabIndex={-1}>Where should your quotes go?</h2>
              <fieldset className="rbq-fields" disabled={status === 'submitting'}>
                <div className="rbq-two">
                  <Fld label="First name" error={errors.firstName}>
                    <input name="firstName" className="rbq-input" autoComplete="given-name" value={data.firstName} onChange={(e) => set({ firstName: e.target.value })} aria-invalid={!!errors.firstName} />
                  </Fld>
                  <Fld label="Last name" error={errors.lastName}>
                    <input name="lastName" className="rbq-input" autoComplete="family-name" value={data.lastName} onChange={(e) => set({ lastName: e.target.value })} aria-invalid={!!errors.lastName} />
                  </Fld>
                </div>
                <Fld label="Email" error={errors.email}>
                  <input name="email" className="rbq-input" type="email" autoComplete="email" value={data.email} onChange={(e) => set({ email: e.target.value })} aria-invalid={!!errors.email} />
                </Fld>
                <Fld label="Phone" error={errors.phone} hint="Never sold or shared — only your 3–4 matched painters see it.">
                  <input name="phone" className="rbq-input" type="tel" autoComplete="tel" value={data.phone} onChange={(e) => set({ phone: e.target.value })} aria-invalid={!!errors.phone} />
                </Fld>
                <Fld label="Anything painters should know? (optional)" error={errors.description}>
                  <textarea name="description" className="rbq-input rbq-textarea" maxLength={2000} rows={3} value={data.description}
                    onChange={(e) => set({ description: e.target.value })}
                    placeholder="e.g. Two-story exterior, stucco, some trim repair needed…" />
                </Fld>
                {/* Honeypot — hidden from people, tempting to bots (C-API-03c). Named
                    "rb_hp" with autocomplete off so browser autofill never trips it. */}
                <div aria-hidden="true" style={{ position: 'absolute', left: -9999, height: 0, width: 0, overflow: 'hidden' }}>
                  <label htmlFor="rb_hp">Do not fill this in</label>
                  <input id="rb_hp" name="rb_hp" type="text" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
                </div>
                {status === 'failed' && (
                  <div role="alert" className="rbq-fail">
                    Something went wrong sending your request — your answers are saved. Please try again, or email{' '}
                    <a href="mailto:info@redbrushpainting.com">info@redbrushpainting.com</a>.
                  </div>
                )}
                <div className="rbq-nav">
                  <button type="button" className="rbq-back" onClick={back} aria-label="Back"><Chevron /></button>
                  <button type="submit" className="rbq-next">
                    {status === 'submitting' ? <><Spinner /> Sending…</> : 'Get my free quotes'}
                  </button>
                </div>
                <p className="rbq-legal">
                  By submitting, you agree to be contacted by up to 3–4 local painting contractors about this project.
                  Your information is never sold or shared beyond those matched painters. See our{' '}
                  <a href="/legal/privacy-policy">Privacy Policy</a>.
                  {' '}This site is protected by reCAPTCHA; Google's{' '}
                  <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a> and{' '}
                  <a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> apply.
                </p>
              </fieldset>
            </form>
          )}
        </main>

        {/* Reassurance below the first card only — never competing mid-flow. */}
        {step === 'zip' && (
          <div className="rbq-below">
            <section className="rbq-band">
              <div className="rbq-band__inner">
                <h2 className="rbq-band__title">Why homeowners choose Red Brush</h2>
                <Checklist items={[
                  'Only 3–4 vetted painters ever contact you',
                  'Always free — no fees, no catch',
                  'Your info is never sold or resold',
                  'Quotes typically within hours',
                  'Zero obligation to hire anyone',
                ]} />
              </div>
            </section>

            <section className="rbq-band rbq-band--tint">
              <figure className="rbq-band__inner rbq-quote-block">
                <div className="rbq-stars" aria-label="5 out of 5 stars">★★★★★</div>
                <blockquote>"I was honestly skeptical at first — I figured I'd get flooded with calls from people trying to upsell me. Instead I heard from three painters who were professional, prepared, and actually wanted the job. I went with the second one I spoke to and couldn't be happier with how it turned out."</blockquote>
                <figcaption><strong>Michael B.</strong> · Carmichael, CA</figcaption>
              </figure>
            </section>

            <section className="rbq-band">
              <div className="rbq-band__inner">
                <h2 className="rbq-band__title">Contact us directly</h2>
                <p className="rbq-band__text">Prefer to talk? Reach out and we'll get back to you fast.</p>
                <div className="rbq-contact">
                  <span><IconEmail /> info@redbrushpainting.com</span>
                  <span><IconClock /> Mon–Fri, 8am–6pm PT</span>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

      <style>{PAGE_CSS}</style>
    </>
  );
}

// ── One multiple-choice question ─────────────────────────────────────────────
function ChoiceCard(props: {
  step: Step;
  title: string;
  options: { value: string; label: string }[];
  value: string;
  error?: string;
  busy: boolean;     // this card's answer was just tapped and is about to move on
  current: boolean;  // the newest card (Back only applies there)
  onChoose: (v: string) => void;
  onNext: () => void;
  onSkip?: () => void;
  onBack: () => void;
}) {
  const { step, title, options, value, busy } = props;
  const titleId = `rbq-title-${step}`;
  return (
    <div id={`rbq-card-${step}`} className="rbq-card">
      <h2 id={titleId} className="rbq-title" tabIndex={-1}>{title}</h2>
      <div className="rbq-list" role="radiogroup" aria-labelledby={titleId}>
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button key={o.value} type="button" role="radio" aria-checked={on}
              className={'rbq-row' + (on ? ' is-on' : '')}
              disabled={busy && !on}
              onClick={() => { if (!busy) props.onChoose(o.value); }}>
              <span className="rbq-radio" aria-hidden="true" />
              <span>{o.label}</span>
            </button>
          );
        })}
      </div>
      {props.error && <div role="alert" className="rbq-err">{props.error}</div>}
      <div className="rbq-nav">
        <button type="button" className="rbq-back" onClick={props.onBack} aria-label="Back" disabled={!props.current}><Chevron /></button>
        <button type="button" className="rbq-next" disabled={!value || busy} onClick={props.onNext}>
          {busy ? <><Spinner /> Next</> : 'Next'}
        </button>
      </div>
      {props.onSkip && (
        <button type="button" className="rbq-link" onClick={props.onSkip} disabled={busy}>Skip →</button>
      )}
    </div>
  );
}

function Fld({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="rbq-fld">
      <span className="rbq-fld__label">{label}</span>
      {children}
      {hint && !error && <span className="rbq-fld__hint">{hint}</span>}
      {error && <span role="alert" className="rbq-err">{error}</span>}
    </label>
  );
}

const Chevron = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
);
const Spinner = () => <span className="rbq-spin" aria-hidden="true" />;

const PAGE_CSS = `
  /* ── Page: a quiet background, one card. Header is fixed at 84px. ── */
  .rbq-page { padding-top: 84px; background: #f3efed; min-height: 100vh; min-height: 100dvh; }
  .rbq-page.is-funnel { padding-top: calc(84px + 46px); }

  /* Header drops its links and the footer hides while answering. */
  body.rbq-in-funnel header nav,
  body.rbq-in-funnel header .show-mobile,
  body.rbq-in-funnel footer { display: none !important; }

  /* ── Progress band under the header (from the 2nd question on) ── */
  .rbq-progress {
    position: fixed; top: 84px; left: 0; right: 0; z-index: 90; height: 46px;
    display: flex; align-items: center; justify-content: center; gap: 12px;
    background: #241616; padding: 0 16px;
  }
  .rbq-progress__track { width: min(460px, 70vw); height: 10px; background: #fff; border-radius: 999px; overflow: hidden; }
  .rbq-progress__fill { height: 100%; background: var(--rb-brand); border-radius: 999px; transition: width .3s ease; }
  .rbq-progress__pct { min-width: 34px; font-family: var(--font-sans); font-size: 12px; font-weight: 600; color: #fff; }

  /* ── The card ── */
  .rbq-stage { padding: 22px 16px 56px; }
  /* First screen: the ZIP card has the whole viewport to itself; everything
     below it starts under the bottom edge and only shows on scroll. */
  .rbq-page:not(.is-funnel) .rbq-stage { box-sizing: border-box; min-height: calc(100vh - 84px); min-height: calc(100svh - 84px); }
  .rbq-card {
    box-sizing: border-box; max-width: 740px; margin: 0 auto; text-align: center;
    background: #fff; border: 1px solid #ddd2ce; border-radius: 12px; padding: 44px 48px 40px;
  }
  /* Cards stack down the page, one per answered question. */
  .rbq-card + .rbq-card { margin-top: 32px; }
  /* Room under the newest card so it can always glide up under the band. */
  .rbq-page.is-funnel .rbq-stage { padding-bottom: calc(100vh - 260px); }
  .rbq-h1 { margin: 0 0 12px; font-family: var(--font-heading); font-weight: 400; font-size: clamp(30px, 3.4vw, 38px); line-height: 1.15; color: #1a0a0a; outline: none; }
  .rbq-q { display: block; margin: 0 0 14px; font-family: var(--font-sans); font-size: 16px; color: #3a2a2a; }
  .rbq-title { margin: 0 0 20px; font-family: var(--font-heading); font-weight: 400; font-size: clamp(24px, 2.6vw, 28px); line-height: 1.2; color: #1a0a0a; outline: none; }

  .rbq-zip {
    box-sizing: border-box; width: 140px; height: 44px; padding: 0 12px; text-align: center;
    font: inherit; font-family: var(--font-sans); font-size: 16px; letter-spacing: 0.06em; color: #1a0a0a;
    background: #fff; border: 1px solid #cfc2be; border-radius: 10px; outline: none;
  }
  .rbq-zip::placeholder { letter-spacing: 0; color: #9a8c88; }
  .rbq-zip:focus, .rbq-input:focus { border-color: var(--rb-brand); box-shadow: 0 0 0 3px rgba(192,57,43,0.15); }
  .rbq-primary {
    display: block; width: 300px; max-width: 100%; height: 50px; margin: 22px auto 0;
    background: var(--rb-brand); color: #fff; border: none; border-radius: 12px; cursor: pointer;
    font: inherit; font-family: var(--font-sans); font-size: 18px; font-weight: 600; transition: background .15s;
  }
  .rbq-primary:hover { background: var(--rb-accent); }
  .rbq-link {
    display: block; margin: 14px auto 0; padding: 4px 8px; background: none; border: none; cursor: pointer;
    font: inherit; font-family: var(--font-sans); font-size: 14px; font-weight: 600; color: #6a5a56;
  }
  .rbq-link:hover { color: var(--rb-brand); }
  .rbq-link:disabled { opacity: .5; cursor: default; }

  /* ── Choice rows: a stacked list with radio circles ── */
  .rbq-list { margin: 0 auto; text-align: left; border: 1px solid #e4dbd8; border-radius: 10px; overflow: hidden; }
  .rbq-row {
    display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px; padding: 10px 16px;
    background: #fff; border: none; border-top: 1px solid #eee6e3; cursor: pointer; text-align: left;
    font: inherit; font-family: var(--font-sans); font-size: 15px; color: #1a0a0a; transition: background .12s;
  }
  .rbq-row:first-child { border-top: none; }
  .rbq-row:hover { background: #faf6f5; }
  .rbq-row:focus-visible { outline: 2px solid var(--rb-brand); outline-offset: -2px; }
  .rbq-row:disabled { cursor: default; color: #9a8c88; }
  .rbq-row:disabled:hover { background: #fff; }
  .rbq-row.is-on { background: #fbf3f2; font-weight: 600; }
  .rbq-radio { flex: 0 0 auto; width: 18px; height: 18px; box-sizing: border-box; border: 1.5px solid #a3938f; border-radius: 50%; background: #fff; }
  .rbq-row.is-on .rbq-radio { border-color: var(--rb-brand); background: var(--rb-brand); box-shadow: inset 0 0 0 3px #fff; }

  /* ── Back + Next ── */
  .rbq-nav { display: flex; gap: 10px; margin: 18px auto 0; }
  .rbq-back {
    flex: 0 0 auto; width: 46px; height: 46px; display: flex; align-items: center; justify-content: center;
    background: #fff; color: var(--rb-brand); border: 1px solid #cfc2be; border-radius: 10px; cursor: pointer;
  }
  .rbq-back:hover:not(:disabled) { border-color: var(--rb-brand); }
  .rbq-back:disabled { opacity: .35; cursor: default; }
  .rbq-next {
    flex: 1 1 auto; height: 46px; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    background: var(--rb-brand); color: #fff; border: none; border-radius: 10px; cursor: pointer;
    font: inherit; font-family: var(--font-sans); font-size: 16px; font-weight: 600; transition: background .15s;
  }
  .rbq-next:hover:not(:disabled) { background: var(--rb-accent); }
  .rbq-next:disabled { background: #b8adaa; cursor: default; }
  .rbq-spin { width: 14px; height: 14px; border: 2px solid rgba(255,255,255,.45); border-top-color: #fff; border-radius: 50%; animation: rbq-spin .7s linear infinite; }
  @keyframes rbq-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .rbq-spin { animation-duration: 2s; } .rbq-progress__fill { transition: none; } }

  /* ── Contact details ── */
  .rbq-fields { margin: 0 auto; padding: 0; border: none; min-width: 0; text-align: left; }
  .rbq-two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .rbq-fld { display: block; margin-bottom: 14px; }
  .rbq-fld__label { display: block; margin-bottom: 6px; font-family: var(--font-sans); font-size: 13px; font-weight: 600; color: #3a2020; }
  .rbq-fld__hint { display: block; margin-top: 5px; font-family: var(--font-sans); font-size: 12px; color: #6a5a56; }
  .rbq-input {
    box-sizing: border-box; width: 100%; min-height: 46px; padding: 11px 13px; font: inherit; font-family: var(--font-sans); font-size: 16px;
    color: #1a0a0a; background: #fff; border: 1px solid #cfc2be; border-radius: 10px; outline: none;
  }
  .rbq-textarea { resize: vertical; min-height: 84px; }
  .rbq-fields .rbq-nav { margin-top: 6px; }
  .rbq-err { display: block; margin-top: 8px; font-family: var(--font-sans); font-size: 13px; color: hsl(var(--destructive)); }
  .rbq-fail { margin: 4px 0 14px; padding: 12px 14px; border: 1px solid hsl(var(--destructive)); border-radius: 10px; background: var(--rb-tint); font-family: var(--font-sans); font-size: 14px; color: #1a0a0a; }
  .rbq-fail a, .rbq-legal a { color: var(--rb-brand); }
  .rbq-legal { margin: 14px 0 0; font-family: var(--font-sans); font-size: 12px; line-height: 1.6; color: #6a5a56; }

  /* ── Below the first card ── */
  .rbq-band { padding: 64px 24px; background: #fff; }
  .rbq-band--tint { background: var(--rb-tint); }
  .rbq-band__inner { max-width: 760px; margin: 0 auto; }
  .rbq-band__title { margin: 0 0 22px; font-family: var(--font-heading); font-weight: 400; font-size: clamp(26px, 3vw, 34px); color: #1a0a0a; }
  .rbq-band__text { margin: 0 0 18px; font-family: var(--font-sans); font-size: 16px; color: #4a2f2f; line-height: 1.6; }
  .rbq-quote-block { margin: 0 auto; text-align: center; }
  .rbq-stars { color: var(--rb-accent); font-size: 18px; letter-spacing: 3px; margin-bottom: 18px; }
  .rbq-quote-block blockquote { margin: 0 0 18px; font-family: var(--font-heading); font-size: clamp(20px, 2.2vw, 26px); line-height: 1.5; color: #1a0a0a; }
  .rbq-quote-block figcaption { font-family: var(--font-sans); font-size: 15px; color: #4a2f2f; }
  .rbq-contact { display: flex; flex-wrap: wrap; gap: 14px 28px; font-family: var(--font-sans); font-size: 15px; color: #4a2f2f; }
  .rbq-contact span { display: inline-flex; align-items: center; gap: 10px; }

  /* ── Phones ── */
  @media (max-width: 600px) {
    .rbq-stage { padding: 14px 12px 40px; }
    .rbq-card { padding: 28px 18px 26px; }
    .rbq-card + .rbq-card { margin-top: 20px; }
    .rbq-primary { width: 100%; }
    .rbq-two { grid-template-columns: 1fr; gap: 0; }
    .rbq-band { padding: 48px 20px; }
    .rbq-progress__track { width: 68vw; }
  }
`;
