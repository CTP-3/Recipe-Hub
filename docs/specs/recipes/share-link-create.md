---
type: feature
---
# A TikTok link shared to Recipe Hub becomes a recipe

## Why
People find recipes in TikTok. Sharing a video straight to Recipe Hub — or
pasting its link — should be all it takes to get a written recipe, without
having to keep the tab open while transcription runs.

## Where it lives
- `apps/web/app/create/page.tsx` — reads share params and finds the link.
- `apps/web/components/RecipeCreator.tsx` — the choose stage, clipboard
  detection, the "still being made" link and `resumeSave` restore.
- `apps/web/app/create/processing/[jobId]/page.tsx`,
  `apps/web/components/create/JobProcessing.tsx` — the processing screen.
- `apps/web/components/create/GeneratedRecipeResult.tsx`,
  `apps/web/components/create/NotARecipe.tsx`,
  `apps/web/components/create/AlreadyMade.tsx`
  (`/create/already/[recipeId]`) — the result screens.
- `apps/web/lib/create-jobs.ts` — job types, polling limits, the resume
  record in `localStorage`.
- `apps/web/lib/tiktok-url.ts` — `extractTikTokUrl` / `extractTikTokUrlFrom`.
- `apps/web/components/RecipeDetail.tsx` — the result layout.
- Job APIs: `POST /api/recipes/jobs`, `GET /api/recipes/jobs/:id`,
  `POST /api/recipes/jobs/:id/cancel` (see [video-recipes.md](video-recipes.md)).

## Behavior
- `/create` is headed "Make a recipe" (Fraunces 34px). It shows a **TikTok
  link** field (52px, `type=url`) with a 52px **Paste** button that reads
  the clipboard, and a 54px emerald **Make recipe** button (always enabled;
  an empty or non-TikTok field shows an inline error), then "or" and a
  dashed **Upload a video** card that opens the file picker (MP4, MOV, WebM or M4V, at most
  25 MB); a chosen video shows a preview and **Make recipe from this
  video**. Below sit "How it works" (Fetch video, Transcribe, Build recipe)
  and a tip: in TikTok, tap Share and choose Recipe Hub. Both inputs submit
  to the existing `POST /api/recipes/jobs`; no new extraction endpoint
  exists.
- `extractTikTokUrl(text)` returns the first TikTok video link found anywhere
  in `text`, as an https URL, or null. It recognises full links
  (`tiktok.com/@user/video/<digits>`, `tiktok.com/video/<digits>`, with or
  without `www.`/`m.` and query strings), short links
  (`vm.tiktok.com/<code>`, `vt.tiktok.com/<code>`, `tiktok.com/t/<code>`),
  links with or without a scheme, and links inside a longer sentence; it
  drops trailing sentence punctuation and does not match look-alike hosts.
- `/create?url=&text=&title=` checks `url`, then `text`, then `title` for a
  TikTok link. If one is found, it is prefilled in the link field and a
  "Make a recipe from this link?" card shows it with **Make a recipe** and
  **Not now**; nothing starts until the user confirms. If something was shared but holds no TikTok link, a friendly
  error appears above the link field. Either way the query string is
  removed from the address bar on arrival.
- The paste field accepts a bare link or a whole shared message; the TikTok
  link inside it is used. Non-TikTok input shows an error and submits
  nothing.
- Clipboard: when Create opens and the browser already grants
  `clipboard-read` without a prompt, the clipboard is read once and a TikTok
  link on it is offered with the same confirm card. Otherwise nothing is
  read until the user taps **Paste**. If the clipboard has no
  TikTok link, or access is denied or unsupported, a short note says so and
  the field stays usable.
- **Create · already made.** When the server answers `already_made`
  (see [video-recipes.md](video-recipes.md)), Create goes to
  `/create/already/:recipeId` instead of processing: the heading "We
  already have this recipe", a line saying someone made it from this video
  before so it is ready now, a card with the recipe's cover, title and
  original creator, and an emerald **Open recipe** button to `/recipe/:id`
  (focused on arrival), plus **Make another** back to Create. Nothing is
  queued and no job is recorded. A guest who cannot open the recipe page is
  shown the recipe right there instead, as for a finished job. If the
  recipe was unpublished and the user has not saved it, the screen says the
  recipe is no longer available, with **Make another**.
- **Make recipe** submits the job, records it and goes to
  `/create/processing/:jobId` ("Making your recipe", no bottom navigation):
  the link card, a vertical stepper — Fetched video, Transcribing, Building
  recipe — "Usually under a minute" and a **Cancel** button. Fetching is
  active while the job is queued; Transcribing while the server reports
  processing; all steps complete when the recipe is ready.
- The processing page polls `GET /api/recipes/jobs/:id`, so a refresh, or
  leaving and coming back, resumes it. The job id, its guest access token
  and its source type (never the link) are kept in `localStorage`; while
  one is recorded, Create shows "A recipe is still being made" linking back
  to it.
- **Cancel** calls `POST /api/recipes/jobs/:id/cancel`, clears the record
  and returns to Create. The server marks the job failed and deletes its
  uploaded video; a job that already finished (404) just returns.
- When the job is ready, the processing page checks (`HEAD /recipe/:id`)
  whether the recipe page will show it to this visitor — signed-in owners
  and published recipes — and if so replaces itself with `/recipe/:id`.
  Otherwise (guests, whose recipe is reachable only with the access token a
  page visit cannot send) the recipe shows right there (layout in
  [cookbook.md](cookbook.md)) with **Save to cookbook** and **Add to list**
  — the only actions; there is no publish or regenerate control (admins
  regenerate from the recipe page; see [video-recipes.md](video-recipes.md)). Saving
  while signed out goes through Google sign-in and returns to
  `/create?resumeSave=1`, which restores the recipe. A submission that
  joined someone else's in-progress job shows the same processing screen.
- When the server reports the video is not a recipe, the page shows "This
  doesn't look like a recipe" with how many ingredients and steps were
  found and whether there was speech, plus **Try another link** and
  **Upload a different video**. There is no Save or Add to list control
  (see [video-recipes.md](video-recipes.md)).
- Polling stops with an error after 20 minutes, after 5 consecutive failed
  status requests, or when the server reports the job failed or gone (404);
  each shows the message with **Check again** and a way back to Create.

## Examples

| State / input | Behavior |
|---|---|
| `extractTikTokUrl("Look! https://vm.tiktok.com/ZMabc123/. #food")` | `https://vm.tiktok.com/ZMabc123/` |
| `extractTikTokUrl("vm.tiktok.com/ZMabc123")` | `https://vm.tiktok.com/ZMabc123` |
| `extractTikTokUrl("https://www.youtube.com/watch?v=…")` | `null` |
| `extractTikTokUrl("https://nottiktok.com/@a/video/1")` | `null` |
| `/create?text=Look%20https%3A%2F%2Fvm.tiktok.com%2FZMabc123%2F` | Confirm card with that link; address bar becomes `/create`. |
| `/create?text=hello` | "We couldn't find a TikTok link…" with the paste field open. |
| Tap Paste, permission denied | Note explains clipboard access isn't available; nothing else changes. |
| Submit a link | `/create/processing/<id>` with the stepper. |
| Submit a link someone already made into a recipe | `/create/already/<recipeId>`: "We already have this recipe", Open recipe. |
| Submit a link another user's job is processing now | `/create/processing/<thatJobId>`; the recipe arrives when it finishes. |
| Reload the processing page | Polling resumes; the recipe appears when ready. |
| Tap Cancel while processing | Back on Create; the job is failed server-side. |
| A cooking-ASMR video with no steps | "This doesn't look like a recipe", no save controls. |
| Signed out, tap Save to cookbook | Google sign-in, then `/create?resumeSave=1` shows the same recipe ready to save. |

## Verify
- `pnpm test` (includes `tests/tiktok-url.test.ts`), `pnpm typecheck`,
  `pnpm build`.
- With `pnpm dev` running, open
  `http://localhost:3000/create?url=https%3A%2F%2Fvm.tiktok.com%2F<code>%2F`,
  confirm, reload the processing page mid-way and see the recipe arrive;
  start another and Cancel it.
- Open `/create?text=hello` and confirm the error plus paste field.
- Submit a link that already has a recipe (its short and full form) and
  confirm the already-made screen; Tab reaches Open recipe and Make
  another.
- In Chrome, copy a TikTok share message, open `/create`, tap Paste from
  clipboard, allow the prompt, and confirm the offer appears; block the
  permission and confirm the denial note.
- Android share flow (needs HTTPS deploy): install the PWA from Chrome's menu,
  share a TikTok video, pick Recipe Hub, and confirm the offer card.

## Constraints & decisions
- The shared link is never logged or stored by the web app beyond what
  `POST /api/recipes/jobs` already does; the resume record stores only the
  job id, access token and source type.
- Share links need explicit confirmation so reopening a shared URL cannot
  start duplicate jobs by itself.
- Clipboard reads happen only with an existing grant or a user tap, because
  browsers prompt (or refuse) otherwise.
- The server reports only queued / processing / ready, so "Transcribing" and
  "Building recipe" cannot be told apart; Building completes with the job.
- Link submission accepts TikTok only, matching the existing Create flow.

## Out of scope
- How jobs are processed, deduplicated and published:
  [video-recipes.md](video-recipes.md).
- The PWA manifest and share target registration:
  [mobile-shell.md](../app/mobile-shell.md).
