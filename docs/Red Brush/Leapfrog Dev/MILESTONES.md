# Leapfrog-MVP Milestone Plan

One milestone at a time. Scope is expressed as requirement IDs from `docs/REQUIREMENTS.md`; decisions as D-IDs from `DECISIONS.md`. Never restate requirement text in milestone work — reference IDs.

**Every milestone closes with all three gates:**

1. **Deterministic gate** — lint, typecheck, unit, emulator/rules tests pass twice consecutively from clean install.
2. **Deployed gate** — milestone functionality smoke-tested against the live development project, not only emulators.
3. **Acceptance gate** — the milestone's acceptance tests (keyed to its requirement IDs) pass; results appended to `logs/`.

For M18-M28 repair and release-preparation milestones, each section below names the concrete deployed gate. A hosted runner may satisfy the deployed gate only for verification-tooling work; product and infrastructure behavior still requires the named staging or physical-device evidence. No gate may be reported as N/A.

## M00 — Environment, Toolchain, and Validation Harness

Scope: repo scaffold (apps/web, apps/mobile, functions, packages/contracts, packages/domain, infra, tests); D-101, D-102, D-103, D-104, D-115.
Environment checklist (every item verified before M00 closes — these stalled the reference build):

- Firebase dev project with Firestore AND Storage initialized; deny-by-default rules deployed to both.
- The processed-media bucket has no public read principal or public client rule. Before M21 media evidence, deployed checks confirm that the grant-validating media endpoint is the only public client delivery surface, denies missing or invalid grants before object access, and preserves private-bucket IAM (D-225).
- nodejs24 hello-function deployed and responding (D-101 gate).
- Production-style Functions package test passes: temp-dir `npm install --omit=dev` + import check with bundled workspace packages (D-102 gate).
- Stripe test-mode keys configured locally and in CI secrets; one mocked call verified. For staging, one Stripe test environment is selected and the deployed key, webhook and signing secret, connected account, and synthetic provider objects all belong to it; after rotation, payload-free metadata confirms every dependent function binds the newly enabled version, and read-only retrieval of the synthetic connected account succeeds before evidence testing. Before payout evidence, the active sandbox Connect destination must exactly match the deployed `payoutWebhookHttp` URI derived from the explicit certified project, preserve the governed scope and event set, and pass the cleaned-event signature route probe; the fixture preflight fails closed on any mismatch (D-140, D-222, D-236).
- Before M21 provider telemetry evidence, `leapfrog-gen2-stage-260712` is linked to a dedicated non-production GA4 property; payload-free checks confirm Analytics configuration for its registered web, Android, and iOS apps; ignored client configuration is regenerated after the link; and staging clients are rebuilt. Missing association or stale configuration fails closed. Production collection remains disabled and every D-224 privacy restriction remains binding (D-227).
- gcloud CLI available and authenticated.
- CI pipeline green on hosted runner (not only local equivalence).
- Emulator suite runs with port preflight/cleanup.

## M01 — Authentication and Account Initialization

Scope: IDN-01..07 + disabled-account lifecycle; D-001, D-002, D-003, D-015. *(Amended 2026-06-12 per DOC-DEFECTS #2 / D-135: IDN-08 moves to M02.)*
Notes: callable `ensureAccount` pattern; ownership Firestore rules; web + mobile auth shells; email verification flows (D-105 dependency for M02).
Deployed gate: live signup → ensureAccount → self-read → cross-read denial → logout on dev project.

## M02 — Web Onboarding and Payment Configuration

Scope: ONB-01..09, PORT-01 (profile/Stripe/payment/max-auth subset), IDN-08 (v1 rule per D-135: disable auth + mark `deleted`); D-005, D-016..D-020, D-105, D-113, D-135, D-219.
Deployed gate: full onboarding walk on dev project with Stripe test mode, including ONB-09 verification gate and backend-derived completion.

## M03 — Service Domain and Permissions

Scope: SVC-01 (excl. media), SVC-03..06, AUTH-01/02 for services; D-008, D-012.
Notes: schema, ownership rules, frozen-snapshot model, archive behavior. No media yet.

## M04 — Media Upload and Delivery

Scope: SVC-02, MED-01..04, FEED-07; D-007, D-111.
Deployed gate: one real video uploaded → transcoded → delivered through Cloud CDN (D-111 validation). Failure/retry states exercised.

## M05 — Feed, Search, Likes, and Network

Scope: FEED-01..06, NAV-01..03; D-009 (display), D-010.
Notes: chronological only; callable filtering per FEED-01; lazy media loading.

## M06 — Call State Machine (no media, no money)

Scope: CALL-03, CALL-04 (state only), CALL-06, CALL-08; SAFE-02 (call states).
Notes: deterministic state-machine tests for every legal and illegal transition; ring timeout (D-106); participant exclusivity.

## M07 — Stripe Call Authorization

Scope: CALL-01, CALL-02, CALL-05; D-004, D-113; LED-05 (idempotency for auth ops).
Deployed gate: live test-mode authorize → decline path → never-connected release.

## M08 — WebRTC Signaling and Connectivity

Scope: CALL-07; MOB-ENTRY-02 (camera/mic permissions); D-112, D-219.
Notes: signaling records + access rules; STUN config; managed TURN with per-call credentials; reconnection behavior; zero billing authority in this layer.

## M09 — Authoritative Metering and Cutoff

Scope: METER-01..07; D-006, D-108 (authorization side).
Notes: backend billable time; warnings; extension approval flow; graceful exhaustion ending; hard cap. Network-failure billing bound (METER-06) gets an explicit chaos test.

## M10 — Ledger, Settlement, and Receipts

Scope: LED-01..08, RATE-01, PORT-02; D-107, D-108 (settlement side).
Notes: immutable entries, compensating-entry mechanics, webhook verification + idempotent matching, multi-intent reconciliation per call, receipts, failed/disputed state recording.

## M11 — Ratings and Safety

Scope: RATE-02, RATE-03, SAFE-01, SAFE-05; D-009, D-109.
Notes: post-call-only rating enforcement; block semantics across feed/search/call/referral paths; report records persisted (admin review arrives in M14).

## M12 — Referrals

Scope: REF-01..06; D-011.
Notes: full handoff: settle current → new authorization → new call; frozen percentage; referral earning only after referred settlement.

## M13 — Provider Earnings and Withdrawals

Scope: PAY-01..04, PORT-01 (earnings/payout subset); D-019.
Notes: pending/available derivation, reservation, withdrawal flow, failed/returned recovery.

## M14 — Administration

Scope: ADM-01..16; D-110.
Notes: ordered last among feature milestones because refunds need M10, report queues need M11, payout holds need M13. Claim gating, audit log, refund/dispute/report/restriction/takedown/hold/re-drive capabilities, read-only inspection.
Deployed gate: admin claim granted via out-of-band script; full refund executed on a real test-mode settlement; audit records verified for every action exercised.

## M15 — Mobile Notifications and Lifecycle

Scope: MOB-ENTRY-03, CALL-04 (notification delivery), NOTIF-M15-01..05; D-104, D-202..D-204, D-219.
Notes: includes the bounded background-call spike (FCM / PushKit+CallKit) with approved fallback of foreground-only ringing. Spike outcome recorded in DECISIONS.md.

## M16 — Golden Path and Deployment

Scope: SCOPE §Boundary economic cycle, end to end; US §Canonical Cycle.
Notes: production-like environment; full cycle as one acceptance run — discover → authorize → connect → meter → extend once → settle → receipt → rate → create service → receive call → earn → withdraw — plus an admin refund of one settled charge. Web acceptance via Playwright; mobile E2E; monitoring and recovery docs.

## M17 — Security Authority and Idempotency Remediation

Scope: SAFE-04, LED-05, ADM-M11-04; D-207..D-211.
Notes: records the owner-ratified remediation that was completed before M17 was added to this plan. Acceptance is `HARD-T01..HARD-T08`; no assertion may be retired without an owner-approved governing-document change.
Deployed gate: committed staging evidence proves Stripe replay collapse for the covered money operations and the deployed callable inventory exposes no client settlement entry point.

## M18 — Deployment Validity and Reproducible Provisioning

Scope: SAFE-03, GP-M16-04; D-115, D-206; INT-005.
Notes: fail-closed invoker policy, explicit trigger regions, Firebase Hosting and SPA routing, generated-and-ignored environment templates, provisioning verification, and repository secret scanning. This milestone precedes M19 because deployment validity must be green before CI can enforce it.
Deployed gate: provision a fresh staging project through committed scripts, deploy the application, and verify hosting, health, authentication initialization, Firestore/Storage rules, function IAM, indexes, and event triggers from the verifier.
Acceptance gate: stable `DEPLOY-T##` tests cover every deploy-lint rule and verifier invariant; `pnpm run deploy:lint` reports zero findings.

## M19 — Hermetic Verification Harness

Scope: M00 environment checklist, GP-M16-04; D-102, D-115, D-218. No product behavior.
Notes: clean-clone fixture generation, local provider adapters, full M00..M17 matrix, configurable Playwright host/port with browser provisioning, Android/iOS export checks, and blocking CI. Hermetic suites must not call external providers or depend on untracked files.
Deployed gate: a clean hosted runner executes the same frozen-install, canon, lint, typecheck, build, unit, acceptance, Playwright, mobile-export, deploy-lint, and secret-scan matrix as the local clean-clone runner.
Acceptance gate: stable `HARNESS-T##` tests prove fixture lifecycle, external-call isolation, matrix completeness, host configuration, and both mobile export targets; the complete matrix passes twice consecutively from clean clones.

## M20 — Gen-2 Regression and Security Closure

Scope: IDN-01, IDN-05, IDN-M20-01..06, CALL-M05-11, MED-M08-03..06, NOTIF-M15-01..06, SAFE-04, LED-05; D-212, D-213, D-215..D-217, D-219..D-222.
Notes: acceptance tests land before code for earnings maturation and its sweep shim, transcode completion and stuck-media recovery, transactional-email callables, self-call denial, and foreground ring convergence. Every callable on a money/admin path receives the mandatory negative-authorization and idempotency coverage. Transactional-email acceptance covers D-220 collapse, quotas, retries, exact errors, generic reset behavior, and disclosure controls. Stripe environment convergence follows D-222; live fixtures, evidence sanitization, cleanup, and the M20/M21/M22 boundary follow D-221.
Deployed gate: after D-222 environment convergence, exercise each repaired server path and its duplicate/retry case against the explicit certified staging project under D-221; retain sanitized Firebase and applicable Stripe, Resend, Transcoder/Storage, and FCM evidence; and prove fixture cleanup. Authenticated simulator journeys and physical-device receipt remain M21 and M22 respectively.
Acceptance gate: every required `GEN2-T##` id exists as a distinct test and passes; M08 passes against D-215 with no weakened assertion.

## M21 — Web and Android Functional Client Readiness

Scope: IDN-01..07, ONB-01..09, PORT-01, MOB-ENTRY-01..03, MOB-01..06, MOB-M21-01..08, CALL-M05-01..11, MED-M08-05..06, MED-M21-01..02, NOTIF-M15-04..06, A11Y-M21-01..07, TEL-M21-01..06; D-214, D-215, D-217..D-219, D-223..D-231.
Notes: functional web and Android behavior plus the bounded discovery interaction required by D-226, before broader visual-system design. Includes web route authority, form/table semantics, observable loading/error states, bounded staging telemetry, private and cost-bounded mobile rendition playback, the full-viewport swipe feed, two-column poster search, notification lifecycle repair, SDK compatibility, and stable automation identifiers that remain distinct from accessible names. D-223 and A11Y-M21-01..07 define the accessibility implementation baseline and explicit third-party and media exclusions; D-228 defers complete manual TalkBack review to M25. D-224 and TEL-M21-01..06 define the telemetry provider, environment, payload, authority, failure, and evidence boundaries. D-225 and MED-M21-01 define private processed-media delivery and grant renewal. D-226, MOB-M21-01..08, and MED-M21-02 define discovery presentation, poster processing, and the recurring-cost boundary. Under D-231, every iOS-specific implementation and evidence obligation formerly in this milestone moves intact to M27 and is not an M21 result.
Deployed gate: After D-227 environment convergence, Playwright completes protected and public web journeys against staging with automated WCAG checks plus keyboard, focus, and accessibility-tree review; the Android emulator build completes the corresponding authenticated client journeys against staging with automatable semantic, focus, announcement, action, and traversal checks plus 200 percent text scaling verified. Complete manual TalkBack review is recorded as `DEFERRED-D228`, never as a pass, and is not an M21 completion gate. Processed-bucket IAM remains non-public; grant issuance and the media endpoint satisfy D-225; and sanitized Android evidence proves adaptive-header forwarding, MP4 fallback, one-renewal then announced failure, one-item vertical snap, complete feed actions, two-column private posters, one active source, no video requests for skipped or search-only items, bounded buffering, and on-demand pagination. Payload-free verification confirms web and Android Analytics configuration against staging; sanitized staging evidence confirms the required web, Android, and server telemetry without retaining identifiers, payload values, or user data. Automated checks and partial observations do not substitute for M25 manual closure.
Acceptance gate: stable `WEB-T##` and `MOBILE-T##` suites cover every repaired web and Android route/state contract, MOB-M21-01..08, the MED-M21-01..02 private-media, poster, request-budget, and fallback contracts, the automatable A11Y-M21 contract, and the TEL-M21 contract without broader visual-system assertions; the M08/M20 poster assertions are updated only as authorized by D-226. A committed sanitized manifest maps every in-scope web and Android route and screen to its automated accessibility, private-media, discovery-cost, and telemetry result and records complete manual TalkBack review only as `DEFERRED-D228`.

## M22 — Android Live Integration and Physical-Device Reverification

Scope: GP-M16-01..04 and the Android-applicable INT-001..INT-007 boundaries; D-206, D-218, D-221, D-222, D-223, D-228, D-231..D-236.
Notes: no new product behavior. Under D-232, D-233, the explicit owner-run execution interface in D-234, the one-write Monitoring probe in D-235, and the Stripe destination convergence gate in D-236, reverify Stripe replay, earnings maturation, two-principal WebRTC, one bounded upload-to-mobile private-playback path, transactional email, monitoring, push delivery, foreground/background/home/lock receipt, and token refresh on physical Android devices. Owner-executed synthetic fixtures use only `leapfrog-gen2-stage-260712` and the selected Stripe test environment. Physical-device limits are reported explicitly and never converted into a pass by proxy. D-228 assigns complete manual TalkBack review to M25. Every iOS physical-device boundary moves intact to M28.
Deployed gate: dated sanitized staging and provider evidence covers `LIVE-T01` through `LIVE-T09`; INT-002 Phase C and INT-003 run on two real Android devices across distinct network classes. M22 records no screen-reader pass or conformance claim.
Acceptance gate: stable `LIVE-T01` through `LIVE-T09` acceptance checks and a committed sanitized manifest map each live requirement to its exact build, environment class, artifact location, observed result, timestamp, and cleanup state. The manifest checker fails closed for a missing, duplicate, unsanitized, or non-passing required record.

## M23 — Android Pre-UI Cold Certification

Scope: all web and Android requirements and decisions touched by M18..M22, including D-228 and D-231. No implementation or remediation.
Notes: audit only committed, tagged blobs from a clean clone. Review governance, security, secrets, deployment validity, all automated gates, Android client journeys, and Android live evidence independently of the implementation runs. Confirm that manual TalkBack review is explicitly recorded as the mandatory M25 condition, not as a pass. iOS is recorded as transferred to M27-M28, not failed, passed, or silently excluded.
Deployed gate: repeat the M18, M21, and M22 deployed checks from the certification tag or verify immutable provider evidence where repetition would create an external effect.
Acceptance gate: `CERT-T##` covers every Android/web audit lane. The only final verdicts are `ANDROID PRE-UI READY` with M25 TalkBack closure recorded as mandatory before external Android user testing and zero other unresolved Android blockers, or `NOT READY` with exact failures and separately identified transferred iOS work.

## M24 — Android UI/UX and Release Hardening

Scope: the Android presentation and interaction surfaces already governed by M21, including D-223..D-228 and D-231. No new product semantics, provider, payment, media, telemetry, or server-authority behavior.
Notes: implement the approved Android visual system and production-quality interaction states across sign-in and recovery, onboarding, profile and settings, feed, search, network, service creation and management, service detail, call lifecycle, receipts, safety actions, and loading, empty, offline, error, and retry states. Preserve stable automation identifiers, accessible names, 200 percent text support, D-225 private delivery, D-226 request budgets, and D-224 telemetry privacy. Add explicit sign-out and session-management access where already required. Shared React Native work remains iOS-compatible, but iOS evidence waits for M27.
Deployed gate: the current Android staging build completes the full golden path on representative small and large Android viewports with no clipped or overlapping controls, with the full-viewport video feed and two-column poster search visually and behaviorally intact. Visual review covers light/dark system modes where supported, loading/error/offline recovery, keyboard and inset behavior, and foreground/background restoration without changing bounded media acquisition.
Acceptance gate: Android UI acceptance and screenshot checks map every governed screen and state to the approved design specification; existing M21 acceptance remains green with no weakened assertion.

## M25 — Android Post-UI Accessibility and Release Candidate

Scope: A11Y-M21-01..07 and Android-applicable GP-M16-01..04 and INT-001..INT-007 boundaries; D-223, D-228, D-231. No new product behavior.
Notes: run the D-228 manual closure on the current UI-stable Android release candidate. Historical partial TalkBack observations, pre-UI builds, and automated checks cannot substitute. Remediate findings before external testing. This milestone makes no full-product or legal conformance claim.
Deployed gate: current-build TalkBack traversal, focus, names, roles, states, values, announcements, actions, reading order, and 200 percent text usability pass on an API-supported emulator and representative physical Android device. The same signed release candidate repeats two-device cross-network calls, private video playback, payment test mode, notifications including home and lock screens, app lifecycle, token refresh, and cleanup.
Acceptance gate: a sanitized Android release-candidate manifest maps every required screen and integration to the exact build, device class, observed result, and timestamp; all M21-M24 deterministic gates remain green.

## M26 — Google Play Test-Group Release

Scope: Android packaging, signing, store metadata, privacy and data-safety declarations, tester access, and feedback operations for internal and closed testing; D-224, D-228, D-231. No production release.
Notes: before any upload, ratify the permanent Android application ID, verify the then-current Google Play target API requirement, establish owner-custodied upload signing and Play App Signing, version the release, and generate a signed Android App Bundle. Prepare accurate listing assets, support and privacy URLs, content rating, data-safety disclosures, tester instructions, rollback, monitoring, and feedback triage. Start with owner-controlled internal testing; use closed testing only after internal smoke evidence is green. Production collection remains disabled unless separately ratified.
Deployed gate: Google Play accepts the signed bundle into the authorized non-production track; allowlisted testers can install, update, authenticate, complete the golden path, receive notifications, play private video, and complete a two-principal call without a sideloaded build. Store warnings, pre-launch findings, and crashes are triaged before expanding the group.
Acceptance gate: a sanitized release manifest records immutable bundle identity and version, target API result, signing custody boundary, store-check results, tester cohort boundary, required policy artifacts, rollback procedure, and observed internal/closed-track smoke results. Owner approval is required for every track promotion.

## M27 — iOS Functional and Shared-UI Convergence

Scope: every iOS-specific implementation and simulator obligation transferred from M21, plus the shared UI stabilized in M24; D-218, D-223..D-227, D-231.
Notes: resume on a supported macOS/Xcode host. Converge the shared interface without regressing the Android release, regenerate current staging configuration, and retain the same privacy, private-media, discovery-cost, accessibility, and automation boundaries. Android evidence never substitutes for iOS.
Deployed gate: the native iOS staging build completes the M21 functional, private-media, discovery, telemetry, notification-lifecycle, and 200 percent text-scale simulator journeys, including adaptive authorization headers, MP4 fallback, renewal/failure behavior, and sanitized Analytics evidence.
Acceptance gate: the stable M21 suites pass for iOS applicability with a committed sanitized manifest; the full Android regression matrix remains green.

## M28 — iOS Physical, VoiceOver, and TestFlight Readiness

Scope: every iOS physical-device boundary transferred from M22, current-build VoiceOver closure under D-228, and owner-controlled TestFlight preparation; D-218, D-223, D-228, D-231. No App Store production release.
Notes: run on the current UI-stable iOS build and at least one physical iPhone, with a remote second principal permitted for cross-network call evidence. Store enrollment, certificates, profiles, signing custody, legal declarations, and tester enrollment remain owner-controlled.
Deployed gate: current-build VoiceOver review passes; physical iOS private media, calls across distinct networks, notification foreground/background/lock receipt, token refresh, lifecycle, and cleanup pass; and TestFlight accepts the signed build for an authorized non-production tester group.
Acceptance gate: a sanitized iOS release manifest maps the exact build to simulator, physical-device, VoiceOver, provider, and TestFlight results while retaining every secret and private identifier outside the repository.
