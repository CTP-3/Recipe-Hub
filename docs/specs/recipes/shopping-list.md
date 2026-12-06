---
type: feature
---
# Recipe ingredients collect into one merged shopping list per user

## Why
Cooking from several recipes means buying for all of them at once. One
list that takes each recipe's ingredients at the servings you plan to cook,
and merges repeats, saves rewriting them by hand.

## Where it lives
- `packages/db/prisma/schema.prisma` — `ShoppingItem` and
  `ShoppingItemSource`; migration `20261206120000_shopping_list.sql`.
- `packages/domain/src/shopping.ts` — validation, name/unit normalization,
  merging, owner-scoped queries.
- `apps/web/app/api/shopping/route.ts` (GET list, POST add),
  `apps/web/app/api/shopping/[id]/route.ts` (PATCH, DELETE),
  `apps/web/app/api/shopping/clear-checked/route.ts` (POST).
- `apps/web/lib/shopping.ts` — ingredients to list items (scaled), amount
  display, typed-amount parsing, plain-text copy.
- `apps/web/lib/aisles.ts` — keyword-to-aisle map.
- `apps/web/components/AddToShoppingList.tsx` — the recipe-page button.
- `apps/web/components/cookbook/ShoppingList.tsx` — the list screen; shown
  by `Cookbook.tsx` and routed at `apps/web/app/cookbook/shopping/page.tsx`.
- Tests: `tests/shopping-merge.test.ts`, `tests/shopping-input.test.ts`,
  `tests/shopping-list.test.ts`.

## Behavior
- **Adding.** Signed in, the recipe page (`/recipe/:id`,
  `/my-recipes/saved/:id`, the Create result) shows an emerald **Add to
  shopping list** button under the Ingredients heading. It sends every
  ingredient scaled by the servings stepper's current factor (6 servings of
  a 3-serving recipe doubles every amount), then shows "Added N items ·
  View list". Signed out, the button reads "Sign in to add to shopping
  list" and links to `/account`.
- **Amounts.** A leading amount is read from the quantity ("1 1/2", "½",
  "350ml"); a range uses its upper end. A trailing word becomes the unit
  when there is none ("1 block"), or is kept with it ("1 bottle" + "22 oz"
  → "bottle (22 oz)"). Text that is not an amount ("to taste") gives no
  quantity, and then no unit. Plain-text ingredients ("2 cups flour") split
  into amount, unit and name.
- **Re-adding.** Each recipe's share of a row is stored separately (by
  recipe id). Adding the same recipe again replaces its share instead of
  adding on top, says "Updated N items", and removes rows that only that
  recipe contributed and it no longer lists. Rows it touches are unchecked
  and their quantity is recomputed from all contributing recipes, which
  replaces a manual edit.
- **Merging.** Names normalize (Unicode NFKC, lowercase, punctuation
  removed, whitespace collapsed, each word singular: "Garlic Cloves" =
  "garlic clove"). Units normalize ("Tablespoons" = "tbsp", "cloves" =
  "clove"). Rows merge when name AND unit match, adding quantities and
  listing every contributing recipe. Different units stay separate rows
  ("1 cup rice" and "200 g rice"); there is no unit conversion. Items
  without a quantity merge into one row without a number.
- **The list.** `/cookbook/shopping` (the Cookbook's fourth segment) shows
  "Shopping list" with the item and checked counts, then rows grouped under
  Produce, Meat & Fish, Dairy, Pantry and Other, with checked rows in a
  final "Checked" group. A row has a checkbox, the name (wrapping), the
  contributing recipe titles in small muted text, and the amount. Checked
  rows are struck through.
- **Editing.** Tapping the amount opens an input that accepts "2", "1.5",
  "1 1/2" or "½" (blank = no amount; anything else shows an inline error).
  Enter or leaving the field saves; Escape cancels.
- **Deleting.** On touch screens, swiping a row left past 96px deletes it.
  On mouse/keyboard devices each row has a trash button; on touch screens
  that button is visually hidden but still reachable by keyboard focus and
  screen readers. **Clear checked** deletes every checked row.
- **Copy list** copies one line per item ("☐ 2 cloves garlic", "☑" for
  checked) for Notes or Messages.
- **States.** Loading shows skeleton rows; a load failure shows an error
  with Try again; an empty list shows a basket illustration, "Nothing here
  yet. Add ingredients from any recipe." and a link to Explore. Checking,
  editing, deleting and clearing update the screen at once and roll back
  with an error message if the request fails.
- **Access.** Every route requires a session (401 otherwise) and every
  query is scoped by the session user; another user's or an unknown item is
  404. Input is validated with zod: names 1–120 characters and units up to
  24 after cleaning (control characters removed, whitespace collapsed),
  recipe title up to 200, 1–100 items per add, quantity a positive finite
  number up to 100 000 or null; PATCH accepts only `checked` and
  `quantity`. Adding is one transaction.

## Examples

| State / input | Behavior |
|---|---|
| Add a 3-serving recipe at 6 servings with "1 1/2 cups rice" | Row "rice · 3 cups". |
| Add the same recipe again at 3 servings | "Updated N items"; row is "1 1/2 cups"; no duplicate. |
| Recipe A "2 garlic cloves", recipe B "3 garlic clove" | One row "garlic cloves · 5 cloves", from A · B. |
| "1 cup rice" and "200 g rice" | Two rows. |
| "salt, to taste" in two recipes | One "salt" row with no amount. |
| Type "lots" as an amount | Inline error; nothing saved. |
| PATCH someone else's item | 404. |
| POST with a 121-character name | 400. |
| Signed out, open `/cookbook/shopping` | Cookbook sign-in prompt. |

## Verify
- `pnpm test` (the three shopping test files), `pnpm typecheck`,
  `pnpm build`.
- Signed in with `pnpm dev`: add a recipe at 2x servings, add a second
  recipe sharing an ingredient with the same unit and see one merged row;
  check, edit, swipe/trash and clear rows; reload and see the changes kept.
- At 390, 820, 1180 and 1440px wide: no horizontal scrolling, the list is
  at most 720px wide, and the last row and Clear checked sit above the
  bottom nav. Keyboard only: Tab reaches each checkbox, amount and trash
  button with a visible focus ring; Space toggles a checkbox.

## Constraints & decisions
- No unit conversion: merging across units would need densities and guesses.
- A recipe's share is stored per row (`ShoppingItemSource`) instead of a
  single recipe id on the row, so merged rows can name every recipe and
  re-adding a recipe can replace exactly its share.
- Ranges use their upper end: a shopping list should buy enough.
- Re-adding recomputes quantities, overwriting manual edits to touched
  rows; keeping both would need a separate "manual" amount.
- Singular/plural is rule-based with a short exception list; unusual words
  may not merge.
- No new dependencies: swipe uses pointer events; validation and queries
  follow ADR-0009 (`packages/domain`).

## Out of scope
- Adding free-text items not from a recipe.
- Unit conversion and pantry stock.
- Sharing a list with another user.
