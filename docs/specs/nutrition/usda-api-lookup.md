# USDA FoodData Central lookup

## Purpose

Provide authenticated, reusable nutrition references for ingredients through USDA FoodData Central while extending the existing Recipe Hub extraction service.

## Request flow

1. A signed-in user submits an ingredient name to `POST /api/nutrition/search`.
2. The Next.js route validates the payload with Zod and resolves the current Auth.js user.
3. The domain layer checks the user's saved `NutritionMapping` first.
4. If no mapping exists, it searches the locally cached `NutritionReference` records.
5. If no local candidate exists, Next.js calls the existing FastAPI service at `/nutrition/search` using `recipeServiceUrl()`.
6. The user selects an FDC ID and submits it to `POST /api/nutrition/confirm`.
7. The backend reuses a cached record or retrieves the complete USDA record from `/nutrition/foods/{fdc_id}`.
8. Zod validates the returned record. A Prisma transaction upserts the `NutritionReference` and the user's `NutritionMapping`.

## Routes

### `POST /api/nutrition/search`

Request:

```json
{ "name": "chicken breast" }
```

Possible response sources:

- `mapping`: the current user's saved selection.
- `catalog`: matching records already stored in PostgreSQL.
- `usda`: candidate records returned by FoodData Central.

### `POST /api/nutrition/recipe`

Request:

```json
{ "names": ["olive oil", "garlic"] }
```

Returns `{ "items": [{ "name", "source": "mapped" | "auto" | "none", "food" }] }`, one per name, for the recipe page summary. Saved choices first, then cached records, then USDA's best generic match (cached, not saved as the user's choice). Failed or invalid names come back with `food: null`.

### `POST /api/nutrition/confirm`

Request:

```json
{ "name": "chicken breast", "fdcId": 123456 }
```

The server does not trust nutrition values supplied by the browser. It retrieves and validates the full USDA record before persistence if that FDC ID is not already cached.

## Python service

The nutrition endpoints are added to the existing `services/recipe-extraction/main.py` FastAPI application. The existing development launcher starts it on port `8001` and loads `services/recipe-extraction/.env` when that file exists.

Create `services/recipe-extraction/.env` locally with:

```env
USDA_API_KEY=your_usda_api_key
```

Do not commit the real `.env` file. The committed `.env.example` documents the required variable. Get a free key at https://fdc.nal.usda.gov/api-key-signup. Docker Compose already loads this file for the extraction service (`env_file` in `docker-compose.yml`).

The service sends the key in the `X-Api-Key` header, never as a query parameter, so it does not appear in logged URLs. Ingredient names are cleaned and validated before they are sent, and search results are cached in memory for 24 hours.

## Database models

- `NutritionReference`: one record per USDA FDC ID, including nutrient identifiers, values, units, portions and reference basis metadata.
- `NutritionMapping`: one user-approved normalized ingredient name mapped to a nutrition reference.

The unique constraints prevent duplicate FDC records and duplicate mappings for the same user/name pair.

## Local verification

Start the repository with `pnpm dev`, after configuring the Python service's `.env`. The existing dev launcher starts FastAPI on port `8001`.

Search through the API:

```bash
curl -X POST http://localhost:3000/api/nutrition/search \
  -H 'Content-Type: application/json' \
  -d '{"name":"chicken breast"}'
```

Confirm a candidate using an FDC ID returned by the search:

```bash
curl -X POST http://localhost:3000/api/nutrition/confirm \
  -H 'Content-Type: application/json' \
  -d '{"name":"chicken breast","fdcId":123456}'
```

These routes require an authenticated Auth.js session. Use the signed-in web session when testing in a browser or an authenticated HTTP client.

## Scope and limitations

- Recipe totals are estimates of calories, protein, carbs and fat only; ingredients whose amount cannot be weighed are listed as not counted.
- The recipe summary uses USDA's best generic match automatically for display; it becomes the user's saved choice only when they confirm it.
- Missing nutrient measurements are retained as missing rather than being converted to zero.
- Foundation, SR Legacy and FNDDS measurements are recorded with a 100 g basis. Branded records retain their label serving basis where supplied.
- Bulk USDA dataset ingestion and fuzzy matching are not part of this API-only change.
