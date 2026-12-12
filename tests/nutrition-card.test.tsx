// The macro estimates on a recipe page start collapsed behind a "View macro
// estimations" button (aria-expanded="false"); open, the button reads "Hide
// macro estimations" and the panel shows the numbers, the ingredient count and
// the USDA note. Without an estimate nothing renders. On the page the
// section sits below the steps and tips, above the admin controls.
// See docs/specs/recipes/nutrition-lookup.md.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
// The page's lookup is stubbed so an estimate exists without a network call.
vi.mock("../apps/web/components/RecipeNutrition", async () => {
  const actual = await vi.importActual<typeof import("../apps/web/components/RecipeNutrition")>(
    "../apps/web/components/RecipeNutrition",
  );
  return {
    ...actual,
    useRecipeNutrition: () => [],
    nutritionEstimate: () => ({ macros: { calories: 1, protein: 1, carbs: 1, fat: 1 }, label: "estimate per serving", counted: 1, total: 1 }),
  };
});

import RecipeDetail from "../apps/web/components/RecipeDetail";
import { NutritionCard, NutritionCardView, type NutritionEstimate } from "../apps/web/components/RecipeNutrition";

const estimate: NutritionEstimate = {
  macros: { calories: 512, protein: 21.4, carbs: 60.2, fat: 18.9 },
  label: "estimate per serving",
  counted: 6,
  total: 8,
};

describe("NutritionCard", () => {
  it("renders collapsed: only the View button, aria-expanded false, no numbers", () => {
    const markup = renderToStaticMarkup(<NutritionCard estimate={estimate} />);
    expect(markup).toContain("View macro estimations");
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toMatch(/aria-controls="([^"]+)"[\s\S]*id="\1" hidden=""/);
    expect(markup).not.toContain("kcal");
    expect(markup).not.toContain("Based on");
  });

  it("open, shows Hide, the macros, the count and the USDA note", () => {
    const markup = renderToStaticMarkup(<NutritionCardView estimate={estimate} open onToggle={() => {}} />);
    expect(markup).toContain("Hide macro estimations");
    expect(markup).toContain('aria-expanded="true"');
    expect(markup).not.toMatch(/hidden=""/);
    for (const text of ["kcal", "protein", "carbs", "fat", "estimate per serving", "Based on 6 of 8 ingredients", "can be off"]) {
      expect(markup).toContain(text);
    }
  });

  it("renders nothing without an estimate", () => {
    expect(renderToStaticMarkup(<NutritionCard estimate={null} />)).toBe("");
    expect(renderToStaticMarkup(<NutritionCardView estimate={null} open onToggle={() => {}} />)).toBe("");
  });

  it("sits at the very bottom of the recipe content: after steps and tips, before the admin controls and footer", () => {
    const markup = renderToStaticMarkup(
      <RecipeDetail
        recipe={{ title: "Soup", servings: 2, ingredients: ["1 onion"], instructions: ["Simmer the soup."], tips: ["Season well."] }}
        coverSrc={null}
        backHref="/"
        backLabel="Back"
        signedIn
        actions={<p>ADMIN CONTROLS</p>}
        footer={<p>FOOTER NOTE</p>}
      />,
    );
    const order = ["Simmer the soup.", "Season well.", "View macro estimations", "ADMIN CONTROLS", "FOOTER NOTE"].map((text) =>
      markup.indexOf(text),
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(markup.indexOf("View macro estimations")).toBeGreaterThan(markup.indexOf("Ingredients"));
  });
});
