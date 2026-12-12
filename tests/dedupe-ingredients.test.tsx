// Repeated ingredients show once: exact repeats (same name ignoring case,
// extra spaces and trailing punctuation; same amount; same unit) collapse to
// the first row in the recipe page's list and in Add to list; the same name
// with a different amount stays (docs/specs/recipes/cookbook.md).

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import RecipeDetail from "../apps/web/components/RecipeDetail";
import { dedupeIngredients, normalizeIngredientText } from "../apps/web/lib/dedupe-ingredients";
import { toShoppingInputs } from "../apps/web/lib/shopping";

const garlic = { name: "Garlic", quantity: "2", unit: "cloves" };
const ingredients = [
  garlic,
  { name: "garlic  ,", quantity: 2, unit: "Cloves" },
  { name: "Butter", quantity: "1", unit: "tbsp" },
  { name: "Butter", quantity: "2", unit: "tbsp" },
  "2 cups flour",
  "2 Cups  flour.",
  { item: "salt", quantity: null, unit: null },
  { name: "Salt!", quantity: null, unit: null },
];

describe("dedupeIngredients", () => {
  it("normalizes case, spaces and trailing punctuation", () => {
    expect(normalizeIngredientText("  Fresh   Basil , ")).toBe("fresh basil");
    expect(normalizeIngredientText("Salt.")).toBe("salt");
  });

  it("keeps the first of each exact repeat and every different amount", () => {
    expect(dedupeIngredients(ingredients)).toEqual([
      garlic,
      { name: "Butter", quantity: "1", unit: "tbsp" },
      { name: "Butter", quantity: "2", unit: "tbsp" },
      "2 cups flour",
      { item: "salt", quantity: null, unit: null },
    ]);
  });

  it("does not treat a different unit as a repeat", () => {
    expect(dedupeIngredients([garlic, { ...garlic, unit: "heads" }])).toHaveLength(2);
  });
});

describe("where repeats collapse", () => {
  it("makes one shopping row per distinct ingredient", () => {
    expect(toShoppingInputs(ingredients, 1).map((row) => row.name)).toEqual(["Garlic", "Butter", "Butter", "flour", "salt"]);
  });

  it("lists a repeated ingredient once on the recipe page", () => {
    const markup = renderToStaticMarkup(
      <RecipeDetail
        recipe={{ title: "Garlic Butter", servings: 2, ingredients, instructions: ["Cook."] }}
        coverSrc={null}
        backHref="/"
        backLabel="Back"
      />,
    );
    expect(markup.match(/>Garlic</g)).toHaveLength(1);
    expect(markup.match(/>Butter</g)).toHaveLength(2);
    expect(markup.match(/>flour</g)).toHaveLength(1);
  });
});
