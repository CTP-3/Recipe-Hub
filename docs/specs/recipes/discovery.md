---
type: feature
---
# Explore recommends the newest published recipes with search and filter chips

## Why
People can browse what others have published and narrow it down to
something quick without leaving the home feed.

## Where it lives
- `apps/web/app/page.tsx` — server wrapper (avatar lookup).
- `apps/web/lib/explore-filters.ts` — the filter chips.
- `apps/web/components/explore/ExploreFeed.tsx` — search, chips and cards.
- `apps/web/components/RecipeCard.tsx` — recipe rows.
- `apps/web/app/api/recipes/published/route.ts` — the published feed API.

## Behavior
- `/` is the home feed (`/explore` and `/home` redirect to it). Under
  "Recommended" it shows at most 6 recipes: the newest published ones, from
  `GET /api/recipes/published?limit=6`. There is no Load more. Every
  recipe that passes validation is published when its processing finishes
  (see [video-recipes.md](video-recipes.md)); one an admin unpublished
  never appears. There is no hardcoded or demo recipe data and no meal-type
  category.
- The API returns `totalMinutes` per recipe (`prep_minutes + cook_minutes`
  from the stored recipe when at least one is a number, otherwise null) and
  `dietaryTags` (the model's `dietary_tags`, lower-cased, or `[]`).
- A 48px search pill ("Get inspired") filters those recipes
  case-insensitively by title, description, and creator name or username.
  Next to it, a 48px emerald circle links to `/account` (the user's photo
  when signed in, a white person icon otherwise).
- A horizontally scrolling chip row (hidden scrollbar; the last chip may be
  cut off) has four toggle chips: **Under 30 min** (`totalMinutes` ≤ 30),
  **Soups** (title or description names a soup, stew, chowder, bisque,
  broth, ramen, pho, chili, gumbo, minestrone, laksa or gazpacho as a whole
  word), **Vegetarian** (`dietaryTags` includes vegetarian or vegan) and
  **From TikTok** (`sourcePlatform` is tiktok). At most one is active
  (emerald, `aria-pressed`); tapping it again clears it. None is active on
  arrival, so every recommended recipe shows. Chip and search apply
  together.
- Under the chips, an emerald banner linking to `/create` reads "Turn any
  TikTok into a recipe / Share or paste a link. We do the rest." with a
  cream **Paste a link** pill, and the chef's-hat art on the right.
- Recommended recipes appear as a single column of cards, 12px apart, each
  linking to `/recipe/:id`: the recipe name (Fraunces 19px, two lines at
  most) and the time when known on the left, and a 104x84 tile on the right
  showing the cover photo, or dish art (stew bowl, peppers, rice bowl on
  sage-light, blush and sky, cycling) when there is none. Cards carry no
  source badge or creator credit; the recipe page credits the creator.
- While loading, placeholder tiles show. When nothing is published, a calm
  empty state says no recipes have been published yet and links to Create.
  When filters match nothing, it says no recipes match. A failed load shows
  an alert with **Try again**.

## Examples

| State / input | Behavior |
|---|---|
| No published recipes | "No recipes have been published yet." with a Make a recipe link. |
| 10 recipes published, All | The newest 6 appear; no Load more. |
| Tap Under 30 min | Only those of the 6 with `totalMinutes` ≤ 30; recipes without times are hidden. |
| Tap Under 30 min again | Every recommended recipe shows again. |
| Tap Soups | "White Bean Stew" shows; "Soupy rice" does not. |
| A very long title | Clamped to two lines; the card keeps its size. |
| Tap Paste a link on the banner | `/create` opens. |
| Search for a nonsense term | "No recipes match your search." |
| Published-recipes API fails | An alert with Try again. |

## Verify
- `pnpm test` (includes `tests/published-recipes-route.test.ts`),
  `pnpm typecheck`, `pnpm build`.
- On `/` with an empty database, confirm the empty state.
- Make a recipe from a TikTok link, reload `/`, and confirm it is listed
  without any publish step; unpublish it as an admin and confirm it is gone; toggle each chip and try a nonsense search.

## Constraints & decisions
- Recommended is capped at 6 to keep the feed short; search and chips
  filter those 6 on the client. There is no server-side search yet.
- Chips filter on data recipes already have (time and dietary tags from the
  model, dish words in the text, the source platform); nothing is
  hand-tagged. The design shows Under 30 min selected, but no chip is
  selected on arrival because there is no "All" chip to return to.

## Out of scope
- Saving recipes: [cookbook.md](cookbook.md).
- Server-side search and category tagging.
