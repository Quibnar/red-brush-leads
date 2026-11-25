# Red Brush — Marketing Dashboard

A two-page photo selection tool for reviewing stock photo candidates with the client.

## Pages

- **proposals.html** — every candidate photo, grouped by theme. Each card has a checkbox;
  checking it adds the photo to the Selections page. Unchecking removes it.
- **selections.html** — a stark, images-only grid of every currently-checked photo.

Both pages share a nav bar and a budget bar (estimated licensing cost of all currently
selected *paid* photos). Selection state is stored in the browser's `localStorage`, so it
persists across page loads/reloads on the same machine/browser, and stays in sync between
the two pages automatically.

> Note: since state lives in `localStorage`, selections are local to whichever browser
> opens the site. If the client reviews on a different computer/browser, their picks won't
> automatically appear on yours. If you need selections to be shared across
> people/devices, that would require a small backend (e.g. a shared JSON file or a
> lightweight database) — flag it if that becomes a requirement.

## Adding more candidate photos

All photo data lives in **data.js** as a single `PHOTOS` array. To add more candidates for
a future round, append new objects in the same shape:

```js
{
  "id": "img_uniqueid123",       // any unique string; a short hash of the source URL works well
  "category": "Freshly painted home interiors",  // must match one of the categories in CATEGORY_ORDER (app.js)
  "title": "Short description of the photo",
  "pageUrl": "https://...",      // link to the source listing page
  "thumbUrl": "https://...",     // a direct, hotlinkable preview image URL (or a local path under images/)
  "source": "Shutterstock",
  "license": "paid",             // free-text license note shown in the UI
  "isFree": false,               // drives the Free/Paid badge and whether it counts toward the budget
  "price": 14.5,                 // estimated single-image license cost in USD (ignored if isFree is true)
  "defaultSelected": false       // true = pre-checked (already "selected"); false = new/unreviewed
}
```

New items default to **unchecked** (`defaultSelected: false`) so the client can review and
check off winners without your existing picks being disturbed.

## The `images/` folder

`images/placeholder.jpg` is a local fallback graphic. Every `<img>` tag has an `onerror`
handler that swaps to this file if a hotlinked preview fails to load (e.g. a source site
blocks hotlinking, takes an image down, or the link goes stale). One photo in the current
set (an iStock image that 403s on automated fetches) points directly at this placeholder
since no working hotlink could be found for it — swap in a real screenshot/export of that
photo here if you obtain one, keeping the filename `images/placeholder.jpg`, or add a new
file and update that item's `thumbUrl` in `data.js`.

## Estimated pricing

Per-image prices in `data.js` are **estimates** based on each source's typical single-image
/ smallest-pack standard-license price (not a subscription rate), researched at build time:

| Source          | Est. price/image |
|------------------|------------------|
| Shutterstock      | $14.50 |
| Adobe Stock       | $79.99 |
| Dreamstime        | $4.37  |
| Depositphotos     | $2.99  |
| iStock            | $12.00 |
| Freepik (premium) | $9.99  |
| Unsplash+         | $12.00 |
| Unsplash / Pexels / Pixabay / StockSnap / Freepik (free tier) | $0 |

These are planning estimates, not quotes — confirm the actual price on each source's page
before purchasing, since it can vary by image size/resolution and current promotions.

## Running locally

These are static files — no build step. Open `proposals.html` directly in a browser, or
serve the folder with any static server, e.g.:

```
npx serve .
```
