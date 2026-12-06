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
- `apps/web/app/api/shopping/route.ts` (GET list, POST add from a recipe),
  `apps/web/app/api/shopping/items/route.ts` (POST one hand-typed item),
  `apps/web/app/api/shopping/[id]/route.ts` (PATCH, DELETE),
  `apps/web/app/api/shopping/clear-checked/route.ts` (POST).
- `apps/web/lib/shopping.ts` — ingredients to list items (scaled), amount
  display, typed-amount parsing.
- `apps/web/components/AddToShoppingList.tsx` — the recipe-page button.
- `apps/web/app/shop/page.tsx` and `apps/web/components/ShoppingList.tsx` —
  the Shop screen (`/cookbook/shopping` redirects to `/shop`).
- Tests: `tests/shopping-merge.test.ts`, `tests/shopping-input.test.ts`,
  `tests/shopping-list.test.ts`.

## Behavior
- **Adding from a recipe.** The recipe page's bottom bar (`/recipe/:id`,
  `/my-recipes/saved/:id`, the Create result) has an outlined **Add to
  list** button. Signed in, it sends every ingredient scaled by the servings
  stepper's current factor (6 servings of a 3-serving recipe doubles every
  amount), then shows "Added N items · View list" (linking to `/shop`).
  Signed out, it links to `/account`.
- **Adding by hand.** The **Add an item** field on Shop takes text such as
  "2 lemons" or "paper towels", splits it into amount, unit and name, and
  adds it (`POST /api/shopping/items { name, quantity, unit }`, 201
  `{ item }`, 400 `INVALID_ITEM`). It merges with a matching row like any
  other item. Hand-added amounts count toward the row but are not shown as
  a recipe.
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
- **The list.** `/shop` (the Shop tab) shows "Shopping list" and "N items
  from M recipes", the Add an item field, then **To buy · N** and **In the
  basket · N** (checked rows). A row has a round checkbox, the name
  (wrapping), a muted recipe label ("Stuffed Peppers", or "Stuffed Peppers
  + 1 more" for several), and the amount on the right, or "Not specified"
  in italic when there is none. Checked rows show a filled emerald check
  and are struck through.
- **Editing.** Tapping the amount opens an input that accepts "2", "1.5",
  "1 1/2" or "½" (blank = no amount; anything else shows an inline error).
  Enter or leaving the field saves; Escape cancels.
- **Deleting.** On touch screens, swiping a row left past 96px deletes it.
  On mouse/keyboard devices each row has a trash button; on touch screens
  that button is visually hidden but still reachable by keyboard focus and
  screen readers. The terracotta **Clear checked** deletes every checked
  row.
- **States.** Loading shows skeleton rows; a load failure shows an error
  with Try again; an empty list shows a basket illustration, "Nothing here
  yet. Add ingredients from any recipe." and a link to Explore. Adding,
  checking, editing, deleting and clearing update the screen at once and roll back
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
| Type "2 lemons" in Add an item | Row "lemons · 2", no recipe label. |
| Row from two recipes | Label "Stuffed Peppers + 1 more". |
| `/cookbook/shopping` | Redirects to `/shop`. |
| Signed out, open `/shop` | Log-in prompt. |

## Verify
- `pnpm test` (the three shopping test files), `pnpm typecheck`,
  `pnpm build`.
- Signed in with `pnpm dev`: add a recipe at 2x servings, add a second
  recipe sharing an ingredient with the same unit and see one merged row;
  type an item into Add an item;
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
- Hand-added items are stored as a source with a `manual:` key rather than
  a new column, so they merge and recompute exactly like recipe shares.
- Singular/plural is rule-based with a short exception list; unusual words
  may not merge.
- No new dependencies: swipe uses pointer events; validation and queries
  follow ADR-0009 (`packages/domain`).

## Out of scope
- Aisle grouping and copying the list as text.
- Unit conversion and pantry stock.
- Sharing a list with another user.
