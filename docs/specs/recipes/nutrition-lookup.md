type: feature

USDA nutrition references are searchable and reusable by users

Why

Recipe Hub stores ingredient information for recipes but does not provide a reusable mechanism for retrieving comprehensive nutritional information from an external food database.

Integrating USDA FoodData Central lets signed-in users see an estimated calories / protein / carbs / fat summary on every recipe, and allows authenticated users to search for nutritional references for recipe ingredients, including calories, macronutrients, vitamins, and minerals. Previously selected ingredient matches are stored so users can reuse them without repeatedly querying the USDA API.

Where it lives

apps/web/app/api/nutrition/search/route.ts — authenticated ingredient nutrition search endpoint.

apps/web/app/api/nutrition/confirm/route.ts — confirms and persists a selected USDA food reference.

apps/web/app/api/recipes/service-url.ts — resolves the nutrition endpoints on the existing Python service.

services/recipe-extraction/main.py — exposes USDA nutrition search and food-detail endpoints through the existing FastAPI application.

services/recipe-extraction/nutrition.py — communicates with USDA FoodData Central and normalizes returned food records.

services/recipe-extraction/.env.example — documents the USDA API key configuration.

services/recipe-extraction/tests/test_nutrition.py and tests/test_api_routes.py — test USDA response parsing, normalization, name cleaning, the search cache and API error handling.

apps/web/app/api/nutrition/recipe/route.ts — per-ingredient matches for a whole recipe (the recipe page summary).

apps/web/lib/nutrition-math.ts — amount-to-grams conversion and macro totals (pure functions).

apps/web/components/RecipeNutrition.tsx — the Nutrition row and the ingredient nutrition sheet; wired into apps/web/components/RecipeDetail.tsx.

tests/nutrition-api-routes.test.ts, tests/nutrition-recipe-route.test.ts, tests/nutrition-math.test.ts — route and maths tests.

packages/domain/src/nutrition.ts — defines Zod validation schemas, ingredient name normalization, user-scoped lookups, and nutrition persistence.

packages/domain/src/index.ts — exports nutrition domain operations.

packages/db/prisma/schema.prisma — defines the NutritionReference and NutritionMapping models and their relationships.

packages/db/prisma/migrations/ — contains the additive PostgreSQL nutrition migration.

docs/specs/README.md — lists this feature specification.

Behavior

Ingredient search

The application exposes POST /api/nutrition/search for authenticated users.

The endpoint derives the current user exclusively through currentUserId() from the Auth.js database session.

The client does not supply a user ID.

The request body contains an ingredient name.

The shared Zod schema validates the request before domain operations execute.

Ingredient names are normalized using Unicode normalization, lowercase conversion, trimming, and whitespace collapsing.

Ingredient names are cleaned before any lookup, in both the web domain schemas and the Python service: Unicode NFKC, control characters and symbols other than letters, digits, spaces and - ' , & ( ) / % . removed, whitespace collapsed. After cleaning a name must contain between 2 and 160 characters and at least one letter; otherwise the request is rejected with 400 (or, in the recipe summary, that ingredient is skipped).

The lookup order is:

Search NutritionMapping for an existing mapping belonging to the authenticated user.

If no mapping exists, search the locally stored NutritionReference records using case-insensitive description matching.

If no suitable local records are returned, request matching food records from USDA FoodData Central through the existing FastAPI service.

Return matching candidates without automatically saving an unconfirmed USDA selection.

The USDA search returns up to five candidate food records. The Python service caches search results in memory for 24 hours (at most 2000 names) to stay within USDA's hourly request limit.

A candidate contains its USDA FDC identifier, food description, and available food data type.

USDA service integration

The existing FastAPI application in services/recipe-extraction/main.py exposes POST /nutrition/search.

The Python endpoint invokes the USDA FoodData Central food search API.

The service exposes GET /nutrition/foods/{fdc_id} for retrieving the complete selected food record.

The existing recipe extraction service URL configuration is reused through recipeServiceUrl().

The nutrition endpoints use the existing RECIPE_SERVICE_URL configuration and default local service port of 8001.

USDA communication remains server-side. The browser never receives the USDA API key. The key is sent to USDA in the X-Api-Key header, never in the URL, so it cannot appear in logged URLs or error messages.

The service uses a 30-second timeout for USDA HTTP requests.

Nutrition record confirmation

The application exposes POST /api/nutrition/confirm.

The request contains the ingredient name and selected USDA FDC identifier.

The endpoint derives the authenticated user from the Auth.js session.

The endpoint validates the ingredient name and requires a positive integer FDC identifier.

The server retrieves the complete USDA food record rather than trusting nutrient values supplied by the client.

If the reference already exists in PostgreSQL, the application reuses it.

If the reference is missing, the application retrieves the complete food record through FastAPI.

The returned food record is validated before persistence.

The application preserves:

USDA FDC identifier.

Food description.

Food data type.

Available nutrient identifiers and names.

Nutrient amounts and measurement units.

Available food portions and serving information.

Available nutritional measurement basis.

Missing nutrient measurements remain absent or null rather than being interpreted as zero.

Recipe nutrition summary

The application exposes POST /api/nutrition/recipe for authenticated users (401 otherwise). The body is { names: string[] }, 1 to 40 names of at most 400 characters each; anything else is 400.

Each distinct cleaned name is looked up once, four at a time, in this order: the user's own NutritionMapping (source "mapped"); else a cached NutritionReference matching the name, generic foods (Foundation, SR Legacy, Survey (FNDDS)) preferred (source "auto"); else a USDA search through the Python service, best generic candidate, full record fetched, validated and cached as a NutritionReference without creating a mapping (source "auto").

The response is { items: [{ name, source, food }] } in request order. food holds the FDC ID, description, data type, calories/protein/carbs/fat per basis, the basis in grams and the USDA portion weights. A name that is invalid, finds nothing or fails returns source "none" and food null; one failure never fails the whole response.

An automatic match is never saved as the user's choice. A choice is saved only through POST /api/nutrition/confirm.

Recipe page

The recipe page (/recipe/:id, /my-recipes/saved/:id and the Create result) has a collapsed "Nutrition" row after Steps, styled like the Steps row. Opening it the first time loads the summary from POST /api/nutrition/recipe; a skeleton shows while loading. The row then shows calories, protein, carbs and fat per serving (or for the current batch when the recipe states no servings), "Total for N servings" following the servings stepper, "Estimate from USDA FoodData Central · X of Y ingredients counted", and the names of ingredients not counted.

An ingredient is counted only when its amount converts to grams without guessing: mass units directly; volume units through the food's USDA portion weights (or its density from another volume portion); counted items ("2 cloves", "1 large", "3") through a matching USDA portion. "To taste", unknown units and plain-text ingredients are not counted.

Each ingredient card is a button that opens a sheet with the current match and what it contributes at the current servings, plus USDA candidates from POST /api/nutrition/search. "Use this" confirms the candidate through POST /api/nutrition/confirm; the summary updates and the choice applies to every ingredient with the same name.

If the summary request fails, the row shows an error with Try again; if nothing can be counted, it says so and suggests tapping an ingredient. The rest of the recipe always renders.

Signed-out users see a "Sign in to see nutrition" row linking to /account, and the ingredient cards are not interactive.

Database persistence

Two Prisma models support the nutrition lookup system.

NutritionReference

Stores reusable USDA food records.

Uses fdcId as a unique identifier.

Stores nutrient information as JSON.

Preserves food data type and available measurement metadata.

Is shared across application users.

NutritionMapping

Connects a user's normalized ingredient name to a NutritionReference.

Is scoped by the authenticated user's ID.

Enforces uniqueness on [userId, normalizedName].

Allows users to change their previously selected USDA reference.

The nutrition reference upsert and user mapping upsert occur in a single Prisma transaction. A failed write does not leave a partially persisted selection.

Different users can maintain different mappings for the same normalized ingredient name while referencing the same shared USDA food record.

Examples

State / input

Observable behavior

Authenticated user searches for chicken breast with an existing mapping

Returns the user's saved nutrition reference without calling USDA.

No user mapping exists, but matching local references exist

Returns locally stored candidate records.

No local candidate exists

Calls USDA and returns up to five food candidates.

USDA returns no matching foods

Returns an empty candidate list without creating a reference.

User confirms a valid USDA FDC identifier

Retrieves the complete food record and persists the reference and mapping.

User confirms a reference already stored in PostgreSQL

Reuses the reference and creates or updates the user's mapping without another USDA request.

User changes their saved selection

Updates the mapping to reference the newly selected food record.

Request contains an empty or invalid ingredient name

Returns 400 with a validation error.

Request contains malformed JSON

Returns 400 with an invalid request error.

User is signed out

Returns 401.

Confirmation contains an unknown USDA FDC identifier

Returns 404 without creating a mapping.

USDA API credentials are missing

The Python service reports a configuration error; the application returns an upstream service error.

USDA or FastAPI is unavailable

Returns an upstream error without persisting an incomplete selection.

USDA request exceeds its 30-second timeout

The Python service reports a timeout or upstream failure; the application returns an appropriate service error.

Another user's mapping exists for the same ingredient name

Does not expose or reuse that user's mapping.

Recipe page, signed in, open Nutrition

Skeleton, then per-serving calories, protein, carbs and fat and how many ingredients were counted.

Servings stepper from 3 to 4

Per-serving values stay; "Total for 4 servings" rises by a third.

One ingredient's USDA lookup fails

That ingredient is listed as not counted; the rest of the summary and the recipe display normally.

The whole summary request fails

The row shows an error with Try again; the recipe displays normally.

Tap an ingredient card, then "Use this" on a candidate

The choice is saved for that name and the summary updates.

Recipe page, signed out

A "Sign in to see nutrition" row; ingredient cards are not buttons.

Ingredient name "<>{}"

Rejected by search (400); skipped in the recipe summary.

USDA returns an invalid or mismatched food identifier

Rejects the response and does not persist it.

Verify

Run the existing repository checks:

pnpm test
pnpm typecheck
pnpm build

Run the Python nutrition unit tests:

cd services/recipe-extraction
python3 -m unittest tests.test_nutrition tests.test_api_routes -v

Manual API verification

Start the development environment using pnpm dev.

Configure USDA_API_KEY in services/recipe-extraction/.env.

Sign in through the existing Google authentication flow.

Submit an ingredient search to POST /api/nutrition/search.

Verify that matching USDA candidates are returned when no local reference exists.

Confirm one candidate through POST /api/nutrition/confirm.

Search for the same ingredient again and verify that the saved mapping is returned without another USDA search.

Sign in as a different user and verify that the first user's mapping is not reused.

Test invalid ingredient names, unknown FDC identifiers, and unavailable USDA service behavior.

Open a recipe at 390x844 signed in, open Nutrition, change servings, tap an ingredient and confirm a candidate. Stop the Python service and reload: the recipe still renders and the Nutrition row shows its error.

Check that the USDA key appears in no request URL or log line.

The existing GET /health endpoint remains available for checking the extraction service.

Automated tests cover USDA response normalization, invalid inputs, successful persistence, repeat lookups, duplicate reference handling, and user-specific mapping isolation.

Constraints & decisions

USDA API access uses the existing FastAPI extraction service rather than introducing another Python application or deployable service.

The USDA API key is stored in the extraction service's environment configuration and is never exposed to the browser.

The Next.js API routes derive identity exclusively from the Auth.js session.

Nutrition mappings are user-specific, while USDA nutrition references are shared.

USDA FDC identifiers uniquely identify nutrition reference records.

USDA candidate search returns a maximum of five results.

Search results are not automatically persisted as confirmed nutrition selections. The recipe summary picks USDA's best generic match automatically for display only; it caches the shared reference but never creates a user's mapping.

Recipe totals never guess a weight: an amount without a mass unit or matching USDA portion is reported as not counted rather than estimated.

Complete USDA food records are retrieved and validated before new references are stored.

Nutrient values retain their associated measurement units and available serving information.

Missing nutrient measurements are not converted into zero.

Database writes that persist a nutrition reference and its user mapping are atomic.

The existing packages/domain/ boundary is respected: Zod schemas and web-specific Prisma queries live there, following ADR-0009.

The existing extraction service startup and RECIPE_SERVICE_URL configuration remain the source of truth for service connectivity.

Unauthenticated requests return 401, and unknown or inaccessible resources return 404 rather than exposing resource existence through 403 responses.

Out of scope

USDA CSV/JSON bulk dataset downloading and ingestion. This is a separate data-ingestion feature.

PostgreSQL pg_trgm fuzzy matching and similarity scoring. This is a separate ingredient-matching feature.

A new standalone nutrition microservice.

A direct relationship between the existing Ingredient records and NutritionReference.

Nutrients beyond calories, protein, carbohydrate and fat on the recipe page.

Parsing amounts out of plain-text ingredients ("2 cups flour").

Automatic nutrition enrichment during recipe extraction.

Background nutrition enrichment through the existing worker.

Global ingredient synonym management through an IngredientAlias model.
