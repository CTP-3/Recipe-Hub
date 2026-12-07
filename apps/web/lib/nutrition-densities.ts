// Fallback weights for the nutrition estimate, used ONLY when the matched
// USDA food has no portion data for the unit in the recipe (Branded foods
// never do). ALL VALUES ARE APPROXIMATE kitchen averages (USDA SR Legacy
// household measures where available, rounded) — good enough for a
// per-serving estimate, not for a label. Edit freely; first match wins, so
// keep specific names above generic ones.
//
// Volume: grams per level US tablespoon. A teaspoon is a third of that and a
// cup sixteen times it (gramsPerVolume below), so only one column is kept.
// Count: grams for one item, by size where it matters.

type DensityRow = { match: RegExp; gramsPerTbsp: number };
type CountRow = { match: RegExp; grams: Partial<Record<"default" | "small" | "medium" | "large" | "extra large" | "jumbo" | "clove", number>> };

export const DENSITY_TABLE: DensityRow[] = [
  // Fats and oils
  { match: /\bbutter\b(?!milk)/, gramsPerTbsp: 14.2 },
  { match: /\b(oil|ghee|lard|shortening)\b/, gramsPerTbsp: 13.6 },
  // Flours and starches
  { match: /\b(almond|coconut) flour\b/, gramsPerTbsp: 7 },
  { match: /\bflour\b/, gramsPerTbsp: 7.8 },
  { match: /\b(corn ?starch|corn flour|potato starch|arrowroot|tapioca|starch)\b/, gramsPerTbsp: 8 },
  { match: /\b(bread ?crumbs?|breadcrumbs)\b/, gramsPerTbsp: 6.75 },
  { match: /\bpanko\b/, gramsPerTbsp: 3.75 },
  { match: /\b(oats|oatmeal)\b/, gramsPerTbsp: 5 },
  { match: /\bcocoa\b/, gramsPerTbsp: 5.4 },
  { match: /\b(baking soda|baking powder)\b/, gramsPerTbsp: 13.8 },
  // Sugars and syrups
  { match: /\b(powdered|icing|confectioners'?) sugar\b/, gramsPerTbsp: 7.5 },
  { match: /\bbrown sugar\b/, gramsPerTbsp: 13.8 },
  { match: /\bsugar\b/, gramsPerTbsp: 12.5 },
  { match: /\bhoney\b/, gramsPerTbsp: 21 },
  { match: /\b(maple syrup|syrup|molasses)\b/, gramsPerTbsp: 20 },
  // Sauces and condiments
  { match: /\bsoy sauce\b|\btamari\b/, gramsPerTbsp: 16 },
  { match: /\b(mayo|mayonnaise|aioli)\b/, gramsPerTbsp: 13.8 },
  { match: /\b(ketchup|tomato paste)\b/, gramsPerTbsp: 16.5 },
  { match: /\bmustard\b/, gramsPerTbsp: 15.6 },
  { match: /\bvinegar\b/, gramsPerTbsp: 14.9 },
  { match: /\bpeanut butter\b|\btahini\b/, gramsPerTbsp: 16 },
  { match: /\b(sauce|dressing|ketchup|salsa|pesto)\b/, gramsPerTbsp: 16 },
  // Liquids and dairy
  { match: /\b(yogurt|yoghurt|sour cream)\b/, gramsPerTbsp: 15.3 },
  { match: /\b(water|broth|stock|milk|cream|juice|wine)\b/, gramsPerTbsp: 15 },
  // Seasonings
  { match: /\bsalt\b/, gramsPerTbsp: 18 },
  { match: /\bgarlic powder\b/, gramsPerTbsp: 9.7 },
  { match: /\b(onion powder|paprika|chili powder|curry powder|cumin|cinnamon|pepper)\b/, gramsPerTbsp: 7 },
  { match: /\b(powder|spice|seasoning)\b/, gramsPerTbsp: 7 },
  // Grains
  { match: /\brice\b/, gramsPerTbsp: 11.6 },
];

export const COUNT_TABLE: CountRow[] = [
  { match: /\begg yolks?\b/, grams: { default: 17 } },
  { match: /\begg whites?\b/, grams: { default: 33 } },
  { match: /\beggs?\b/, grams: { default: 50, small: 38, medium: 44, large: 50, "extra large": 56, jumbo: 63 } },
  { match: /\bgarlic\b/, grams: { default: 3, clove: 3 } },
  { match: /\bonions?\b/, grams: { default: 110, small: 70, medium: 110, large: 150 } },
  { match: /\blemons?\b/, grams: { default: 58 } },
  { match: /\blimes?\b/, grams: { default: 44 } },
  { match: /\btomato(es)?\b/, grams: { default: 123, small: 91, medium: 123, large: 182 } },
  { match: /\bpotato(es)?\b/, grams: { default: 173, small: 92, medium: 173, large: 299 } },
  { match: /\bbananas?\b/, grams: { default: 118 } },
  { match: /\bcarrots?\b/, grams: { default: 61 } },
  { match: /\b(buns?|rolls?)\b/, grams: { default: 52 } },
];

// Count words that mean "one of the usual size".
const PLAIN_COUNT = new Set(["whole", "piece", "pc", "each", "item", "unit", "small", "medium", "large", "extra large", "jumbo"]);

const TBSP_PER: Record<string, number> = { tsp: 1 / 3, tbsp: 1, cup: 16, ml: 1 / 14.787, l: 1000 / 14.787, fl_oz: 2 };

// Grams for `amount` of a volume unit of the named ingredient, or null.
export function gramsPerVolume(name: string, unit: string, amount: number): number | null {
  const row = DENSITY_TABLE.find((item) => item.match.test(name.toLowerCase()));
  const tbsp = TBSP_PER[unit];
  return row && tbsp ? amount * tbsp * row.gramsPerTbsp : null;
}

// Grams for `amount` items of the named ingredient (size "large", "clove"…), or null.
export function gramsPerCount(name: string, size: string | null, amount: number): number | null {
  const row = COUNT_TABLE.find((item) => item.match.test(name.toLowerCase()));
  if (!row) return null;
  const exact = size ? row.grams[size as keyof CountRow["grams"]] : undefined;
  // An unknown word ("2 handfuls") is not a count we can weigh.
  const grams = exact ?? (!size || PLAIN_COUNT.has(size) ? row.grams.default : undefined);
  return grams ? amount * grams : null;
}
