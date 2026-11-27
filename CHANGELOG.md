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
