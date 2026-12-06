// "Enough measured ingredients to estimate" (NUTRITION_MIN_COUNTED_SHARE):
// the recipe page shows a nutrition card only when at least half of the
// non-negligible ingredients (not salt, pepper, spices, herbs, water) convert
// to grams. Mirrors the two wireframe recipes — Stuffed Peppers gets a card,
// Garlic Rice Bowl (2 of 5) does not — and a real extracted recipe,
// "McChicken Burger at Home" (6 of 10, no servings).
import { describe, expect, it } from "vitest";
import {
  hasEnoughForEstimate,
  isNegligibleIngredient,
  measuredCount,
  NUTRITION_MIN_COUNTED_SHARE,
  type ClientFood,
} from "../apps/web/lib/nutrition-math";
import { nutritionEstimate } from "../apps/web/components/RecipeNutrition";

const food = (calories: number, portions: ClientFood["portions"] = []): ClientFood => ({
  fdcId: calories,
  description: "food",
  dataType: "SR Legacy",
  macros: { calories, protein: 1, carbs: 1, fat: 1 },
  basisGrams: 100,
  portions,
});

describe("nutrition estimate threshold", () => {
  it("needs at least half of the ingredients counted", () => {
    expect(NUTRITION_MIN_COUNTED_SHARE).toBe(0.5);
    expect(hasEnoughForEstimate(4, 5)).toBe(true);
    expect(hasEnoughForEstimate(1, 2)).toBe(true);
    expect(hasEnoughForEstimate(2, 5)).toBe(false);
    expect(hasEnoughForEstimate(0, 0)).toBe(false);
  });

  it("counts only ingredients with a numeric amount before looking anything up", () => {
    expect(
      measuredCount([
        { name: "rice", quantity: "2", unit: "cups" },
        { name: "salt", quantity: null, unit: null },
        { name: "soy sauce", quantity: "to taste", unit: null },
        { name: "pepper", quantity: "1/2", unit: "tsp" },
      ]),
    ).toBe(1);
  });

  it("treats salt, pepper, spices, herbs and water as negligible", () => {
    for (const name of [
      "salt", "Salt & pepper", "freshly ground black pepper", "garlic & onion powder", "smoked paprika",
      "dried oregano", "fresh parsley, chopped", "bay leaves", "cold water", "pepper flakes",
    ]) {
      expect(isNegligibleIngredient(name), name).toBe(true);
    }
    for (const name of [
      "garlic", "onion", "bell pepper", "red pepper", "mustard", "vinegar", "salted butter", "coconut water",
      "chicken breast", "",
    ]) {
      expect(isNegligibleIngredient(name), name).toBe(false);
    }
  });

  it("gives a per-serving estimate only above the threshold", () => {
    const peppers = [
      { name: "bell peppers", quantity: "400", unit: "g" },
      { name: "olive oil", quantity: "100", unit: "g" },
      { name: "garlic", quantity: "100", unit: "g" },
      { name: "cooked rice", quantity: "400", unit: "g" },
      { name: "salt", quantity: null, unit: null },
    ];
    const foods = [food(30), food(880), food(150), food(130), food(0)];
    const estimate = nutritionEstimate(peppers, foods, 4, 4);
    expect(estimate?.label).toBe("estimate per serving");
    // Salt is left out of both sides: 4 of 4, not 4 of 5.
    expect([estimate?.counted, estimate?.total]).toEqual([4, 4]);
    expect(Math.round(estimate!.macros.calories)).toBe(Math.round((120 + 880 + 150 + 520) / 4));

    const rice = [
      { name: "cooked rice", quantity: "400", unit: "g" },
      { name: "garlic", quantity: "10", unit: "g" },
      { name: "eggs", quantity: null, unit: null },
      { name: "soy sauce", quantity: null, unit: null },
      { name: "green onion", quantity: null, unit: null },
    ];
    expect(nutritionEstimate(rice, [food(130), food(150), food(140), food(50), food(30)], 2, 2)).toBeNull();
    expect(nutritionEstimate(peppers, null, 4, 4)).toBeNull();
  });

  it("never divides by missing or zero servings", () => {
    const one = [{ name: "rice", quantity: "100", unit: "g" }];
    for (const servings of [null, 0, -2, Number.NaN]) {
      const estimate = nutritionEstimate(one, [food(130)], servings, 1);
      expect(estimate?.label).toBe("estimate · whole recipe");
      expect(estimate?.macros.calories).toBe(130);
    }
    expect(nutritionEstimate(one, [food(130)], null, 3)?.macros.calories).toBe(390);
    expect(nutritionEstimate(one, [food(130)], null, 3)?.label).toBe("estimate · whole recipe × 3");
    expect(nutritionEstimate(one, [food(130)], null, 0)?.macros.calories).toBe(130);
  });
});

describe("McChicken Burger at Home", () => {
  // The 14 ingredients as extracted (servings: none), and the foods the
  // lookup matched, with the USDA portions that matter here.
  const ingredients = [
    { name: "chicken breast", quantity: "800g", unit: "g" },
    { name: "corn starch", quantity: "2 tbsp", unit: null },
    { name: "salt & pepper", quantity: "1 tbsp", unit: null },
    { name: "garlic & onion powder", quantity: "2 tsp", unit: null },
    { name: "bread crumbs", quantity: null, unit: null },
    { name: "flour", quantity: null, unit: null },
    { name: "eggs", quantity: "2", unit: "count" },
    { name: "sunflower oil", quantity: null, unit: null },
    { name: "lettuce", quantity: null, unit: null },
    { name: "burger sauce", quantity: "5 tbsp", unit: null },
    { name: "mustard", quantity: "1 tsp", unit: null },
    { name: "vinegar", quantity: "1 tsp", unit: null },
    { name: "salt", quantity: "1/2 tsp", unit: null },
    { name: "pepper", quantity: "1/2 tsp", unit: null },
  ];
  const tbsp = (grams: number) => [{ amount: 1, text: "tbsp", grams }];
  const tsp = (grams: number) => [{ amount: 1, text: "tsp", grams }];
  const foods = [
    food(120), // chicken breast, raw
    food(381, tbsp(8)), // cornstarch
    food(0, tbsp(18)), // salt
    food(341), // onion powder (Branded: no portions; density table)
    food(266), food(364), // bread crumbs, flour: no amount
    food(143, [{ amount: 1, text: "medium", grams: 44 }]), // whole egg
    food(884), food(15), // sunflower oil, lettuce: no amount
    food(379, tbsp(16)), // thousand island
    food(60, tsp(5)), // mustard
    food(18, tsp(5)), // vinegar
    food(0, tsp(6)), // salt
    food(251, tsp(2.3)), // black pepper
  ];

  it("shows a whole-recipe estimate based on 6 of 10 ingredients", () => {
    // Before units were read from the quantity text only the chicken counted.
    const estimate = nutritionEstimate(ingredients, foods, null, 1);
    expect(estimate).not.toBeNull();
    expect([estimate!.counted, estimate!.total]).toEqual([6, 10]);
    expect(estimate!.label).toBe("estimate · whole recipe");
    // 800 g chicken + 16 g cornstarch + 88 g egg + 80 g sauce + 5 g mustard
    // + 5 g vinegar, plus the onion powder (4.7 g) and pepper (1.15 g).
    const kcal = 960 + 0.16 * 381 + 0.88 * 143 + 0.8 * 379 + 0.05 * 60 + 0.05 * 18 + 0.0466666 * 341 + 0.0115 * 251;
    expect(estimate!.macros.calories).toBeCloseTo(kcal, 0);
  });

  it("shows nothing below half: 4 of 10 without the sauce and mustard amounts", () => {
    const fewer = ingredients.map((item) =>
      ["burger sauce", "mustard"].includes(item.name) ? { ...item, quantity: null } : item,
    );
    expect(nutritionEstimate(fewer, foods, null, 1)).toBeNull();
  });
});
