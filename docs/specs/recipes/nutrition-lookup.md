---
type: feature
---
# Recipe pages show a USDA nutrition estimate when enough can be counted

## Why
People want a rough idea of calories and macros per serving. USDA
FoodData Central gives reliable per-food numbers; the app should show an
estimate only when it can stand behind it, and show nothing otherwise.

## Where it lives
- `apps/web/app/api/nutrition/recipe/route.ts` — per-ingredient USDA matches
  for a whole recipe.
- `apps/web/app/api/recipes/service-url.ts` — resolves the Python service.
- `services/recipe-extraction/main.py`, `nutrition.py` — USDA search and
  food-detail endpoints (server-side; see
  [usda-api-lookup.md](../nutrition/usda-api-lookup.md)).
- `apps/web/lib/nutrition-math.ts` — grams conversion, macro totals,
  `NUTRITION_MIN_COUNTED_SHARE`, `hasEnoughForEstimate`.
- `apps/web/components/RecipeNutrition.tsx` — `useRecipeNutrition`,
  `nutritionEstimate`, `NutritionCard`; used by `RecipeDetail.tsx`.
- `packages/domain/src/nutrition.ts` — name cleaning, cached references,
  user mapping reads.
- `packages/db/prisma/schema.prisma` — `NutritionReference`,
  `NutritionMapping`.
- Tests: `tests/nutrition-math.test.ts`, `tests/nutrition-estimate.test.ts`,
  `tests/nutrition-recipe-route.test.ts`,
  `services/recipe-extraction/tests/test_nutrition.py`.

## Behavior
- `POST /api/nutrition/recipe { names: string[] }` requires a session (401
  otherwise); 1–40 names of at most 400 characters, anything else 400.
  Names are cleaned (NFKC, control characters and stray symbols removed,
  whitespace collapsed; 2–160 characters with a letter) before any lookup;
  an unusable name is skipped. Each distinct name is looked up once, four at
  a time: the user's own `NutritionMapping` (`mapped`); else a cached
  `NutritionReference`, generic foods preferred (`auto`); else USDA's best
  generic match through the Python service, its full record fetched,
  validated and cached (`auto`). The response is
  `{ items: [{ name, source, food }] }` in request order; a name that finds
  nothing or fails is `source: "none"`, `food: null` and never fails the
  whole response.
- An ingredient is **counted** when its amount converts to grams without
  guessing: mass units directly; volume units through the food's USDA
  portion weights (or a density from another volume portion); counted items
  ("2 cloves", "1 large") through a matching USDA portion. "To taste",
  unknown units and amounts the recipe does not give are not counted.
- An estimate **exists** when at least `NUTRITION_MIN_COUNTED_SHARE` (half)
  of the ingredients are counted (`hasEnoughForEstimate`). The page skips
  the lookup entirely when fewer than that share even have a measurable
  amount.
- When an estimate exists, signed-in users see a sage card after the
  ingredients: "Nutrition · estimate per serving" with four columns —
  kcal, protein, carbs, fat (grams). Recipes without stated servings show
  the current batch instead. Without an estimate — signed out, loading,
  lookup failed, or too little counted — there is no card, placeholder or
  error; the rest of the recipe always renders.
- Ingredient rows are not interactive; there is no per-ingredient lookup
  sheet, search or "Use this" control.
- The USDA key stays in the Python service's environment and is sent in the
  `X-Api-Key` header; the browser only talks to `/api/nutrition/recipe`.

## Examples

| State / input | Behavior |
|---|---|
| Signed in, 6 of 8 ingredients counted | Card with per-serving kcal, protein, carbs, fat. |
| 3 of 8 counted | No card. |
| 1 of 2 counted | Card (exactly half). |
| Signed out | No card; no nutrition request. |
| Python service down | No card; recipe renders normally. |
| Servings stepper 4 → 6 | Per-serving values stay the same. |
| `names` with 41 entries | 400. |
| Name `"<>{}"` | Skipped (`source: "none"`). |

## Verify
- `pnpm test` (the three nutrition test files above; the threshold is
  covered at, just below and just above one half), `pnpm typecheck`,
  `pnpm build`; `cd services/recipe-extraction && python3 -m unittest
  tests.test_nutrition tests.test_api_routes -v`.
- With `USDA_API_KEY` set and signed in: a recipe with mostly weighed
  amounts shows the card; one with mostly "to taste" shows none. Stop the
  Python service and reload: the recipe renders, no card, no error.
- Check that the USDA key appears in no browser request, URL or log line.

## Constraints & decisions
- Totals never guess a weight; an estimate built from fewer than half the
  ingredients is hidden rather than shown with a caveat, so a visible
  number is always reasonably grounded.
- USDA access stays in the existing FastAPI service; no new deployable.
- Automatic matches are cached as shared references but never saved as a
  user's choice. Existing `NutritionMapping` rows are still honoured.
- Missing nutrient measurements stay missing, never zero.
- Validation and queries live in `packages/domain` (ADR-0009).

## Out of scope
- Choosing a different USDA match per ingredient.
- Nutrients beyond calories, protein, carbs and fat.
- Bulk USDA ingestion, fuzzy matching, nutrition at extraction time.
