# Red Brush — Backend & Infrastructure Audit

**Source:** `site-original/` (full codebase) · **Audited:** 2026-07-25
**Companion to:** `site-clone/README.md` (front-end capture notes)

---

## 1. What this codebase is

The project is an export of a **GoDaddy Airo–built site** (template name `v8-app-template`,
with Airo export plugins, media manifests, and platform shims throughout). It is a single
Node application that serves both the marketing site and its small API:

| Layer | Technology |
|---|---|
| Runtime | Node ≥ 22, Express 5 |
| Build | Vite 6 (dual build: client bundle + SSR server bundle) |
| UI | React 19, TypeScript 5.7, Tailwind CSS 3.4, shadcn/ui (Radix), react-router-dom 7 |
| Rendering | Full SSR in production — Express renders each route via `entry-server.tsx` and injects into an HTML template; client hydrates |
| State/forms | Plain `useState` + `fetch` (TanStack Query, react-hook-form, and zod are installed but **unused** by the real pages) |
| Tests | Vitest + Testing Library (server helpers are well-tested; API handlers are not) |

The live deployment sits **behind Cloudflare** on GoDaddy's Airo hosting (Traefik routing,
Nomad task containers). Cloudflare's email obfuscation rewriting the SSR HTML is what causes
the React #418 hydration warning we observed on the live site.

## 2. Linked services (external touchpoints)

1. **Airo email gateway** — `src/server/email.ts` POSTs JSON to `http://127.0.0.1:2525/api/email/send`,
   a loopback service that only exists inside GoDaddy's preview/publish containers. This is the
   **only delivery channel for leads**. ⚠️ It will not exist anywhere else — any re-host or rebuild
   must replace this with a real provider (SES, Postmark, Resend, SMTP, or a CRM webhook).
2. **Airo secrets** — `#airo/secrets` shim resolves `LEADS_RECIPIENT_EMAIL` and
   `CONTRACTORS_RECIPIENT_EMAIL` from the platform's injected config (falls back to env vars
   outside Airo). These two addresses are where all lead/application emails go.
3. **GoDaddy C2 "signals" analytics** — `CookieBanner.tsx` loads `scc-c2.min.js` from
   `img1.wsimg.com` only after the visitor accepts cookies (consent stored in
   `localStorage` under `c2_analytics_consent`). This is GoDaddy's own analytics; it goes away
   with the platform. Replace with GA4/Plausible/etc. in the rebuild.
4. **Google Fonts** — DM Sans + DM Serif Display at runtime.
5. **Cloudflare** — CDN/proxy in front of the live site (email obfuscation, caching).
6. **No database, no CRM, no payment, no auth.** `DATABASE_URL`/MySQL blocks in `env.example`
   are commented template scaffolding; a speculative `db/client` import in graceful shutdown
   never resolves. **Leads are never persisted — email is the only record.**

## 3. Functionality catalogue

### API (3 endpoints, all in `src/server/api/`)

- **POST `/api/leads`** — homeowner quote request. Requires firstName, lastName, phone, email,
  zipCode, projectType (timeline, budget, description optional). Builds a branded HTML email,
  sends to `LEADS_RECIPIENT_EMAIL` with `Reply-To` set to the submitter. Returns `{ok:true}`.
- **POST `/api/contractors`** — painter application. Requires name, businessName, phone, email,
  serviceArea (+ optional years, team size, lead goal, services[], notes). Same email pattern
  to `CONTRACTORS_RECIPIENT_EMAIL`.
- **GET `/api/health`** — static `{status:"ok"}` + timestamp (template boilerplate, no real checks).

A JSON error middleware wraps `/api` so failures return `{"error":"Internal server error"}`
rather than Express HTML pages.

### Server-rendered SEO machinery (in `entry.ts`)

- **Dynamic `/robots.txt`** — serves `Disallow: /` on platform/system hosts
  (`*.airoapp.ai`, localhost, etc.) and `Allow: /` + sitemap link on the real domain.
- **Dynamic `/sitemap.xml`** — generated from `src/lib/seo-routes.ts` (10 routes with
  priority/changefreq; `lastmod` hardcoded to 2026-06-23).
- **SSR pipeline** — template-marker replacement, 503 + shell fallback when render fails,
  immutable caching for hashed `/assets/`, `no-cache` for HTML, graceful SIGTERM shutdown,
  fail-fast boot checks. This part of the code is genuinely well-engineered.

### Dormant scaffolding (present, tested, but **never wired up**)

`llms-txt.ts` (an /llms.txt generator), `indexnow-key.ts` (IndexNow verification),
`adsense-manifest.ts` + `registerAdSenseTextRoutes` (ads.txt serving) are all exported but
never registered in the Express app. `site-meta.ts` (business name/summary for llms.txt) is
empty. Also unused: Lexical editor packages, rrweb-snapshot, html-to-image, TanStack Query,
react-hook-form, zod — template dependencies the pages never import.

## 4. Audit findings

### High priority

**H1 — Total platform lock-in on the lead path.** The email gateway (127.0.0.1:2525) and the
secrets shim are Airo-container-only. The moment this app runs anywhere else, form submissions
throw "email gateway unreachable" and every lead is lost. The rebuild's first backend task
should be a provider-agnostic `sendEmail` implementation plus the two recipient addresses as
ordinary environment variables.

**H2 — Leads have no persistence.** A lead exists only as an email in flight. Gateway hiccup,
mailbox rule, or spam filter = silently lost revenue, and there is no dataset for the rebrand's
marketing analytics. Recommendation: write every submission to a store first (Postgres table,
or directly into the CRM/GoHighLevel-style stack you already have access to), then send the
notification email as a side effect. This also gives you retry and an audit trail.

**H3 — Unescaped user input in email HTML.** Both handlers interpolate raw form fields into
the HTML email body and subject line. A submitter can inject arbitrary HTML/links into the
email your team reads (phishing vector) or newlines into the subject. Escape all interpolated
values (or build the email from a template with auto-escaping) and strip CR/LF from
header-bound fields.

**H4 — Zero abuse protection on public POST endpoints.** No rate limiting, no honeypot, no
CAPTCHA/Turnstile, no length caps (a 10 MB `description` becomes a 10 MB email). For a
lead-gen business this is the inbox-flooding / fake-lead vector. Minimum viable fix: body size
limit, per-IP rate limit, honeypot field; consider Cloudflare Turnstile since CF is already in
front.

### Medium priority

**M1 — Validation is presence-only.** `zod` is already a dependency; define schemas for both
endpoints (email format, phone format, zip format, enum for projectType/services, max lengths)
and share them with the front-end forms for consistent client+server validation.

**M2 — Sitemap origin depends on Host header when `PUBLIC_URL`/`SITE_URL` is unset**
(`trust proxy: true` + `req.hostname` fallback). Set `PUBLIC_URL=https://redbrushleads.com`
in production so robots/sitemap/canonicals can't be influenced by spoofed headers.

**M3 — Health check is decorative.** It returns "Hello World!" and checks nothing. If you keep
it for uptime monitoring, make it verify the email provider (and DB once added).

**M4 — Hydration mismatch (#418) in production.** Caused by Cloudflare rewriting emails inside
the SSR HTML. In the rebuild either disable CF email obfuscation, render emails via a
component (not plain text nodes), or use `mailto:` links assembled client-side.

**M5 — API handlers have no tests.** The template's infrastructure helpers are thoroughly
tested; the two endpoints that constitute the actual business logic have none. Easy win with
Vitest + supertest once validation is in place.

### Low priority / housekeeping

**L1 — Dead weight.** Airo export plugins, demo/dashboard layouts, ~10 unused dependencies
(Lexical suite, rrweb-snapshot, html-to-image…), stock README that misdescribes the stack
(claims React 18/Vite 5 and "SSR removed"). Strip during the rebuild for build speed and
clarity.

**L2 — Assets.** `public/assets/Red_Brush_Final_Logo.png` is **0 bytes** (broken); four logo
PNGs are 1.1–1.5 MB each. Pick the canonical rebrand logo, export optimized WebP/AVIF + SVG.

**L3 — SEO metadata upkeep.** `seo-routes.ts` `lastmod` values are hardcoded; `site-meta.ts`
is empty. If you want the dormant llms.txt/IndexNow features, wiring them up is ~10 lines each
in `entry.ts`; otherwise delete the modules.

## 5. What's worth keeping

The SSR/Express serving layer (fail-fast boot, fallback shell, cache headers, graceful
shutdown), the consent-gated analytics pattern in `CookieBanner`, the dynamic robots/sitemap
approach, the shadcn/Tailwind component system, and the per-route Helmet SEO blocks (canonical,
OG, Twitter, JSON-LD on every page) are all solid and can carry over to the rebrand largely
unchanged. The rebuild effort concentrates on: swap email transport (H1), add persistence
(H2), harden the two endpoints (H3, H4, M1), and de-Airo the tooling (L1).
