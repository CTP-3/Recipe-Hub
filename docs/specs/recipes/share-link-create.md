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
- `apps/web/components/RecipeCreator.tsx` — choose, progress and result
  stages; clipboard detection; job resume.
- `apps/web/lib/tiktok-url.ts` — `extractTikTokUrl` / `extractTikTokUrlFrom`.
- `apps/web/components/RecipeDetail.tsx` — the result layout.
- Existing job APIs: `POST /api/recipes/jobs`, `GET /api/recipes/jobs/:id`
  (see [video-recipes.md](video-recipes.md)).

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
- While a job runs, a progress screen shows three steps — Fetching video,
  Transcribing, Building recipe — plus elapsed time. Fetching is active while
  the job is submitting or queued; Transcribing is active while the server
  reports processing; all steps complete when the recipe is ready.
- The user may leave Create while a job runs. The job id, its guest access
  token and its source type (never the link) are kept in `localStorage`;
  returning to Create resumes the progress screen and then continues as
  below.
  **Start over** stops watching the job and clears that record; the server
  job continues and re-submitting the same video reuses its result.
- When the job is ready, Create checks (`HEAD /recipe/:id`) whether the
  recipe page will show it to this visitor — signed-in owners and published
  recipes — and if so opens `/recipe/:id`. Otherwise (guests, whose recipe
  is reachable only with the access token a page visit cannot send) the
  result shows on Create: the recipe (see [cookbook.md](cookbook.md) for the
  layout) with **Save to cookbook** in a bar above the bottom navigation
  and — for link recipes — **Publish to Explore**. Saving or publishing while
  signed out goes through Google sign-in and returns to
  `/create?resumeSave=1`, which restores the recipe.
- Polling stops with an error after 20 minutes, after 5 consecutive failed
  status requests, or when the server reports the job failed or gone (404);
  each offers **Try again**.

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
| Submit a link, switch to Cookbook, return to Create | Progress screen resumes; the recipe appears when ready. |
| Signed out, tap Save to cookbook | Google sign-in, then `/create?resumeSave=1` shows the same recipe ready to save. |

## Verify
- `pnpm test` (includes `tests/tiktok-url.test.ts`), `pnpm typecheck`,
  `pnpm build`.
- With `pnpm dev` running, open
  `http://localhost:3000/create?url=https%3A%2F%2Fvm.tiktok.com%2F<code>%2F`,
  confirm, leave for Explore mid-way, return to Create and see the recipe.
- Open `/create?text=hello` and confirm the error plus paste field.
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
