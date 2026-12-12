---
type: feature
---
# Video links return provider metadata and media details

## Why
Signed-in users can submit a public video link and retrieve the details and
media options provided by the configured video service. Each lookup is a paid
provider call, so it is limited per account.

## Where it lives
- `apps/web/app/api/media/inspect/route.ts`
- `apps/web/lib/rate-limit.ts` — `INSPECTIONS_RULE`.
- `apps/web/components/RecipeCreator.tsx`
- `packages/services/src/recipe-extraction.ts` — the worker's calls to the
  extraction service.
- Tests: `tests/media-inspect-route.test.ts`.
- `docker-compose.yml`
- `services/recipe-extraction/main.py`

## Behavior
- `POST /api/media/inspect` accepts a JSON body containing a `url`.
- The route requires a signed-in user; without a session it returns 401
  `UNAUTHENTICATED` before reading the body or calling the provider.
- Each request that reaches the provider counts toward
  `RATE_LIMIT_INSPECTIONS` (default 20) per account per 24 hours, kept in
  the web process's memory (a restart starts the count again). Over it:
  429 `RATE_LIMITED` with `Retry-After`. Requests rejected earlier (bad JSON,
  unsupported URL) do not count. An admin's **Regenerate from video** makes
  the same provider lookup and counts toward the same cap (see
  [video-recipes.md](../recipes/video-recipes.md)). The per-IP extraction limit in
  [deploy.md](../deploy.md) applies as well.
- Only HTTPS links on supported YouTube, TikTok, and Instagram hostnames are
  accepted. Unknown hosts, credentials in the URL, malformed links, and
  unrecognized video URL formats receive a 400 error.
- The route calls the matching SMVD details endpoint from the server, using
  `SMVD_RAPIDAPI_KEY` configured in `apps/web/.env.local`; the key is never
  returned to the client. Local development requires restarting the web app
  after setting the key.
- A successful response has the shape `{ platform, result }`, where `result`
  is the SMVD JSON response, including any description and media links the
  provider returns.
- Invalid JSON, missing configuration, unavailable videos, provider errors,
  and rate limits return the standard `{ error: { code, message } }` shape.
- The Create screen (`/create`) does not call these routes directly; it
  submits to `POST /api/recipes/jobs`, which inspects the link server-side
  (see [share-link-create.md](../recipes/share-link-create.md)). There are no
  web routes that run an extraction directly; only the worker calls the
  extraction service's `/extract` and `/extract-link`.
- `RECIPE_SERVICE_URL` may identify the service base URL or either extraction
  endpoint; the worker resolves the upload and link endpoint paths
  consistently.
- The worker sends uploaded MP4, MOV, WebM, or M4V files up to 25 MB to the
  extraction service. The service writes each video to the shared directory
  with a random filename and removes it after processing.
- The extraction service submits the shared file to Panoscribe with OCR
  enabled, polls the returned job for up to 10 minutes, and separates the
  completed job's `SPEECH` and `ON-SCREEN` segments. Both the transcript and
  the timestamped OCR candidates are supplied as untrusted recipe evidence and
  returned to the page for review. OCR evidence is capped at 12 000
  characters in total, not at a number of lines; when the candidates exceed
  it, lines are kept evenly spread across the whole video in time order, so
  the last part of a video (for example a filling or icing shown only on
  screen) always reaches the model. Repeated OCR strings are deduplicated after
  case and whitespace normalization, retaining the first timestamp. The
  documented Panoscribe job request exposes an OCR toggle, not a sampling
  interval; the integration does not request individual frame sampling.
- In Compose, `recipe-api` reaches Panoscribe at
  `http://panoscribe-api:9000`; both containers mount
  `services/recipe-extraction/shared-videos` at `/shared`. When FastAPI runs
  locally through `pnpm dev`, it defaults to
  `http://127.0.0.1:9000` and writes video files under
  `services/recipe-extraction/shared-videos`. Compose explicitly overrides
  these defaults with its container hostname and `/shared` mount. Both
  settings can be overridden with `PANOSCRIBE_URL` and `SHARED_DIR`. For both
  local and Compose runs, Panoscribe reads the shared file through its
  container path under `/shared`; `PANOSCRIBE_SHARED_DIR` overrides that path.
- `pnpm dev` loads `services/recipe-extraction/.env` into the local extraction
  API and starts Panoscribe. Compose's `recipe-api` runs only with the
  `docker-api` profile.
- Link extraction skips renditions without audio, prefers one within 250 MB, and
  uses the provider's full caption as the description.
- Local `pnpm dev` binds the recipe extraction API to port 8001. Docker Compose
  retains port 8000, so both APIs can run on the same host without competing
  for a port. The web app and worker use the local port 8001 by default;
  `RECIPE_SERVICE_URL` can override it.
- Recipe generation uses the server-only `CLASSROOM_AI_URL` and
  `CLASSROOM_AI_KEY` settings. The schema holds the recipe as a list of
  `sections`, each `{ name, ingredients, steps }`. The prompt tells the model
  to return every component the video makes (for example Dough, Filling and
  Icing for cinnamon rolls), each as its own section with its own
  ingredients and steps, and to return a single section with a null name for
  a single-part recipe. A section heading is a section name, never a step.
  `map_recipe_to_legacy` flattens the sections, in order, into the stored
  `ingredients` and `instructions` lists and tags each row with its
  `section` name, numbering steps from 1 within each section; a recipe with only one section stores no section names, so
  a single-part recipe is stored exactly as before. It requests a strict JSON schema from the
  `summarize` model first, then tries `generate` once if the response is
  invalid JSON, filtered, or does not validate. Requests allow 8,192 output
  tokens (`RECIPE_MAX_OUTPUT_TOKENS`). The prompt keeps the answer short:
  `said` holds only the few words that state an amount, `notes` is null unless
  it explains an estimate or names a part of the recipe and is then one short
  phrase, each step is one or two short sentences, and there are at most three
  one-sentence tips. A response cut off by the output limit is retried once on
  the same model with a compact instruction added (`said` and `notes` null, no
  tips, one short sentence per step, still every ingredient and step), and
  every later request stays compact, so no request is ever sent twice
  unchanged and a recipe costs at most three Classroom AI calls. If a compact
  response is also cut off, extraction fails with 422 "This video is too long
  to turn into a recipe." An estimate without an amount becomes an unknown
  quantity, and a unit already stated in the quantity is dropped. The prompt
  tells the model to list each ingredient once within a section (the same
  ingredient in two sections, such as butter in the dough and the filling,
  is one row in each), and `map_recipe_to_legacy` drops exact repeats within
  a section — rows whose name (ignoring case, extra spaces and trailing
  punctuation), quantity and unit match an earlier row of the same section —
  keeping the first. SDK retries are disabled,
  rate-limit responses stop the fallback, and each attempt logs its model,
  whether it was compact, finish reason, and validation outcome without logging prompt or credential
  contents. The returned recipe preserves ingredient quantity estimates and
  spoken wording while mapping steps and times to the existing page response.
  The worker allows 15 minutes for transcription and generation.
- Link extraction streams media up to 250 MB from the approved provider host
  into the shared directory without following redirects and supplies the
  provider description as additional recipe evidence. It rejects a larger
  declared `Content-Length` before downloading and enforces the same limit
  while streaming when the size is unknown or inaccurate. Direct uploads
  remain limited to 25 MB.

## Examples

| State / input | Behavior |
|---|---|
| Signed-out request | 401 `UNAUTHENTICATED`; no provider call. |
| 21st inspection from one account in 24 h | 429 `RATE_LIMITED` with `Retry-After`; no provider call. Other accounts are unaffected. |
| `POST /api/recipes/extract` or `/api/recipes/extract-link` | 404 (routes removed). |
| Valid public TikTok video URL | Calls the TikTok details endpoint and returns `{ platform: "tiktok", result }`. |
| Valid YouTube video URL | Calls the YouTube video details endpoint using its video ID. |
| Valid Instagram post or reel URL | Calls the Instagram media details endpoint using its shortcode. |
| Inspected response includes a downloadable video | Automatically downloads, transcribes, and generates a recipe from the first option, using its description as context, without displaying raw provider data. |
| Completed Panoscribe job has speech and on-screen segments | Speech and OCR are both supplied to recipe generation and stored with the recipe; the page does not display them. |
| Inspected response has no supported downloadable video | Displays an error without displaying raw provider data. |
| Automatic link extraction fails after inspection | Displays the error and offers recipe-generation retry. |
| Video makes cinnamon rolls with dough, filling and icing | Three sections; every ingredient and step of all three is stored, each row tagged Dough, Filling or Icing. |
| Single-part video | One section with a null name; stored rows carry no section, the same as before sections existed. |
| Ingredient-only overlays run past the 40th OCR line | Lines from the whole video reach the model, within the 12 000-character OCR cap. |
| Classroom AI answer is cut off by the output limit | Retried once on the same model with the compact instruction; a valid compact answer becomes the recipe. |
| Compact answer is also cut off | Extraction fails with 422 "This video is too long to turn into a recipe."; the job shows that message. |
| Local development starts with `pnpm dev` and Panoscribe on port 9000 | The Python extraction API uses Panoscribe through its host URL. |
| URL on an unsupported host | Returns 400 without making an upstream request. |
| Missing RapidAPI key | Returns a configuration error without making an upstream request. |

## Verify
- Run `pnpm test && pnpm typecheck && pnpm build`.
- Run `.venv/bin/python -m unittest discover -s services/recipe-extraction -p 'test_*.py'`.
- `curl -i -X POST -H 'content-type: application/json' -d '{"url":"https://www.tiktok.com/@a/video/1"}' http://localhost:3000/api/media/inspect`
  without a session returns 401.
- With `SMVD_RAPIDAPI_KEY` configured in `apps/web/.env.local`, submit one
  supported URL to `/api/media/inspect` while signed in and confirm the result includes the
  provider's description and media information. Generate a recipe and confirm
  the video is downloaded, transcribed, and the description and OCR are used
  as recipe evidence.
- Upload a video under 25 MB and confirm the API stores it in the shared
  directory, waits for Panoscribe, then returns a recipe with transcript and
  OCR candidates. Verify the page shows the recipe without a transcript or
  OCR panel.
- Submit a linked video below 250 MB and confirm it is streamed to the shared
  directory and processed. For a linked video over 250 MB, confirm the job
  fails with a message naming the 250 MB limit; direct uploads over 25 MB
  remain rejected.
- Submit a URL from an unsupported host and confirm the route returns 400.
- The section tests in `services/recipe-extraction/test_main.py` cover a
  multi-component fixture (every section's ingredients and steps survive
  validation and mapping, in order, tagged), a single-section recipe mapping
  with no section names, de-duplication within but not across sections, and
  OCR sampling that keeps the end of the video.
- The truncation tests in `services/recipe-extraction/test_main.py` cover the
  compact retry, the too-long 422, and that no request repeats unchanged. On
  a running stack, set `RECIPE_MAX_OUTPUT_TOKENS=64` for the extraction
  service, submit a video, and confirm the log shows `compact=True` on the
  second attempt and the job fails with "This video is too long to turn into
  a recipe."

## Constraints & decisions
- The route returns the provider's JSON result rather than assuming a response
  schema that may change between platforms.
- Link-based extraction accepts only the provider's downloadable media host
  and does not follow redirects, limiting server-side downloads to provider
  media URLs. It writes media to disk in bounded chunks and enforces a 250 MB
  maximum; direct uploads retain their separate 25 MB limit.
- Sections are rows tagged with a name rather than a nested stored
  structure: every reader that walks the flat `ingredients` and
  `instructions` lists (scaler, nutrition, shopping list, older code) keeps
  seeing every row, and stored recipes without sections need no migration.
  The model itself returns nested sections, because asking for each
  component as its own object is what makes it return all of them.
- On truncation the retry changes the request (compact instruction) rather
  than the model or the budget: the same budget on another model is cut off
  the same way, and the endpoint's maximum output is not documented, so the
  budget is a setting rather than a guess raised at runtime.
- Panoscribe is an HTTP job service; the extraction API does not import a local
  transcription package or start a transcription subprocess.
- Classroom AI is called through its OpenAI-compatible API; model selection
  and structured output validation remain server-side.
- Only the provider's details endpoints are used. Availability of a direct
  media link depends on the provider response and its access rules.

## Out of scope
- Persistent storage of downloaded video media is not part of this behavior.
