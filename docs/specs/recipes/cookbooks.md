---
type: feature
---
# Saved recipes can be filed into cookbooks, opened like a book

## Why
A long list of saved recipes gets hard to browse. Cookbooks let people
group them ("Weeknight dinners", "Baking") and leaf through them the way
they would a real cookbook.

## Where it lives
- `packages/db/prisma/schema.prisma` — `Cookbook` model (`name`, `icon`) and
  `SavedRecipe.cookbookId`; migration
  `20261207120000_cookbooks_and_preferences.sql`.
- `packages/domain/src/cookbooks.ts` — `COOKBOOK_ICONS`, validation and
  owner-scoped queries.
- `apps/web/app/api/cookbooks/route.ts` — `GET` list, `POST` create.
- `apps/web/app/api/cookbooks/[id]/route.ts` — `GET` with pages, `PATCH`,
  `DELETE`.
- `apps/web/app/api/recipes/saved/[id]/route.ts` — `PATCH { cookbookId }`
  files a saved recipe.
- `apps/web/lib/cookbook-pages.ts` — one book page per saved recipe.
- `apps/web/components/cookbook/Cookbook.tsx` (the grid),
  `CookbookSheet.tsx` (new / edit sheet), `CookbookBook.tsx` (book view),
  `CookbookChooser.tsx` (Save to cookbook), `cookbook-icons.tsx`.

## Behavior
- A cookbook belongs to one user, has a name of 1–60 characters (trimmed,
  unique per user) and an icon, one of 16 keys: `book`, `utensils`, `soup`,
  `leaf`, `cake`, `flame`, `quick`, `heart`, `pancakes`, `apple`, `carrot`,
  `bread`, `fish`, `egg`, `pizza`, `coffee` (`COOKBOOK_ICONS`). The icon
  defaults to `book`; anything else is rejected by the server and an
  unknown stored value shows as `book`.
- A saved recipe is in at most one cookbook, or none ("Just Recipes").
- `GET /api/cookbooks` returns the caller's cookbooks, oldest first, each
  with `id`, `name`, `icon`, `recipeCount`.
- `POST /api/cookbooks { name, icon? }` creates one (201). A bad name or
  icon, or an unknown field, is 400 `INVALID_COOKBOOK`; a name the user
  already has is 409 `DUPLICATE_COOKBOOK`.
- `GET /api/cookbooks/:id` returns the cookbook with `pages`: its recipes in
  the order they were saved, each with title, link, cover, time, servings,
  ingredient and step counts.
- `PATCH /api/cookbooks/:id { name?, icon? }` renames or changes the icon
  (at least one field; same errors as create).
- `DELETE /api/cookbooks/:id` deletes it (204). Its recipes stay saved and
  return to Just Recipes.
- `PATCH /api/recipes/saved/:id { cookbookId }` files the caller's bookmark
  into the caller's cookbook, or out with `null`; anything else is 400.
- Someone else's or an unknown cookbook or bookmark is 404 and nothing
  changes. Every route is 401 when signed out.
- Cookbook → Cookbooks (`/cookbook/cookbooks`) is a 2-column grid of pastel
  cards (rose, mint, sand, sky in turn): the icon in a cream circle, the
  name in Fraunces and "N recipes". The grid ends with a dashed **New
  cookbook** card.
- **New cookbook** opens a bottom sheet: a Name field and a 4×4 picker of
  16 icon-only tiles in the key order above, with no visible text labels.
  Each tile is a toggle button with `aria-pressed` and an `aria-label`
  naming the icon (Book, Dishes, Soups, Veggie, Dessert, Spicy, Quick,
  Favorites, Pancakes, Apple, Carrot, Bread, Fish, Egg, Pizza, Coffee); the
  chosen one shows a check. **Create cookbook** saves it; errors show in the sheet. The same
  sheet, titled "Edit cookbook", renames it or changes its icon.
- Tapping a card opens the book view over everything: the emerald cover
  (icon, name, count) swings open on its left spine to the Contents page.
  Then a close (X) button, "<name> · page 2 of 6", one page with stacked
  edges and a curled corner, previous / next buttons and page dots. Page 1
  is Contents (each recipe with its page number, plus Edit and Delete with a
  confirmation); every recipe has a page (art, title, time, servings,
  "5 ingredients · 6 steps", **Open recipe**). An empty cookbook has a
  friendly Contents page explaining how to add recipes.
- Swiping, the buttons and the ← / → keys turn pages; Escape, X and the
  browser Back button close the book (opening it adds one history entry).
  Only `transform` and `opacity` animate. With reduced motion the cover is
  skipped and pages fade.

## Examples

| State / input | Behavior |
|---|---|
| `POST /api/cookbooks { "name": "  Weeknight  " }` | 201, `Weeknight`, icon `book`, `recipeCount` 0. |
| `POST { "name": "Soups", "icon": "soup" }` | 201 with icon `soup`. |
| `POST { "name": "Pizza night", "icon": "pizza" }` | 201 with icon `pizza`. |
| `POST { "name": "X", "icon": "burger" }` | 400 `INVALID_COOKBOOK`. |
| Same name again | 409 `DUPLICATE_COOKBOOK`. |
| `PATCH { "icon": "cake" }` on own cookbook | 200; card shows the cake. |
| File own recipe into another user's cookbook | 404; recipe unchanged. |
| Delete a cookbook holding a recipe | 204; the recipe is still saved, in Just Recipes. |
| Open a cookbook with 5 recipes | Cover opens; "page 1 of 6" is Contents. |
| Press → then Back | Page 2, then the book closes. |
| Any route signed out | 401. |

## Verify
- `pnpm test` runs `tests/cookbooks.test.ts` against in-memory PGlite
  (routes + domain, session mocked): create, icons, duplicates, pages,
  filing, foreign 404s, delete.
- Signed in at `/cookbook/cookbooks`: create a cookbook with an icon, file a
  recipe into it from a recipe page, open the book, turn pages by swipe,
  buttons and arrow keys, close with Escape and with Back, edit the icon,
  delete it. Repeat once with reduced motion on.
- Keyboard only: every tile, page control and close button is reachable with
  a visible focus ring.

## Constraints & decisions
- One cookbook per saved recipe (a `cookbookId` column, not a join table)
  because the interaction is "file into a folder".
- Deleting a cookbook is a hard delete; it has no `deletedAt` and holds no
  data of its own beyond its name and icon.
- Icons are stored as keys, checked by a database constraint and the domain
  schema, so the client cannot store arbitrary markup or URLs.
- The table was renamed from `Board` (and the unused legacy `Cookbook` table
  dropped) so code, routes and UI share one word.

## Out of scope
- Reordering cookbooks or pages, and sharing cookbooks with others, do not
  exist.
- Saving and removing bookmarks: [cookbook.md](cookbook.md).
