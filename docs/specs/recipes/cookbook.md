---
type: feature
---
# The Cookbook holds saved recipes and cookbooks; recipe pages show ingredients plainly

## Why
People need one place for everything they keep: the recipes they saved
(including ones they made from videos) and the cookbooks they sorted them
into. A recipe page has to be quick to read in the kitchen.

## Where it lives
- `apps/web/app/cookbook/page.tsx`, `apps/web/app/cookbook/cookbooks/page.tsx`
  — the two segments, old `?tab=` links, signed-out prompt.
- `apps/web/components/cookbook/Cookbook.tsx` — the Recipes / Cookbooks
  screen (cookbooks: see [cookbooks.md](cookbooks.md)).
- `apps/web/app/recipe/[id]/page.tsx` — generated recipe detail
  (`/recipes/:id` redirects here); `apps/web/app/my-recipes/saved/[id]/page.tsx`
  — saved recipe detail for bookmarks without a generated recipe.
- `apps/web/components/RecipeDetail.tsx` — the shared recipe page layout.
- `apps/web/components/RecipeNutrition.tsx` — the collapsible macro
  estimates (see [nutrition-lookup.md](nutrition-lookup.md)).
- `apps/web/lib/dedupe-ingredients.ts` — collapses repeated ingredient rows.
- `apps/web/components/SaveGeneratedRecipeButton.tsx`,
  `apps/web/components/cookbook/CookbookChooser.tsx` — Save to cookbook.
- `apps/web/components/AddToShoppingList.tsx` — Add to list (see
  [shopping-list.md](shopping-list.md)).
- `apps/web/app/api/recipes/saved/` — owner-scoped list, save, move, detail
  and delete endpoints.
- `packages/domain/src/saved-recipes.ts` — validation and owner-scoped queries.
- `apps/web/lib/scale-quantity.ts`, `apps/web/lib/shopping.ts` — servings
  scaling and amount formatting.

## Behavior
- `/cookbook` is headed "Cookbook" with "Your saved recipes and cookbooks",
  then a two-segment control (track `#E8E3D0`): **Recipes** (default,
  `/cookbook`) and **Cookbooks** (`/cookbook/cookbooks`). Switching updates
  the URL without adding history entries. Old links: `?tab=boards` opens
  Cookbooks, `?tab=shopping` goes to `/shop`, any other old tab opens Recipes.
- Signed-out visitors see a prompt with a Log in link to `/account`.
- Recipes shows "N saved recipes" and every bookmark (recipes saved from
  Explore and ones the user made and saved) as a row: a 56px tile with the
  cover or dish art, the name in Fraunces, the time ("45 min", only when
  known) and a filled emerald bookmark. A row opens `/recipe/:id` (or
  `/my-recipes/saved/:id` for a bookmark without a generated recipe). The
  bookmark button removes the bookmark (not the recipe) at once, putting it
  back if the request fails. With nothing saved, an empty state says how to
  save.
- Recipe pages have no bottom navigation. Top to bottom: round back and
  Share buttons (system share sheet, or copying the link); the title in
  Fraunces 44px (stepping down only when one word would not fit) with the
  time and servings, beside a round cover or dish art; the credit card (play
  circle, "Transcribed from TikTok", the creator's handle linking to their
  profile, an outlined **Original** button opening the video in a new tab —
  the video is never re-hosted); "Ingredients" with the servings stepper;
  one card of ingredient rows;
  **Steps**, always shown in full like the ingredients: the oven
  temperature (when known) and one card of numbered step rows. A recipe with
  sections (see [video-recipes.md](video-recipes.md)) shows a small heading
  (an `h3` in Fraunces) for each section above its ingredient rows and again
  above its steps, in the order the sections first appear; rows without a
  section come first, under no heading. Step numbers restart at 1 in each
  section (Dough 1–6, Filling 1–3); rows without a section are numbered
  among themselves; a recipe without sections shows no section headings.
  Then tips; the
  collapsed **View macro estimations** section when an estimate exists (see
  [nutrition-lookup.md](nutrition-lookup.md)); for an admin only,
  **Unpublish from Explore**, **Change cover image**, **Edit recipe** and
  **Regenerate from video**, with an "Unpublished" note above them on a
  recipe that is not on Explore (see [video-recipes.md](video-recipes.md)); and a note naming who added
  the recipe plus the AI disclaimer. There is no publish, regenerate, edit
  or cover control for anyone else, and only admins can open an unpublished
  recipe they neither contributed nor saved.
- Ingredient rows are not interactive and have no icons: the name on the
  left in Fraunces, the amount on the right (e.g. "2 tbsp"), scaled with the
  stepper. An ingredient the recipe gives no amount for shows only its
  name — never "null", "undefined", "Not specified" or an empty
  placeholder; the app never invents quantities. A model-estimated
  amount is prefixed "about". A unit already inside the amount ("350ml" with
  unit "ml") is not repeated.
- Repeated ingredients show once: rows in the same section (or both in no
  section) with the same name (ignoring case,
  extra spaces and trailing punctuation), the same amount and the same unit
  collapse to the first one, in the list, in the nutrition inputs and in
  Add to list. The same name with a different amount stays as its own row.
  The stored recipe is not changed.
- The servings stepper (40px − / + buttons, 1–48, shown as "4 servings")
  scales the leading amount of every ingredient: whole numbers, decimals,
  fractions, mixed numbers, unicode fractions and ranges. Text amounts ("a
  pinch") are left alone. With no stated servings it counts batches (1×,
  2×, …). Signed-in users with a **Default servings** setting (see
  [settings.md](../account/settings.md)) start at that number when the
  recipe states its servings.
- A bar fixed to the bottom holds an outlined **Add to list** button (cart
  icon) and a solid emerald **Save to cookbook** button (bookmark icon).
- **Save to cookbook** bookmarks the recipe (it appears under Recipes) and
  opens the cookbook chooser: "Just Recipes", each of the user's cookbooks
  (the current one marked), **New cookbook** (creates one and files the
  recipe in it) and **Remove from saved recipes**. Once saved the button
  reads "Saved" and reopens the chooser. Saving is idempotent per user and
  recipe. Signed-out users go through Google sign-in and return to
  `/create?resumeSave=1` with the recipe restored. A non-recipe is refused by
  the server with `NOT_A_RECIPE` (see [video-recipes.md](video-recipes.md)).
- Saved reads, moves and deletes are scoped to the session user; foreign and
  unknown recipes return 404.

## Examples

| State / input | Behavior |
|---|---|
| Signed out, open `/cookbook` | Log-in prompt; no data requests. |
| `/cookbook` | Opens on Recipes with "5 saved recipes". |
| `/cookbook?tab=boards` | Redirects to `/cookbook/cookbooks`. |
| Recipe with 6 instructions | All 6 numbered steps are listed under "Steps", no tap needed. |
| Recipe says 4 servings, tap + twice | "6 servings"; `1 1/2 cups` becomes `2 1/4 cups`. |
| Recipe has no servings, tap + | "2× batch"; amounts double. |
| Ingredient "Salt" with no amount | Row reads just "Salt". |
| "Garlic, 2 cloves" and "garlic  , 2 cloves" | One row "Garlic · 2 cloves". |
| "Butter 1 tbsp" and "Butter 2 tbsp" | Two rows. |
| Signed in as an admin | Unpublish, Change cover image and Edit recipe show under the tips. |
| Signed in, not an admin | None of the admin controls. |
| Tap an ingredient row | Nothing happens (rows are not buttons). |
| Tap Save to cookbook | Saved; the chooser opens; pick "Soups" → it is filed there. |
| Remove a saved recipe | It leaves Recipes; the generated recipe still exists. |
| Another user's `/my-recipes/saved/:id` | 404. |

## Verify
- `pnpm test` (includes `tests/scale-quantity.test.ts`,
  `tests/saved-recipe-route.test.ts`, `tests/cookbooks.test.ts`,
  `tests/dedupe-ingredients.test.tsx`; sections, per-section numbering,
  scaling, nutrition inputs and shopping rows across sections:
  `tests/recipe-sections.test.tsx`),
  `pnpm typecheck`, `pnpm build`.
- Signed in: save a recipe, pick a cookbook in the chooser, see it under
  Recipes and in that cookbook, use the stepper, remove it.
- At 390, 820, 1180 and 1440px: ingredient rows wrap long names, the bottom
  bar never covers the last content, no horizontal scrolling.

## Constraints & decisions
- Generated recipe data is stored as a validated JSON payload in a
  user-owned SavedRecipe record so estimates, wording and notes do not have
  to fit the legacy normalized ingredient model.
- The separate "Transcribed" list is gone: the recipes a user makes appear
  under Recipes once saved. Publishing is automatic (see
  [video-recipes.md](video-recipes.md)); there is no publish control.
- Scaling and de-duplication are display-only; stored recipes are never
  changed by them. Only an admin edit changes a stored recipe.
- De-duplication drops only exact repeats (same section, name, amount and
  unit), so an ingredient used twice in different amounts, or in two
  sections, is never merged into a guessed total.
- The servings stepper scales every ingredient row in every section.

## Out of scope
- Cookbooks, the new-cookbook sheet and the book view:
  [cookbooks.md](cookbooks.md). Creating recipes:
  [share-link-create.md](share-link-create.md).
- Editing a user's saved copy does not exist; admins edit the shared
  recipe ([video-recipes.md](video-recipes.md)).
