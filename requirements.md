# Red Brush Rebuild — Requirements Specification

**Version:** 2.0 (re-sequenced design-first) · **Date:** 2026-07-25
**Companions:** `rebuild-plan.md` v2 (approach & sequencing), `backend-audit.md` (findings H/M/L)
**Supersedes:** v1.0 (P1/P2/P3 phase IDs). Requirement substance carries over; IDs are
re-issued as A/B/C to match the new phases. Contractor-parity requirements from v1
(old P1-API-02, P2-BE-01) are dropped entirely — contractor functionality is never rebuilt.

**Conventions.** "Shall" = mandatory for phase acceptance; "should" = expected unless a
documented reason exists; "may" = optional. Audit references in brackets.

---

## 0. Global requirements (all phases)

- **G-01** The application shall be a Vite + React + TypeScript codebase ported from
  `site-original`, with all GoDaddy Airo scaffolding, unused template dependencies, and dead
  assets removed. [L1]
- **G-02** All public routes shall be pre-rendered to static HTML at build time (reusing the
  `entry-server.tsx` render path) and hydrate cleanly: zero hydration errors/warnings in the
  browser console on any route. [M4]
- **G-03** All hosting, data, functions, auth, and analytics shall run on the designated
  Firebase project. No runtime dependency on GoDaddy/Airo services shall remain at cutover. [H1]
- **G-04** Secrets (SMTP credentials, Twilio credentials) shall be stored in Firebase Secret
  Manager / extension config — never in the repository or client bundle.
- **G-05** Public web clients shall have no direct Firestore read/write access; all public
  data flow goes through the API function. Admin data access shall require the `admin`
  custom claim, enforced in security rules.
- **G-06** Performance: Lighthouse scores ≥ 90 (Performance, SEO, Best Practices,
  Accessibility) on the homepage and quote-funnel entry page, mobile emulation.
- **G-07** Accessibility: WCAG 2.1 AA on all public pages and the admin dashboard; contrast
  checks shall pass in every theme.
- **G-08** Analytics shall never load or set cookies before explicit consent; declining shall
  be as easy as accepting; consent state shall persist and be revocable. GA4 Consent Mode v2.
- **G-09** Every user-supplied string rendered into email HTML, SMS text, admin UI, or logs
  shall be escaped/sanitized for that context; CR/LF stripped from header-bound values. [H3]
- **G-10** CI shall run typecheck, lint, tests, and build on every push; live-channel deploys
  only from main.
- **G-11** The API contract (`POST /api/leads` request/response shape, shared zod schemas)
  shall be fixed in Phase A and unchanged through Phase C; the Phase A stub and the Phase C
  function implement the same contract. [M1]

---

## Phase A — Foundation, homeowner redesign, three style versions

### A1. Foundation

- **A-FND-01** New repository seeded from `site-original` per G-01, with the build-time
  prerender pipeline (G-02) operational before any page work begins.
- **A-FND-02** Design-token layer shall be installed before page work: CSS custom properties
  mapped into Tailwind covering palette, typography pair + scale, spacing/radius, shadows,
  motion durations/easings, and an imagery manifest (named image slots per section).
- **A-FND-03** A theme shall be exactly: one token file + one image set + optional layout
  variant flags. Component logic and content shall be identical across themes, enforced by
  building all themes from the same commit in CI.
- **A-FND-04** Firebase Hosting shall serve builds with hashed-asset immutable caching and
  `no-cache` HTML; `preview` and per-style channels shall exist; CI deploys them.
- **A-FND-05** The 0-byte logo shall be removed and the canonical rebrand logo exported as
  optimized SVG + WebP/AVIF; no raster brand asset over 200 KB ships. [L2]

### A2. Stub API

- **A-STB-01** `/api/leads` shall be served during Phases A–B by a stub implementing the
  G-11 contract: it validates with the real zod schemas (email/phone/zip formats, enums,
  max lengths), returns real 400 field-error shapes, and fakes success/failure modes for
  UI-state development.
- **A-STB-02** Stub submissions shall never persist personal data; preview-channel
  submissions are flagged test-only and discarded.

### A3. Homeowner-only IA & content

- **A-IA-01** All contractor-facing content shall be absent: no painter pages, painter
  contact tab, painter CTAs, or painter-addressed copy anywhere in the build.
- **A-IA-02** Public IA: Home (absorbing `/homeowners`), How It Works, About, Get Quotes
  (funnel), FAQ (new), post-submission "what happens next" page, legal pages.
- **A-IA-03** Client shall confirm disposition of `/legal/contractor-terms` and
  `/legal/lead-quality-standards` (default: keep reachable, unlinked).
- **A-IA-04** New conversion content shall include trust/social-proof (reviews,
  service-area proof, guarantee statement) and a homeowner FAQ.
- **A-IA-05** Copy and layout shall target homeowner acquisition, retention, and
  conversion per the client's rebrand brief; messaging reviewed against the brief before
  Phase B.

### A4. Quote funnel (front-end)

- **A-FUN-01** The quote form shall be a multi-step funnel: step 1 asks only zip +
  project type; contact details are the final step.
- **A-FUN-02** In-progress funnel state shall survive page reload via client-side
  persistence; nothing is sent server-side before final submission.
- **A-FUN-03** Every funnel state shall be designed and functional against the stub:
  per-field validation errors, step transitions, submission progress, success, and
  failure/retry — these states are part of what the client reviews in Phase B.
- **A-FUN-04** Funnel steps shall emit GA4 events (`funnel_step_1..n`,
  `funnel_complete`) — wired in Phase A, pointed at a test stream until cutover.

### A5. Three style versions

- **A-VER-01** Three complete theme packs shall be produced on the identical codebase and
  content (per A-FND-03), differing only in styling, layout presentation, and source
  imagery. Directions shall be validated against the rebrand brief before build.
- **A-VER-02** Imagery licensing shall be resolved per direction; license records kept in
  the repo.
- **A-VER-03** Each version shall deploy to a named preview channel (`style-a/b/c`):
  unindexed (noindex + robots-disallow on preview hosts), expiry-dated, shareable without
  authentication.
- **A-VER-04** Preview builds shall use the test GA4 stream and stub-only submissions
  (A-STB-02); no production data or analytics can be touched from a preview URL.

### Phase A acceptance

Three preview URLs each present the complete homeowner-only site with all funnel states
working against the stub; zero hydration warnings on any route in any theme; contrast
checks green in CI for all three; G-06 Lighthouse gates met on at least the lead theme.

---

## Phase B — Client review & consolidation

- **B-REV-01** A structured feedback round shall be run per style version; feedback logged
  in the repository (shared doc reference or issue set).
- **B-REV-02** A review SLA shall be proposed to the client at Phase B start (suggested:
  feedback within 5 business days per round; two rounds included) — accepted terms
  recorded.
- **B-REV-03** One consolidation round may mix approved elements across versions into a
  final token set; the consolidated build shall redeploy to a single preview channel for
  final confirmation.
- **B-REV-04** Client approval of the final direction shall be captured in writing before
  Phase C begins.
- **B-REV-05** On approval: losing theme packs removed from `main`; the token architecture
  and imagery manifest are retained; preview style channels retired.

### Phase B acceptance

Written sign-off on one consolidated design, live on a preview channel, with the repo
reduced to a single active theme.

---

## Phase C — Backend, admin dashboard, notifications, cutover

### C1. Lead intake API (replaces stub; same G-11 contract)

- **C-API-01** `POST /api/leads` implemented in the "api" Cloud Function; success response
  remains `{ ok: true }`.
- **C-API-02** Server-side validation with the shared zod schemas; invalid requests get
  400 with field-level errors identical in shape to the stub's. [M1]
- **C-API-03** Abuse controls, all mandatory [H4]: (a) App Check (reCAPTCHA) token
  verification; (b) per-IP rate limit (default 5 submissions / 10 min, configurable);
  (c) hidden honeypot — silently accepted-and-discarded; (d) 16 KB body cap + per-field
  length caps.
- **C-API-04** `GET /api/health` shall verify Firestore reachability and report mail/SMS
  queue depth and last-delivery status; unhealthy → 503. [M3]
- **C-API-05** API errors shall always return JSON; internals logged to Cloud Logging with
  stack + request context, never leaked to clients.

### C2. Persistence

- **C-DATA-01** Every valid submission shall persist to `leads/{id}` **before** any
  notification is attempted; notification failure shall never lose a lead. [H2]
- **C-DATA-02** Lead docs shall carry all form fields, `status`
  (`new|contacted|quoted|won|lost`, default `new`), `notes[]` ({author, ts, text}),
  `source` (landing page + UTM), `createdAt` (server timestamp), `consentTimestamp`, and
  spam `flags` (honeypot/rate-limit hits).
- **C-DATA-03** Notification recipients shall live in `settings/notifications`
  (`emailTo[]`, `smsTo[]` in E.164), each independently manageable from the admin UI. [H1]
- **C-DATA-04** Firestore indexes shall support admin queries (status+createdAt, date
  range, projectType); rules tests prove public deny-all and admin-only access.

### C3. Email notifications

- **C-MAIL-01** Trigger Email extension configured with client SMTP/SendGrid credentials;
  SPF + DKIM verified on the sending domain before cutover.
- **C-MAIL-02** One `mail/{id}` doc per configured recipient per lead, HTML template with
  all user content escaped [H3], `Reply-To` = submitter.
- **C-MAIL-03** Homeowner confirmation email on submission (expectation-setting content).
- **C-MAIL-04** Optional status-driven homeowner follow-ups (`contacted`, `quoted`), each
  template enable/disable-able in settings; non-transactional messages include an
  unsubscribe mechanism honored via a suppression list checked before enqueue.
- **C-MAIL-05** Delivery state (delivered/bounced/errored, retries) visible per
  notification in the dashboard, with a manual resend action.

### C4. SMS alerts

- **C-SMS-01** "Send Messages with Twilio" extension configured with a **verified
  toll-free number** (no 10DLC campaign registration).
- **C-SMS-02** One SMS message doc per number in `smsTo[]` per homeowner quote request.
- **C-SMS-03** SMS body single-segment where possible (≤160 GSM-7): name, zip, project
  type, short link to the lead in the admin dashboard; no raw free-text; sanitized. [G-09]
- **C-SMS-04** SMS recipients add/remove/pause-able from the dashboard without redeploy;
  E.164 validated at entry.
- **C-SMS-05** SMS delivery state recorded and surfaced; SMS failure shall not affect
  email delivery or the API response.
- **C-SMS-06** Monthly SMS spend guard: current-month count in dashboard; configurable
  soft cap (default 2,000/mo) triggers admin banner + alert email.

### C5. Admin dashboard

- **C-ADM-01** Served at `/admin`: unlinked, `noindex`, excluded from sitemap; Hosting
  rewrite to the admin SPA entry.
- **C-ADM-02** Sign-in via Firebase Auth Google provider only; authorization via
  `admin: true` custom claim; non-claim users get an access-denied screen with no data
  fetched. Claim grant/revoke scriptable (documented CLI or admin-restricted callable).
- **C-ADM-03** Lead inbox: paginated, filters (status, date range, project type), text
  search (name/email/phone/zip), new-lead indicator, full detail view.
- **C-ADM-04** Pipeline: status transitions with author attribution; timestamped notes;
  append-only audit trail.
- **C-ADM-05** Metrics: leads/day (30/90-day), status funnel counts, **funnel step
  drop-off** (from A-FUN-04 events), source/UTM breakdown, notification delivery health
  (email + SMS).
- **C-ADM-06** CSV export of the current filtered set.
- **C-ADM-07** Settings: email recipients, SMS recipients, follow-up template toggles,
  rate-limit knobs, SMS cap.
- **C-ADM-08** Admin reads/writes via authenticated Firestore governed by rules; no
  privileged browser-side bypass.

### C6. Analytics, SEO, cutover

- **C-SEO-01** Build-time `robots.txt` + `sitemap.xml` from the route registry; lastmod
  from content change dates. [L3]
- **C-SEO-02** Per-page meta/OG/Twitter/JSON-LD complete for the new IA; plain-text email
  addresses (no obfuscation). [M4]
- **C-SEO-03** 301 redirects (Hosting config) from every retired URL — `/painters`,
  `/homeowners`, `/contact?tab=painter`, and any removed legal pages — to nearest
  homeowner equivalents; live at cutover; Search Console resubmission after cutover.
- **C-SEO-04** Canonical origin pinned in config; `www`/apex single canonical host with
  301. [M2]
- **C-AN-01** GA4 production stream live at cutover under Consent Mode v2; funnel events
  (A-FUN-04) and `form_success` marked as conversions.

### C7. Quality & launch

- **C-QA-01** Emulator integration tests: happy path, each validation failure class,
  honeypot, rate limit, escaping (HTML in every field), persistence-before-notification
  ordering. [M5]
- **C-QA-02** Security-rules unit tests: anonymous, authenticated non-admin, admin.
- **C-QA-03** Lighthouse gates (G-06) on the approved theme before cutover.
- **C-QA-04** Launch runbook: DNS cutover steps, rollback plan (GoDaddy re-point,
  documented then retired), post-launch checks.
- **C-QA-05** End-to-end production test lead after cutover: Firestore doc + email to all
  recipients + SMS to all numbers + GA4 conversion (consented) + admin inbox entry, all
  within 60 seconds.

### Phase C acceptance

C-QA-05 passes on production; all audit H-findings closed; contractor URLs 301 correctly;
one public launch with no interim states.

---

## Traceability: audit findings → requirements (v2 IDs)

| Finding | Requirement(s) |
|---|---|
| H1 platform lock-in | G-03, C-DATA-03, C-MAIL-01 |
| H2 no persistence | C-DATA-01, C-DATA-02 |
| H3 unescaped input | G-09, C-MAIL-02, C-SMS-03 |
| H4 no abuse controls | C-API-03 |
| M1 validation | G-11, A-STB-01, C-API-02 |
| M2 host-header origin | C-SEO-04 |
| M3 decorative health | C-API-04 |
| M4 hydration mismatch | G-02, C-SEO-02 |
| M5 untested handlers | C-QA-01, C-QA-02 |
| L1 dead weight | G-01, A-FND-01 |
| L2 broken/heavy assets | A-FND-05 |
| L3 SEO upkeep | C-SEO-01 |

## Accepted risks of this sequencing (recorded from the re-sequencing decision)

1. Current GoDaddy lead path (email-only, unprotected) remains live through Phases A–B;
   not patchable in the interim. Mitigated by B-REV-02 review SLA.
2. No pre-redesign conversion baseline; GA4 history begins at cutover.
3. Single big-bang launch: design/content/infrastructure change together; post-launch
   metric attribution across those factors is limited to funnel-internal comparisons.
