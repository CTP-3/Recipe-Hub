// Shopping list merging: names normalize (case, spacing, singular/plural),
// rows merge only when name AND unit match, different units stay separate,
// and items without an amount merge into one row without a number.
import { describe, expect, it } from "vitest";
import {
  mergeShoppingInputs,
  normalizeShoppingName,
  normalizeShoppingUnit,
  sumQuantities,
} from "../packages/domain/src/shopping";

describe("normalizeShoppingName", () => {
  it.each([
    ["Garlic Cloves", "garlic clove"],
    ["  garlic   clove ", "garlic clove"],
    ["Tomatoes", "tomato"],
    ["berries", "berry"],
    ["bay leaves", "bay leaf"],
    ["peaches", "peach"],
    ["hummus", "hummus"],
    ["couscous", "couscous"],
    ["Red-pepper (diced)", "red-pepper diced"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeShoppingName(input)).toBe(expected);
  });
});

describe("normalizeShoppingUnit", () => {
  it.each([
    ["Tablespoons", "tbsp"],
    ["tbsp.", "tbsp"],
    ["cups", "cup"],
    ["grams", "g"],
    ["cloves", "clove"],
    ["", null],
    [null, null],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeShoppingUnit(input)).toBe(expected);
  });
});

describe("sumQuantities", () => {
  it("adds numbers and ignores missing amounts", () => {
    expect(sumQuantities([1, 0.5, null])).toBe(1.5);
    expect(sumQuantities([0.1, 0.2])).toBe(0.3);
    expect(sumQuantities([null, null])).toBeNull();
  });
});

describe("mergeShoppingInputs", () => {
  it("merges the same name and unit, keeping the first spelling", () => {
    expect(
      mergeShoppingInputs([
        { name: "garlic clove", quantity: 2, unit: "clove" },
        { name: "Garlic Cloves", quantity: 3, unit: "cloves" },
      ]),
    ).toEqual([{ name: "garlic clove", normalizedName: "garlic clove", unit: "clove", unitKey: "clove", quantity: 5 }]);
  });

  it("keeps different units as separate rows", () => {
    const rows = mergeShoppingInputs([
      { name: "rice", quantity: 1, unit: "cup" },
      { name: "rice", quantity: 200, unit: "g" },
    ]);
    expect(rows.map((row) => [row.quantity, row.unit])).toEqual([
      [1, "cup"],
      [200, "g"],
    ]);
  });

  it("merges items without an amount into one row without a number", () => {
    const rows = mergeShoppingInputs([
      { name: "salt", quantity: null, unit: null },
      { name: "Salt", quantity: null, unit: null },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBeNull();
  });

  it("ignores a unit on items without an amount", () => {
    const rows = mergeShoppingInputs([
      { name: "salt", quantity: null, unit: "amount" },
      { name: "salt", quantity: null, unit: null },
    ]);
    expect(rows).toEqual([{ name: "salt", normalizedName: "salt", unit: null, unitKey: "", quantity: null }]);
  });

  it("skips names that normalize to nothing", () => {
    expect(mergeShoppingInputs([{ name: "!!!", quantity: 1, unit: null }])).toEqual([]);
  });
});
