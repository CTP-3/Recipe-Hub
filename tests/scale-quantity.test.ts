// Servings scaling: leading amounts (whole, decimal, fraction, mixed, unicode,
// ranges) are multiplied; text without an amount is left alone.
import { describe, expect, it } from "vitest";
import {
  baseServings,
  formatAmount,
  scaleQuantity,
} from "../apps/web/lib/scale-quantity";

describe("scaleQuantity", () => {
  it.each([
    ["2", 2, "4"],
    ["1 1/2 cups", 2, "3 cups"],
    ["1/2", 3, "1 1/2"],
    ["½ tsp", 2, "1 tsp"],
    ["1½ cups", 2, "3 cups"],
    ["1.5 lb", 2, "3 lb"],
    ["2-3 cloves", 2, "4-6 cloves"],
    ["2 to 3 cloves", 0.5, "1 to 1 1/2 cloves"],
    ["4 eggs", 0.5, "2 eggs"],
    ["3", 1 / 3, "1"],
    ["1", 0.3, "0.3"],
  ])("%s × %s → %s", (input, factor, expected) => {
    expect(scaleQuantity(input, factor)).toBe(expected);
  });

  it("scales numbers", () => {
    expect(scaleQuantity(2, 1.5)).toBe("3");
  });

  it("leaves text without a leading amount and factor 1 unchanged", () => {
    expect(scaleQuantity("a pinch", 2)).toBe("a pinch");
    expect(scaleQuantity("to taste", 3)).toBe("to taste");
    expect(scaleQuantity("1 1/2 cups", 1)).toBe("1 1/2 cups");
    expect(scaleQuantity(null, 2)).toBeNull();
  });
});

describe("formatAmount", () => {
  it("uses common fractions", () => {
    expect(formatAmount(0.25)).toBe("1/4");
    expect(formatAmount(2.66)).toBe("2 2/3");
    expect(formatAmount(0.999)).toBe("1");
  });
});

describe("baseServings", () => {
  it("reads the first number", () => {
    expect(baseServings(4)).toBe(4);
    expect(baseServings("4-6 servings")).toBe(4);
    expect(baseServings("unknown")).toBeNull();
    expect(baseServings(null)).toBeNull();
  });
});
