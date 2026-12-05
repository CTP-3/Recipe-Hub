// Total time for a stored recipe: prep_minutes + cook_minutes when the model
// gave at least one of them as a real number, else null. Used by the list
// APIs so every card can show "45 min". Also reads the model's dietary tags.
export function totalMinutes(recipe: unknown): number | null {
  if (!recipe || typeof recipe !== "object" || Array.isArray(recipe)) return null;
  const { prep_minutes: prep, cook_minutes: cook } = recipe as Record<string, unknown>;
  const valid = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0;
  if (!valid(prep) && !valid(cook)) return null;
  return (valid(prep) ? prep : 0) + (valid(cook) ? cook : 0);
}

// The recipe's dietary_tags (e.g. "vegetarian"), lower-cased; [] when absent.
export function dietaryTags(recipe: unknown): string[] {
  if (!recipe || typeof recipe !== "object" || Array.isArray(recipe)) return [];
  const tags = (recipe as Record<string, unknown>).dietary_tags;
  return Array.isArray(tags)
    ? tags.filter((tag): tag is string => typeof tag === "string").map((tag) => tag.trim().toLowerCase())
    : [];
}
