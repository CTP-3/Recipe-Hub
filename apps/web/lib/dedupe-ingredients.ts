// Collapses exactly repeated ingredient rows to the first one: the same name
// (ignoring case, extra spaces and trailing punctuation), the same amount and
// the same unit. The same name with a different amount stays its own row, so
// nothing is merged into a guessed total. Display-only: stored recipes are not
// changed. Used by the recipe page (list and nutrition inputs) and by
// toShoppingInputs. See docs/specs/recipes/cookbook.md.

type IngredientLike =
  | string
  | { name?: string; item?: string; quantity?: string | number | null; unit?: string | null };

// "  Garlic , " -> "garlic"; "Fresh  basil." -> "fresh basil".
export function normalizeIngredientText(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s.,;:!?]+$/, "");
}

function key(item: IngredientLike): string {
  if (typeof item === "string") return JSON.stringify([normalizeIngredientText(item), "", ""]);
  const name = normalizeIngredientText(item.name ?? item.item ?? "");
  const quantity = item.quantity === null || item.quantity === undefined ? "" : normalizeIngredientText(String(item.quantity));
  const unit = item.unit ? normalizeIngredientText(item.unit) : "";
  return JSON.stringify([name, quantity, unit]);
}

export function dedupeIngredients<T extends IngredientLike>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
