// Nutrition maths for the recipe page. Pure functions, shared by the
// /api/nutrition/recipe route (shaping USDA records for the browser) and the
// recipe screen (converting amounts to grams and totalling).
//
// USDA Foundation / SR Legacy / FNDDS values are per 100 g; Branded values
// are per label serving (kept only when that serving is in grams). An
// ingredient counts toward the summary only when its amount converts to
// grams: mass units directly; volume and count units through the food's own
// USDA portion weights, or failing that the approximate tables in
// nutrition-densities.ts. "To taste", unknown units, and foods with neither
// a portion nor a table entry are reported as not counted.

import { gramsPerCount, gramsPerVolume } from "./nutrition-densities";
import { parseIngredientAmount, type QuantityUnit } from "./parse-quantity";

export type Macros = { calories: number; protein: number; carbs: number; fat: number };

// A USDA portion reduced to what the maths needs: `amount` of the thing
// described by `text` (e.g. "1 cup", "1 clove") weighs `grams`.
export type Portion = { amount: number; text: string; grams: number };

// A USDA record as the browser receives it.
export type ClientFood = {
  fdcId: number;
  description: string;
  dataType: string | null;
  // Macros per `basisGrams` grams, or null if USDA lacks calories.
  macros: Macros | null;
  basisGrams: number | null;
  portions: Portion[];
};

type RawNutrient = { nutrientId?: unknown; name?: unknown; amount?: unknown; unit?: unknown };

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

// Picks one nutrient by USDA id, falling back to its name, in the given unit.
function nutrient(list: RawNutrient[], ids: number[], names: RegExp, unit: string): number | null {
  const matches = (item: RawNutrient) =>
    isNumber(item.amount) &&
    typeof item.unit === "string" &&
    item.unit.toLowerCase() === unit &&
    ((isNumber(item.nutrientId) && ids.includes(item.nutrientId)) ||
      (typeof item.name === "string" && names.test(item.name)));
  const found = list.find(matches);
  return found && isNumber(found.amount) ? found.amount : null;
}

// Calories (required), protein, carbs and fat from USDA's nutrient list.
// Missing protein/carbs/fat count as 0; missing calories means unusable.
export function macrosFrom(nutrients: unknown): Macros | null {
  const list = Array.isArray(nutrients) ? (nutrients as RawNutrient[]) : [];
  const calories = nutrient(list, [1008, 2047, 2048], /^energy/i, "kcal");
  if (calories === null) return null;
  return {
    calories,
    protein: nutrient(list, [1003], /^protein$/i, "g") ?? 0,
    carbs: nutrient(list, [1005, 1050], /^carbohydrate/i, "g") ?? 0,
    fat: nutrient(list, [1004, 1085], /^total (lipid|fat)/i, "g") ?? 0,
  };
}

// USDA foodPortions (Foundation/SR: amount + measureUnit + modifier; FNDDS:
// portionDescription such as "1 cup") reduced to Portion.
export function portionsFrom(portions: unknown): Portion[] {
  if (!Array.isArray(portions)) return [];
  const out: Portion[] = [];
  for (const raw of portions) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (!isNumber(item.gramWeight) || item.gramWeight <= 0) continue;
    const unit = item.measureUnit && typeof item.measureUnit === "object" ? (item.measureUnit as Record<string, unknown>) : {};
    const unitName = typeof unit.name === "string" && unit.name !== "undetermined" ? unit.name : "";
    const words = [unitName, item.modifier, item.portionDescription]
      .filter((part): part is string => typeof part === "string" && part.length > 0)
      .join(" ")
      .toLowerCase();
    const described = typeof item.portionDescription === "string" ? parseAmount(item.portionDescription) : null;
    let amount = isNumber(item.amount) && item.amount > 0 ? item.amount : described ?? 1;
    // "serving (2 tbsp)": the weight is for the measure in brackets, so 2 is
    // the amount — unless the outer text already names a volume ("1 cup (8 fl oz)").
    const inner = words.match(/\(([\d./\s]+)\s*(tbsp|tablespoons?|tsp|teaspoons?|cups?|fl oz|ml)\)/);
    const outer = words.replace(/\([^)]*\)/g, "");
    if (inner && !VOLUME_WORD_PATTERN.test(outer)) amount = parseAmount(inner[1]) ?? amount;
    if (words) out.push({ amount, text: words, grams: item.gramWeight });
  }
  return out;
}

// Shapes a stored USDA record (NutritionReference row) for the browser.
export function toClientFood(reference: {
  fdcId: number;
  description: string;
  dataType: string | null;
  nutrients: unknown;
  portions: unknown;
  basisQuantity: number | null;
  basisUnit: string | null;
}): ClientFood {
  const grams = reference.basisUnit?.toLowerCase() === "g" && isNumber(reference.basisQuantity) ? reference.basisQuantity : null;
  return {
    fdcId: reference.fdcId,
    description: reference.description,
    dataType: reference.dataType,
    macros: macrosFrom(reference.nutrients),
    basisGrams: grams,
    portions: portionsFrom(reference.portions),
  };
}

const UNICODE_FRACTIONS: Record<string, number> = {
  "½": 0.5, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 0.25, "¾": 0.75, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875,
};

// "2", "1.5", "1/2", "1 1/2", "½", "1½", "2-3" (average) -> number, else null.
export function parseAmount(value: string | number | null | undefined): number | null {
  if (isNumber(value)) return value > 0 ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/([0-9])?([½⅓⅔¼¾⅛⅜⅝⅞])/g, (_, whole: string | undefined, frac: string) =>
    ` ${(Number(whole ?? 0) + UNICODE_FRACTIONS[frac]).toString()} `,
  ).trim();
  const one = (part: string): number | null => {
    // "1 0.5" is what "1 ½" becomes above.
    const mixed = part.trim().match(/^(\d+)\s+(0?\.\d+)$/);
    if (mixed) return Number(mixed[1]) + Number(mixed[2]);
    const match = part.trim().match(/^(\d+(?:\.\d+)?)(?:\s+(\d+)\/(\d+))?$|^(\d+)\/(\d+)$/);
    if (!match) return null;
    if (match[4]) return Number(match[5]) ? Number(match[4]) / Number(match[5]) : null;
    const whole = Number(match[1]);
    return match[2] && Number(match[3]) ? whole + Number(match[2]) / Number(match[3]) : whole;
  };
  const leading = text.match(/^[\d./\s]+(?:\s*(?:-|–|to)\s*[\d./\s]+)?/);
  if (!leading) return null;
  const [low, high] = leading[0].split(/\s*(?:-|–|to)\s*/);
  const a = one(low);
  const b = high ? one(high) : null;
  const result = a !== null && b !== null ? (a + b) / 2 : a;
  return result !== null && result > 0 ? result : null;
}

const MASS_GRAMS: Partial<Record<QuantityUnit, number>> = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 };
const VOLUME_ML: Partial<Record<QuantityUnit, number>> = {
  ml: 1, l: 1000, tsp: 4.929, tbsp: 14.787, cup: 236.588, fl_oz: 29.574,
};
// Words that name each volume unit inside a USDA portion description.
const VOLUME_WORDS: Record<string, string[]> = {
  tsp: ["tsp", "teaspoon"], tbsp: ["tbsp", "tablespoon"], cup: ["cup"], fl_oz: ["fl oz"], ml: ["ml"], l: [],
};
const VOLUME_WORD_PATTERN = /\b(tsp|teaspoons?|tbsp|tablespoons?|cups?|fl oz|ml)\b/;
const GENERIC_COUNT = new Set(["", "pc", "piece", "whole", "each", "item", "unit", "large", "medium", "small"]);

const gramsPerOne = (portion: Portion) => portion.grams / portion.amount;
const isVolumePortion = (portion: Portion) =>
  Object.values(VOLUME_WORDS).some((words) => words.some((word) => new RegExp(`\\b${word}\\b`).test(portion.text)));

// Grams for an ingredient's quantity and unit (the unit may be inside the
// quantity text, as older recipes store it: "2 tbsp", unit null), or null when
// it cannot be converted. USDA portion data wins; the ingredient `name` picks
// a fallback from the approximate density/count tables.
export function amountInGrams(
  quantity: string | number | null | undefined,
  unit: string | null | undefined,
  food: Pick<ClientFood, "portions">,
  name = "",
): number | null {
  const parsed = parseIngredientAmount(quantity, unit);
  if (!parsed) return null;
  const { amount } = parsed;
  const mass = MASS_GRAMS[parsed.unit];
  if (mass) return amount * mass;
  const volume = VOLUME_ML[parsed.unit];
  if (volume) {
    const words = VOLUME_WORDS[parsed.unit] ?? [];
    const names = (text: string) => words.some((word) => new RegExp(`\\b${word}\\b`).test(text));
    // A portion that is the unit itself beats one that only mentions it in brackets.
    const exact =
      food.portions.find((p) => names(p.text.replace(/\([^)]*\)/g, ""))) ?? food.portions.find((p) => names(p.text));
    if (exact) return amount * gramsPerOne(exact);
    // Another volume portion gives the food's density.
    for (const portion of food.portions.filter(isVolumePortion)) {
      const [unitKey] = Object.entries(VOLUME_WORDS).find(([, list]) => list.some((w) => new RegExp(`\\b${w}\\b`).test(portion.text))) ?? [];
      const portionMl = unitKey ? VOLUME_ML[unitKey as QuantityUnit] : undefined;
      if (portionMl) return (amount * volume * gramsPerOne(portion)) / portionMl;
    }
    return gramsPerVolume(name, parsed.unit, amount);
  }
  // Counted things: "2 cloves", "1 large", "3" — use the matching USDA portion.
  const key = parsed.size ?? "";
  const countPortions = food.portions.filter((p) => !isVolumePortion(p));
  const named = !GENERIC_COUNT.has(key) ? countPortions.find((p) => new RegExp(`\\b${key}`).test(p.text)) : undefined;
  if (named) return amount * gramsPerOne(named);
  if (!GENERIC_COUNT.has(key)) return gramsPerCount(name, key, amount);
  // "1 large" uses USDA's large portion when it has one.
  const sized = ["large", "medium", "small"].includes(key)
    ? countPortions.find((p) => new RegExp(`\\b${key}\\b`).test(p.text))
    : undefined;
  const preferred =
    sized ??
    countPortions.find((p) => /\bmedium\b/.test(p.text)) ??
    countPortions.find((p) => /\b(whole|each|piece|item)\b/.test(p.text)) ??
    countPortions.find((p) => /\b(large|small)\b/.test(p.text));
  return preferred ? amount * gramsPerOne(preferred) : gramsPerCount(name, key || null, amount);
}

// Macros contributed by `grams` of `food`, or null if the food has no usable
// basis or calories.
export function macrosForGrams(food: Pick<ClientFood, "macros" | "basisGrams">, grams: number): Macros | null {
  if (!food.macros || !food.basisGrams) return null;
  const factor = grams / food.basisGrams;
  return {
    calories: food.macros.calories * factor,
    protein: food.macros.protein * factor,
    carbs: food.macros.carbs * factor,
    fat: food.macros.fat * factor,
  };
}

export type IngredientInput = { name: string; quantity: string | number | null; unit: string | null };

// Sums the ingredients that convert; returns the total and which were counted.
export function recipeTotals(
  ingredients: IngredientInput[],
  foods: Array<ClientFood | null>,
): { total: Macros; counted: number[]; skipped: number[] } {
  const total: Macros = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  const counted: number[] = [];
  const skipped: number[] = [];
  ingredients.forEach((ingredient, index) => {
    const food = foods[index];
    const grams = food ? amountInGrams(ingredient.quantity, ingredient.unit, food, ingredient.name) : null;
    const macros = food && grams !== null ? macrosForGrams(food, grams) : null;
    if (!macros) {
      skipped.push(index);
      return;
    }
    counted.push(index);
    total.calories += macros.calories;
    total.protein += macros.protein;
    total.carbs += macros.carbs;
    total.fat += macros.fat;
  });
  return { total, counted, skipped };
}

// Divides every macro by `by` (e.g. servings).
export function divideMacros(macros: Macros, by: number): Macros {
  return { calories: macros.calories / by, protein: macros.protein / by, carbs: macros.carbs / by, fat: macros.fat / by };
}

// "Enough measured ingredients to estimate": of the ingredients that matter
// for nutrition (everything except the negligible ones below), at least this
// share must turn into grams (an amount plus a USDA match) before the recipe
// page shows a nutrition card. Below it the numbers would mislead, so no card
// is shown at all.
export const NUTRITION_MIN_COUNTED_SHARE = 0.5;

// True when `counted` of `total` ingredients is enough for an estimate.
export function hasEnoughForEstimate(counted: number, total: number): boolean {
  return total > 0 && counted > 0 && counted / total >= NUTRITION_MIN_COUNTED_SHARE;
}

// Salt, pepper, dried spices, herbs and water add next to no calories and are
// rarely measured, so they are left out of the threshold (both sides). A name
// is negligible only when every word is one of these; garlic, onion and chili
// count as spices only with "powder" ("garlic & onion powder", not "garlic").
const NEGLIGIBLE_CORE = new Set([
  "salt", "pepper", "peppercorn", "water", "ice", "spice", "seasoning", "paprika", "cumin", "cinnamon",
  "nutmeg", "turmeric", "oregano", "thyme", "rosemary", "basil", "parsley", "cilantro", "coriander", "dill",
  "mint", "sage", "bay", "chive", "tarragon", "cayenne", "allspice", "cardamom", "clove", "msg",
]);
const POWDER_ONLY = new Set(["garlic", "onion", "chili", "chilli", "ginger", "mustard", "curry"]);
const NEGLIGIBLE_EXTRA = new Set([
  "and", "or", "of", "to", "taste", "a", "pinch", "dash", "ground", "dried", "fresh", "freshly", "black", "white",
  "sea", "kosher", "table", "flaky", "cracked", "smoked", "cold", "warm", "boiling", "lukewarm", "leaf", "leave",
  "sprig", "chopped", "minced", "for", "garnish", "italian", "mixed", "powder", "flake",
]);

export function isNegligibleIngredient(name: string): boolean {
  const words = name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .split(/[^a-z]+/)
    .filter(Boolean)
    .map((word) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word));
  const powder = words.includes("powder");
  let core = 0;
  for (const word of words) {
    if (NEGLIGIBLE_CORE.has(word) || (powder && POWDER_ONLY.has(word))) core += 1;
    else if (!NEGLIGIBLE_EXTRA.has(word)) return false;
  }
  return core > 0;
}

// Indexes of the ingredients the threshold is measured over.
export function relevantIndexes(ingredients: IngredientInput[]): number[] {
  return ingredients.flatMap((item, index) => (isNegligibleIngredient(item.name) ? [] : [index]));
}

// How many non-negligible ingredients have a numeric amount at all. If even
// these are not enough, the USDA lookup is skipped.
export function measuredCount(ingredients: IngredientInput[]): number {
  return ingredients.filter(
    (item) => !isNegligibleIngredient(item.name) && parseIngredientAmount(item.quantity, item.unit) !== null,
  ).length;
}
