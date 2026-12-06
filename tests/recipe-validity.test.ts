// RECIPE_MINIMUMS: what counts as a recipe (at least one ingredient and one
// step), shared by the worker and the save and publish endpoints.
import { describe, expect, it } from "vitest";
import { isRealRecipe, NOT_A_RECIPE, RECIPE_MINIMUMS, recipeCounts } from "../packages/domain/src/recipe-validity";

describe("recipe validity", () => {
  it("accepts a recipe with an ingredient and a step", () => {
    expect(RECIPE_MINIMUMS).toEqual({ ingredients: 1, steps: 1 });
    expect(isRealRecipe({ title: "Toast", ingredients: ["1 slice bread"], instructions: ["Toast it."] })).toBe(true);
    expect(
      isRealRecipe({ ingredients: [{ item: "bread" }], instructions: [{ step: 1, instruction: "Toast it." }] }),
    ).toBe(true);
  });

  it("rejects empty ingredients", () => {
    expect(isRealRecipe({ title: "Talk", ingredients: [], instructions: ["Say hi."] })).toBe(false);
  });

  it("rejects empty steps", () => {
    expect(isRealRecipe({ title: "Shopping", ingredients: ["eggs"], instructions: [] })).toBe(false);
  });

  it("does not count blank entries or non-recipes", () => {
    expect(recipeCounts({ ingredients: ["  ", { name: "" }, "salt"], instructions: [{ instruction: " " }] })).toEqual({
      ingredients: 1,
      steps: 0,
    });
    expect(isRealRecipe(null)).toBe(false);
    expect(NOT_A_RECIPE).toBe("NOT_A_RECIPE");
  });
});
