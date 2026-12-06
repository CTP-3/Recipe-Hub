// "Enough measured ingredients to estimate" (NUTRITION_MIN_COUNTED_SHARE):
// the recipe page shows a nutrition card only when at least half of the
// ingredients convert to grams. Mirrors the two wireframe recipes: Stuffed
// Peppers (4 of 5 measured) gets a card; Garlic Rice Bowl (2 of 5) does not.
import { describe, expect, it } from "vitest";
import {
  hasEnoughForEstimate,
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
      ]),
    ).toBe(1);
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
});
