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

Do not commit the real `.env` file. The committed `.env.example` documents the required variable.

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

- This feature retrieves and stores individual USDA food references; it does not calculate full recipe nutrition totals.
- USDA search candidates require user confirmation; the first result is not selected automatically.
- Missing nutrient measurements are retained as missing rather than being converted to zero.
- Foundation, SR Legacy and FNDDS measurements are recorded with a 100 g basis. Branded records retain their label serving basis where supplied.
- Bulk USDA dataset ingestion and fuzzy matching are not part of this API-only change.
