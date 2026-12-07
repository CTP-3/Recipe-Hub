// Server-side USDA lookup for a recipe's ingredient names, used by
// POST /api/nutrition/recipe. For each name, in order:
//   1. the user's own saved choice (NutritionMapping)            -> "mapped";
//   2. an override for names that search badly (salt, flour...)  -> "auto";
//   3. a cached generic USDA record that scores well enough       -> "auto";
//   4. USDA search for generic foods (Foundation, SR Legacy, FNDDS), then
//      Branded only if none scores MIN_MATCH_SCORE                -> "auto";
//   otherwise "none": no match is better than a wrong one.
// Chosen records are fetched in full, validated and cached (never saved as
// the user's choice). One failure never fails the whole response.
import {
  cacheNutritionReference,
  cleanIngredientName,
  findNutritionMatch,
  findNutritionReference,
  normalizeIngredientName,
  nutritionCandidatesResponseSchema,
  nutritionFoodSchema,
} from "@project/domain";
import { recipeServiceUrl } from "../app/api/recipes/service-url";
import { toClientFood, type ClientFood } from "./nutrition-math";
import { GENERIC_DATA_TYPES, chooseCandidate, overrideFor } from "./nutrition-matching";

const SERVICE_TIMEOUT_MS = 15_000;
const CONCURRENCY = 4;

export type NutritionItem = { name: string; source: "mapped" | "auto" | "none"; food: ClientFood | null };

// USDA candidates from the Python service, limited to `dataTypes`.
async function searchUsda(name: string, dataTypes: readonly string[]) {
  const response = await fetch(recipeServiceUrl("nutrition/search"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, dataTypes }),
    cache: "no-store",
    signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`USDA search failed (${response.status})`);
  const parsed = nutritionCandidatesResponseSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error("Invalid USDA candidates");
  return parsed.data.results;
}

// The cached record for an FDC id, or the full record fetched and cached.
async function referenceFor(fdcId: number) {
  const cached = await findNutritionReference(fdcId);
  if (cached) return cached;
  const detail = await fetch(recipeServiceUrl(`nutrition/foods/${fdcId}`), {
    cache: "no-store",
    signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
  });
  if (!detail.ok) throw new Error(`USDA detail failed (${detail.status})`);
  const food = nutritionFoodSchema.safeParse(await detail.json());
  if (!food.success || food.data.fdcId !== fdcId) throw new Error("Invalid USDA record");
  return cacheNutritionReference(food.data);
}

// One ingredient. Never throws.
export async function resolveNutrition(userId: string, name: string): Promise<Omit<NutritionItem, "name">> {
  try {
    const local = await findNutritionMatch(userId, name);
    if (local.type === "mapped") return { source: "mapped", food: toClientFood(local.reference) };
    const override = overrideFor(name);
    if (override) return { source: "auto", food: toClientFood(await referenceFor(override.fdcId)) };
    const cached = chooseCandidate(
      name,
      local.candidates.filter((item) => item.dataType !== "Branded"),
    );
    if (cached) return { source: "auto", food: toClientFood(cached) };
    const choice =
      chooseCandidate(name, await searchUsda(name, GENERIC_DATA_TYPES)) ??
      chooseCandidate(name, await searchUsda(name, ["Branded"]));
    if (!choice) return { source: "none", food: null };
    return { source: "auto", food: toClientFood(await referenceFor(choice.fdcId)) };
  } catch (error) {
    console.warn("Nutrition lookup failed for one ingredient:", error instanceof Error ? error.message : error);
    return { source: "none", food: null };
  }
}

// Every name, each distinct cleaned name looked up once, a few at a time.
export async function resolveNutritionItems(userId: string, names: string[]): Promise<NutritionItem[]> {
  const cleaned = names.map((name) => cleanIngredientName(name));
  const unique = [...new Map(cleaned.filter((n): n is string => n !== null).map((n) => [normalizeIngredientName(n), n])).values()];
  const results = new Map<string, Omit<NutritionItem, "name">>();
  for (let start = 0; start < unique.length; start += CONCURRENCY) {
    const batch = unique.slice(start, start + CONCURRENCY);
    const found = await Promise.all(batch.map((name) => resolveNutrition(userId, name)));
    batch.forEach((name, index) => results.set(normalizeIngredientName(name), found[index]));
  }
  return names.map((name, index) => {
    const clean = cleaned[index];
    const result = clean ? results.get(normalizeIngredientName(clean)) : undefined;
    return { name, ...(result ?? { source: "none" as const, food: null }) };
  });
}
