// POST /api/nutrition/recipe { names: string[] } - a USDA match for each of a
// recipe's ingredients, for the nutrition summary on the recipe page.
// Signed-in users only (401 otherwise). For each name, in order:
//   1. the user's own confirmed choice (NutritionMapping) -> source "mapped";
//   2. a cached USDA record whose description contains the name -> "auto";
//   3. USDA search via the Python service, best generic (non-branded) match,
//      full record fetched and cached (not saved as the user's choice) -> "auto".
// A name that is invalid, finds nothing, or fails comes back with food null;
// one failure never fails the whole response. The USDA key stays in the
// Python service.
import { currentUserId } from "@project/auth";
import {
  cacheNutritionReference,
  cleanIngredientName,
  findNutritionMatch,
  findNutritionReference,
  normalizeIngredientName,
  nutritionCandidatesResponseSchema,
  nutritionFoodSchema,
  nutritionRecipeSchema,
} from "@project/domain";
import { recipeServiceUrl } from "../../recipes/service-url";
import { toClientFood, type ClientFood } from "../../../../lib/nutrition-math";

export const runtime = "nodejs";

const SERVICE_TIMEOUT_MS = 15_000;
// How many ingredients are looked up at once.
const CONCURRENCY = 4;
const GENERIC_TYPES = new Set(["Foundation", "SR Legacy", "Survey (FNDDS)"]);

type Item = { name: string; source: "mapped" | "auto" | "none"; food: ClientFood | null };

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

// Prefers generic USDA foods (per 100 g) over branded ones.
function bestCandidate<T extends { dataType: string | null }>(candidates: T[]): T | undefined {
  return candidates.find((item) => item.dataType !== null && GENERIC_TYPES.has(item.dataType)) ?? candidates[0];
}

// Asks the Python service for USDA candidates, then the chosen full record.
async function fetchFromUsda(name: string) {
  const search = await fetch(recipeServiceUrl("nutrition/search"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
    cache: "no-store",
    signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
  });
  if (!search.ok) throw new Error(`USDA search failed (${search.status})`);
  const candidates = nutritionCandidatesResponseSchema.safeParse(await search.json());
  if (!candidates.success) throw new Error("Invalid USDA candidates");
  const choice = bestCandidate(candidates.data.results);
  if (!choice) return null;

  const cached = await findNutritionReference(choice.fdcId);
  if (cached) return cached;
  const detail = await fetch(recipeServiceUrl(`nutrition/foods/${choice.fdcId}`), {
    cache: "no-store",
    signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
  });
  if (!detail.ok) throw new Error(`USDA detail failed (${detail.status})`);
  const food = nutritionFoodSchema.safeParse(await detail.json());
  if (!food.success || food.data.fdcId !== choice.fdcId) throw new Error("Invalid USDA record");
  return cacheNutritionReference(food.data);
}

// One ingredient: saved choice, then cache, then USDA. Never throws.
async function resolve(userId: string, name: string): Promise<Omit<Item, "name">> {
  try {
    const local = await findNutritionMatch(userId, name);
    if (local.type === "mapped") return { source: "mapped", food: toClientFood(local.reference) };
    const cached = bestCandidate(local.candidates);
    const reference = cached ?? (await fetchFromUsda(name));
    return reference ? { source: "auto", food: toClientFood(reference) } : { source: "none", food: null };
  } catch (error) {
    console.warn("Nutrition lookup failed for one ingredient:", error instanceof Error ? error.message : error);
    return { source: "none", food: null };
  }
}

export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  }
  const parsed = nutritionRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("INVALID_INGREDIENTS", "Send between 1 and 40 ingredient names.", 400);
  }

  // Look each distinct cleaned name up once, a few at a time.
  const cleaned = parsed.data.names.map((name) => cleanIngredientName(name));
  const unique = [...new Map(cleaned.filter((n): n is string => n !== null).map((n) => [normalizeIngredientName(n), n])).values()];
  const results = new Map<string, Omit<Item, "name">>();
  for (let start = 0; start < unique.length; start += CONCURRENCY) {
    const batch = unique.slice(start, start + CONCURRENCY);
    const found = await Promise.all(batch.map((name) => resolve(userId, name)));
    batch.forEach((name, index) => results.set(normalizeIngredientName(name), found[index]));
  }

  const items: Item[] = parsed.data.names.map((name, index) => {
    const clean = cleaned[index];
    const result = clean ? results.get(normalizeIngredientName(clean)) : undefined;
    return { name, ...(result ?? { source: "none" as const, food: null }) };
  });
  return Response.json({ items });
}
