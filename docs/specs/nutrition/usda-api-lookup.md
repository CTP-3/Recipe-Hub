# USDA FoodData Central lookup

## Purpose

Provide authenticated, reusable nutrition references for ingredients through USDA FoodData Central while extending the existing Recipe Hub extraction service.

## Request flow

1. A recipe page sends a signed-in user's ingredient names to `POST /api/nutrition/recipe`.
2. The Next.js route validates the payload with Zod and resolves the current Auth.js user.
3. For each name `apps/web/lib/nutrition-lookup.ts` checks the user's saved `NutritionMapping`, then a pinned override (`NUTRITION_OVERRIDES`), then cached generic `NutritionReference` records.
4. Otherwise Next.js calls the FastAPI service at `/nutrition/search` (via `recipeServiceUrl()`) with `dataTypes: ["Foundation", "SR Legacy", "Survey (FNDDS)"]`, then `["Branded"]` only if no generic result scores at least `MIN_MATCH_SCORE`, and fetches the chosen record from `/nutrition/foods/{fdc_id}`. Below the minimum nothing is matched.
5. Zod validates the record before it is cached as a shared `NutritionReference`.

## Routes

### `POST /api/nutrition/recipe`

Request:

```json
{ "names": ["olive oil", "garlic"] }
```

Returns `{ "items": [{ "name", "source": "mapped" | "auto" | "none", "food" }] }`, one per name. Failed or invalid names come back with `food: null`. When the recipe page shows the result is in [nutrition-lookup.md](../recipes/nutrition-lookup.md).

## Python service

The nutrition endpoints are added to the existing `services/recipe-extraction/main.py` FastAPI application. The existing development launcher starts it on port `8001` and loads `services/recipe-extraction/.env` when that file exists.

Create `services/recipe-extraction/.env` locally with:

```env
USDA_API_KEY=your_usda_api_key
```

Do not commit the real `.env` file. The committed `.env.example` documents the required variable. Get a free key at https://fdc.nal.usda.gov/api-key-signup. Docker Compose already loads this file for the extraction service (`env_file` in `docker-compose.yml`).

The service sends the key in the `X-Api-Key` header, never as a query parameter, so it does not appear in logged URLs. Ingredient names are cleaned and validated before they are sent, and search results are cached in memory for 24 hours.

`POST /nutrition/search` takes `{ "name": string, "dataTypes"?: [...] }`. `dataTypes` is an optional subset (1–4) of `Foundation`, `SR Legacy`, `Survey (FNDDS)`, `Branded`; omitted, all four are searched. Each search asks USDA for 25 results; the cache key includes the data types.

## Database models

- `NutritionReference`: one record per USDA FDC ID, including nutrient identifiers, values, units, portions and reference basis metadata.
- `NutritionMapping`: a user's normalized ingredient name mapped to a nutrition reference. Existing rows are honoured; the app no longer creates new ones.

The unique constraints prevent duplicate FDC records and duplicate mappings for the same user/name pair.

## Local verification

Start the repository with `pnpm dev`, after configuring the Python service's `.env`. The existing dev launcher starts FastAPI on port `8001`.

Ask for a summary through the API:

```bash
curl -X POST http://localhost:3000/api/nutrition/recipe \
  -H 'Content-Type: application/json' \
  -d '{"names":["chicken breast","olive oil"]}'
```

This route requires an authenticated Auth.js session. Use the signed-in web session when testing in a browser or an authenticated HTTP client.

## Scope and limitations

- Recipe totals are estimates of calories, protein, carbs and fat only; ingredients whose amount cannot be weighed are listed as not counted.
- The recipe summary uses USDA's best generic match automatically for display and never saves it as the user's choice.
- Missing nutrient measurements are retained as missing rather than being converted to zero.
- Foundation, SR Legacy and FNDDS measurements are recorded with a 100 g basis. Branded records retain their label serving basis where supplied.
- Bulk USDA dataset ingestion and fuzzy matching are not part of this API-only change.
