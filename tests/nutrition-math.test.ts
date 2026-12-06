// Nutrition maths: amounts convert to grams only through units or USDA
// portion weights (never guessed), macros scale from the USDA basis, and
// recipe totals report what was and wasn't counted.
import { describe, expect, it } from "vitest";
import {
  amountInGrams,
  macrosFrom,
  parseAmount,
  portionsFrom,
  recipeTotals,
  toClientFood,
  type ClientFood,
} from "../apps/web/lib/nutrition-math";

const oliveOil: ClientFood = {
  fdcId: 1,
  description: "Oil, olive, salad or cooking",
  dataType: "SR Legacy",
  macros: { calories: 884, protein: 0, carbs: 0, fat: 100 },
  basisGrams: 100,
  portions: [
    { amount: 1, text: "tablespoon", grams: 13.5 },
    { amount: 1, text: "cup", grams: 216 },
  ],
};
const garlic: ClientFood = {
  fdcId: 2,
  description: "Garlic, raw",
  dataType: "SR Legacy",
  macros: { calories: 149, protein: 6.36, carbs: 33.06, fat: 0.5 },
  basisGrams: 100,
  portions: [
    { amount: 1, text: "cup", grams: 136 },
    { amount: 1, text: "clove", grams: 3 },
  ],
};
const pepper: ClientFood = {
  fdcId: 3,
  description: "Peppers, sweet, red, raw",
  dataType: "SR Legacy",
  macros: { calories: 31, protein: 0.99, carbs: 6.03, fat: 0.3 },
  basisGrams: 100,
  portions: [
    { amount: 1, text: "cup, chopped", grams: 149 },
    { amount: 1, text: "large", grams: 164 },
    { amount: 1, text: "medium", grams: 119 },
  ],
};

describe("parseAmount", () => {
  it.each([
    ["2", 2],
    ["1.5", 1.5],
    ["1/2", 0.5],
    ["1 1/2", 1.5],
    ["½", 0.5],
    ["1½", 1.5],
    ["1 ½", 1.5],
    ["2-3", 2.5],
    [3, 3],
  ])("%s -> %s", (input, expected) => {
    expect(parseAmount(input)).toBeCloseTo(expected);
  });

  it.each(["to taste", "", "a pinch", "0", null])("%s -> null", (input) => {
    expect(parseAmount(input)).toBeNull();
  });
});

describe("amountInGrams", () => {
  it("converts mass units directly", () => {
    expect(amountInGrams("200", "g", oliveOil)).toBe(200);
    expect(amountInGrams(7, "oz", oliveOil)).toBeCloseTo(198.45, 1);
  });

  it("uses the food's own USDA portion for volume", () => {
    expect(amountInGrams("2", "tbsp", oliveOil)).toBeCloseTo(27);
    expect(amountInGrams("1/2", "cups", oliveOil)).toBeCloseTo(108);
  });

  it("reads a unit written inside the quantity text, as older recipes store it", () => {
    expect(amountInGrams("2 tbsp", null, oliveOil)).toBeCloseTo(27);
    expect(amountInGrams("800g", "g", oliveOil)).toBe(800);
    expect(amountInGrams("1 1/2 cups", null, oliveOil)).toBeCloseTo(324);
    expect(amountInGrams("2", "count", pepper)).toBe(238);
  });

  it("derives density from another volume portion when the unit has none", () => {
    // 1 cup = 216 g, so 1 tsp (1/48 cup) = 4.5 g.
    expect(amountInGrams("1", "tsp", oliveOil)).toBeCloseTo(4.5, 1);
  });

  it("uses named and medium portions for counted things", () => {
    expect(amountInGrams("2", "cloves", garlic)).toBe(6);
    expect(amountInGrams("4", "whole", pepper)).toBe(476);
    expect(amountInGrams("1", "", pepper)).toBe(119);
    expect(amountInGrams("1", "large", pepper)).toBe(164);
    expect(amountInGrams("1", "small", pepper)).toBe(119);
  });

  it("falls back to the approximate tables only when USDA has no portion", () => {
    // No portions (a Branded food): corn starch 8 g/tbsp, eggs 50 g each.
    expect(amountInGrams("2 tbsp", null, { portions: [] }, "corn starch")).toBeCloseTo(16);
    expect(amountInGrams("1/2 tsp", null, { portions: [] }, "salt")).toBeCloseTo(3);
    expect(amountInGrams("1 cup", null, { portions: [] }, "all-purpose flour")).toBeCloseTo(124.8);
    expect(amountInGrams("2", "count", { portions: [] }, "eggs")).toBe(100);
    expect(amountInGrams("2 large", null, { portions: [] }, "eggs")).toBe(100);
    expect(amountInGrams("3 cloves", null, { portions: [] }, "garlic")).toBe(9);
    // USDA's own portion still wins over the table.
    expect(amountInGrams("2", "tbsp", oliveOil, "olive oil")).toBeCloseTo(27);
  });

  it("refuses to guess", () => {
    expect(amountInGrams("to taste", "", garlic)).toBeNull();
    expect(amountInGrams("2", "handfuls", garlic)).toBeNull();
    expect(amountInGrams("1", "tbsp", { portions: [] })).toBeNull();
    expect(amountInGrams("1", "tbsp", { portions: [] }, "dragon fruit")).toBeNull();
    expect(amountInGrams("2", "handfuls", garlic, "garlic")).toBeNull();
    expect(amountInGrams("1", "pcs", { portions: [{ amount: 1, text: "cup", grams: 100 }] })).toBeNull();
  });
});

describe("USDA record shaping", () => {
  it("reads calories, protein, carbs and fat by id or name", () => {
    expect(
      macrosFrom([
        { nutrientId: 1008, name: "Energy", amount: 165, unit: "KCAL" },
        { nutrientId: 1008, name: "Energy", amount: 690, unit: "kJ" },
        { nutrientId: 1003, name: "Protein", amount: 31, unit: "G" },
        { nutrientId: null, name: "Total lipid (fat)", amount: 3.6, unit: "g" },
      ]),
    ).toEqual({ calories: 165, protein: 31, carbs: 0, fat: 3.6 });
    expect(macrosFrom([{ nutrientId: 1003, name: "Protein", amount: 31, unit: "g" }])).toBeNull();
  });

  it("turns SR and FNDDS portions into amount/text/grams", () => {
    expect(
      portionsFrom([
        { amount: 1, measureUnit: { name: "tablespoon" }, gramWeight: 13.5 },
        { amount: 1, measureUnit: { name: "undetermined" }, modifier: "clove", gramWeight: 3 },
        { portionDescription: "1 cup", gramWeight: 240 },
        { portionDescription: "bad", gramWeight: 0 },
      ]),
    ).toEqual([
      { amount: 1, text: "tablespoon", grams: 13.5 },
      { amount: 1, text: "clove", grams: 3 },
      { amount: 1, text: "1 cup", grams: 240 },
    ]);
  });

  it("reads the measure in brackets as the portion's amount", () => {
    // USDA thousand island: "serving (2 tbsp)" is 30 g, so 1 tbsp is 15 g, not 30.
    const sauce = {
      portions: portionsFrom([
        { amount: 1, measureUnit: { name: "undetermined" }, modifier: "serving (2 tbsp)", gramWeight: 30 },
        { amount: 1, measureUnit: { name: "undetermined" }, modifier: "cup (8 fl oz)", gramWeight: 250 },
      ]),
    };
    expect(sauce.portions.map((p) => p.amount)).toEqual([2, 1]);
    expect(amountInGrams("5 tbsp", null, sauce)).toBe(75);
    // A plain "1 tbsp" portion, when USDA has one, is used first.
    const withTbsp = { portions: [...sauce.portions, ...portionsFrom([{ amount: 1, modifier: "tbsp", gramWeight: 16 }])] };
    expect(amountInGrams("5 tbsp", null, withTbsp)).toBe(80);
  });

  it("only uses a gram basis", () => {
    const base = { fdcId: 9, description: "x", dataType: "Branded", nutrients: [], portions: [] };
    expect(toClientFood({ ...base, basisQuantity: 30, basisUnit: "g" }).basisGrams).toBe(30);
    expect(toClientFood({ ...base, basisQuantity: 240, basisUnit: "ml" }).basisGrams).toBeNull();
  });
});

describe("recipeTotals", () => {
  it("sums what converts and lists what doesn't", () => {
    const result = recipeTotals(
      [
        { name: "olive oil", quantity: "2", unit: "tbsp" },
        { name: "garlic", quantity: "1", unit: "clove" },
        { name: "salt", quantity: "to taste", unit: null },
        { name: "mystery", quantity: "1", unit: "cup" },
      ],
      [oliveOil, garlic, garlic, null],
    );
    expect(result.counted).toEqual([0, 1]);
    expect(result.skipped).toEqual([2, 3]);
    expect(result.total.calories).toBeCloseTo(884 * 0.27 + 149 * 0.03);
    expect(result.total.fat).toBeCloseTo(27 + 0.015);
  });
});
