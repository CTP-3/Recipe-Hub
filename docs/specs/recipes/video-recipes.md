---
type: feature
---
# Each video becomes one shared recipe, published to Explore automatically

## Why
People should be able to turn a supported cooking video into a recipe once,
for everyone: the same video is never processed twice, every real recipe
lands on Explore with credit to its original creator, and people keep what
they want in their own cookbooks and shopping lists.

## Where it lives
- `apps/web/app/api/recipes/` — source normalization, job submission/status,
  created-recipe listing, bookmarks, admin unpublishing, and public recipe
  reads.
- `apps/web/components/RecipeCreator.tsx`,
  `apps/web/components/create/` — link-first submission, the processing
  screen (polling, cancel), the result and not-a-recipe screens.
- `apps/web/components/explore/ExploreFeed.tsx`,
  `apps/web/components/cookbook/Cookbook.tsx`, and
  `apps/web/app/recipe/[id]/page.tsx` — published Explore cards, saved
  recipes, recipe details, the admin controls (Unpublish, Change cover
  image, Edit recipe).
- `apps/web/app/api/admin/recipes/[id]/` — admin routes: `unpublish`
  (POST), `cover` (POST), `regenerate` (POST to start, GET for progress),
  and the recipe itself (PUT, edit).
- `apps/web/components/admin/RegenerateRecipeButton.tsx` — the admin
  Regenerate from video control.
- `apps/worker/src/index.ts` — runs regenerations through the same
  `recipe.extraction` job as new recipes.
- `apps/web/app/recipe/[id]/edit/page.tsx`,
  `apps/web/components/admin/RecipeEditForm.tsx`,
  `apps/web/components/admin/ChangeCoverButton.tsx` — the admin edit page
  and cover control.
- `packages/domain/src/admin.ts` — `isAdmin(email)` from `ADMIN_EMAILS`.
- `packages/domain/src/recipe-edit.ts` — `recipeEditSchema` (the edit body)
  and `updateGeneratedRecipeContent`; `apps/web/lib/image-type.ts` —
  image type from magic bytes.
- Tests: `tests/admin-cover-route.test.ts`, `tests/admin-recipe-edit.test.ts`,
  `tests/admin-recipe-edit-page.test.tsx`.
- `packages/domain/src/recipe-validity.ts` — `RECIPE_MINIMUMS`,
  `NOT_A_RECIPE`, `isRealRecipe`.
- `apps/worker/src/index.ts` — idempotent extraction and cover storage jobs.
- `packages/domain/src/` — URL/source validation, cache, ownership, bookmark,
  and publication queries.
- `packages/services/src/` — extraction-service and blob-storage adapters.
- `packages/db/prisma/schema.prisma` and append-only SQL migrations — source,
  generated recipe, and bookmark relationships.
- `services/recipe-extraction/` — bounded video-frame extraction.

## Behavior
- The Create form accepts TikTok links only; the parser and API also handle
  YouTube and Instagram.
- One shared URL parser validates the browser submission, source
  normalization, and provider dispatch. YouTube watch, Shorts, and `youtu.be`
  links; TikTok video and short/share links; and Instagram Reel links are
  normalized to platform-specific stable video identifiers before hashing.
  TikTok short redirects are manually followed for at most five hops and only
  over HTTPS to allowlisted TikTok hosts. Irrelevant tracking parameters do
  not affect identity. Uploaded files use a separate SHA-256 over their bytes
  and cannot collide with link identities.
- **One recipe per video.** Each source is identified by a SHA-256 hash,
  stored in `VideoSource.sourceHash` under a UNIQUE index. For a link the
  hash is over the canonical identity: short links (`vm.`/`vt.tiktok.com`,
  `tiktok.com/t/`) resolved, tracking parameters dropped, the platform and
  its video id extracted. For an upload it is over the file's bytes. The
  hash is the same for every user; there are no per-user copies of a
  source.
- **Submitting a known source** (`POST /api/recipes/jobs`) never processes
  it again:
  - a ready recipe → `{ status: "already_made", recipeId }`; the client
    shows the "We already have this recipe" screen (see
    [share-link-create.md](share-link-create.md)) and opens that recipe;
  - a queued or processing job → that job's id; the user is attached to it
    and polls it like their own (a guest gets an access token for it);
  - a source judged not a recipe → the stored `not_a_recipe` result with its
    counts, without reprocessing;
  - a source that failed for a transient reason (timeout, provider or
    worker error, cancelled, stale) is not a cache hit: it is queued again.
- Concurrent submissions of the same new source converge on one row
  through the unique index.
- Link extraction is submitted as a queue job. The web app returns a job ID
  and polls its status; the Vercel request does not remain open during
  Panoscribe or Classroom AI work. Duplicate submissions reuse the ready
  recipe or existing in-progress job. Failed and incomplete jobs are not cache
  hits and can be retried explicitly.
- The video-inspection adapter dispatches YouTube, TikTok, and Instagram
  links to their respective Social Media Video Downloader API endpoints; it
  never sends other platforms to the TikTok endpoint. The extraction service
  accepts only the provider's fixed HTTPS proxy host and `/rproxy/` path, then
  sends the downloaded video through the same Panoscribe and Classroom AI
  pipeline.
- Link sources retain the canonical platform, video URL, video ID, and
  available creator username, display name, and profile URL. TikTok and
  YouTube public oEmbed endpoints provide metadata where available; Instagram
  reuses metadata from the existing inspection provider. Provider profile URLs
  are validated against the platform's HTTPS host and profile path. Metadata
  failures do not block recipe generation, and unknown creator details are
  never inferred from the Recipe Hub account or recipe text.
- Explore cards and generated/saved recipe details identify the original
  video creator separately from the Recipe Hub contributor and link to the
  canonical original video. They show “Original creator unavailable” when
  profile metadata is absent and include a copyright attribution disclaimer.
  Saving, publishing and deduplication do not overwrite source
  attribution. Uploaded videos have no known creator and show "Original
  creator unavailable". Existing TikTok source records can be enriched with
  `pnpm exec tsx scripts/backfill-tiktok-attribution.ts`; this only requests
  public metadata and updates missing source fields, without re-extracting
  recipes.
- Recipe JSON preserves servings, times, ingredient quantities and estimates,
  spoken wording, notes, instructions, tips, transcript, OCR, and source
  metadata. A multi-part recipe (dough, filling, icing) keeps flat
  `ingredients` and `instructions` lists in which each row may carry a
  `section` name (1–100 characters); rows without one belong to no section.
  Recipes stored before sections existed have no `section` fields and are
  read unchanged; no migration is needed. Extraction validation, the `summarize`-then-`generate` fallback,
  and the compact retry for answers cut off by the output limit are described
  in `docs/specs/media/video-inspection.md`.
- The cover aims to show the finished dish, which cooking videos usually
  show at the very start and the very end. Using the installed FFmpeg
  runtime, one frame is taken 92% of the way through and one 10% in (at most
  1 second in); the larger JPEG — the more detailed picture, not a fade or
  title card — becomes the cover. If neither frame is usable, the middle of
  the video is tried. It is stored as a blob in the existing Azure Blob
  Storage/Azurite seam; PostgreSQL stores the blob key, never image bytes.
  Classroom AI is not treated as an image generator. If frame extraction or
  blob upload fails, or a stored image later becomes unavailable, recipe
  details show a compact “Cover image unavailable” fallback without a broken
  image icon or an unrelated recipe image.
- A private guest-generated cover may be read with the same validated,
  source-scoped access token used to poll its extraction job. Authenticated
  owners, saved users, and public readers continue to use their existing
  authorization paths.
- **Publishing is automatic.** When processing finishes with a recipe that
  passes validation (`isRealRecipe`: at least one ingredient and one step),
  the worker stores it as `PUBLIC` in the same transaction; there is no
  publish or unpublish control for users and no `POST
  /api/recipes/published/:id` for them. Links and uploads are treated the
  same. Only the recipe text and the cover frame are published — the
  uploaded video file is never published, served or kept (see "Uploaded
  videos are temporary").
- **Publish rate limit.** Each account (or guest, by IP) can add at most
  `RATE_LIMIT_NEW_RECIPES` (20) new recipes per 24 hours. Over it,
  `POST /api/recipes/jobs` for a source that is not already known returns
  429 `RATE_LIMITED` with `Retry-After`; known sources (already made, in
  progress) are still answered.
- **Admin unpublish.** Admins are the accounts whose email is listed in
  `ADMIN_EMAILS` (comma-separated, server-only). On any recipe page an admin
  sees **Unpublish from Explore**, which calls
  `POST /api/admin/recipes/:id/unpublish` (204). The recipe is set back to
  `PRIVATE`: it leaves Explore and public reads (404), stays readable to its
  contributor and users who saved it, and a later submission of the same video returns it
  as already made rather than reprocessing or republishing it. Non-admins
  get 404 from the admin route.
- **Admins can open any recipe.** `/recipe/:id` checks the session's admin
  status on the server; an admin can open a recipe of any visibility, and an
  unpublished one shows a note above the admin controls: "Unpublished — not
  on Explore. Only admins, its contributor and people who saved it can open
  it." Everyone else keeps the existing rule (published, or contributed, or
  saved; otherwise the not-found page). When an admin submits the link of an
  unpublished recipe on Create, the `available: false` answer also carries
  `adminRecipeId`, and the screen adds an **Open recipe (admin)** link to
  `/recipe/:id`; for anyone else the answer is unchanged and carries no id.
- **Admin: change cover image.** `POST /api/admin/recipes/:id/cover` takes
  multipart form data with one `image` file. Checks, in order: not an admin
  → 404 (whatever the body); no such recipe (any visibility) → 404; no
  `image` file or an empty one → 400 `INVALID_REQUEST`; over 5 MB → 413
  `FILE_TOO_LARGE`; first bytes not a JPEG (`FF D8 FF`), PNG
  (`89 50 4E 47 0D 0A 1A 0A`) or WebP (`RIFF` … `WEBP`) → 400
  `UNSUPPORTED_MEDIA_TYPE`, whatever the file name or declared type says.
  A valid image is stored through the blob seam (`uploadAttachment`) as
  `<recipeId>/cover-<timestamp>.<jpg|png|webp>` with the content type taken
  from the magic bytes; the recipe's `coverImageKey` is set to it (which
  moves `updatedAt`), then the old cover blob is deleted, best effort; 204.
  Storage failing → 503 `STORAGE_UNAVAILABLE` and the recipe is unchanged.
  On the recipe page an admin sees **Change cover image** next to
  Unpublish: it opens the file picker (JPEG, PNG or WebP), uploads, shows
  progress and any error inline, and refreshes the page on success.
- **Admin: edit a recipe.** Admins fix AI mistakes in the shared recipe.
  An admin sees **Edit recipe** next to Unpublish; it opens
  `/recipe/:id/edit` (any visibility). The page checks the session's admin
  status on the server before loading anything and renders the not-found
  page for anyone who is not an admin (signed out included) and for an
  unknown recipe, the same as the API.
  The page, headed "Edit recipe" in Fraunces, has fields for title,
  description, prep and cook minutes, servings; ingredient rows (name,
  amount, unit, section) with **Add ingredient** and a remove button per
  row; steps (text area and section each) with **Add step**, remove, and
  **Move up** / **Move down** buttons; and tips with **Add tip** and remove.
  The section field is an optional short text input on every ingredient row
  and step, offering the recipe's existing section names as suggestions;
  blank means no section. A new row takes the section of the row above it. Every control is a
  real button or input, at least 44px, reachable and usable by keyboard,
  with a visible label. **Save** sends `PUT /api/admin/recipes/:id`;
  **Cancel** returns to the recipe without saving. A rejected save shows the
  server's message inline above Save and keeps the form as typed; a field
  the browser can check (required title, whole-number minutes) shows its
  message under the field. On success the page returns to `/recipe/:id`,
  which shows the edited recipe.
- **The edit route.** `PUT /api/admin/recipes/:id` with JSON
  `{ title, description, prepMinutes, cookMinutes, servings, ingredients,
  steps, tips }`. Not an admin → 404 (before the body is read); no such
  recipe → 404; the body is validated by `recipeEditSchema` in
  `packages/domain` with the extraction output's limits and shape — title
  1–500 characters (trimmed), description up to 10 000 or null, minutes a
  whole number ≥ 0 or null, servings a whole number ≥ 1 or null,
  1–500 ingredients `{ name (1–500), quantity (text up to 200, or null),
  unit (up to 100, or null), section? (up to 100, blank or null for none),
  estimated?, said?, notes? }` with an estimated row needing a quantity,
  1–500 steps, each either text (1–10 000 characters) or `{ text, section? }`
  with the same limits, up to 200
  tips (1–5 000 each), unknown fields refused. A body that fails is 400
  `INVALID_REQUEST` with a message naming the first problem (for example
  "Step 3 is empty."). In a recipe with sections the message names the
  section and the number within it, as shown on the page: "Filling, step 2
  is empty." or "Icing, ingredient 1 needs a name." A section name over 100
  characters names the row by its position in the whole list ("Step 4's
  section name is too long (100 characters at most)."). With fewer than `RECIPE_MINIMUMS` (one ingredient,
  one step) it is 422 `NOT_A_RECIPE`, as for saving. A valid edit replaces
  those fields in the stored recipe: `title` (column and JSON),
  `description`, `servings`, `prep_minutes`/`prep_time` and
  `cook_minutes`/`cook_time` ("25 min" or null), `ingredients` (a quantity
  that is a plain number such as "2" or "0.5" is stored as a number, other
  text such as "1 1/2" or "a pinch" as written), `instructions` (numbered
  from 1 within each section, each with its `section` when it has one) and `steps` (text only),
  and `tips`. A row with a blank section is stored without one. Everything else — equipment,
  temperature, dietary tags, transcript, attribution, visibility, cover —
  is kept. In the same transaction, every bookmark of the recipe gets the
  new title (bookmark rows keep a copy of the title for Cookbook lists).
  `updatedAt` moves, so cover URLs and pages refresh; 204. The
  edit form sends each row's existing `estimated`, `said` and `notes`, and
  clears them on a row whose amount or unit the admin changes, so a
  corrected amount is no longer shown as "about".
- Edited recipes render through the same page, servings scaler, nutrition
  estimate, Add to list and bookmarks as extracted ones; bookmarks point at
  the shared recipe and show the edit.
- **Admin: regenerate from video.** An admin sees **Regenerate from video**
  in the admin controls of any recipe page. It asks inline "Replace this
  recipe with a new version from the video?" with **Replace** and
  **Cancel**. Replace calls `POST /api/admin/recipes/:id/regenerate`:
  - Not an admin → 404 (before anything else); no such recipe → 404.
  - A regeneration already queued or running for this recipe → 409
    `CONFLICT` "This recipe is already being regenerated."
  - A recipe made from an uploaded video → 422 `VIDEO_UNAVAILABLE` "This
    recipe was made from an uploaded video, which is not kept, so it can't
    be regenerated." (uploaded videos are deleted after processing).
  - Otherwise the route looks the stored link up with the video provider
    again (a fresh download URL and description, exactly as Create does),
    counts that lookup toward the admin's `RATE_LIMIT_INSPECTIONS` (over it:
    429 `RATE_LIMITED`), sets the recipe's video source back to `QUEUED`
    with no error, and enqueues the same `recipe.extraction` job new recipes
    use; 202 `{ status: "queued" }`. A provider failure answers with the
    provider's error, as on Create, and leaves the recipe and its source
    unchanged.
  - The worker runs the job like any other: same queue, one job at a time,
    the same extraction service and its retries. On a valid result it
    replaces the recipe's content in one transaction — the `recipe` JSON
    (title, description, times, servings, ingredients and steps with
    sections, tips), the title column, transcript, OCR and model — sets it
    `PUBLIC` (so an unpublished recipe is published again), moves
    `updatedAt`, gives every bookmark of the recipe the new title, and marks
    the source `READY`. The recipe id, its bookmarks, cookbooks, shopping
    lists, shared links and cover image are kept; the new cover frame is
    not used (an admin changes the cover with Change cover image).
    Nutrition is computed from the new ingredients when the page is opened;
    nothing else is stored for it.
  - If extraction fails, finds no recipe (fewer than `RECIPE_MINIMUMS`), is
    interrupted, or goes stale, the recipe is left exactly as it was
    (content, visibility, `updatedAt`) and its source returns to `READY`
    with the failure message kept for the admin in `outcomeDetails`
    (`{ regenerationError }`; `outcome` and `errorMessage` stay empty, so
    users polling the job see no error). A video source that has a
    recipe is never marked `FAILED` or `not_a_recipe`, and its recipe is
    never deleted by a regeneration.
  - `GET /api/admin/recipes/:id/regenerate` (admin only, else 404) answers
    `{ status, message }`: `queued` or `processing` while it runs, `failed`
    with the stored message after a failure, `idle` otherwise. The control
    shows "Queued…" then "Regenerating from the video… This can take a few
    minutes." (polling every 3 s, announced politely to screen readers),
    then either "Done. This is the new version." and refreshes the page, or
    the failure message with "The recipe was not changed." and a **Try
    again** button. Opening the page while a regeneration runs shows its
    progress.
  - While a regeneration runs the current recipe stays on Explore and can
    be saved; a user submitting the same link gets it as already made (or
    "isn't available" if unpublished); nobody is attached to the admin's
    job, and the original requester cannot cancel it. Explore and saving
    therefore do not check the video source's status: a recipe row exists
    only once a recipe was made.
- **What a user can do with a recipe.** Whoever submitted it, the only
  actions are **Save to cookbook** and **Add to list**. Saving creates the
  user's own bookmark and never changes the shared recipe. Users cannot
  regenerate a recipe. Only admins can change a recipe's content or cover,
  or regenerate it.
- A generated recipe is stored once and can be bookmarked by multiple users.
  Bookmark writes are authenticated, owner-scoped, and idempotent. Removing a
  bookmark does not delete the generated recipe.
- Cookbook → Recipes lists the account's bookmarked recipes. Generated
  recipe details preserve their complete extraction payload. Unknown
  recipes, and unpublished ones the user neither contributed nor saved,
  return 404. Job status (`GET /api/recipes/jobs/:id`) is shared by everyone
  polling the same video; it carries the recipe only while the user may
  read it, else `available: false` (plus `adminRecipeId` for an admin; see
  "Admins can open any recipe").
- **Not a recipe.** A result with fewer ingredients or steps than
  `RECIPE_MINIMUMS` (one of each) is not a recipe. The worker ends the
  job as failed with outcome `not_a_recipe` and the counts found (plus
  whether there was a transcript) and stores no generated recipe; the job
  status reports `not_a_recipe` with those counts. Saving (by id or by
  payload) such a recipe is refused with 422
  `{ error: { code: "NOT_A_RECIPE" } }` and nothing is written.
- **Cancel.** `POST /api/recipes/jobs/:id/cancel` (the requesting account,
  or a guest with the job's access token) fails a queued or processing job
  with a "cancelled" message and deletes its uploaded video (204). A job
  that is finished, someone else's or unknown is 404. A worker that finishes
  a cancelled job drops its result.
- **Uploaded videos are temporary.** The worker deletes a job's uploaded
  video blob when the job ends, whatever the outcome (except on worker
  shutdown, when the job is handed back and still needs it); only the cover
  frame is kept. Retrying an upload means uploading it again.
- Explore lists only `PUBLIC` recipes, provides search, and paginates
  results.
  Cards use the stored cover image or the compact cover-unavailable state.
- Every queue handler is idempotent. A transient failure leaves the source
  retryable. The worker leases each queue message for two minutes and renews
  the lease and the source's status time while it works, so a job whose worker
  died is redelivered and taken over, at most three times. With an empty queue,
  the worker fails jobs idle past five minutes (processing) or thirty minutes
  (queued); resubmitting such a job requeues it. A completed job is
  acknowledged only after its database update succeeds.

## Examples

| State / input | Behavior |
|---|---|
| Submit a link whose recipe exists (any user made it) | `already_made` with its id; no extraction. |
| Submit `vm.tiktok.com/…` for a video already made from its full URL | Same hash → `already_made`. |
| Submit an equivalent URL while its job is active | The existing job id; the user polls it. |
| Submit a video already judged not a recipe | `not_a_recipe` with the stored counts; no extraction. |
| Submit a video whose last job timed out | Queued again. |
| Upload the same file twice | Same byte hash → `already_made`. |
| The worker dies mid-job | The redelivered message resumes the job. |
| Two requests race for a new source | The unique source identity admits one job; both requests observe that job. |
| Extraction fails or returns invalid recipe data | Mark the job failed; do not make a cache hit or publish it. |
| Video too long for the recipe to fit the output limit | Mark the job failed with "This video is too long to turn into a recipe."; not retried. |
| Extraction returns 3 ingredients and 4 steps | Stored `PUBLIC`; on Explore at once. |
| Upload a local video | Hash its bytes; the recipe text is published; the video is deleted. |
| Bookmark a generated recipe twice | Keep one bookmark for the current user. |
| An unauthenticated user bookmarks | Return 401 and make no change. |
| An admin unpublishes a recipe | Gone from Explore; 404 to the public; still in savers' cookbooks. |
| A non-admin calls the unpublish route | 404. |
| An admin uploads a 300 KB PNG as the cover | 204; stored as `…/cover-<ts>.png`, `image/png`; the page shows it. |
| A non-admin (or signed out) posts a cover | 404; nothing stored. |
| `evil.html` renamed `photo.jpg`, type `image/jpeg` | 400 `UNSUPPORTED_MEDIA_TYPE`; nothing stored. |
| A 6 MB JPEG | 413 `FILE_TOO_LARGE`. |
| Cover form without an `image` field | 400 `INVALID_REQUEST`. |
| Cover or edit for an unknown recipe id | 404. |
| Admin changes "2 tbsp salt" to "1 tsp salt" and saves | 204; page shows "1 tsp"; scaler and nutrition use it. |
| Admin moves step 3 up | Saved as step 2; numbering is 1, 2, 3…. |
| Edit with title "   " or a blank step | 400 `INVALID_REQUEST` naming it; nothing saved. |
| Extraction returns Dough, Filling and Icing sections | Stored with every row tagged; the recipe page shows all three. |
| Recipe stored before sections existed | Read and shown exactly as before. |
| Admin moves an ingredient from Dough to Filling | Its `section` is saved as "Filling"; the page shows it under Filling. |
| Admin clears the section of every row | Stored without sections; the page shows one list with no section headings. |
| Edit removing every ingredient | 422 `NOT_A_RECIPE`; nothing saved. |
| Edit the title of a recipe 3 users saved | Their Cookbook rows show the new title. |
| A non-admin sends a valid edit | 404; nothing saved. |
| A non-admin opens `/recipe/:id/edit` | 404 page. |
| 21st new recipe from one account in 24 h | 429 `RATE_LIMITED`. |
| `POST /api/recipes/jobs/:id/regenerate` | 404 (route removed; users cannot regenerate). |
| Non-admin `POST` or `GET /api/admin/recipes/:id/regenerate` | 404; nothing queued, no provider call. |
| Admin regenerates a dough-only recipe from a multi-part video | 202; once the job finishes the same id shows Dough, Filling and Icing; bookmarks show the new title. |
| Admin regenerates an unpublished recipe; extraction succeeds | Recipe is `PUBLIC` again and back on Explore, same id. |
| Regeneration fails ("This video is too long to turn into a recipe.") | Recipe unchanged (content, visibility, `updatedAt`); the control shows the message and "The recipe was not changed." |
| Regeneration finds no recipe | Recipe unchanged; source stays `READY`, never `not_a_recipe`. |
| Admin presses Regenerate twice | Second request 409 `CONFLICT`; one job runs. |
| Recipe made from an uploaded video | 422 `VIDEO_UNAVAILABLE`; nothing queued. |
| Admin's 21st provider lookup in 24 h (inspections + regenerations) | 429 `RATE_LIMITED`; nothing queued. |
| Admin opens an unpublished recipe it neither made nor saved | Page renders with the "Unpublished" note and admin controls. |
| Non-admin opens that unpublished recipe | Not-found page, as before. |
| Admin pastes the link of an unpublished recipe on Create | "This recipe isn't available…" plus **Open recipe (admin)**. |
| Cover extraction or blob storage is unavailable | Keep the recipe and display a compact cover-unavailable message. |
| Extraction finds 0 steps | Job status `not_a_recipe` with counts; no recipe stored. |
| Save a non-recipe | 422 `NOT_A_RECIPE`; nothing written. |
| Cancel a processing upload job | 204; job failed; uploaded video deleted. |

## Verify
- Run `pnpm test`, `pnpm typecheck`, `pnpm build`, and the recipe extraction
  Python tests.
  `tests/recipe-validity.test.ts` and `tests/not-a-recipe.test.ts` cover the
  minimums, a valid save, empty ingredients, empty steps and the error code.
- Test URL normalization for supported long and short links, irrelevant query
  parameters, unsupported hosts, unsafe redirects, and malformed IDs; verify
  the SHA-256 values are deterministic.
- Verify watch, Shorts, and youtu.be links use the YouTube provider route,
  TikTok video/share links use the TikTok route, and Instagram Reels use the
  Instagram route.
- Verify upload hashes vary with file bytes and use a separate identity
  namespace from URL hashes, and that two users submitting the same link or
  file get the same source (`tests/recipe-dedupe.test.ts`: already made,
  attach to job, not a recipe, transient failure requeued).
- Test cache hits, misses, concurrent submissions, failed-job retries, and
  worker redelivery against PGlite or the local PostgreSQL integration setup.
- Verify a successful extraction creates one source and one recipe, stores a
  cover blob when storage is available, preserves the structured payload, and
  serves the blob to the owner, bookmarker, or public reader. Verify a private
  guest can only load the cover with the source access token.
- Verify TikTok short-link redirects remain restricted to HTTPS TikTok hosts,
  TikTok and YouTube oEmbed metadata is optional, Instagram metadata comes
  from the existing inspection provider, unsafe profile/video URLs are not
  rendered, and missing metadata leaves the canonical source link available.
- Run the TikTok attribution backfill against a local database with existing
  TikTok source rows; verify it fills missing metadata without changing recipe
  records or existing creator values.
- Bookmark while authenticated, refresh and re-login, unbookmark, repeat, and
  verify the recipe is neither duplicated nor deleted.
- Verify a finished valid recipe is `PUBLIC` without any publish call, an
  admin (listed in `ADMIN_EMAILS`) can unpublish it, a non-admin gets 404,
  and the 21st new recipe in 24 hours is refused with 429.
- `tests/admin-cover-route.test.ts` (non-admin 404, valid image stored,
  disguised file refused, over 5 MB, missing image, unknown recipe) and
  `tests/admin-recipe-edit.test.ts` (non-admin 404, valid edit saved and
  `updatedAt` moved, invalid input rejected, unknown recipe 404), and
  `tests/admin-recipe-edit-page.test.tsx` (the edit page calls `notFound()`
  for a non-admin, signed out, or an unknown recipe, and renders the form
  for an admin).
- As an admin with `pnpm dev`: change a cover and see it on the recipe page
  and Explore after a reload; edit an ingredient amount, reorder two steps,
  add and remove a tip, save, and check the scaler and nutrition card.
  Keyboard only, complete an edit. As a non-admin, `curl -X PUT` the edit
  route and open `/recipe/:id/edit`: both 404.
- Users have no regenerate route: `rg -n regenerate apps/web/app` finds
  only `api/admin/recipes/[id]/regenerate`.
- `tests/admin-regenerate.test.ts` covers non-admin 404 (POST and GET), the
  content replaced with the id, bookmarks and their titles kept, an
  unpublished recipe published again, a failed or not-a-recipe extraction
  leaving the recipe unchanged, the 409, the upload 422 and the admin page
  read of an unpublished recipe.
- As an admin with `pnpm dev`: regenerate a published recipe and watch the
  control go Queued → Regenerating → Done with the page refreshed; unpublish
  a recipe, paste its link on Create, follow **Open recipe (admin)**,
  regenerate it and see it back on Explore. As a non-admin, `curl` the
  regenerate route (404) and open the unpublished recipe (404 page).
- Manually submit a public TikTok link, observe progress, see the recipe on
  Explore, then submit its short link from another account and see "We
  already have this recipe". Confirm no secrets are present in client
  responses.

## Constraints & decisions
- Azure Blob Storage/Azurite is the only persistent cover-image storage;
  production requires `AZURE_STORAGE_CONNECTION_STRING` to point to a
  persistent Azure Storage account.
- Cover images are selected from at most three FFmpeg frames (end, start,
  then middle) by JPEG size; there is no image recognition. No new paid
  image-generation service or unsupported Classroom AI endpoint is used.
- The existing Auth.js session is the only source of account identity.
- Every valid recipe is public: one shared recipe per video makes dedupe
  global and keeps Explore full. Moderation is after the fact (admin
  unpublish) plus a per-account rate limit, not review before publishing.
- Transient failures are never cached, so a bad moment at a provider does
  not block a video forever; "not a recipe" is a judgement about the video
  and is cached.
- Admins come from an environment list rather than a database flag: no
  migration and no admin UI to secure.
- Admin routes answer 404, never 403, to everyone else, and authorize only
  from the session email; the recipe id in the URL only picks the recipe.
- Regeneration reuses the video source row and the `recipe.extraction`
  job rather than a separate pipeline: the worker, queue lease, heartbeat,
  stale sweep, retries and failure messages all apply unchanged, and no
  migration is needed. What marks a regeneration is that the source already
  has a recipe; that is why such a source returns to `READY` on failure
  instead of `FAILED`, and why a later submission of its link is always
  "already made".
- Regeneration does not count toward `RATE_LIMIT_NEW_RECIPES`: it makes no
  new recipe or source. Its paid provider lookup counts toward the admin's
  `RATE_LIMIT_INSPECTIONS`, the route is under the per-IP extraction limit
  like `POST /api/recipes/jobs`, and the extraction service's own
  per-minute limit applies to the worker as always. It costs what a new
  recipe costs: one provider lookup and up to three Classroom AI calls.
- Edits overwrite the shared recipe in place with no revision history: the
  schema has no history table, so there is no event to write. The recipe
  update and the bookmark-title update are one transaction. Undoing an edit
  means editing again.
- Uploaded cover types are decided by magic bytes, never by file name or
  the browser's content type, because the cover is served back with that
  type. Images are stored as uploaded (no resizing or re-encoding: no new
  dependency).
- Existing private recipes that pass validation are published by a one-off
  migration when this lands; the uploaded videos behind them are already
  gone.
- Video extraction remains in the existing FastAPI/Panoscribe/Classroom AI
  service. The queue worker coordinates it so the web request is not held
  open for the extraction duration.

## Out of scope
- AI-generated images, editing by non-admins, editing a user's own saved
  copy, regenerating by non-admins, regenerating recipes made from uploaded
  videos, keeping earlier versions of a regenerated recipe, an admin list of
  unpublished recipes, social comments, and collaborative cookbooks are not
  part of this behavior.
- Authentication changes are covered by [auth.md](../auth.md); storage
  contracts are covered by [storage.md](../storage.md).
