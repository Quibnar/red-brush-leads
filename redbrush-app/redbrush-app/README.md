# Red Brush — Homeowner Site (Firebase Rebuild)

Phase A foundation: clean Vite + React + TypeScript codebase ported from the original,
homeowner-only IA, multi-step quote funnel, design-token theming, build-time prerender, and a
stubbed lead API. Backend (Firestore, email, SMS, admin dashboard) arrives in Phase C.

See `../rebuild-plan.md` and `../requirements.md` for the full plan and acceptance criteria.

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173  (dev server + /api/leads stub middleware)
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server with the `/api/leads` stub middleware |
| `npm run build` | Client build → SSR build → prerender all routes + sitemap/robots |
| `npm run preview` | Serve the built `dist/client` locally |
| `npm test` | Vitest unit tests |
| `npm run type-check` | `tsc --noEmit` |
| `npm run lint` | ESLint |

Preview/production must be served with directory-index resolution (Firebase Hosting
`cleanUrls`, or `npx serve dist/client`). A plain static server that returns the SPA
`index.html` for every path will serve the wrong prerendered page and cause a hydration
mismatch — Firebase Hosting handles this correctly.

## Architecture

- **Rendering:** every route in `src/lib/seo-routes.ts` is prerendered to static HTML by
  `scripts/prerender.mjs` (reuses `src/entry-server.tsx`). No runtime SSR server — Firebase
  Hosting serves `dist/client` directly. Client hydrates cleanly (zero #418 warnings).
- **Theming (`src/styles/tokens.css`):** all color/type/space/shadow/motion route through CSS
  custom properties mapped into Tailwind. A Phase-3 style version = one token file + one image
  set. Never hard-code visual values in components.
- **API contract (`src/shared/lead-schema.ts`):** the single zod schema shared by the client
  funnel, the dev stub (`vite.config.ts`), the preview stub (`src/lib/api-client.ts`), and —
  in Phase C — the real Cloud Function. Fixed contract (requirement G-11).
- **API mode:** set `VITE_API_MODE=stub` for preview channels (client-side validation, no
  network, no persistence). Unset → posts to `/api/leads` (dev middleware locally; Cloud
  Function after Phase C).
- **Analytics (`src/lib/analytics.ts`):** GA4 via gtag, injected by `CookieBanner` only after
  consent (Consent Mode v2). Set `VITE_GA4_MEASUREMENT_ID` per environment.

## Pages (homeowner-only IA)

Home · How It Works · Get Free Quotes (funnel) · FAQ · About · Thank-You (noindex) · legal.
The contractor pages (`/painters`, painter contact tab) are removed. The two contractor legal
pages remain reachable-but-unlinked (excluded from nav + sitemap) pending client confirmation.

## Phase A status

Done: foundation port, prerender + tokens, stub API with shared schema, homeowner IA + content,
multi-step funnel with all states (validation, reload-persistence, submitting, network-failure,
success), GA4 wiring, homeowner-only nav, sitemap/robots. Verified: typecheck clean, 10/10
routes prerender, 10 unit tests pass, headless funnel E2E passes, zero hydration errors.

**Paused (per client):** the three Phase-3 style versions await design direction. The token
architecture is ready to receive them.

## Not yet wired (Phase C)

Firebase project config (`.firebaserc`), Firestore, Cloud Functions, Trigger Email + Twilio
extensions, admin dashboard, App Check, production GA4 stream, 301 redirect map. The
`firebase.json` here covers Hosting only.
