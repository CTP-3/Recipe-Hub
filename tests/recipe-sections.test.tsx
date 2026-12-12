// Multi-part recipes (docs/specs/recipes/cookbook.md, video-recipes.md,
// shopping-list.md, nutrition-lookup.md): rows tagged with a `section` show
// under a small heading per section, steps numbered from 1 in each section;
// the scaler, nutrition inputs and shopping list include every section;
// exact repeats collapse only within a section; recipes without sections look
// as before.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const nutrition = vi.hoisted(() => ({ inputs: [] as { name: string }[] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../apps/web/components/RecipeNutrition", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../apps/web/components/RecipeNutrition")>()),
  useRecipeNutrition: (inputs: { name: string }[]) => {
    nutrition.inputs = inputs;
    return null;
  },
}));

import RecipeDetail, { type DetailRecipe } from "../apps/web/components/RecipeDetail";
import { dedupeIngredients } from "../apps/web/lib/dedupe-ingredients";
import { groupBySection, sectionOf } from "../apps/web/lib/recipe-sections";
import { rowLabels, sectionNames, toEditBody, toEditForm } from "../apps/web/lib/recipe-edit-form";
import { toShoppingInputs } from "../apps/web/lib/shopping";

const ROLLS: DetailRecipe = {
  title: "Cinnamon Rolls",
  servings: 12,
  ingredients: [
    { name: "flour", quantity: 4, unit: "cups", section: "Dough" },
    { name: "butter", quantity: "1/2", unit: "cup", section: "Dough" },
    { name: "butter", quantity: "1/2", unit: "cup", section: "Filling" },
    { name: "brown sugar", quantity: 1, unit: "cup", section: "Filling" },
    { name: "Brown sugar.", quantity: 1, unit: "cup", section: "Filling" },
    { name: "cream cheese", quantity: 4, unit: "oz", section: "Icing" },
  ],
  instructions: [
    { step: 1, instruction: "Mix the dough.", section: "Dough" },
    { step: 2, instruction: "Let it rise.", section: "Dough" },
    { step: 1, instruction: "Spread the butter.", section: "Filling" },
    { step: 2, instruction: "Roll and cut.", section: "Filling" },
    { step: 1, instruction: "Beat and spread.", section: "Icing" },
  ],
};

const render = (recipe: DetailRecipe) =>
  renderToStaticMarkup(<RecipeDetail recipe={recipe} coverSrc={null} backHref="/" backLabel="Back" signedIn />);

describe("groupBySection", () => {
  it("puts rows without a section first, then sections in first-seen order", () => {
    const rows = [{ section: "B" }, { n: 1 }, { section: "A" }, { section: " B " }, { section: "" }];
    expect(groupBySection(rows).map((group) => [group.section, group.rows.length])).toEqual([
      [null, 2],
      ["B", 2],
      ["A", 1],
    ]);
    expect(sectionOf("2 cups flour")).toBeNull();
  });
});

describe("recipe page", () => {
  it("shows a heading per section above its ingredients and its steps", () => {
    const markup = render(ROLLS);
    for (const section of ["Dough", "Filling", "Icing"]) {
      expect(markup.match(new RegExp(`<h3[^>]*>${section}</h3>`, "g"))).toHaveLength(2);
    }
    expect(markup.indexOf(">Dough</h3>")).toBeLessThan(markup.indexOf(">Filling</h3>"));
    expect(markup.indexOf(">Filling</h3>")).toBeLessThan(markup.indexOf(">Icing</h3>"));
    expect(markup).toContain(">cream cheese<");
  });

  it("numbers steps from 1 within each section", () => {
    const markup = render(ROLLS);
    expect(markup).toContain("Dough, step 2: ");
    expect(markup).toContain("Filling, step 1: ");
    expect(markup).toContain("Filling, step 2: ");
    expect(markup).toContain("Icing, step 1: ");
    expect(markup).not.toContain("step 3");
  });

  it("shows a recipe without sections exactly as before: no section headings", () => {
    const markup = render({
      title: "Toast",
      servings: 1,
      ingredients: [{ name: "bread", quantity: 1, unit: "slice" }],
      instructions: ["Toast it.", "Butter it."],
    });
    expect(markup).not.toContain("<h3");
    expect(markup).toContain("Step 2: ");
  });

  it("scales every section with the stepper", () => {
    const markup = renderToStaticMarkup(
      <RecipeDetail recipe={ROLLS} coverSrc={null} backHref="/" backLabel="Back" defaultServings={24} />,
    );
    expect(markup).toContain(">8 cups<");
    expect(markup).toContain(">8 oz<");
  });

  it("feeds every section's ingredients to the nutrition estimate, repeats once per section", () => {
    render(ROLLS);
    expect(nutrition.inputs.map((input) => input.name)).toEqual([
      "flour",
      "butter",
      "butter",
      "brown sugar",
      "cream cheese",
    ]);
  });
});

describe("duplicates and the shopping list", () => {
  it("collapses exact repeats only within a section", () => {
    expect(dedupeIngredients(ROLLS.ingredients)).toHaveLength(5);
  });

  it("puts every section's ingredients on the shopping list, butter once per section", () => {
    expect(toShoppingInputs(ROLLS.ingredients, 1).map((row) => row.name)).toEqual([
      "flour",
      "butter",
      "butter",
      "brown sugar",
      "cream cheese",
    ]);
  });
});

describe("edit form sections", () => {
  it("loads, labels and sends each row's section", () => {
    const form = toEditForm({ ...ROLLS, ingredients: [...ROLLS.ingredients, { name: "salt", quantity: null, unit: null }] });
    expect(form.ingredients.map((row) => row.section)).toEqual(["Dough", "Dough", "Filling", "Filling", "Filling", "Icing", ""]);
    expect(sectionNames(form)).toEqual(["Dough", "Filling", "Icing"]);
    expect(rowLabels(form.steps, "step")).toEqual([
      "Dough, step 1",
      "Dough, step 2",
      "Filling, step 1",
      "Filling, step 2",
      "Icing, step 1",
    ]);

    const body = toEditBody(form);
    expect(body.ingredients[2]).toMatchObject({ name: "butter", section: "Filling" });
    expect(body.ingredients[6]).toMatchObject({ name: "salt", section: null });
    expect(body.steps[2]).toEqual({ text: "Spread the butter.", section: "Filling" });
  });

  it("sends steps without a section as plain text", () => {
    const form = toEditForm({ title: "Toast", ingredients: ["1 slice bread"], instructions: ["Toast it."] });
    expect(toEditBody(form).steps).toEqual(["Toast it."]);
  });
});
