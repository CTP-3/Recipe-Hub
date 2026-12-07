// What counts as a recipe. A transcribed video that yields fewer ingredients
// or steps than RECIPE_MINIMUMS is "not a recipe": the worker does not store
// it as a recipe, and the save and publish endpoints refuse it with the
// NOT_A_RECIPE error code. See docs/specs/recipes/video-recipes.md.

// The fewest ingredients and steps a recipe needs to be saved or published.
export const RECIPE_MINIMUMS = { ingredients: 1, steps: 1 } as const;

// The error code the save and publish endpoints return for a non-recipe.
export const NOT_A_RECIPE = "NOT_A_RECIPE";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const filled = (value: unknown) => typeof value === "string" && value.trim().length > 0;

// Non-empty ingredients and steps in a recipe object (plain strings or
// { name | item } / { instruction } objects).
export function recipeCounts(recipe: unknown): { ingredients: number; steps: number } {
  if (!isRecord(recipe)) return { ingredients: 0, steps: 0 };
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  const ingredients = list(recipe.ingredients).filter(
    (item) => filled(item) || (isRecord(item) && (filled(item.name) || filled(item.item))),
  ).length;
  const steps = list(recipe.instructions).filter(
    (step) => filled(step) || (isRecord(step) && filled(step.instruction)),
  ).length;
  return { ingredients, steps };
}

// True when the recipe meets RECIPE_MINIMUMS.
export function isRealRecipe(recipe: unknown): boolean {
  const counts = recipeCounts(recipe);
  return counts.ingredients >= RECIPE_MINIMUMS.ingredients && counts.steps >= RECIPE_MINIMUMS.steps;
}
