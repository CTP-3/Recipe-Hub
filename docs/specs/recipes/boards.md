---
type: feature
---
# Saved recipes can be filed into boards

## Why
A long list of saved recipes gets hard to browse. Boards let people group
them ("Weeknight dinners", "Baking") the way they would on a pinboard.

## Where it lives
- `packages/db/prisma/schema.prisma` — `Board` model and
  `SavedRecipe.boardId`; migration `20261205120000_boards.sql`.
- `packages/domain/src/boards.ts` — validation and owner-scoped queries.
- `apps/web/app/api/boards/route.ts` — `GET` list, `POST` create.
- `apps/web/app/api/boards/[id]/route.ts` — `DELETE`.
- `apps/web/app/api/recipes/saved/[id]/route.ts` — `PATCH { boardId }` moves a
  saved recipe.
- `apps/web/components/cookbook/Cookbook.tsx` — the Boards tab and the board
  picker on saved cards.

## Behavior
- A board belongs to one user and has a name of 1–60 characters (trimmed).
  Names are unique per user.
- A saved recipe is in at most one board, or in none.
- `GET /api/boards` returns the caller's boards, oldest first, each with
  `recipeCount`.
- `POST /api/boards { name }` creates a board (201). A missing, blank or
  too-long name is 400 `INVALID_NAME`; a name the user already has is 409
  `DUPLICATE_BOARD`.
- `PATCH /api/recipes/saved/:id { boardId }` moves the caller's bookmark into
  the caller's board, or out of any board with `boardId: null`. A body
  without a string or null `boardId` is 400. Someone else's (or an unknown)
  bookmark or board is 404 and nothing changes.
- `DELETE /api/boards/:id` deletes the caller's board (204). Its recipes stay
  saved and become unsorted. Someone else's or an unknown board is 404.
- All board routes return 401 with the standard error shape when signed out.
- Cookbook → Boards shows the boards as 132px tiles in a two-column grid,
  cycling blush/peppers, mint/stew and sand/rice-bowl art, each with the
  name and recipe count, ending with a dashed **New board** tile that turns
  into a name field with Create and Cancel. Opening a tile lists its
  recipes and offers Delete board after a confirmation. Below the tiles,
  "Recently saved" lists the two newest bookmarks. In Cookbook → Saved
  each row has a board picker ("No board" or any board).

## Examples

| State / input | Behavior |
|---|---|
| `POST /api/boards { "name": "  Weeknight  " }` | 201, board named `Weeknight`, `recipeCount` 0. |
| Same name again | 409 `DUPLICATE_BOARD`. |
| `POST /api/boards { "name": "" }` or 61 characters | 400 `INVALID_NAME`. |
| Move own recipe into own board | 200; the board's `recipeCount` goes up by one. |
| Move own recipe into another user's board | 404; recipe unchanged. |
| Delete a board holding a recipe | 204; the recipe is still saved with no board. |
| Any board route signed out | 401. |

## Verify
- `pnpm test` runs `tests/boards.test.ts` against in-memory PGlite (routes +
  domain, session mocked).
- Signed in at `/cookbook?tab=boards`: create a board, file a recipe from
  Saved, open the board, delete it and confirm the recipe is back in Saved
  with "No board".

## Constraints & decisions
- One board per saved recipe (a `boardId` column, not a join table) because
  the interaction is "move into a folder". Many-to-many would be a later,
  deliberate change.
- Deleting a board is a hard delete; boards have no `deletedAt` and hold no
  data of their own beyond the name.
- Boards are stored in Postgres, not the browser, so they follow the account
  across devices and obey the same owner-scoping rules as bookmarks.

## Out of scope
- Renaming or reordering boards, and sharing boards with others, do not exist.
- Saving and removing bookmarks: [cookbook.md](cookbook.md).
