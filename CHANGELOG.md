# Changelog

One version covers the whole monorepo: the homeowner site and Cloud Functions
(`redbrush-app/redbrush-app`), the admin dashboard (`admin-dashboard`) and the
painter portal (`painter-portal`). The current version is in `VERSION`.

Versioning follows [Semantic Versioning](https://semver.org/):

- **MAJOR** (2.0.0): a change that breaks something people or integrations rely
  on, such as the lead API contract, a URL scheme or a data model migration.
- **MINOR** (1.1.0): a new feature or channel that changes no existing behaviour.
- **PATCH** (1.0.1): bug fixes, security fixes, copy and config changes.

Releasing: update `VERSION`, the `version` in both `package.json` files and this
file; commit; tag `vX.Y.Z`; push with `--tags`; then deploy that tag.

## [Unreleased]

### Changed
- `leadWatch` (the "lead not contacted yet" email and Telegram alert) can be
  switched off without a deploy: set `settings/leadWatch.enabled` to `false`
  in Firestore. Resuming doesn't alert about leads that arrived while paused.

### Security
- Rate limits no longer trust the client-supplied first `X-Forwarded-For`
  entry. The visitor IP comes from Firebase Hosting's `Fastly-Client-IP`,
  backed by a limit on the connecting edge address that a caller can't forge
  (review H1).
- `/api/sms-optin`: hourly limits per visitor and per edge, a project-wide
  ceiling of 25 valid opt-ins a day (`OPTIN_DAILY_MAX`), and at most one
  confirmation text per number per 30 days. The immediate confirmation text
  described on /legal/sms-alerts is unchanged.
- `/api/leads`: added an edge backstop of 30 requests per 10 minutes
  (`EDGE_RATE_MAX`).

### Added
- `/api/health` reports `ipSource` (`fastly` behind Hosting, `edge` on a
  direct hit), so the rate-limit assumption can be checked after a deploy.

## [1.0.0] — 2026-11-27

First versioned release. It matches the production deployment reviewed on
2026-11-25 (see "Red Brush Lead System — Technical Review (Nov 2026)").

- Homeowner site at redbrushpainting.com: prerendered React, 30 city pages,
  multi-step quote funnel, first-party visitor journeys.
- Lead pipeline: website quote form and Meta Instant Form leads (webhook plus
  15-minute backup sweep) saved first, then painter match, team email,
  Telegram and staff SMS alerts, homeowner confirmation email, and an
  uncontacted-lead alarm.
- Phone line: Twilio IVR with rep forwarding and voicemail alerts.
- Painter portal at redbrushleads.com: sign-up, application, admin review.
- Admin dashboard at red-brush-admin.web.app: leads, analytics, painters,
  applications, news, Post Generator, SEO, alerts, users.
- Marketplace SSR pages, news blog with an approval-bound publishing timer.
- Twilio Account and Messaging Service SIDs moved from source into
  `functions/.env` (no behaviour change once deployed).
