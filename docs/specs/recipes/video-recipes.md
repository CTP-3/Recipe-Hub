---
type: feature
---
# Video recipes are cached, bookmarkable, and selectively published

## Why
People should be able to turn a supported cooking video into a persistent
recipe once, return to that result without repeating extraction, keep it in
their account, and optionally share it with Explore.

## Where it lives
- `apps/web/app/api/recipes/` — source normalization, job submission/status,
  owner-only regeneration, created-recipe listing, bookmarks, publication,
  and public recipe reads.
- `apps/web/components/RecipeCreator.tsx`,
  `apps/web/components/create/` — link-first submission, the processing
  screen (polling, cancel), the result and not-a-recipe screens.
- `apps/web/components/explore/ExploreFeed.tsx`,
  `apps/web/components/cookbook/Cookbook.tsx`, and
  `apps/web/app/recipe/[id]/page.tsx` — published Explore cards, saved
  recipes, owner publication controls (`PublishToggle.tsx`), and recipe
  details.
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
- A canonical source hash identifies each normalized link or upload. A public
  completed recipe or a source already readable by the current owner is reused.
  If the canonical source is private to another account, the submitting
  authenticated user receives a separate source keyed by that user and the
  canonical hash; private recipe data and job state are never shared across
  owners. A completed guest extraction that no account owns is copied into the
  requester's own source instead of being extracted again; the guest's row and
  token are never exposed, and account-owned recipes are never copied. Each source tracks queued, processing, ready, or failed extraction
  state, and a successful source points to one generated recipe. Unique
  database constraints make concurrent submissions converge on one source
  for the same owner and identity.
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
  Saving, publishing, deduplication, and regeneration do not overwrite source
  attribution. Existing TikTok source records can be enriched with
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
  the video is tried. Existing recipes keep their cover until regenerated. It is stored as a blob in the existing Azure Blob
  Storage/Azurite seam; PostgreSQL stores the blob key, never image bytes.
  Classroom AI is not treated as an image generator. If frame extraction or
  blob upload fails, or a stored image later becomes unavailable, recipe
  details show a compact “Cover image unavailable” fallback without a broken
  image icon or an unrelated recipe image. Regeneration retains the existing
  cover reference if no replacement frame can be stored.
- A private guest-generated cover may be read with the same validated,
  source-scoped access token used to poll its extraction job. Authenticated
  owners, saved users, and public readers continue to use their existing
  authorization paths.
- Generated recipes are private by default. Local-file uploads are never
  publishable. The authenticated creator may explicitly publish an eligible
  link-based recipe; public Explore reads include only published recipes.
- A generated recipe is stored once and can be bookmarked by multiple users.
  Bookmark writes are authenticated, owner-scoped, and idempotent. Removing a
  bookmark does not delete the generated recipe.
- Cookbook → Recipes lists the account's bookmarked recipes. The owner of a
  link recipe publishes, unpublishes and regenerates it from its recipe page.
  Generated recipe details preserve their complete extraction payload.
  Foreign and unknown private recipes return 404.
- **Not a recipe.** A result with fewer ingredients or steps than
  `RECIPE_MINIMUMS` (one of each) is not a recipe. The worker ends the
  job as failed with outcome `not_a_recipe` and the counts found (plus
  whether there was a transcript) and stores no generated recipe; the job
  status reports `not_a_recipe` with those counts. Saving (by id or by
  payload) and publishing such a recipe are refused with 422
  `{ error: { code: "NOT_A_RECIPE" } }` and nothing is written. A
  regeneration that comes back empty leaves the existing recipe unchanged.
- **Cancel.** `POST /api/recipes/jobs/:id/cancel` (the requesting account,
  or a guest with the job's access token) fails a queued or processing job
  with a "cancelled" message and deletes its uploaded video (204). A job
  that is finished, someone else's or unknown is 404. A worker that finishes
  a cancelled job drops its result.
- **Uploaded videos are temporary.** The worker deletes a job's uploaded
  video blob when the job ends, whatever the outcome (except on worker
  shutdown, when the job is handed back and still needs it); only the cover
  frame is kept. Retrying an upload means uploading it again.
- Explore lists only published database recipes, provides search, and
  paginates results.
  Cards use the stored cover image or the compact cover-unavailable state.
- Every queue handler is idempotent. A transient failure leaves the source
  retryable. The worker leases each queue message for two minutes and renews
  the lease and the source's status time while it works, so a job whose worker
  died is redelivered and taken over, at most three times. With an empty queue,
  the worker fails jobs idle past five minutes (processing) or thirty minutes
  (queued); resubmitting such a job requeues it. A failed regeneration keeps the
  existing recipe ready. A completed job is acknowledged only after its database update
  succeeds. Regeneration is an authenticated owner action and does not create a
  duplicate source or published recipe.

## Examples

| State / input | Behavior |
|---|---|
| Submit a normalized link already marked ready | Return the existing recipe without calling extraction again. |
| Submit an equivalent URL while its job is active | Return the existing job rather than enqueue another extraction. |
| Submit a link whose private source belongs to another account | Create or reuse a source for the current account; do not reveal the other account's job or recipe. |
| Submit a link with an existing public recipe | Return the public recipe without starting extraction. |
| Submit a link a guest already extracted, unowned | Copy that extraction into the requester's own private recipe. |
| The worker dies mid-job | The redelivered message resumes the job. |
| Two requests race for a new source | The unique source identity admits one job; both requests observe that job. |
| Extraction fails or returns invalid recipe data | Mark the job failed; do not make a cache hit or publish it. |
| Upload a local video | Hash its bytes independently; the resulting recipe is private and cannot be published. |
| Bookmark a generated recipe twice | Keep one bookmark for the current user. |
| An unauthenticated user bookmarks or publishes | Return 401 and make no ownership change. |
| A user requests another user's private recipe | Return 404. |
| A recipe owner publishes a link-based recipe | It becomes eligible for Explore; unpublishing removes it from public results. |
| Cover extraction or blob storage is unavailable | Keep the recipe and display a compact cover-unavailable message; keep an existing cover on regeneration. |
| Extraction finds 0 steps | Job status `not_a_recipe` with counts; no recipe stored. |
| Save or publish a non-recipe | 422 `NOT_A_RECIPE`; nothing written. |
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
  namespace from URL hashes.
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
- Publish and unpublish a link-based recipe; verify Explore pagination and
  that private recipes and uploads never appear publicly.
- Verify anonymous and cross-user bookmark, detail, delete, publish, and
  regenerate requests are rejected with the established API error shape.
- Verify an owner can queue one regeneration at a time, the worker refreshes
  the existing recipe record, and the detail page reflects the completed
  result without creating a duplicate source or recipe; if no replacement
  cover is available, preserve the existing cover reference.
- Manually submit a public supported video link, observe queued progress,
  verify the generated recipe and cover, bookmark it, refresh the Cookbook, and
  publish it to Explore. Confirm no secrets are present in client responses.

## Constraints & decisions
- Azure Blob Storage/Azurite is the only persistent cover-image storage;
  production requires `AZURE_STORAGE_CONNECTION_STRING` to point to a
  persistent Azure Storage account.
- Cover images are selected from at most three FFmpeg frames (end, start,
  then middle) by JPEG size; there is no image recognition. No new paid
  image-generation service or unsupported Classroom AI endpoint is used.
- The existing Auth.js session is the only source of account identity.
- Published recipes are a deliberate opt-in; generated recipes and uploads
  remain private unless an eligible owner publishes a link-based recipe.
- Video extraction remains in the existing FastAPI/Panoscribe/Classroom AI
  service. The queue worker coordinates it so the web request is not held
  open for the extraction duration.

## Out of scope
- AI-generated images, editing recipe content, social comments, and
  collaborative cookbooks are not part of this behavior.
- Authentication changes are covered by [auth.md](../auth.md); storage
  contracts are covered by [storage.md](../storage.md).
