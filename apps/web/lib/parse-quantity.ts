// The one quantity parser (mirrored in services/recipe-extraction/quantity.py;
// both are tested against tests/fixtures/quantity-cases.json).
// "2 tbsp", "1 1/2 cups", "800g", "2-3 cloves", "2 large" ->
// { amount, unit, size }. Units are normalized to g, kg, oz, lb, ml, l, tsp,
// tbsp, cup, fl_oz, or "count" for things counted by the piece ("2", "2 large",
// "3 cloves"; the word, singular, is kept as `size`). Text without a leading
// number ("to taste", "a pinch") gives null: nothing is guessed.

export type QuantityUnit = "g" | "kg" | "oz" | "lb" | "ml" | "l" | "tsp" | "tbsp" | "cup" | "fl_oz" | "count";
export type ParsedQuantity = { amount: number; unit: QuantityUnit; size: string | null };

const UNIT_WORDS: Record<string, QuantityUnit> = {
  g: "g", gr: "g", gram: "g", grams: "g", gramme: "g", grammes: "g",
  kg: "kg", kgs: "kg", kilo: "kg", kilos: "kg", kilogram: "kg", kilograms: "kg",
  oz: "oz", ounce: "oz", ounces: "oz",
  lb: "lb", lbs: "lb", pound: "lb", pounds: "lb",
  ml: "ml", milliliter: "ml", milliliters: "ml", millilitre: "ml", millilitres: "ml",
  l: "l", liter: "l", liters: "l", litre: "l", litres: "l",
  tsp: "tsp", tsps: "tsp", teaspoon: "tsp", teaspoons: "tsp",
  tbsp: "tbsp", tbsps: "tbsp", tbs: "tbsp", tbl: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp",
  cup: "cup", cups: "cup",
  floz: "fl_oz", "fl oz": "fl_oz", "fluid ounce": "fl_oz", "fluid ounces": "fl_oz", fl_oz: "fl_oz",
  count: "count", ct: "count",
};

const UNICODE_FRACTIONS: Record<string, number> = {
  "½": 0.5, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 0.25, "¾": 0.75, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875,
};

// One number: "2", "1.5", "1/2", "1 1/2".
function number(text: string): number | null {
  const match = text.match(/^(\d+(?:\.\d+)?)(?:\s+(\d+)\/(\d+))?$|^(\d+)\/(\d+)$/);
  if (!match) return null;
  if (match[4]) return Number(match[5]) ? Number(match[4]) / Number(match[5]) : null;
  const whole = Number(match[1]);
  return match[2] && Number(match[3]) ? whole + Number(match[2]) / Number(match[3]) : whole;
}

// Singular, lower-case word: "Cloves" -> "clove", "slices" -> "slice".
function singular(word: string): string {
  const lower = word.toLowerCase();
  if (/(ch|sh|ss|x)es$/.test(lower)) return lower.slice(0, -2);
  return lower.endsWith("s") && !lower.endsWith("ss") ? lower.slice(0, -1) : lower;
}

// A unit word or phrase (any case, trailing dot allowed), or null.
export function normalizeQuantityUnit(word: string | null | undefined): QuantityUnit | null {
  if (!word) return null;
  const key = word.toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
  if (UNIT_WORDS[key]) return UNIT_WORDS[key];
  // "T" alone is the cookbook tablespoon; "t" alone is ambiguous, so no.
  return word.trim() === "T" ? "tbsp" : null;
}

export function parseQuantity(text: string | number | null | undefined): ParsedQuantity | null {
  if (typeof text === "number") return Number.isFinite(text) && text > 0 ? { amount: text, unit: "count", size: null } : null;
  if (typeof text !== "string") return null;
  // Unicode fractions become decimals ("1½" -> "1.5"); parentheses ("(14 oz)") are notes.
  const clean = text
    .replace(/(\d)?\s*([½⅓⅔¼¾⅛⅜⅝⅞])/g, (_, whole: string | undefined, frac: string) =>
      ` ${(Number(whole ?? 0) + UNICODE_FRACTIONS[frac]).toString()}`)
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Mixed numbers and fractions are tried before plain numbers ("1/2" is not "1").
  const NUM = String.raw`\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?`;
  const lead = clean.match(new RegExp(`^(${NUM})(?:\\s*(?:-|–|to)\\s*(${NUM}))?`));
  if (!lead) return null;
  const low = number(lead[1]);
  const high = lead[2] ? number(lead[2]) : null;
  const amount = low !== null && high !== null ? (low + high) / 2 : low;
  if (amount === null || !(amount > 0)) return null;

  const rest = clean.slice(lead[0].length).trim();
  if (!rest) return { amount, unit: "count", size: null };
  // Longest unit phrase first ("fl oz" before "oz"), with or without a space ("800g").
  const phrase = rest.match(/^(fluid ounces?|fl\.?\s?oz\.?)(?![a-z])/i)?.[0];
  if (phrase) return { amount, unit: "fl_oz", size: null };
  const word = rest.match(/^[A-Za-z_]+\.?/)?.[0] ?? "";
  const unit = normalizeQuantityUnit(word);
  if (unit) return { amount, unit, size: null };
  return { amount, unit: "count", size: word ? singular(word.replace(/\.$/, "")) : null };
}

// Amount and unit for an ingredient stored as { quantity, unit }: the unit
// field when it names a unit, otherwise the unit inside the quantity text
// ("2 tbsp" with unit null, which older recipes have).
export function parseIngredientAmount(
  quantity: string | number | null | undefined,
  unitField: string | null | undefined,
): ParsedQuantity | null {
  const parsed = parseQuantity(quantity);
  if (!parsed) return null;
  if (parsed.unit !== "count") return parsed; // "800g" + "g": the text already says it.
  const fieldUnit = normalizeQuantityUnit(unitField);
  if (fieldUnit && fieldUnit !== "count") return { ...parsed, unit: fieldUnit };
  const size = parsed.size ?? (unitField && !fieldUnit ? singular(unitField.trim()) : null);
  return { ...parsed, size };
}

// Storage form (same rules as split_quantity_unit in quantity.py): a numeric
// quantity and a separate unit when the text can be read ("2 tbsp" -> 2,
// "tbsp"; "2 large" -> 2, "large"; 3 + "cloves" -> 3, "cloves"). Anything
// unreadable ("to taste") comes back unchanged.
export function splitQuantityUnit(
  quantity: string | number | null | undefined,
  unit: string | null | undefined,
): { quantity: string | number | null; unit: string | null } {
  const parsed = parseQuantity(quantity);
  if (!parsed) return { quantity: quantity ?? null, unit: unit ?? null };
  const amount = Number.isInteger(parsed.amount) ? parsed.amount : Math.round(parsed.amount * 10_000) / 10_000;
  if (parsed.unit !== "count") return { quantity: amount, unit: parsed.unit };
  const fieldUnit = normalizeQuantityUnit(unit);
  if (fieldUnit && fieldUnit !== "count") return { quantity: amount, unit: fieldUnit };
  if (parsed.size) return { quantity: amount, unit: parsed.size };
  return { quantity: amount, unit: fieldUnit === "count" ? null : (unit ?? null) };
}
