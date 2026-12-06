// Nutrition maths for the recipe page. Pure functions, shared by the
// /api/nutrition/recipe route (shaping USDA records for the browser) and the
// recipe screen (converting amounts to grams and totalling).
//
// USDA Foundation / SR Legacy / FNDDS values are per 100 g; Branded values
// are per label serving (kept only when that serving is in grams). An
// ingredient counts toward the summary only when its amount converts to
// grams: mass units directly, volume and count units through the food's own
// USDA portion weights. Nothing is guessed: "to taste", unknown units or
// foods without a matching portion are reported as not counted.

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
    const amount = isNumber(item.amount) && item.amount > 0 ? item.amount : described ?? 1;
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

const MASS_GRAMS: Record<string, number> = {
  g: 1, gram: 1, kg: 1000, kilogram: 1000, mg: 0.001, oz: 28.3495, ounce: 28.3495, lb: 453.592, pound: 453.592,
};
const VOLUME_ML: Record<string, number> = {
  ml: 1, milliliter: 1, millilitre: 1, l: 1000, liter: 1000, litre: 1000, cup: 236.588, tbsp: 14.787,
  tablespoon: 14.787, tsp: 4.929, teaspoon: 4.929, "fl oz": 29.574, "fluid ounce": 29.574, pint: 473.176, quart: 946.353,
};
// Words that may name a volume unit inside a USDA portion description.
const VOLUME_WORDS: Record<string, string[]> = {
  cup: ["cup"], tbsp: ["tbsp", "tablespoon"], tablespoon: ["tbsp", "tablespoon"], tsp: ["tsp", "teaspoon"],
  teaspoon: ["tsp", "teaspoon"], "fl oz": ["fl oz"], "fluid ounce": ["fl oz"], ml: ["ml"], l: [], liter: [], litre: [],
  milliliter: ["ml"], millilitre: ["ml"], pint: ["pint"], quart: ["quart"],
};
const GENERIC_COUNT = new Set(["", "pc", "pcs", "piece", "whole", "each", "item", "unit", "large", "medium", "small"]);

// "Tablespoons" -> "tablespoon", "pcs." -> "pcs", "fl. oz" -> "fl oz".
function normalizeUnit(unit: string | null | undefined): string {
  const text = (unit ?? "").toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
  if (text === "pcs" || text === "fl oz") return text;
  return text.endsWith("es") && VOLUME_ML[text.slice(0, -2)] ? text.slice(0, -2) : text.endsWith("s") ? text.slice(0, -1) : text;
}

const gramsPerOne = (portion: Portion) => portion.grams / portion.amount;
const isVolumePortion = (portion: Portion) =>
  Object.values(VOLUME_WORDS).some((words) => words.some((word) => new RegExp(`\\b${word}\\b`).test(portion.text)));

// Grams for `quantity unit` of `food`, or null when it cannot be converted
// without guessing.
export function amountInGrams(
  quantity: string | number | null | undefined,
  unit: string | null | undefined,
  food: Pick<ClientFood, "portions">,
): number | null {
  const amount = parseAmount(quantity);
  if (amount === null) return null;
  const key = normalizeUnit(unit);
  if (MASS_GRAMS[key]) return amount * MASS_GRAMS[key];
  if (VOLUME_ML[key]) {
    const words = VOLUME_WORDS[key] ?? [];
    const exact = food.portions.find((p) => words.some((word) => new RegExp(`\\b${word}\\b`).test(p.text)));
    if (exact) return amount * gramsPerOne(exact);
    // Another volume portion gives the food's density.
    for (const portion of food.portions.filter(isVolumePortion)) {
      const [unitKey] = Object.entries(VOLUME_WORDS).find(([, list]) => list.some((w) => new RegExp(`\\b${w}\\b`).test(portion.text))) ?? [];
      if (unitKey && VOLUME_ML[unitKey]) return (amount * VOLUME_ML[key] * gramsPerOne(portion)) / VOLUME_ML[unitKey];
    }
    return null;
  }
  // Counted things: "2 cloves", "1 pcs", "3" — use the matching USDA portion.
  const countPortions = food.portions.filter((p) => !isVolumePortion(p));
  const named = !GENERIC_COUNT.has(key) ? countPortions.find((p) => new RegExp(`\\b${key}`).test(p.text)) : undefined;
  if (named) return amount * gramsPerOne(named);
  if (!GENERIC_COUNT.has(key)) return null;
  // "1 large" uses USDA's large portion when it has one.
  const sized = ["large", "medium", "small"].includes(key)
    ? countPortions.find((p) => new RegExp(`\\b${key}\\b`).test(p.text))
    : undefined;
  const preferred =
    sized ??
    countPortions.find((p) => /\bmedium\b/.test(p.text)) ??
    countPortions.find((p) => /\b(whole|each|piece|item)\b/.test(p.text)) ??
    countPortions.find((p) => /\b(large|small)\b/.test(p.text));
  return preferred ? amount * gramsPerOne(preferred) : null;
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
    const grams = food ? amountInGrams(ingredient.quantity, ingredient.unit, food) : null;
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

// "Enough measured ingredients to estimate": at least this share of a
// recipe's ingredients must turn into grams (an amount plus a USDA match)
// before the recipe page shows a nutrition card. Below it the numbers would
// mislead, so no card is shown at all.
export const NUTRITION_MIN_COUNTED_SHARE = 0.5;

// True when `counted` of `total` ingredients is enough for an estimate.
export function hasEnoughForEstimate(counted: number, total: number): boolean {
  return total > 0 && counted > 0 && counted / total >= NUTRITION_MIN_COUNTED_SHARE;
}

// How many ingredients have a numeric amount at all. If even these are not
// enough, the USDA lookup is skipped.
export function measuredCount(ingredients: IngredientInput[]): number {
  return ingredients.filter((item) => parseAmount(item.quantity) !== null).length;
}
