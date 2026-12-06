"use client";

// Nutrition on the recipe page (see docs/specs/recipes/nutrition-lookup.md):
// - useRecipeNutrition: loads a USDA match per ingredient from
//   POST /api/nutrition/recipe, once, for signed-in users, and only when
//   enough ingredients have amounts to reach the estimate threshold.
// - NutritionCard: "Nutrition · estimate per serving" with kcal, protein,
//   carbs and fat. It renders nothing unless an estimate exists
//   (hasEnoughForEstimate): no empty card, no placeholder, no error box.
import { useEffect, useState } from "react";
import {
  divideMacros,
  hasEnoughForEstimate,
  measuredCount,
  recipeTotals,
  type ClientFood,
  type IngredientInput,
  type Macros,
} from "../lib/nutrition-math";

type NutritionItem = { source: "mapped" | "auto" | "none"; food: ClientFood | null };

// The recipe endpoint accepts at most this many names (and 400 chars each).
const MAX_NAMES = 40;
const MAX_NAME_LENGTH = 400;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object";

function isClientFood(value: unknown): value is ClientFood {
  return (
    isRecord(value) &&
    typeof value.fdcId === "number" &&
    isRecord(value.macros) &&
    typeof value.basisGrams === "number" &&
    Array.isArray(value.portions)
  );
}

const formatKcal = (value: number) => Math.round(value).toLocaleString();
const formatGrams = (value: number) => `${value < 10 ? Math.round(value * 10) / 10 : Math.round(value)} g`;

// The matched foods (one per ingredient), or null while loading, when the
// lookup failed, or when it was never needed.
export function useRecipeNutrition(ingredients: IngredientInput[], enabled: boolean) {
  const key = JSON.stringify(ingredients.map((item) => item.name));
  const worthLooking = enabled && hasEnoughForEstimate(measuredCount(ingredients), ingredients.length);
  const [foods, setFoods] = useState<Array<ClientFood | null> | null>(null);

  useEffect(() => {
    setFoods(null);
    if (!worthLooking) return;
    const names = (JSON.parse(key) as string[]).map((name) => name.slice(0, MAX_NAME_LENGTH));
    const controller = new AbortController();
    fetch("/api/nutrition/recipe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ names: names.slice(0, MAX_NAMES) }),
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (!response.ok || !isRecord(body) || !Array.isArray(body.items)) return;
        const items = body.items as NutritionItem[];
        setFoods(names.map((_, index) => (isClientFood(items[index]?.food) ? items[index].food : null)));
      })
      // A failed lookup just means no card; the recipe is unaffected.
      .catch(() => undefined);
    return () => controller.abort();
  }, [key, worthLooking]);

  return foods;
}

// The per-serving estimate, or null when there is not enough to estimate.
// Without known servings it is the whole batch, scaled by the stepper.
export function nutritionEstimate(
  ingredients: IngredientInput[],
  foods: Array<ClientFood | null> | null,
  baseServings: number | null,
  count: number,
): { macros: Macros; label: string } | null {
  if (!foods) return null;
  const totals = recipeTotals(ingredients, foods);
  if (!hasEnoughForEstimate(totals.counted.length, ingredients.length)) return null;
  if (baseServings) return { macros: divideMacros(totals.total, baseServings), label: "estimate per serving" };
  return { macros: divideMacros(totals.total, 1 / count), label: `estimate for ${count}× batch` };
}

// The green Nutrition card with four columns; nothing without an estimate.
export function NutritionCard({ estimate }: { estimate: { macros: Macros; label: string } | null }) {
  if (!estimate) return null;
  const { macros, label } = estimate;
  const columns = [
    [formatKcal(macros.calories), "kcal"],
    [formatGrams(macros.protein), "protein"],
    [formatGrams(macros.carbs), "carbs"],
    [formatGrams(macros.fat), "fat"],
  ] as const;
  return (
    <section aria-labelledby="nutrition-heading" className="rounded-[18px] bg-sage-soft px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="nutrition-heading" className="font-display text-lg font-bold">
          Nutrition
        </h2>
        <p className="text-sm text-ink-soft">{label}</p>
      </div>
      <dl className="mt-2 grid grid-cols-4 gap-2 text-center">
        {columns.map(([value, name]) => (
          <div key={name} className="flex flex-col-reverse">
            <dt className="text-sm text-ink-soft">{name}</dt>
            <dd className="font-display text-xl font-bold leading-tight">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="sr-only">Estimate from USDA FoodData Central.</p>
    </section>
  );
}
