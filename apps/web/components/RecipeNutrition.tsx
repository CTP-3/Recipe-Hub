"use client";

// Nutrition on the recipe page (see docs/specs/recipes/nutrition-lookup.md):
// - useRecipeNutrition: loads a USDA match per ingredient from
//   POST /api/nutrition/recipe, once, when first needed.
// - NutritionPanel: the collapsible "Nutrition" row (calories, protein,
//   carbs, fat per serving, plus the total for the stepper's servings), with
//   loading, empty and error states. Signed-out users get a sign-in row.
// - IngredientNutritionSheet: the sheet a tapped ingredient card opens; shows
//   the current match and what it contributes, and lets the user pick another
//   USDA food (saved as their choice for that name).
// A failed lookup only affects these pieces; the recipe always renders.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRightIcon, XIcon } from "./icons";
import {
  amountInGrams,
  divideMacros,
  macrosForGrams,
  recipeTotals,
  toClientFood,
  type ClientFood,
  type IngredientInput,
  type Macros,
} from "../lib/nutrition-math";

export type NutritionItem = { source: "mapped" | "auto" | "none"; food: ClientFood | null };
export type NutritionStatus = "idle" | "loading" | "ready" | "error";

// The recipe endpoint accepts at most this many names (and 400 chars each).
const MAX_NAMES = 40;
const MAX_NAME_LENGTH = 400;
const TILE_TINTS = ["bg-tint-rose", "bg-tint-mint", "bg-tint-sand", "bg-tint-sky"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object";
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function isClientFood(value: unknown): value is ClientFood {
  return (
    isRecord(value) &&
    typeof value.fdcId === "number" &&
    typeof value.description === "string" &&
    Array.isArray(value.portions) &&
    (value.basisGrams === null || typeof value.basisGrams === "number") &&
    (value.macros === null || isRecord(value.macros))
  );
}

// One item of /api/nutrition/recipe's response, or null if malformed.
function parseItem(value: unknown): NutritionItem | null {
  if (!isRecord(value)) return null;
  const { source, food } = value;
  if (source !== "mapped" && source !== "auto" && source !== "none") return null;
  if (food === null) return { source, food: null };
  return isClientFood(food) ? { source, food } : null;
}

// "412" kcal, "8.5 g" / "23 g".
const formatKcal = (value: number) => Math.round(value).toLocaleString();
const formatGrams = (value: number) => `${value < 10 ? Math.round(value * 10) / 10 : Math.round(value)} g`;

// Loads the per-ingredient matches on demand; `choose` records a new match.
export function useRecipeNutrition(ingredients: IngredientInput[]) {
  const key = JSON.stringify(ingredients.map((item) => item.name));
  const [status, setStatus] = useState<NutritionStatus>("idle");
  const [items, setItems] = useState<NutritionItem[]>([]);
  const request = useRef(0);

  // A different ingredient list (e.g. a regenerated recipe) starts over.
  useEffect(() => {
    request.current += 1;
    setStatus("idle");
    setItems([]);
  }, [key]);

  const load = useCallback(async () => {
    const names = (JSON.parse(key) as string[]).map((name) => name.slice(0, MAX_NAME_LENGTH));
    const id = ++request.current;
    setStatus("loading");
    try {
      const response = await fetch("/api/nutrition/recipe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: names.slice(0, MAX_NAMES) }),
        cache: "no-store",
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok || !isRecord(body) || !Array.isArray(body.items)) throw new Error("bad response");
      const parsed = body.items.map(parseItem);
      if (parsed.some((item) => item === null)) throw new Error("bad item");
      // Ingredients past the limit are simply not looked up.
      const full = names.map((_, index) => parsed[index] ?? { source: "none" as const, food: null });
      if (id === request.current) {
        setItems(full as NutritionItem[]);
        setStatus("ready");
      }
    } catch {
      if (id === request.current) setStatus("error");
    }
  }, [key]);

  // Applies a confirmed choice to every ingredient with the same name.
  const choose = useCallback(
    (index: number, food: ClientFood) => {
      const names = JSON.parse(key) as string[];
      setItems((current) =>
        current.map((item, i) => (sameName(names[i] ?? "", names[index] ?? "") ? { source: "mapped", food } : item)),
      );
    },
    [key],
  );

  return { status, items, load, choose };
}

const ROW =
  "flex min-h-11 items-center justify-between gap-3 px-4 py-3.5";

// The collapsed "Nutrition" row; opening it loads the estimate.
export function NutritionPanel({
  signedIn,
  status,
  items,
  ingredients,
  baseServings,
  count,
  onLoad,
}: {
  signedIn: boolean;
  status: NutritionStatus;
  items: NutritionItem[];
  ingredients: IngredientInput[];
  // The recipe's own servings, or null when unknown (stepper counts batches).
  baseServings: number | null;
  count: number;
  onLoad: () => void;
}) {
  if (!signedIn) {
    return (
      <Link href="/account" className={`${ROW} rounded-[18px] border-[1.5px] border-line bg-paper`}>
        <span className="font-display text-lg font-bold">Nutrition</span>
        <span className="flex items-center gap-1.5 text-sm text-ink-soft">
          Sign in to see nutrition
          <ChevronRightIcon width={20} height={20} />
        </span>
      </Link>
    );
  }

  const totals = status === "ready" ? recipeTotals(ingredients, items.map((item) => item.food)) : null;
  const usable = totals && totals.counted.length > 0 ? totals : null;
  // Per serving when servings are known; otherwise the whole recipe.
  const perServing = usable && baseServings ? divideMacros(usable.total, baseServings) : null;
  const shown: Macros | null = usable
    ? perServing ?? divideMacros(usable.total, 1 / count)
    : null;
  const shownLabel = perServing ? "per serving" : `for a ${count}× batch`;
  const scaledTotal = perServing ? divideMacros(perServing, 1 / count) : null;

  return (
    <details
      className="group rounded-[18px] border-[1.5px] border-line bg-paper"
      onToggle={(event) => {
        if (event.currentTarget.open && (status === "idle" || status === "error")) onLoad();
      }}
    >
      <summary className={`${ROW} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
        <h2 className="font-display text-lg font-bold">Nutrition</h2>
        <span className="flex items-center gap-1.5 text-sm text-ink-soft">
          {shown ? `${formatKcal(shown.calories)} kcal ${perServing ? "/ serving" : ""}` : "USDA estimate"}
          <ChevronRightIcon width={20} height={20} className="transition group-open:rotate-90" />
        </span>
      </summary>
      <div className="px-4 pb-4">
        {status === "error" ? (
          <div className="rounded-[14px] bg-terracotta-soft p-3 text-sm">
            <p role="alert">Couldn&apos;t load nutrition right now. The recipe itself is fine.</p>
            <button type="button" onClick={onLoad} className="mt-1 min-h-11 font-bold text-brand underline underline-offset-2">
              Try again
            </button>
          </div>
        ) : status !== "ready" ? (
          <>
            <p role="status" className="sr-only">
              Loading nutrition…
            </p>
            <div aria-hidden="true" className="grid grid-cols-4 gap-2">
              {TILE_TINTS.map((tint) => (
                <div key={tint} className="h-[66px] animate-pulse rounded-[14px] bg-sage-soft" />
              ))}
            </div>
          </>
        ) : !shown || !usable ? (
          <p className="text-sm text-ink-soft">
            {ingredients.length === 0
              ? "No ingredients to estimate."
              : "None of these ingredients could be matched to a USDA food with an amount we can weigh. Tap an ingredient to pick its food."}
          </p>
        ) : (
          <>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">{shownLabel}</p>
            <dl className="grid grid-cols-4 gap-2">
              {(
                [
                  ["Calories", formatKcal(shown.calories)],
                  ["Protein", formatGrams(shown.protein)],
                  ["Carbs", formatGrams(shown.carbs)],
                  ["Fat", formatGrams(shown.fat)],
                ] as const
              ).map(([label, value], index) => (
                <div key={label} className={`flex flex-col-reverse rounded-[14px] px-2 py-2.5 text-center ${TILE_TINTS[index]}`}>
                  <dt className="text-[11px] font-bold text-ink-soft">{label}</dt>
                  <dd className="font-display text-lg font-bold leading-tight">{value}</dd>
                </div>
              ))}
            </dl>
            {scaledTotal && (
              <p className="mt-3 text-sm">
                <strong>
                  Total for {count} serving{count === 1 ? "" : "s"}:
                </strong>{" "}
                {formatKcal(scaledTotal.calories)} kcal · {formatGrams(scaledTotal.protein)} protein ·{" "}
                {formatGrams(scaledTotal.carbs)} carbs · {formatGrams(scaledTotal.fat)} fat
              </p>
            )}
            <p className="mt-2 text-xs text-ink-soft">
              Estimate from USDA FoodData Central · {usable.counted.length} of {ingredients.length} ingredients counted.
            </p>
            {usable.skipped.length > 0 && (
              <p className="mt-1 text-xs text-ink-soft">
                Not counted (no weighable amount or no match):{" "}
                {usable.skipped.map((index) => ingredients[index]?.name || "unnamed").join(", ")}. Tap an ingredient to
                change its match.
              </p>
            )}
          </>
        )}
      </div>
    </details>
  );
}

type Candidate = { fdcId: number; description: string; dataType: string | null };

// Candidates from /api/nutrition/search, whichever of its three shapes.
function parseCandidates(body: unknown): Candidate[] | null {
  if (!isRecord(body)) return null;
  const list = body.source === "mapping" ? [body.nutrition] : body.candidates;
  if (!Array.isArray(list)) return null;
  return list.flatMap((item) =>
    isRecord(item) && typeof item.fdcId === "number" && typeof item.description === "string"
      ? [{ fdcId: item.fdcId, description: item.description, dataType: typeof item.dataType === "string" ? item.dataType : null }]
      : [],
  );
}

const SOURCE_LABEL: Record<NutritionItem["source"], string> = {
  mapped: "Your choice",
  auto: "Best USDA match",
  none: "No match yet",
};

// Bottom sheet for one ingredient. `factor` scales the recipe amount to the
// stepper's servings.
export function IngredientNutritionSheet({
  open,
  onClose,
  ingredient,
  amountLabel,
  factor,
  item,
  status,
  onChoose,
}: {
  open: boolean;
  onClose: () => void;
  ingredient: IngredientInput | null;
  amountLabel: string | null;
  factor: number;
  item: NutritionItem | null;
  status: NutritionStatus;
  onChoose: (food: ClientFood) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [searchError, setSearchError] = useState("");
  const [saving, setSaving] = useState<number | null>(null);
  const [saveError, setSaveError] = useState("");
  const name = ingredient?.name ?? "";

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  const search = useCallback(async () => {
    setCandidates(null);
    setSearchError("");
    try {
      const response = await fetch("/api/nutrition/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.slice(0, MAX_NAME_LENGTH) }),
        cache: "no-store",
      });
      const body: unknown = await response.json().catch(() => null);
      if (response.status === 400) throw new Error("This ingredient name can't be looked up.");
      const list = response.ok ? parseCandidates(body) : null;
      if (!list) throw new Error("Couldn't search USDA right now.");
      setCandidates(list);
    } catch (caught) {
      setSearchError(caught instanceof Error ? caught.message : "Couldn't search USDA right now.");
    }
  }, [name]);

  useEffect(() => {
    if (open && name) {
      setSaveError("");
      void search();
    }
  }, [open, name, search]);

  async function use(candidate: Candidate) {
    setSaving(candidate.fdcId);
    setSaveError("");
    try {
      const response = await fetch("/api/nutrition/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.slice(0, MAX_NAME_LENGTH), fdcId: candidate.fdcId }),
        cache: "no-store",
      });
      const body: unknown = await response.json().catch(() => null);
      const reference = isRecord(body) && isRecord(body.nutrition) ? body.nutrition : null;
      if (!response.ok || !reference || typeof reference.fdcId !== "number" || typeof reference.description !== "string") {
        throw new Error("bad response");
      }
      onChoose(
        toClientFood({
          fdcId: reference.fdcId,
          description: reference.description,
          dataType: typeof reference.dataType === "string" ? reference.dataType : null,
          nutrients: reference.nutrients,
          portions: reference.portions,
          basisQuantity: typeof reference.basisQuantity === "number" ? reference.basisQuantity : null,
          basisUnit: typeof reference.basisUnit === "string" ? reference.basisUnit : null,
        }),
      );
    } catch {
      setSaveError("Couldn't save that choice. Try again.");
    } finally {
      setSaving(null);
    }
  }

  const food = item?.food ?? null;
  const grams = food && ingredient ? amountInGrams(ingredient.quantity, ingredient.unit, food) : null;
  const contribution = food && grams !== null ? macrosForGrams(food, grams * factor) : null;

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      aria-labelledby="ingredient-sheet-title"
      className="m-0 mx-auto mt-auto max-h-[85vh] w-full max-w-[390px] rounded-t-[24px] bg-paper p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="space-y-4 p-5 pb-[calc(20px+env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="ingredient-sheet-title" className="font-display text-[22px] font-bold leading-tight">
              {name || "Ingredient"}
            </h2>
            {amountLabel && <p className="mt-1 text-sm text-ink-soft">{amountLabel}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-line hover:bg-sage-soft"
          >
            <XIcon width={20} height={20} />
          </button>
        </div>

        <section aria-labelledby="current-match-heading" className="rounded-[18px] bg-sage-soft p-4">
          <h3 id="current-match-heading" className="text-xs font-bold uppercase tracking-wide text-ink-soft">
            {item ? SOURCE_LABEL[item.source] : "Current match"}
          </h3>
          {status === "loading" || status === "idle" ? (
            <p role="status" className="mt-1 text-sm">
              Looking it up…
            </p>
          ) : status === "error" ? (
            <p className="mt-1 text-sm">Couldn&apos;t load the current match.</p>
          ) : food ? (
            <>
              <p className="mt-1 font-bold">{food.description}</p>
              <p className="mt-1 text-sm">
                {contribution
                  ? `${formatKcal(contribution.calories)} kcal · ${formatGrams(contribution.protein)} protein · ${formatGrams(contribution.carbs)} carbs · ${formatGrams(contribution.fat)} fat for this amount`
                  : "Not counted: this amount can't be weighed for this food."}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm">No USDA food matched. Pick one below.</p>
          )}
        </section>

        <section aria-labelledby="other-matches-heading">
          <h3 id="other-matches-heading" className="font-display text-lg font-bold">
            USDA matches
          </h3>
          {searchError ? (
            <div className="mt-2 text-sm">
              <p role="alert">{searchError}</p>
              <button type="button" onClick={() => void search()} className="min-h-11 font-bold text-brand underline underline-offset-2">
                Try again
              </button>
            </div>
          ) : candidates === null ? (
            <p role="status" className="mt-2 text-sm text-ink-soft">
              Searching…
            </p>
          ) : candidates.length === 0 ? (
            <p className="mt-2 text-sm text-ink-soft">No USDA matches found.</p>
          ) : (
            <ul className="mt-2 max-h-[40vh] divide-y divide-divider overflow-y-auto">
              {candidates.map((candidate) => {
                const current = food?.fdcId === candidate.fdcId && item?.source === "mapped";
                return (
                  <li key={candidate.fdcId} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-sm font-bold">{candidate.description}</span>
                      <span className="block text-xs text-ink-soft">
                        {candidate.dataType === "Branded" ? "Branded product" : "Generic food"}
                      </span>
                    </span>
                    {current ? (
                      <span className="shrink-0 text-sm font-bold text-brand">Selected</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void use(candidate)}
                        disabled={saving !== null}
                        className="min-h-11 shrink-0 rounded-[20px] bg-brand px-4 text-sm font-bold text-white disabled:opacity-60"
                      >
                        {saving === candidate.fdcId ? "Saving…" : "Use this"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {saveError && (
            <p role="alert" className="mt-2 text-sm text-terracotta-dark">
              {saveError}
            </p>
          )}
        </section>
        <p className="text-xs text-ink-soft">Nutrition data: USDA FoodData Central. Your choice is saved for this ingredient name.</p>
      </div>
    </dialog>
  );
}
