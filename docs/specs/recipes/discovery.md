---
type: feature
---
# Explore recommends the newest published recipes and searches every published recipe

## Why
People can browse what others have published, find a recipe they remember
by its name or its creator, and narrow it down to something quick without
leaving the home feed.

## Where it lives
- `apps/web/app/page.tsx` — server wrapper (avatar lookup).
- `apps/web/lib/explore-filters.ts` — the filter chips.
- `apps/web/components/explore/ExploreFeed.tsx` — search, chips and cards.
- `apps/web/components/RecipeCard.tsx` — the `card` variant (photo cards).
- `apps/web/lib/recipe-cover-url.ts` — cover image URLs with `?v=`.
- `apps/web/app/api/recipes/published/route.ts` — the published feed and
  search API.
- `packages/domain/src/video-recipes.ts` — `listPublishedRecipes` (newest
  first, optional search, cursor pages).
- Tests: `tests/published-recipes-route.test.ts`,
  `tests/published-recipes-search.test.ts` (PGlite).

## Behavior
- `/` is the home feed (`/explore` and `/home` redirect to it). Under
  "Recommended" it shows at most 12 recipes: the newest published ones, from
  `GET /api/recipes/published?limit=12`. Recommended has no Show more. Every
  recipe that passes validation is published when its processing finishes
  (see [video-recipes.md](video-recipes.md)); one an admin unpublished
  never appears. There is no hardcoded or demo recipe data and no meal-type
  category.
- The API returns `totalMinutes` per recipe (`prep_minutes + cook_minutes`
  from the stored recipe when at least one is a number, otherwise null) and
  `dietaryTags` (the model's `dietary_tags`, lower-cased, or `[]`).
- `GET /api/recipes/published` takes `q` (optional), `limit` (1–50,
  default 12) and `cursor`. `q` is trimmed; blank means no search. Longer
  than 80 characters (after trimming) is 400 `INVALID_REQUEST` in the
  standard error shape. With `q`, it returns published recipes whose title,
  creator name or creator username contains `q`, case-insensitively, newest
  first; `%`, `_` and `\` in `q` are matched literally. `nextCursor` is the
  id to pass for the next page, or null at the end.
- A 48px search pill ("Get inspired", at most 80 characters) searches every
  published recipe on the server. Typing waits about 300 ms after the last
  keystroke, then shows "Search results" in place of Recommended: the first
  12 matches, and a **Show more** button while `nextCursor` is set, which
  appends the next 12. A response for an older query is ignored, so results
  always match the text in the box. Clearing the box returns to
  Recommended. Next to the pill, a 48px emerald circle links to `/account`
  (the user's photo when signed in, a white person icon otherwise).
- A horizontally scrolling chip row (hidden scrollbar; the last chip may be
  cut off) has four toggle chips: **Under 30 min** (`totalMinutes` ≤ 30),
  **Soups** (title or description names a soup, stew, chowder, bisque,
  broth, ramen, pho, chili, gumbo, minestrone, laksa or gazpacho as a whole
  word), **Vegetarian** (`dietaryTags` includes vegetarian or vegan) and
  **From TikTok** (`sourcePlatform` is tiktok). At most one is active
  (emerald, `aria-pressed`); tapping it again clears it. None is active on
  arrival, so every recommended recipe shows. A chip filters the recipes on
  screen (Recommended, or the search results loaded so far).
- Under the chips, an emerald banner linking to `/create` reads "Turn any
  TikTok into a recipe / Share or paste a link. We do the rest." with a
  cream **Paste a link** pill, and the chef's-hat art on the right.
- Recommended recipes and search results appear as a 2-column grid of photo
  cards (`RecipeCard` variant `card`), 12px apart, each linking to
  `/recipe/:id`: the cover photo on top at 4:3, filling the card's width
  (dish art — stew bowl, peppers, rice bowl on sage-light, blush and sky,
  cycling — when there is none or it fails to load); the recipe name below
  (Fraunces, two lines at most); and the time at the bottom when known.
  Cards in a row are the same height. Cards carry no source badge or
  creator credit; the recipe page credits the creator. The Cookbook keeps
  the `compact` variant and the `feature` variant is unchanged.
- Every cover image URL the app builds is
  `/api/recipes/media/:id?v=<updatedAt as milliseconds>` (plus the guest
  `accessToken` where one is used). A recipe whose cover or content changes
  gets a new `updatedAt`, so browsers fetch the new image instead of the one
  cached for an hour.
- While loading, placeholder tiles show. When nothing is published, a calm
  empty state says no recipes have been published yet and links to Create.
  When a search or chip matches nothing, it says no recipes match. A failed
  load (Recommended, a search, or Show more) shows an alert with
  **Try again**, which repeats that request.

## Examples

| State / input | Behavior |
|---|---|
| No published recipes | "No recipes have been published yet." with a Make a recipe link. |
| 15 recipes published, no search | The newest 12 appear in two columns; no Show more. |
| Tap Under 30 min | Only those of the 12 with `totalMinutes` ≤ 30; recipes without times are hidden. |
| Tap Under 30 min again | Every recommended recipe shows again. |
| Tap Soups | "White Bean Stew" shows; "Soupy rice" does not. |
| A very long title | Clamped to two lines; cards in the row keep one height. |
| Recipe with no cover | Dish art fills the 4:3 photo area. |
| Search "PASTA" with 30 pasta recipes published (beyond the 12 shown) | First 12 matches; Show more adds the next 12, then 6 more; then no Show more. |
| Search "@chefjo"'s username "chefjo" | Every recipe credited to chefjo. |
| Type "so", then "soup" quickly | Only "soup" results show, even if "so" answers last. |
| `?q=` with 81 characters | 400 `INVALID_REQUEST`. |
| `?q=%20%20` | Treated as no search: newest recipes. |
| Search "50%" | Matches titles containing "50%", not every title. |
| An admin changes a cover | Its next card URL has a new `?v=`, so the new photo shows. |
| Tap Paste a link on the banner | `/create` opens. |
| Search for a nonsense term | "No recipes match your search." |
| Published-recipes API fails | An alert with Try again. |

## Verify
- `pnpm test` (includes `tests/published-recipes-route.test.ts` and the
  PGlite search test `tests/published-recipes-search.test.ts`),
  `pnpm typecheck`, `pnpm build`.
- `curl -s "localhost:3000/api/recipes/published?q=$(printf 'a%.0s' {1..81})"`
  → 400 `INVALID_REQUEST`.
- On `/` with an empty database, confirm the empty state.
- Make a recipe from a TikTok link, reload `/`, and confirm it is listed
  without any publish step; unpublish it as an admin and confirm it is gone; toggle each chip and try a nonsense search.
- Search for a recipe older than the newest 12 and confirm it is found;
  type quickly and confirm the results match the final text; use Show more.
- At 360 and 1440px: two columns, photos 4:3, titles clamp at two lines.

## Constraints & decisions
- Recommended is capped at 12 to keep the feed short; only search pages.
- Search matches title and creator only — not description, ingredients or
  steps — with a plain `ILIKE`-style contains (Prisma `contains`,
  insensitive). There is no full-text index or ranking; results are newest
  first. That is fast enough at the current size and needs no migration.
- Chips filter on the client what is already loaded, so with a search a
  chip can hide matches that are on later pages until Show more loads them.
- Cover URLs carry `?v=` instead of shortening the cache, so unchanged
  covers still come from the browser cache.
- Chips filter on data recipes already have (time and dietary tags from the
  model, dish words in the text, the source platform); nothing is
  hand-tagged. The design shows Under 30 min selected, but no chip is
  selected on arrival because there is no "All" chip to return to.

## Out of scope
- Saving recipes: [cookbook.md](cookbook.md).
- Full-text search, ranking, and search in descriptions, ingredients or
  steps; category tagging.
