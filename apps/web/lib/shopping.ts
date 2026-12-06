// Client helpers for the shopping list: turning a recipe's ingredients into
// list items scaled to the servings stepper, formatting amounts and units
// for display, and the plain-text copy of the list.
import { formatAmount, parseAmount, splitLeadingAmount } from "./scale-quantity";

export type ShoppingInput = { name: string; quantity: number | null; unit: string | null };

// The server's limits (packages/domain/src/shopping.ts SHOPPING_LIMITS).
const MAX_NAME = 120;
const MAX_UNIT = 24;
const MAX_ITEMS = 100;

type IngredientLike =
  | string
  | { name?: string; item?: string; quantity?: string | number | null; unit?: string | null };

// Units recognised at the start of a plain-text ingredient ("2 cups flour").
const LEADING_UNIT =
  /^(cups?|tbsps?|tablespoons?|tsps?|teaspoons?|g|grams?|kg|kilograms?|ml|millilit(?:er|re)s?|l|lit(?:er|re)s?|oz|ounces?|lbs?|pounds?|cloves?|cans?|tins?|pinch(?:es)?|bunch(?:es)?|handfuls?|slices?|sticks?|packs?|packets?)\b\.?\s+(?:of\s+)?/i;

// "Cups." -> "cup", for comparing two spellings of a unit.
const unitWord = (value: string) => value.toLowerCase().replace(/\./g, "").trim().replace(/e?s$/, "");
const round = (value: number) => Math.round(value * 1000) / 1000;
const clip = (value: string, max: number) => value.trim().slice(0, max).trim();

// One ingredient -> a list item, its amount multiplied by `factor`.
// A range gives its upper end (buy enough); text that is not an amount
// ("to taste", "unspecified") gives no quantity, and without a quantity the
// unit is dropped too ("chives, to garnish" is just "chives").
export function toShoppingInput(item: IngredientLike, factor: number): ShoppingInput | null {
  if (typeof item === "string") {
    const leading = splitLeadingAmount(item);
    let rest = leading ? leading.rest.trim() : item.trim();
    let unit: string | null = null;
    const unitMatch = leading ? LEADING_UNIT.exec(rest) : null;
    if (unitMatch) {
      unit = unitMatch[1];
      rest = rest.slice(unitMatch[0].length);
    }
    const name = clip(rest, MAX_NAME);
    if (!name) return null;
    return { name, quantity: leading ? round(leading.amount * factor) : null, unit: unit ? clip(unit, MAX_UNIT) : null };
  }

  const name = clip(item.name ?? item.item ?? "", MAX_NAME);
  if (!name) return null;
  let quantity: number | null = null;
  let unit = item.unit?.trim() || null;
  if (typeof item.quantity === "number" && Number.isFinite(item.quantity) && item.quantity > 0) {
    quantity = item.quantity;
  } else if (typeof item.quantity === "string") {
    const leading = splitLeadingAmount(item.quantity);
    if (leading) {
      quantity = leading.amount;
      // "1 block" with no unit: the trailing word is the unit. "350ml" with
      // unit "ml" already has it. "1 bottle" with unit "22 oz" keeps both:
      // "bottle (22 oz)".
      const rest = leading.rest.trim();
      if (!unit && rest) unit = rest;
      else if (unit && /^\p{L}/u.test(rest) && unitWord(rest) !== unitWord(unit)) unit = `${rest} (${unit})`;
    }
  }
  if (quantity === null) unit = null;
  return {
    name,
    quantity: quantity === null ? null : round(quantity * factor),
    unit: unit ? clip(unit, MAX_UNIT) : null,
  };
}

// All of a recipe's ingredients as list items (at most the server's limit).
export function toShoppingInputs(items: IngredientLike[], factor: number): ShoppingInput[] {
  return items
    .map((item) => toShoppingInput(item, factor))
    .filter((item): item is ShoppingInput => item !== null)
    .slice(0, MAX_ITEMS);
}

// Units shown as is; other one-word units ("clove", "can") get an "s" above
// 1. Sizes ("2 large") and multi-word units ("bottle (22 oz)") never do.
const NO_PLURAL = new Set(["g", "kg", "mg", "ml", "l", "oz", "lb", "fl oz", "tbsp", "tsp", "large", "medium", "small", "whole"]);

// "2 cloves", "1/2 cup", "200 g", "" (no amount, no unit), "pinch".
export function formatShoppingAmount(quantity: number | null, unit: string | null): string {
  const amount = quantity === null ? "" : formatAmount(quantity);
  if (!unit) return amount;
  const plural =
    quantity !== null && quantity > 1 && !NO_PLURAL.has(unit) && /^\p{L}+$/u.test(unit)
      ? /(s|x|ch|sh)$/.test(unit)
        ? `${unit}es`
        : /[^aeiou]y$/.test(unit)
          ? `${unit.slice(0, -1)}ies`
          : `${unit}s`
      : unit;
  return amount ? `${amount} ${plural}` : plural;
}

// A typed amount ("2", "1.5", "1 1/2", "½") -> number; "" -> null (no
// amount); anything else -> undefined (invalid).
export function parseQuantityInput(value: string): number | null | undefined {
  const text = value.trim();
  if (!text) return null;
  const amount = parseAmount(text);
  return amount !== null && amount > 0 && amount <= 100_000 ? amount : undefined;
}

// The list as plain text for Notes/Messages: one "☐ 2 cloves garlic" line
// per item, "☑" for checked ones.
export function shoppingListText(items: Array<{ name: string; quantity: number | null; unit: string | null; checked: boolean }>) {
  return items
    .map((item) => {
      const amount = formatShoppingAmount(item.quantity, item.unit);
      return `${item.checked ? "☑" : "☐"} ${amount ? `${amount} ` : ""}${item.name}`;
    })
    .join("\n");
}
