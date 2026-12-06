// Shopping-list summaries as the Shop screen and the New list sheet see them
// (GET /api/shopping/lists). See docs/specs/recipes/shopping-list.md.

export type ListSummary = {
  id: string;
  recipeId: string;
  title: string;
  servings: number;
  recipeServings: number | null;
  itemCount: number;
  createdAt: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object";

export function isListSummary(value: unknown): value is ListSummary {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.recipeId === "string" &&
    typeof value.title === "string" &&
    typeof value.servings === "number" &&
    (value.recipeServings === null || typeof value.recipeServings === "number")
  );
}

// "4 servings", or "2× batch" when the recipe states no servings.
export function servingsLabel(list: Pick<ListSummary, "servings" | "recipeServings">): string {
  return list.recipeServings
    ? `${list.servings} serving${list.servings === 1 ? "" : "s"}`
    : `${list.servings}× batch`;
}
