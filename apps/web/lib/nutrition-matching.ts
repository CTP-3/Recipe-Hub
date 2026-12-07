// Choosing a USDA food for an ingredient name (see
// docs/specs/recipes/nutrition-lookup.md). Pure functions; the lookup in
// nutrition-lookup.ts feeds them candidates.
//
// - Overrides pin a known-good USDA food for names that search badly.
// - Every candidate gets a match score in [0, 1]; below MIN_MATCH_SCORE the
//   ingredient is "not matched" rather than matched to the wrong food.
// - Foundation and SR Legacy are preferred, then Survey (FNDDS); Branded is
//   used only when no generic food reaches the minimum score.

export const MIN_MATCH_SCORE = 0.6;

export type Candidate = { fdcId: number; description: string; dataType: string | null };

// Ingredient names that USDA search matches badly -> the SR Legacy food to use.
export const NUTRITION_OVERRIDES: Record<string, { fdcId: number; label: string }> = {
  salt: { fdcId: 173468, label: "Salt, table" },
  "table salt": { fdcId: 173468, label: "Salt, table" },
  "sea salt": { fdcId: 173468, label: "Salt, table" },
  "kosher salt": { fdcId: 173468, label: "Salt, table" },
  "salt and pepper": { fdcId: 173468, label: "Salt, table" },
  pepper: { fdcId: 170931, label: "Spices, pepper, black" },
  "black pepper": { fdcId: 170931, label: "Spices, pepper, black" },
  "ground black pepper": { fdcId: 170931, label: "Spices, pepper, black" },
  "ground pepper": { fdcId: 170931, label: "Spices, pepper, black" },
  flour: { fdcId: 168894, label: "Wheat flour, white, all-purpose, enriched, bleached" },
  "all purpose flour": { fdcId: 168894, label: "Wheat flour, white, all-purpose, enriched, bleached" },
  "plain flour": { fdcId: 168894, label: "Wheat flour, white, all-purpose, enriched, bleached" },
  "white flour": { fdcId: 168894, label: "Wheat flour, white, all-purpose, enriched, bleached" },
  "burger sauce": { fdcId: 171402, label: "Salad dressing, thousand island, commercial, regular" },
  "special sauce": { fdcId: 171402, label: "Salad dressing, thousand island, commercial, regular" },
  "big mac sauce": { fdcId: 171402, label: "Salad dressing, thousand island, commercial, regular" },
  "corn starch": { fdcId: 169698, label: "Cornstarch" },
  cornstarch: { fdcId: 169698, label: "Cornstarch" },
  // Search ranks egg-white and processed-chicken records above these.
  egg: { fdcId: 171287, label: "Egg, whole, raw, fresh" },
  eggs: { fdcId: 171287, label: "Egg, whole, raw, fresh" },
  "large eggs": { fdcId: 171287, label: "Egg, whole, raw, fresh" },
  "chicken breast": { fdcId: 171077, label: "Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw" },
  "chicken breasts": { fdcId: 171077, label: "Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw" },
  "boneless skinless chicken breast": { fdcId: 171077, label: "Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw" },
  vinegar: { fdcId: 172237, label: "Vinegar, distilled" },
  "white vinegar": { fdcId: 172237, label: "Vinegar, distilled" },
};

const GENERIC_RANK: Record<string, number> = { Foundation: 0, "SR Legacy": 0, "Survey (FNDDS)": 1 };
export const GENERIC_DATA_TYPES = ["Foundation", "SR Legacy", "Survey (FNDDS)"] as const;

// Words that describe preparation, not the food.
const IGNORED = new Set([
  "and", "or", "with", "of", "the", "a", "an", "fresh", "freshly", "chopped", "minced", "diced", "sliced",
  "finely", "roughly", "optional", "to", "taste", "for", "serving", "some",
]);

function singular(word: string): string {
  if (/(ch|sh|x|ss|o)es$/.test(word)) return word.slice(0, -2);
  if (/ies$/.test(word)) return `${word.slice(0, -3)}y`;
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

function tokens(text: string): string[] {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .split(/[^a-z]+/)
    .filter((word) => word && !IGNORED.has(word))
    .map(singular);
}

// Lower-case, "&" -> "and", punctuation dropped: the key for overrides.
export function overrideKey(name: string): string {
  return name.normalize("NFKC").toLowerCase().replace(/&/g, " and ").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
}

export function overrideFor(name: string) {
  return NUTRITION_OVERRIDES[overrideKey(name)] ?? null;
}

// How well a USDA description names this ingredient, from 0 to 1:
// 0.4 for covering the ingredient's words anywhere in the description, 0.2
// when its lead segment (before the first comma) mentions the ingredient,
// 0.4 for how closely that lead segment and the name agree (word overlap /
// all words, so "Mustard greens" is a weak match for "dijon mustard").
// Missing the head noun (the last word: "sauce" in "burger sauce") halves it.
export function matchScore(name: string, description: string): number {
  const want = tokens(name);
  if (!want.length) return 0;
  const all = tokens(description);
  const lead = tokens(description.split(",")[0] ?? "");
  const joined = want.join("");
  // "corn starch" ~ "Cornstarch", "breadcrumbs" ~ "Bread crumbs".
  const compound = want.length > 1 && (all.includes(joined) || lead.join("") === joined);
  const covered = compound ? want.length : want.filter((word) => all.includes(word)).length;
  const leadHit = compound || want.some((word) => lead.includes(word));
  const union = new Set([...lead, ...want]).size;
  const overlap = compound ? 1 : lead.filter((word) => want.includes(word)).length / union;
  let score = 0.4 * (covered / want.length) + 0.2 * (leadHit ? 1 : 0) + 0.4 * overlap;
  if (!compound && !all.includes(want[want.length - 1])) score *= 0.5;
  return Math.round(score * 1000) / 1000;
}

// The best candidate at or above MIN_MATCH_SCORE: generic foods first (by
// score, then Foundation/SR Legacy before FNDDS, then the plainest
// description); Branded only if no generic food qualifies. Null otherwise.
export function chooseCandidate<T extends Candidate>(name: string, candidates: T[]): (T & { score: number }) | null {
  const scored = candidates
    .map((candidate) => ({ ...candidate, score: matchScore(name, candidate.description) }))
    .filter((candidate) => candidate.score >= MIN_MATCH_SCORE);
  const byQuality = (a: T & { score: number }, b: T & { score: number }) =>
    b.score - a.score ||
    (GENERIC_RANK[a.dataType ?? ""] ?? 2) - (GENERIC_RANK[b.dataType ?? ""] ?? 2) ||
    a.description.split(",").length - b.description.split(",").length;
  const generic = scored.filter((c) => c.dataType !== null && c.dataType in GENERIC_RANK).sort(byQuality);
  if (generic.length) return generic[0];
  const branded = scored.filter((c) => c.dataType === "Branded").sort(byQuality);
  return branded[0] ?? null;
}
