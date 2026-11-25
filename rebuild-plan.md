# Red Brush Rebuild — Implementation Plan (v2, design-first sequencing)

**Project:** redbrushleads.com rebrand & replatform · **Revised:** 2026-07-25
**Inputs:** `site-clone/` (visual/content spec), `site-original/` (source), `backend-audit.md` (findings H/L/M)
**Supersedes:** v1 three-phase plan (infrastructure-first). Re-sequenced at team request to put
homeowner redesign + client mockups before backend build-out, with one production cutover.

**Locked decisions (unchanged):** Vite + React port · build-time prerender (no runtime SSR) ·
Firebase Hosting + Cloud Function API · Google sign-in with `admin` claim for the dashboard ·
Trigger Email extension · Twilio extension on verified toll-free for SMS alerts ·
design-token themes on Hosting preview channels.

**The sequencing principle:** the *front-end half* of the old Phase 1 moves first so the
mockups are built ON the upgraded foundation, not before it. Nothing in Phase C has to
retrofit under approved designs; the API contract is fixed in `requirements.md` from day one
and the mockups run against a stub of it.

---

## Target architecture (unchanged)

```
Firebase project
├── Hosting            static pre-rendered pages + hashed assets
│     └── rewrites:  /api/**  → Cloud Function "api"   (Phase C; stubbed during A/B)
│                    /admin/** → admin SPA entry        (Phase C)
├── Cloud Functions    "api": POST /api/leads (+ health)          [Phase C]
├── Firestore          leads / mail / messages / settings          [Phase C]
├── Extensions         Trigger Email · Send Messages with Twilio   [Phase C]
├── Auth               Google provider + admin custom claim        [Phase C]
├── App Check          reCAPTCHA on the public API                 [Phase C]
└── Google Analytics   GA4, Consent Mode v2                        [wired A, live C]
```

Contractor-facing functionality is **not carried over at all** in this sequencing — the
homeowner-only redesign lands before any backend exists, so `/api/contractors` is never
rebuilt. Existing painter-application data is archived from the client's mailbox records;
old contractor URLs 301 at cutover.

## Phase A — Foundation, homeowner redesign, three mockups (~2.5–3 weeks)

**Goal:** the complete homeowner-only front-end, on the clean Firebase-ready codebase, in
three fully-navigable style versions on preview URLs — with a stubbed backend.

1. **Foundation port (3–4 days).** New repo from `site-original` minus all Airo scaffolding,
   dead deps, demo layouts, broken/oversized assets [L1, L2]. Build-time prerender pipeline
   reusing `entry-server.tsx` [M4]. **Design-token layer installed from the start** (CSS
   custom properties → Tailwind: palette, type, spacing, radius, shadow, motion, imagery
   manifest) so every subsequent screen is theme-ready. Firebase project wired (Hosting,
   emulators, CI, preview channels).
2. **Stub API (0.5 day).** `/api/leads` rewrite points at a stub that validates against the
   real zod schemas [M1] and fakes success/failure — the front-end is built against the
   final contract from day one. Submissions on preview channels are flagged/discarded.
3. **Homeowner IA & content (4–5 days).** Remove all contractor content (painter pages, tab,
   CTAs); merge `/homeowners` into Home; new FAQ page; trust/social-proof sections;
   "what happens next" post-submission page. **Multi-step quote funnel** (zip + project type
   first, contact last; client-side state persistence; every step, error, validation, and
   success state designed and functional against the stub). Copy targets acquisition,
   retention, conversion per the rebrand brief.
4. **Three theme packs (4–5 days).** Directions validated against the client's brief first
   (working straw-men: Heritage Trade / Modern Estimate / Bold Local), then each built as
   token file + image set + layout variant flags on the identical codebase and content.
   Imagery licensing resolved per direction. Automated contrast checks on all three.
5. **Preview deploys (0.5 day).** `style-a` / `style-b` / `style-c` Hosting preview
   channels: unindexed, expiry-dated, shareable without auth, test-flagged submissions,
   test GA4 stream.

**Exit criteria:** three live preview URLs, each a complete homeowner-only site with a
working (stubbed) quote funnel including all functional states; zero hydration warnings;
contrast checks green on all three.

## Phase B — Client review & consolidation (1–2 weeks, client-paced)

1. Structured feedback round per style version (shared doc or annotated screenshots),
   logged in the repo.
2. One consolidation round: mix approved elements across versions into a final token set;
   redeploy the consolidated build to a single preview channel.
3. Written client approval of the final direction. Losing theme packs deleted from `main`;
   token architecture retained for future refreshes.

**Timebox note:** review drift here delays revenue-protecting backend fixes (see Risks).
Propose a review SLA to the client up front — e.g. feedback within 5 business days per
round, two rounds included.

**Exit criteria:** one approved design on a preview channel, sign-off in writing.

## Phase C — Backend, admin dashboard, notifications, single cutover (~2 weeks)

1. **Lead intake API (2 days).** Real Cloud Function replaces the stub — same contract.
   zod validation [M1]; App Check + per-IP rate limit + honeypot + size caps [H4]; all
   email/SMS/admin output escaped, headers CR/LF-stripped [H3]. JSON error middleware;
   real health endpoint (Firestore + queue checks) [M3].
2. **Persistence & notifications (2 days).** Firestore-first lead writes [H2]; Trigger
   Email extension (SPF/DKIM verified) with recipients from `settings/notifications` [H1];
   homeowner confirmation email; **Twilio SMS extension** on verified toll-free — one
   single-segment alert per configured number per quote request, spend guard + recipient
   management in admin (~$0.012/msg; est. $7–10/month).
3. **Admin dashboard (4–5 days).** Unlinked `/admin`, Google sign-in, `admin` claim.
   Lead inbox (filters, search, detail), status pipeline + notes with audit trail, metrics
   (leads/day, funnel drop-off per step, source breakdown, notification delivery health),
   CSV export, settings (email/SMS recipients, rate limits, SMS cap), resend actions.
4. **Analytics & SEO (1 day).** GA4 Consent Mode v2 live via the consent banner; funnel
   step events as conversions. Build-time robots/sitemap [L3]; canonical origin pinned
   [M2]; 301 map for retired contractor URLs staged in Hosting config.
5. **Tests & launch (2–3 days).** Emulator integration tests (validation, abuse controls,
   escaping, persistence-before-notification) [M5]; security-rules tests; Lighthouse ≥90
   gates. **Single cutover:** DNS to Firebase, 301s live, Search Console resubmission,
   end-to-end test lead (Firestore doc + email + SMS + GA4 event + admin inbox), GoDaddy
   rollback documented then retired.

**Exit criteria:** requirements.md Phase C acceptance met; audit H-findings closed; one
launch, no interim public states.

## Accepted trade-offs of this sequencing (from the re-sequencing decision)

- **Longer exposure of the current lead path.** The live GoDaddy site (email-only leads,
  no abuse controls, unescaped input) stays in production through Phases A and B. Not
  patchable in the interim (no deploy access to Airo). Mitigation: Phase B review SLA;
  Phase C starts the moment sign-off lands.
- **No conversion baseline.** The redesign launches unmeasured against the old design;
  GA4 history starts at cutover. Accepted: we'll know absolute funnel performance, not the
  delta.
- **Bigger-bang launch.** Design + content + infrastructure change at once; if metrics
  move post-launch, attribution across those factors is fuzzy. Mitigation: the funnel's
  per-step events give internal comparability from day one.

## Cross-cutting (unchanged from v1)

- **Environments:** emulator suite locally; preview channels for review; `live` = prod.
  CI: typecheck, lint, tests, build on every push; live deploys from main only.
- **Prereqs — needed at Phase A start:** Firebase Blaze plan, rebrand brief + photography /
  imagery-licensing decision, GA4 property. **Needed by Phase C start:** SMTP/SendGrid
  creds (+SPF/DKIM), Twilio account + toll-free verification (start verification early —
  it can take days), admin allowlist emails, DNS access.
- **Rough total:** ~5.5–7 weeks end-to-end, of which Phase B is the least controllable.
