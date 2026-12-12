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
  for a whole recipe; `apps/web/lib/nutrition-lookup.ts` resolves each name.
- `apps/web/lib/nutrition-matching.ts` — `matchScore`, `MIN_MATCH_SCORE`,
  `chooseCandidate`, `NUTRITION_OVERRIDES`.
- `apps/web/lib/parse-quantity.ts` (mirrored by
  `services/recipe-extraction/quantity.py`) — amount and unit from quantity
  text; cases shared in `tests/fixtures/quantity-cases.json`.
- `apps/web/lib/nutrition-densities.ts` — approximate density and count
  tables.
- `apps/web/app/api/recipes/service-url.ts` — resolves the Python service.
- `services/recipe-extraction/main.py`, `nutrition.py` — USDA search and
  food-detail endpoints (server-side; see
  [usda-api-lookup.md](../nutrition/usda-api-lookup.md)).
- `apps/web/lib/nutrition-math.ts` — grams conversion, macro totals,
  `NUTRITION_MIN_COUNTED_SHARE`, `hasEnoughForEstimate`,
  `isNegligibleIngredient`.
- `apps/web/components/RecipeNutrition.tsx` — `useRecipeNutrition`,
  `nutritionEstimate`, `NutritionCard` (collapsible); used by
  `RecipeDetail.tsx`.
- `packages/domain/src/nutrition.ts` — name cleaning, cached references,
  user mapping reads.
- `packages/db/prisma/schema.prisma` — `NutritionReference`,
  `NutritionMapping`.
- `scripts/backfill-ingredient-units.ts` — one-off rewrite of stored
  recipes into the split quantity/unit form (dry run unless `--apply`).
- Tests: `tests/nutrition-math.test.ts`, `tests/nutrition-estimate.test.ts`,
  `tests/nutrition-matching.test.ts`, `tests/nutrition-recipe-route.test.ts`,
  `tests/parse-quantity.test.ts`,
  `services/recipe-extraction/tests/test_nutrition.py`, `test_quantity.py`.

## Behavior
- `POST /api/nutrition/recipe { names: string[] }` requires a session (401
  otherwise); 1–40 names of at most 400 characters, anything else 400.
  Names are cleaned (NFKC, control characters and stray symbols removed,
  whitespace collapsed; 2–160 characters with a letter) before any lookup;
  an unusable name is skipped. Each distinct name is looked up once, four at
  a time: the user's own `NutritionMapping` (`mapped`); else a pinned
  override (`NUTRITION_OVERRIDES`: salt, pepper, flour, burger sauce,
  cornstarch, egg, chicken breast, vinegar and their variants); else the
  best cached generic `NutritionReference`; else a USDA search limited to
  Foundation, SR Legacy and FNDDS, then Branded only if no generic food
  scores at least `MIN_MATCH_SCORE` (0.6); the chosen record is fetched,
  validated and cached (all `auto`). Below the minimum score the name is
  not matched. Among generic foods that pass, the higher score wins, then
  Foundation/SR Legacy over FNDDS, then the shorter description. The
  response is
  `{ items: [{ name, source, food }] }` in request order; a name that finds
  nothing or fails is `source: "none"`, `food: null` and never fails the
  whole response.
- Quantities are read as a number and a unit, whether the unit is in the
  unit field or inside the text: "2 tbsp", "1/2 tsp", "1 1/2 cups",
  "800g", "800 g", "2", "2 large". Units normalize to g, kg, oz, lb, ml, l,
  tsp, tbsp, cup, fl_oz or count (with an optional size word). Extraction
  stores them split; older rows are read the same way.
- An ingredient is **counted** when its amount converts to grams: mass
  units directly; volume units through the food's USDA portion weights
  (a plain "1 tbsp" portion first, then one like "serving (2 tbsp)", then a
  density from another volume portion), else the approximate density
  table; counted items ("2 cloves", "1 large", "2") through a matching USDA
  portion, else the approximate count table (large egg ≈ 50 g). "To taste",
  unknown units and sizes, and amounts the recipe does not give are not
  counted.
- **Negligible** ingredients — salt, pepper, dried spices (including
  garlic/onion/chili *powder*), herbs and water — are left out of the
  threshold on both sides. Their grams still add to the totals when they
  convert.
- `NUTRITION_MIN_COUNTED_SHARE` (0.5) measures counted non-negligible
  ingredients ÷ all non-negligible ingredients. An estimate **exists** when
  that share is at least one half (`hasEnoughForEstimate`). The page skips
  the lookup entirely when fewer than that share even have a measurable
  amount.
- When an estimate exists, signed-in users see a sage section at the very
  bottom of the recipe content — below the steps and tips, above the admin
  controls, the "Added by" note and the bottom bar. It starts collapsed:
  only a full-width button (at least 44px) labelled **View macro
  estimations**, with `aria-expanded="false"` and `aria-controls` naming the
  panel. Activating it (click, Enter or Space) opens the panel, sets
  `aria-expanded="true"` and relabels it **Hide macro estimations**; again
  closes it. The panel holds the estimate label ("estimate per serving"),
  four columns — kcal, protein, carbs, fat (grams) — "Based on 6 of 10
  ingredients" (counted / total, negligible ones excluded), and a visible
  note: "Estimates come from USDA FoodData Central and can be off. Salt,
  spices, herbs and water are not counted." Recipes without a positive
  servings value show the whole recipe — "estimate · whole recipe", or
  "estimate · whole recipe × 2" when the stepper is at 2 batches; servings
  are never inferred and nothing is divided by a missing or zero value.
  The panel's values follow the stepper while open or closed. Without an
  estimate — signed out, loading, lookup failed, or too little counted —
  there is no button, section, placeholder or error; the rest of the recipe
  always renders.
- The estimate covers the ingredients of every section of a multi-part
  recipe. Ingredient rows repeated exactly within one section (same name,
  amount and unit; see [cookbook.md](cookbook.md)) are looked up and counted
  once; the same row in two sections is counted in each.
- Ingredient rows are not interactive; there is no per-ingredient lookup
  sheet, search or "Use this" control.
- The USDA key stays in the Python service's environment and is sent in the
  `X-Api-Key` header; the browser only talks to `/api/nutrition/recipe`.

## Examples

| State / input | Behavior |
|---|---|
| Signed in, 6 of 8 ingredients counted | "View macro estimations" (collapsed) at the bottom; opened: per-serving kcal, protein, carbs, fat; "Based on 6 of 8 ingredients"; the USDA note. |
| Open it | Label "Hide macro estimations", `aria-expanded="true"`. |
| 3 of 8 counted | No section. |
| 1 of 2 counted | Section (exactly half). |
| 14 ingredients, 4 of them salt/pepper/spices, 6 of the other 10 counted, no servings | Opened: "estimate · whole recipe", "Based on 6 of 10 ingredients". |
| "2 eggs" listed twice | Counted once: "Based on 1 of 1 ingredient". |
| "flour" | Pinned to all-purpose wheat flour, not a search result. |
| A name whose best generic match scores below 0.6 | Branded match if one passes, else not matched. |
| "5 tbsp" burger sauce, USDA portions "1 tbsp" 16 g and "serving (2 tbsp)" 30 g | 80 g. |
| Signed out | No section; no nutrition request. |
| Python service down | No section; recipe renders normally. |
| Servings stepper 4 → 6 | Per-serving values stay the same. |
| `names` with 41 entries | 400. |
| Name `"<>{}"` | Skipped (`source: "none"`). |

## Verify
- `pnpm test` (the nutrition and quantity test files above, and
  `tests/nutrition-card.test.tsx`: collapsed on first render, the open
  view, nothing without an estimate, and its place below the steps and tips;
  the threshold
  is covered at, just below and just above one half, and on the extracted
  "McChicken Burger at Home" recipe), `pnpm typecheck`, `pnpm build`;
  `cd services/recipe-extraction && python3 -m unittest
  tests.test_nutrition tests.test_api_routes tests.test_quantity -v`.
- With `USDA_API_KEY` set and signed in: a recipe with mostly weighed
  amounts shows "View macro estimations" below the steps and tips; open and
  close it by keyboard; one with mostly "to taste" shows none. Stop the
  Python service and reload: the recipe renders, no section, no error.
- Check that the USDA key appears in no browser request, URL or log line.

## Constraints & decisions
- Weights come from USDA portions first. The density and count tables are
  approximate by design (one editable file) and only fill gaps USDA leaves,
  mostly Branded foods, which have no portions. An estimate built from
  fewer than half the relevant ingredients is hidden rather than shown with
  a caveat, so a visible number is reasonably grounded; the panel always
  says "estimate", how many ingredients it rests on, and that it can be off.
- The estimate is collapsed and last because it is secondary to cooking:
  ingredients and steps come first, and the numbers show only when asked
  for.
- Salt, spices and herbs would otherwise sink most recipes below the
  threshold while adding almost nothing, so they do not count either way.
- Servings are not inferred: a guessed divisor would present an invented
  number as per-serving. Whole-recipe totals are true to what was counted.
- Generic USDA foods (Foundation, SR Legacy, FNDDS) beat Branded ones; a
  Branded label describes one product. Overrides pin names that search
  reliably gets wrong; the scoring is a word-overlap heuristic.
- USDA access stays in the existing FastAPI service; no new deployable.
- Automatic matches are cached as shared references but never saved as a
  user's choice. Existing `NutritionMapping` rows are still honoured.
- Missing nutrient measurements stay missing, never zero.
- Validation and queries live in `packages/domain` (ADR-0009).

## Out of scope
- Choosing a different USDA match per ingredient.
- Nutrients beyond calories, protein, carbs and fat.
- Bulk USDA ingestion, nutrition at extraction time, inferring servings.
