// Ingredients with no amount show just the name: never "null", "undefined",
// "Not specified" or an empty placeholder (docs/specs/recipes/cookbook.md).
import { describe, expect, it } from "vitest";
import { describeIngredient } from "../apps/web/components/RecipeDetail";

describe("describeIngredient", () => {
  it("gives no amount when the recipe has none", () => {
    for (const quantity of [null, undefined, "", "  ", "null", "undefined", "Not specified", "unknown", "N/A"]) {
      const row = describeIngredient({ name: "Salt", quantity, unit: "null" } as never, 1);
      expect(row).toEqual({ name: "Salt", amount: null, estimated: false });
    }
  });

  it("never shows a placeholder as the name or unit", () => {
    expect(describeIngredient({ name: "null", item: "Flour", quantity: "2", unit: "cups" } as never, 1)).toMatchObject({
      name: "Flour",
      amount: "2 cups",
    });
    expect(describeIngredient({ name: "Eggs", quantity: "2", unit: "undefined" } as never, 1).amount).toBe("2");
    expect(describeIngredient({ name: undefined, quantity: null } as never, 1).name).toBe("Ingredient");
  });

  it("scales a real amount", () => {
    expect(describeIngredient({ name: "Rice", quantity: "1 1/2", unit: "cups" } as never, 2).amount).toBe("3 cups");
  });

  it("does not show the internal \"count\" unit", () => {
    expect(describeIngredient({ name: "eggs", quantity: 2, unit: "count" } as never, 1).amount).toBe("2");
    expect(describeIngredient({ name: "eggs", quantity: "2", unit: "count" } as never, 2).amount).toBe("4");
  });
});
