# Marketing / SEO Assistant — Build Plan

A Claude-powered assistant, built into the admin dashboard, that **monitors** our
search + ads performance and **acts** on it (with the right guardrails). It reuses
what already exists: the service-account Search Console auth (`search-console.ts`),
the Claude fetch pattern (`content-studio.ts`), the scheduled-function pattern
(`news-schedule.ts`), and Firestore.

---

## What each system allows via API (verified)

| System | Read (monitor) | Write (act) | Notes |
| --- | --- | --- | --- |
| **Search Console** | Search Analytics (clicks/impressions/CTR/position by page & query); URL Inspection API (index status) — **2,000/day, 600/min** per site | **Sitemaps submit/delete only**; site management | No API to "Request Indexing" arbitrary pages |
| **Indexing API** | — | Notify crawl, but **JobPosting / BroadcastEvent only**, 200/day | Not usable for our city/guide pages (against ToS) |
| **Google Ads** | Full read: campaigns, Search Terms, keywords, spend, conversions, quality score | **Full write**: campaigns, keywords, negatives, budgets, bids, geo | Dev tokens **sunset 9 Sep 2026** — access now via the Cloud project's OAuth |
| **GA4 Data API** | Full read: traffic, conversions, sources | — | Rounds out monitoring |
| **Bing / IndexNow** | Bing Webmaster read | **IndexNow: push URLs for (re)crawl** | The one place programmatic index submission *is* allowed |

**The load-bearing constraint:** you cannot automate Google "Request Indexing."
The assistant's indexing levers are therefore (a) auto-regenerate + auto-submit
fresh sitemaps, and (b) IndexNow for Bing. Manual request-indexing stays a
human action for occasional priority pushes.

---

## Phase 1 — Monitor + briefing  ✅ scaffolded (`functions/src/seo-assistant.ts`)

Daily scheduled function `seoMonitor` (07:00 PT):
1. Pulls Search Console per-page + per-query performance (last 30 days).
2. Inspects index status of our priority URLs (URL Inspection API).
3. Writes a dated snapshot to Firestore `seoSnapshots/{YYYY-MM-DD}`.
4. Asks Claude for a `summary` + `flags[]` (concrete, page-specific actions).

**Setup (one-time):**
- `gcloud services enable searchconsole.googleapis.com --project red-brush`
  (Search Analytics + URL Inspection share this; reads likely already enabled
  for the news scout.)
- Confirm the functions' service account is a user on the Search Console
  property (Settings → Users and permissions). "Restricted" covers reads.
- Deploy: `firebase deploy --only functions:seoMonitor`.
- `ANTHROPIC_API_KEY` secret already exists (shared).

**Dashboard (next step, small):** add an "SEO" panel to the admin dashboard
(`admin-dashboard/`, there's already a `seo.css`) that reads the latest
`seoSnapshots` doc and renders `briefing.summary`, the `flags`, and a small
table of top pages/queries. No new backend — just reads Firestore.

**Firestore data contract — `seoSnapshots/{date}`:**
```
{
  generatedAt: ISO string,
  window: { start, end },
  topPages:   [{ keys:[url],   clicks, impressions, ctr, position }],
  topQueries: [{ keys:[query], clicks, impressions, ctr, position }],
  index:      [{ url, verdict, coverageState, indexingState, lastCrawlTime, googleCanonical, error? }],
  briefing:   { summary: string, flags: [{ severity, area, message, suggestedAction }] }
}
```

---

## Phase 2 — Google Ads read + recommendations

Add a scheduled pull of the **Search Terms report** + campaign/spend/conversion
metrics into Firestore, and have Claude cross-reference it with Search Console:
"this query converts in Ads but has no organic page → build that city/guide",
"this term is burning spend with no conversions → candidate negative keyword."
Output is **recommendations only** — nothing is changed.

**Setup:** Ads API now keys off the Cloud project's OAuth (dev token optional/
ignored post-sunset). Needs a one-time user-authorized OAuth consent for an Ads
manager account + the Ads customer ID. This is the heavier auth of the two.

## Phase 3 — Approved write-back

- **Safe to automate:** regenerate + submit sitemaps on publish (`submitSitemaps()`
  is already stubbed in `seo-assistant.ts`); ping IndexNow for Bing.
- **Human-approve, then execute:** Ads changes (add negative keyword, shift budget,
  pause a losing ad) and content publishing. Claude proposes → operator approves
  in the dashboard → a function calls the Ads / publishing API. Every change logged.
- **Content opportunity engine:** Claude picks the next city/guide to build from
  SC + Ads demand, drafts it via the existing `content-studio` pipeline, routes it
  to the normal approval + publish flow.

---

## Guardrails (design rules)

- **Monitoring is autonomous; anything that spends money or publishes is
  Claude-proposes / human-approves.** No exceptions for ad spend.
- Every write action writes an audit record (who/what/when, before/after).
- Respect API quotas (URL Inspection 2,000/day; batch; cache).
- Treat Claude output as a recommendation, not a command — validate shapes,
  never execute a spend/publish action straight from model output.
- Secrets stay in Secret Manager; service account scoped minimally (readonly
  except the explicit sitemap-submit path).
