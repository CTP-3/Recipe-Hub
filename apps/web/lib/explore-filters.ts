// Explore's filter chips. Each chip is a toggle over real recipe data:
// - Under 30 min: total time known and at most 30 minutes.
// - Soups: the title or description names a soup-like dish.
// - Vegetarian: the model tagged the recipe vegetarian or vegan.
// - From TikTok: the original video is on TikTok.
// See docs/specs/recipes/discovery.md.

export type FilterableRecipe = {
  title: string;
  description: string;
  totalMinutes: number | null;
  dietaryTags: string[];
  sourcePlatform: string | null;
};

const SOUP_WORDS = /\b(soups?|stews?|chowders?|bisques?|broths?|ramen|pho|chili|gumbo|minestrone|laksa|gazpacho)\b/i;

export const EXPLORE_FILTERS = [
  { label: "Under 30 min", test: (r: FilterableRecipe) => r.totalMinutes !== null && r.totalMinutes <= 30 },
  { label: "Soups", test: (r: FilterableRecipe) => SOUP_WORDS.test(`${r.title} ${r.description}`) },
  {
    label: "Vegetarian",
    test: (r: FilterableRecipe) => r.dietaryTags.some((tag) => tag === "vegetarian" || tag === "vegan"),
  },
  { label: "From TikTok", test: (r: FilterableRecipe) => r.sourcePlatform === "tiktok" },
] as const;

export type ExploreFilter = (typeof EXPLORE_FILTERS)[number]["label"];

// Recipes matching the chosen chip (or all, for null).
export function applyExploreFilter<T extends FilterableRecipe>(recipes: T[], filter: ExploreFilter | null): T[] {
  const chip = EXPLORE_FILTERS.find((item) => item.label === filter);
  return chip ? recipes.filter((recipe) => chip.test(recipe)) : recipes;
}
