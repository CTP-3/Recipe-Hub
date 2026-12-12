"use client";

// Nutrition on the recipe page (see docs/specs/recipes/nutrition-lookup.md):
// - useRecipeNutrition: loads a USDA match per ingredient from
//   POST /api/nutrition/recipe, once, for signed-in users, and only when
//   enough ingredients have amounts to reach the estimate threshold.
// - NutritionCard: collapsed by default to a "View macro estimations" button
//   (aria-expanded; "Hide macro estimations" when open). Open, it shows
//   "estimate per serving" (or "estimate · whole recipe" when servings are
//   unknown) with kcal, protein, carbs and fat, "Based on 6 of 10
//   ingredients" (salt, spices, herbs and water left out), and a note that
//   the numbers come from USDA data and can be off. It renders nothing unless
//   an estimate exists (hasEnoughForEstimate): no empty card, no placeholder,
//   no error box.
import { useEffect, useId, useState } from "react";
import { ChevronDownIcon, ChevronUpIcon } from "./icons";
import {
  divideMacros,
  hasEnoughForEstimate,
  measuredCount,
  recipeTotals,
  relevantIndexes,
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
  const worthLooking =
    enabled && hasEnoughForEstimate(measuredCount(ingredients), relevantIndexes(ingredients).length);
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

export type NutritionEstimate = { macros: Macros; label: string; counted: number; total: number };

// The estimate, or null when there is not enough to estimate. `counted` of
// `total` are the non-negligible ingredients that converted to grams.
// With known servings it is per serving. Without them it is the whole recipe
// (times the stepper's batch count): servings are never guessed, and nothing
// is divided by a missing or zero value.
export function nutritionEstimate(
  ingredients: IngredientInput[],
  foods: Array<ClientFood | null> | null,
  baseServings: number | null,
  count: number,
): NutritionEstimate | null {
  if (!foods) return null;
  const totals = recipeTotals(ingredients, foods);
  const relevant = relevantIndexes(ingredients);
  const counted = totals.counted.filter((index) => relevant.includes(index)).length;
  if (!hasEnoughForEstimate(counted, relevant.length)) return null;
  const share = { counted, total: relevant.length };
  if (baseServings !== null && Number.isFinite(baseServings) && baseServings > 0) {
    return { macros: divideMacros(totals.total, baseServings), label: "estimate per serving", ...share };
  }
  const batches = Number.isFinite(count) && count > 0 ? count : 1;
  const macros = batches === 1 ? totals.total : divideMacros(totals.total, 1 / batches);
  return { macros, label: batches === 1 ? "estimate · whole recipe" : `estimate · whole recipe × ${batches}`, ...share };
}

// The green Nutrition card with four columns; nothing without an estimate.
// Collapsed on first render; the button opens and closes the panel.
export function NutritionCard({ estimate }: { estimate: NutritionEstimate | null }) {
  const [open, setOpen] = useState(false);
  return <NutritionCardView estimate={estimate} open={open} onToggle={() => setOpen((value) => !value)} />;
}

// The section itself, open or closed (NutritionCard holds the state).
export function NutritionCardView({
  estimate,
  open,
  onToggle,
}: {
  estimate: NutritionEstimate | null;
  open: boolean;
  onToggle: () => void;
}) {
  const panelId = useId();
  if (!estimate) return null;
  const { macros, label, counted, total } = estimate;
  const columns = [
    [formatKcal(macros.calories), "kcal"],
    [formatGrams(macros.protein), "protein"],
    [formatGrams(macros.carbs), "carbs"],
    [formatGrams(macros.fat), "fat"],
  ] as const;
  return (
    <section aria-label="Macro estimations" className="rounded-[18px] bg-sage-soft">
      <h2 className="m-0">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-[18px] px-4 py-2 text-left font-display text-lg font-bold"
        >
          {open ? "Hide macro estimations" : "View macro estimations"}
          {open ? (
            <ChevronUpIcon width={20} height={20} aria-hidden="true" />
          ) : (
            <ChevronDownIcon width={20} height={20} aria-hidden="true" />
          )}
        </button>
      </h2>
      <div id={panelId} hidden={!open} className="px-4 pb-3.5">
        {open && (
          <>
            <p className="text-sm text-ink-soft">{label}</p>
            <dl className="mt-2 grid grid-cols-4 gap-2 text-center">
              {columns.map(([value, name]) => (
                <div key={name} className="flex flex-col-reverse">
                  <dt className="text-sm text-ink-soft">{name}</dt>
                  <dd className="font-display text-xl font-bold leading-tight">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-sm text-ink-soft">
              Based on {counted} of {total} ingredient{total === 1 ? "" : "s"}
            </p>
            <p className="mt-1 text-sm text-ink-soft">
              Estimates come from USDA FoodData Central and can be off. Salt, spices, herbs and water are not counted.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
