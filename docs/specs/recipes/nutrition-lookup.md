type: feature

USDA nutrition references are searchable and reusable by users

Why

Recipe Hub stores ingredient information for recipes but does not provide a reusable mechanism for retrieving comprehensive nutritional information from an external food database.

Integrating USDA FoodData Central allows authenticated users to search for nutritional references for recipe ingredients, including calories, macronutrients, vitamins, and minerals. Previously selected ingredient matches are stored so users can reuse them without repeatedly querying the USDA API.

Where it lives

apps/web/app/api/nutrition/search/route.ts — authenticated ingredient nutrition search endpoint.

apps/web/app/api/nutrition/confirm/route.ts — confirms and persists a selected USDA food reference.

apps/web/app/api/recipes/service-url.ts — resolves the nutrition endpoints on the existing Python service.

services/recipe-extraction/main.py — exposes USDA nutrition search and food-detail endpoints through the existing FastAPI application.

services/recipe-extraction/nutrition.py — communicates with USDA FoodData Central and normalizes returned food records.

services/recipe-extraction/.env.example — documents the USDA API key configuration.

services/recipe-extraction/test_nutrition.py — tests USDA response parsing, normalization, and API error handling.

packages/domain/src/nutrition.ts — defines Zod validation schemas, ingredient name normalization, user-scoped lookups, and nutrition persistence.

packages/domain/src/index.ts — exports nutrition domain operations.

packages/db/prisma/schema.prisma — defines the NutritionReference and NutritionMapping models and their relationships.

packages/db/prisma/migrations/ — contains the additive PostgreSQL nutrition migration.

tests/integration/nutrition.test.ts — verifies nutrition reference persistence and user-specific mappings.

docs/specs/README.md — lists this feature specification.

Behavior

Ingredient search

The application exposes POST /api/nutrition/search for authenticated users.

The endpoint derives the current user exclusively through currentUserId() from the Auth.js database session.

The client does not supply a user ID.

The request body contains an ingredient name.

The shared Zod schema validates the request before domain operations execute.

Ingredient names are normalized using Unicode normalization, lowercase conversion, trimming, and whitespace collapsing.

Ingredient names must contain between 2 and 160 characters after trimming.

The lookup order is:

Search NutritionMapping for an existing mapping belonging to the authenticated user.

If no mapping exists, search the locally stored NutritionReference records using case-insensitive description matching.

If no suitable local records are returned, request matching food records from USDA FoodData Central through the existing FastAPI service.

Return matching candidates without automatically saving an unconfirmed USDA selection.

The USDA search returns up to five candidate food records.

A candidate contains its USDA FDC identifier, food description, and available food data type.

USDA service integration

The existing FastAPI application in services/recipe-extraction/main.py exposes POST /nutrition/search.

The Python endpoint invokes the USDA FoodData Central food search API.

The service exposes GET /nutrition/foods/{fdc_id} for retrieving the complete selected food record.

The existing recipe extraction service URL configuration is reused through recipeServiceUrl().

The nutrition endpoints use the existing RECIPE_SERVICE_URL configuration and default local service port of 8001.

USDA communication remains server-side. The browser never receives the USDA API key.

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

USDA returns an invalid or mismatched food identifier

Rejects the response and does not persist it.

Verify

Run the existing repository checks:

pnpm test
pnpm typecheck
pnpm build

Run the Python nutrition unit tests:

cd services/recipe-extraction
python3 -m unittest test_nutrition -v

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

The existing GET /health endpoint remains available for checking the extraction service.

Automated tests cover USDA response normalization, invalid inputs, successful persistence, repeat lookups, duplicate reference handling, and user-specific mapping isolation.

Constraints & decisions

USDA API access uses the existing FastAPI extraction service rather than introducing another Python application or deployable service.

The USDA API key is stored in the extraction service's environment configuration and is never exposed to the browser.

The Next.js API routes derive identity exclusively from the Auth.js session.

Nutrition mappings are user-specific, while USDA nutrition references are shared.

USDA FDC identifiers uniquely identify nutrition reference records.

USDA candidate search returns a maximum of five results.

Search results are not automatically persisted as confirmed nutrition selections.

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

A frontend nutrition search or selection interface.

A new standalone nutrition microservice.

A direct relationship between the existing Ingredient records and NutritionReference.

Automatic recipe-wide calorie and macronutrient calculations.

Household measurement conversion and portion scaling.

Automatic nutrition enrichment during recipe extraction.

Background nutrition enrichment through the existing worker.

Global ingredient synonym management through an IngredientAlias model.
