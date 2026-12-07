// The shared quantity parser (same cases as the Python mirror).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseIngredientAmount, parseQuantity, splitQuantityUnit } from "../apps/web/lib/parse-quantity";

const cases = JSON.parse(readFileSync(new URL("./fixtures/quantity-cases.json", import.meta.url), "utf8")) as Array<{
  text: string;
  expect: { amount: number; unit: string; size: string | null } | null;
}>;

describe("parseQuantity", () => {
  it.each(cases)("parses %j", ({ text, expect: expected }) => {
    const parsed = parseQuantity(text);
    if (expected === null) return expect(parsed).toBeNull();
    expect(parsed).not.toBeNull();
    expect(parsed!.amount).toBeCloseTo(expected.amount, 6);
    expect(parsed!.unit).toBe(expected.unit);
    expect(parsed!.size).toBe(expected.size);
  });

  it("treats a bare number as a count and refuses zero or negatives", () => {
    expect(parseQuantity(3)).toEqual({ amount: 3, unit: "count", size: null });
    expect(parseQuantity(0)).toBeNull();
    expect(parseQuantity("0 g")).toBeNull();
  });
});

describe("parseIngredientAmount", () => {
  it("reads the unit from the quantity text when the unit field is empty", () => {
    expect(parseIngredientAmount("2 tbsp", null)).toEqual({ amount: 2, unit: "tbsp", size: null });
  });
  it("uses the unit field for a bare number", () => {
    expect(parseIngredientAmount(2, "cups")).toEqual({ amount: 2, unit: "cup", size: null });
    expect(parseIngredientAmount("1/2", "tsp")).toEqual({ amount: 0.5, unit: "tsp", size: null });
  });
  it("keeps a counted word from the unit field", () => {
    expect(parseIngredientAmount("2", "count")).toEqual({ amount: 2, unit: "count", size: null });
    expect(parseIngredientAmount(3, "cloves")).toEqual({ amount: 3, unit: "count", size: "clove" });
  });
  it("prefers the unit written in the text", () => {
    expect(parseIngredientAmount("800g", "g")).toEqual({ amount: 800, unit: "g", size: null });
  });
});

describe("splitQuantityUnit (same cases as the Python storage test)", () => {
  it("stores a number and a separate unit", () => {
    expect(splitQuantityUnit("2 tbsp", null)).toEqual({ quantity: 2, unit: "tbsp" });
    expect(splitQuantityUnit("1/2 tsp", null)).toEqual({ quantity: 0.5, unit: "tsp" });
    expect(splitQuantityUnit("800g", "g")).toEqual({ quantity: 800, unit: "g" });
    expect(splitQuantityUnit("2", "count")).toEqual({ quantity: 2, unit: null });
    expect(splitQuantityUnit("2 large", null)).toEqual({ quantity: 2, unit: "large" });
    expect(splitQuantityUnit(3, "cloves")).toEqual({ quantity: 3, unit: "cloves" });
    expect(splitQuantityUnit("1", "Cup")).toEqual({ quantity: 1, unit: "cup" });
    expect(splitQuantityUnit("to taste", null)).toEqual({ quantity: "to taste", unit: null });
    expect(splitQuantityUnit(null, null)).toEqual({ quantity: null, unit: null });
  });
});
