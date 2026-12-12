// One page of the cookbook book view, built from a saved recipe: what the
// page shows (title, time, servings, ingredient and step counts, cover) and
// where "Open recipe" goes. Pure, so the API route and tests share it.
import { totalMinutes } from "./recipe-minutes";
import { recipeCoverUrl } from "./recipe-cover-url";

export type BookPage = {
  savedId: string;
  title: string;
  href: string;
  image: string | null;
  minutes: number | null;
  servings: number | null;
  ingredientCount: number;
  stepCount: number;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

// A positive whole number of servings from 4, "4" or "4 servings".
function servingsOf(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number.parseInt(value, 10) : NaN;
  return Number.isInteger(number) && number > 0 ? number : null;
}

export function bookPage(saved: {
  id: string;
  title: string;
  recipe: unknown;
  generatedRecipe: { id: string; recipe: unknown; coverImageKey: string | null; updatedAt: Date | string } | null;
}): BookPage {
  const recipe = asRecord(saved.generatedRecipe?.recipe ?? saved.recipe) ?? {};
  const list = (key: string) => (Array.isArray(recipe[key]) ? (recipe[key] as unknown[]).length : 0);
  const generatedId = saved.generatedRecipe?.id ?? null;
  return {
    savedId: saved.id,
    title: saved.title,
    href: generatedId ? `/recipe/${generatedId}` : `/my-recipes/saved/${saved.id}`,
    image: saved.generatedRecipe ? recipeCoverUrl(saved.generatedRecipe) : null,
    minutes: totalMinutes(recipe),
    servings: servingsOf(recipe.servings),
    ingredientCount: list("ingredients"),
    stepCount: list("instructions"),
  };
}
