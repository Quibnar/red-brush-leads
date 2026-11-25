# Post Generator — setup & operating guide

A new admin dashboard page (**Marketing → Post Generator**) that pitches, designs, and publishes Pinterest posts. Claude pitches ideas and Nano Banana renders the images. The operator approves every step and decides where and when each post goes out.

## How it works

1. **Scout.** Runs every night at 4 AM Pacific, or on demand with **Scout now**. Claude reads:
   - lead counts by project type, city, service, timeline and budget
   - color and style words homeowners used in their requests
   - website landing pages and conversions
   - Pinterest trending home-decor keywords (once Pinterest is connected)
   - web search results
   - past approvals and rejections, plus the operator's guidance notes

   It then writes 3–5 pitches. Each pitch cites its "why now" evidence.
2. **Pitch decision.** The operator can **approve** a pitch, **reject** it with a reason (the scout reads rejection reasons), or **discuss** it with Claude to revise it. Pitch fields can also be edited by hand.
3. **Production.**
   - Nano Banana generates 1–4 room images, optionally matching up to 3 uploaded style references.
   - Claude scores each image: artifacts, stray text, and whether the walls match the palette.
   - The operator picks an image, chooses a template (palette card or headline over photo), adjusts the text and crop, then clicks **Approve final design**.
   - Paint names, codes and swatches are drawn by code, never by the AI, so they are always exactly what the pitch says.
4. **Where and when.**
   - **Where:** a Pinterest board (posted automatically) or Manual (download it and post it yourself).
   - **When:** any date and time. The first open day at the default posting time is suggested.
   - A two-week strip shows which days are filled.
5. **Publish and learn.**
   - A publisher checks every 10 minutes and posts anything due.
   - Each pin links to the site with `utm_campaign=post-generator&utm_content=<postId>`, so leads are counted per pin on the Posted tab.
   - Those counts feed the next scout run.

**Guardrails**
- Nothing posts without three approvals: the pitch, the final design, and the schedule.
- Claude receives only aggregate counts. Names, emails, phone numbers and lead descriptions never leave Firestore.
- Pins can only link to redbrushpainting.com.
- All actions require the admin claim.
- Pinterest tokens are stored in a Firestore doc that no client can read.

## Files

| Where | What |
|---|---|
| `admin-dashboard/post-generator.html` / `.js` / `.css` | The page |
| `admin-dashboard/pin-composer.js` | Canvas renderer for the 1000×1500 pin (two templates) |
| `admin-dashboard/sidebar.js` | Added the "Post Generator" menu item |
| `functions/src/post-generator.ts` | Callable `postGenerator` (every operator action), scheduled `postGeneratorScout` (nightly) and `postGeneratorPublisher` (every 10 min), `pinterestOAuth` callback |
| `functions/src/post-generator-lib.ts` | Pure logic: pitch schema, data digests (privacy), prompts, workflow rules |
| `functions/src/pinterest.ts` | Pinterest API v5 client (OAuth, boards, create pin, trends) |
| `functions/src/*.test.ts`, `functions/test/fake-admin.ts` | 40 tests, including a full pitch → posted flow |
| `firestore.rules`, `storage.rules`, `firestore.indexes.json` | New collections `generatedPosts`, `postGeneratorRuns` (read-only to the dashboard), `postReferences`; Storage `postGenerator/**`; one index for the publisher |
| `functions/.env.example` | New optional vars documented |

## One-time setup

1. **Gemini API key (Nano Banana).** Create a key at aistudio.google.com. Image generation needs a billing-enabled project. Then run, from `redbrush-app/redbrush-app`:
   ```
   firebase functions:secrets:set GEMINI_API_KEY
   ```
2. **Pinterest placeholder secret.** Deploy requires the secret to exist, so set it to `not-configured` until the Pinterest app exists:
   ```
   firebase functions:secrets:set PINTEREST_APP_SECRET
   ```
3. **(Optional) Claude web search.** Enable web search for your organization in the Claude Console. Without it, the scout still works from your own data and falls back automatically.
4. **Deploy the backend** from `redbrush-app/redbrush-app`:
   ```
   firebase deploy --only functions,firestore:rules,firestore:indexes,storage
   ```
   The new index can take a few minutes to build. The publisher logs an index error until it's ready.
5. **Deploy the dashboard** from `admin-dashboard`:
   ```
   firebase deploy --only hosting
   ```

## Connecting Pinterest (when ready)

1. At developers.pinterest.com, create an app connected to the Red Brush business account. Request API access; Pinterest reviews new apps.
2. In the app, add this redirect URI exactly (it's also shown on the Settings tab):
   `https://us-central1-red-brush.cloudfunctions.net/pinterestOAuth`
3. Put the app id in `functions/.env` as `PINTEREST_APP_ID=...`, set the real secret with `firebase functions:secrets:set PINTEREST_APP_SECRET`, then redeploy functions.
4. On Post Generator → **Settings**, click **Connect Pinterest account** and approve. Then pick a default board.

Until then, everything else works:
- Manual posts can be scheduled, downloaded and marked as posted.
- Pinterest posts can be scheduled but wait in the queue, labeled "not connected".

## Settings (on the page)

- Nightly scout on/off, pitches per night, and a pause threshold (the scout skips a night when too many pitches are waiting).
- **Guidance for the scout:** your taste and rules, read on every run.
- Image model (default `gemini-2.5-flash-image`; `gemini-3-pro-image-preview` for Nano Banana Pro), images per run, and default posting time.
- Style reference library (upload example pins).

## Known limits / next steps

- **Swatch colors are approximations:** hex values are Claude's best on-screen match. Check names and codes against the brand's site before approving. A verified paint-color table would remove this step.
- **"AI modified" label:** Pinterest labels AI images this way, and some home-decor users choose to see less AI content.
- **Manual posts don't send reminders:** they sit in the queue until you mark them posted.
- **No Pinterest metrics yet:** impressions, saves and clicks aren't pulled in. Lead attribution works now through the tracked links. Pulling pin analytics into the scout is the natural next step.
- **Run tests on Windows:** the functions tests (`npm test` in `functions`) must run from Windows, because `node_modules` there was installed for Windows.
- **Cost:** at one post a day, roughly $10–30 a month for Claude plus Nano Banana, depending on the model and images per run.
