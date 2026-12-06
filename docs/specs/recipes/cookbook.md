---
type: feature
---
# The Cookbook holds saved recipes, boards and the user's transcriptions

## Why
People need one place for everything they keep: recipes they saved, the
folders they sorted them into, and the recipes they made from videos.

## Where it lives
- `apps/web/app/cookbook/page.tsx` — signed-out prompt and starting tab.
- `apps/web/components/cookbook/Cookbook.tsx` — the segmented Saved / Boards
  / Transcribed / Shopping screen (Shopping: see
  [shopping-list](shopping-list.md)).
- `apps/web/app/my-recipes/saved/[id]/page.tsx` — saved recipe detail.
- `apps/web/app/recipe/[id]/page.tsx` — generated recipe detail
  (`/recipes/:id` redirects here).
- `apps/web/components/RecipeDetail.tsx` — the recipe screen layout.
- `apps/web/components/RecipeDetail.tsx` — the shared detail layout.
- `apps/web/components/SaveGeneratedRecipeButton.tsx` — Save to cookbook.
- `apps/web/app/api/recipes/saved/`, `apps/web/app/api/recipes/created/` —
  account-scoped list, save, detail and delete endpoints.
- `packages/domain/src/saved-recipes.ts` — validation and owner-scoped queries.
- `apps/web/lib/scale-quantity.ts` — servings scaling.

## Behavior
- `/cookbook` is headed "Cookbook" (Fraunces 34px) with "Everything you
  saved or transcribed", then a segmented control (track `#E8E3D0`) with
  Saved, Boards, Transcribed and Shopping. Boards is the default;
  `?tab=saved` or `?tab=transcriptions` opens that tab and
  `/cookbook/shopping` opens Shopping; switching tabs updates the URL
  without adding history entries.
- Signed-out visitors see a friendly prompt with a Sign in link to
  `/account` instead of the tabs.
- Cookbook lists use identically sized compact rows: a small cover on the
  left, a one-line title, and "45 min · from TikTok" (each part only when
  known). The saved and created list APIs return `totalMinutes` for this.
- Saved lists the account's bookmarks as rows that open
  `/my-recipes/saved/:id`. Each row has a filled bookmark button that removes
  the bookmark (not the recipe) and a board picker under it (see
  [boards.md](boards.md)). With nothing saved, an empty state links to
  Explore.
- Transcribed lists the recipes the account generated (from
  `GET /api/recipes/created`), opening `/recipes/:id`. Link recipes can be
  published to or removed from Explore; uploads say they stay private. With
  none, an empty state links to Create.
- Save to cookbook is idempotent per user and recipe. Signed-out users who
  save are sent through Google sign-in and return to `/create?resumeSave=1`
  with the recipe restored.
- Recipe pages (`/recipe/:id`) have no bottom navigation. They show: a 44px
  round back button and, on `/recipe/:id`, a 44px Share button (the system
  share sheet, or copying the link where that is unavailable); the title in
  Fraunces 40px (stepping down only when one word would not fit the column)
  with the time (prep + cook minutes, or the stated prep/cook text) and
  servings when known, beside a 164px circle holding the cover photo or
  dish art; a credit card with a play circle, "Transcribed from TikTok", the
  creator's handle (linking to their profile) and an outlined **Original**
  pill opening the video in a new tab (the video is never re-hosted);
  "Ingredients" with the servings stepper; a 2x2-style grid of pastel
  ingredient cards (blush, mint, sand, sky), each with an ingredient icon
  chosen by name, the name, and an amount pill; a collapsed **Steps · N
  steps** row that expands to the oven temperature (when known) and the
  numbered steps (an **Add to shopping list** button sits under the
  Ingredients heading, see [shopping-list](shopping-list.md)); a collapsed **Nutrition** row (USDA estimate per serving,
  see [nutrition-lookup](nutrition-lookup.md)); then tips, publish/regenerate controls, and a note naming
  who added the recipe plus the AI disclaimer. **Save to cookbook** (52px
  emerald pill with a bookmark icon) sits in a bar fixed to the bottom. The
  recipe description, the transcript and on-screen text (OCR) are kept with
  the recipe but not shown.
- A servings stepper (34px − / + buttons with 44px tap areas, 1–48) scales the leading amount of
  every ingredient: whole numbers, decimals, fractions, mixed numbers,
  unicode fractions and ranges. Amounts that do not start with a number ("a
  pinch") are left alone. When the recipe states no servings, the stepper
  counts batches (1×, 2×, …) instead.
- Ingredient cards show the name and amount; only model-estimated amounts
  carry an "est." marker, and missing amounts say "amount not given" — the
  frontend never invents quantities. Signed in, tapping a card opens that
  ingredient's nutrition sheet; signed out, cards are not interactive.
- Saved reads, details, moves and deletes are scoped to the session user;
  foreign and unknown recipes return 404.

## Examples

| State / input | Behavior |
|---|---|
| Signed out, open `/cookbook` | Sign-in prompt; no data requests. |
| `/cookbook` | Opens on Boards. |
| `/cookbook?tab=transcriptions` | Opens on Transcribed. |
| Recipe with 6 instructions | The Steps row reads "6 steps"; tapping it shows them. |
| Recipe says 4 servings, tap + twice | "6 servings"; `1 1/2 cups` becomes `2 1/4 cups`. |
| Recipe has no servings, tap + | "2× batch"; amounts double. |
| Ingredient `a pinch` at 2× | Still `a pinch`. |
| Remove a saved recipe | It leaves Saved; the generated recipe still exists. |
| Another user's `/my-recipes/saved/:id` | 404. |

## Verify
- `pnpm test` (includes `tests/scale-quantity.test.ts`,
  `tests/saved-recipe-route.test.ts`, `tests/boards.test.ts`),
  `pnpm typecheck`, `pnpm build`.
- Signed in: save a recipe from Explore, see it in Saved, open it, use the
  stepper, remove it. Publish and unpublish a recipe in Transcribed and
  confirm it appears on and leaves Explore.
- Signed out: `/cookbook` shows the prompt; Save on a recipe goes through
  sign-in and returns with the recipe ready to save.

## Constraints & decisions
- Generated recipe data is stored as a validated JSON payload in a
  user-owned SavedRecipe record so estimates, wording and notes do not have
  to fit the legacy normalized ingredient model.
- Bookmarks are separate from ownership, so Saved and Transcribed are
  separate lists.
- Scaling is display-only; stored recipes are never changed.

## Out of scope
- Boards: [boards.md](boards.md). Creating recipes:
  [share-link-create.md](share-link-create.md).
- Editing saved recipe content is not part of this behavior.
