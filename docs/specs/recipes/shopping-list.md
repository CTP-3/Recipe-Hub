---
type: feature
---
# Each recipe gets its own shopping list

## Why
People shop for one recipe at a time. A list per recipe, at the servings
they plan to cook, is easier to follow in the shop than one merged list,
and switching between lists is one tap.

## Where it lives
- `packages/db/prisma/schema.prisma` — `ShoppingList` (`shopping_lists`)
  and `ShoppingListItem` (`shopping_items`); migration
  `20261208120000_shopping_lists_per_recipe.sql` (moves old rows, drops
  `ShoppingItem` and `ShoppingItemSource`).
- `packages/domain/src/shopping.ts` — validation, amount parsing, list and
  item queries, all scoped to the user.
- `apps/web/app/api/shopping/lists/route.ts` (GET lists, POST create or
  open a recipe's list), `apps/web/app/api/shopping/lists/[id]/route.ts`
  (GET one list, DELETE),
  `apps/web/app/api/shopping/lists/[id]/items/route.ts` (POST one typed
  item), `apps/web/app/api/shopping/lists/[id]/clear-checked/route.ts`
  (POST), `apps/web/app/api/shopping/items/[id]/route.ts` (PATCH, DELETE).
- `apps/web/lib/shopping.ts` — ingredients to list items (scaled), amount
  display, typed-amount parsing.
- `apps/web/components/AddToShoppingList.tsx` — the recipe-page button.
- `apps/web/app/shop/page.tsx`, `apps/web/components/ShoppingList.tsx`,
  `apps/web/components/shop/NewListSheet.tsx` — the Shop screen
  (`/cookbook/shopping` redirects to `/shop`).
- Tests: `tests/shopping-input.test.ts`, `tests/shopping-list.test.ts`.

## Behavior
- **Data.** `shopping_lists` (id, user_id, recipe_id → the shared recipe,
  servings, created_at; one list per user and recipe) and `shopping_items`
  (id, list_id, name, quantity nullable, unit nullable, checked,
  created_at). A list's name is its recipe's title.
- **Add to list** on a recipe page (`/recipe/:id`, `/my-recipes/saved/:id`,
  the Create result) creates that recipe's list for the user — or opens it
  if it exists — with every ingredient scaled from the recipe's servings to
  the stepper's servings (6 servings of a 3-serving recipe doubles every
  amount), then shows "List ready · View list" linking to
  `/shop?list=<id>`. Adding again replaces that list's items and servings
  with the current ones. Signed out, it links to `/account`. A saved recipe
  with no shared recipe behind it has no Add to list button.
- **Amounts.** A leading amount is read from the quantity ("1 1/2", "½",
  "350ml"); a range uses its upper end. A unit comes from the unit field or
  the quantity text. Text that is not an amount ("to taste") gives no
  quantity and no unit. Plain-text ingredients ("2 cups flour") split into
  amount, unit and name. The stored unit "count" (things counted by the
  piece) is never shown: "eggs · 4", not "4 counts"; the recipe page does
  the same.
- **Shop screen** (`/shop`, the Shop tab):
  - Chips across the top, one per list (the recipe's title, newest first),
    scrollable sideways; the selected chip is filled. `?list=<id>` selects
    a list; otherwise the newest is selected.
  - A card "List for <recipe>" with "N servings" and a link to the recipe.
  - The **Add an item** field, which takes "2 lemons" or "paper towels",
    splits amount, unit and name, and adds it to the selected list.
  - **To buy · N** and **In the basket · N** (checked rows). A row has a
    round checkbox, the name (wrapping) and, when it has one, the amount on
    the right. A row with no amount shows only the name — never "null",
    "undefined", "Not specified" or an empty placeholder. There is no
    source-recipe label on rows. Checked rows show a filled emerald check
    and are struck through.
  - **Clear checked** deletes the selected list's checked rows.
  - A **New list** button at the bottom opens a bottom sheet: the user's
    saved recipes as a single-select list, a servings stepper (starting at
    the recipe's servings, 1–48), and **Create list** — which does the same
    as Add to list for that recipe and selects the new list.
- **Editing.** Tapping an amount opens an input that accepts "2", "1.5",
  "1 1/2" or "½" (blank = no amount; anything else shows an inline error).
  Enter or leaving the field saves; Escape cancels. Swiping a row left past
  96px on touch screens, or its trash button, deletes it.
- **States.** Loading shows skeleton rows; a load failure shows an error
  with Try again. With no lists: a basket illustration, "No shopping lists
  yet. Add one from any recipe." and the New list button. Changes show at
  once and roll back with a message if the request fails.
- **Access.** Every route requires a session (401) and every query is
  scoped by the session user; another user's or an unknown list or item is
  404, and a recipe the user cannot read is 404. Input is validated with
  zod: names 1–120 characters, units up to 24, servings 1–48, 1–100 items
  per list, quantity a positive finite number up to 100 000 or null; PATCH
  accepts only `checked` and `quantity`. Creating or replacing a list is
  one transaction.
- **Existing data.** The migration turns each old recipe share
  (`ShoppingItemSource` with a recipe key) into an item on that user's list
  for that recipe (servings = the recipe's servings), keeping its checked
  state. Hand-typed items and shares from recipes that no longer exist are
  dropped.

## Examples

| State / input | Behavior |
|---|---|
| Add to list on a 3-serving recipe at 6 servings with "1 1/2 cups rice" | List "Fried Rice", 6 servings, row "rice · 3 cups". |
| Add to list again at 3 servings | Same list; row is "1 1/2 cups"; servings 3. |
| Two recipes both use garlic | Two lists, each with its own garlic row. |
| "salt, to taste" | Row reads just "salt". |
| New list → pick "Soup", 2 servings → Create list | Chip "Soup" selected; its card says 2 servings. |
| Type "2 lemons" in Add an item | Row "lemons · 2" on the selected list. |
| Type "lots" as an amount | Inline error; nothing saved. |
| PATCH someone else's item | 404. |
| `/cookbook/shopping` | Redirects to `/shop`. |
| Signed out, open `/shop` | Log-in prompt. |

## Verify
- `pnpm test` (the shopping test files: scaling, create-or-open, replace,
  scoping, the migration on PGlite), `pnpm typecheck`, `pnpm build`.
- Signed in with `pnpm dev`: Add to list from two recipes and switch chips;
  create a list from New list; add a typed item; check, edit, delete and
  clear rows; reload and see the changes kept. Confirm no row shows "null"
  or "Not specified".
- At 390 and 1440px wide: chips scroll sideways without page scroll; the
  last row and New list sit above the bottom nav. Keyboard only: Tab reaches
  each chip, checkbox, amount and trash button with a visible focus ring.

## Constraints & decisions
- One list per recipe replaces the merged list; items no longer merge
  across recipes, so there is no unit or name merging to get wrong.
- Lists point at the shared recipe (`GeneratedRecipe`), so they survive a
  user removing the recipe from their cookbook.
- Re-adding replaces a list's items, overwriting manual edits, so the list
  always matches the chosen servings.
- Hand-typed items on the old merged list had no recipe to belong to and
  are dropped by the migration.
- No new dependencies; validation and queries follow ADR-0009.

## Out of scope
- Merging lists, aisle grouping, copying a list as text.
- Unit conversion and pantry stock.
- Sharing a list with another user.
