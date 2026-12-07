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
  recipes, recipe details, the admin Unpublish control.
- `packages/domain/src/admin.ts` — `isAdmin(email)` from `ADMIN_EMAILS`.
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
  metadata. Existing extraction validation and `summarize`-then-`generate`
  fallback remain in force.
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
- **What a user can do with a recipe.** Whoever submitted it, the only
  actions are **Save to cookbook** and **Add to list**. Saving creates the
  user's own bookmark and never changes the shared recipe. There is no
  regenerate feature: no button, no endpoint, no queue message.
- A generated recipe is stored once and can be bookmarked by multiple users.
  Bookmark writes are authenticated, owner-scoped, and idempotent. Removing a
  bookmark does not delete the generated recipe.
- Cookbook → Recipes lists the account's bookmarked recipes. Generated
  recipe details preserve their complete extraction payload. Unknown
  recipes, and unpublished ones the user neither contributed nor saved,
  return 404. Job status (`GET /api/recipes/jobs/:id`) is shared by everyone
  polling the same video; it carries the recipe only while the user may
  read it, else `available: false`.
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
| Extraction returns 3 ingredients and 4 steps | Stored `PUBLIC`; on Explore at once. |
| Upload a local video | Hash its bytes; the recipe text is published; the video is deleted. |
| Bookmark a generated recipe twice | Keep one bookmark for the current user. |
| An unauthenticated user bookmarks | Return 401 and make no change. |
| An admin unpublishes a recipe | Gone from Explore; 404 to the public; still in savers' cookbooks. |
| A non-admin calls the unpublish route | 404. |
| 21st new recipe from one account in 24 h | 429 `RATE_LIMITED`. |
| `POST /api/recipes/jobs/:id/regenerate` | 404 (route removed). |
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
- `grep -ri regenerate apps packages` finds nothing.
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
- Existing private recipes that pass validation are published by a one-off
  migration when this lands; the uploaded videos behind them are already
  gone.
- Video extraction remains in the existing FastAPI/Panoscribe/Classroom AI
  service. The queue worker coordinates it so the web request is not held
  open for the extraction duration.

## Out of scope
- AI-generated images, editing recipe content, regenerating a recipe,
  social comments, and collaborative cookbooks are not part of this
  behavior.
- Authentication changes are covered by [auth.md](../auth.md); storage
  contracts are covered by [storage.md](../storage.md).
