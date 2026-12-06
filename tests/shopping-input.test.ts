// Recipe ingredients -> shopping list items: amounts scale with the servings
// stepper (2x servings adds 2x quantities), text amounts parse, and display,
// editing, copying and aisles behave.
import { describe, expect, it } from "vitest";
import { aisleFor } from "../apps/web/lib/aisles";
import {
  formatShoppingAmount,
  parseQuantityInput,
  shoppingListText,
  toShoppingInput,
  toShoppingInputs,
} from "../apps/web/lib/shopping";

describe("toShoppingInput", () => {
  it("scales structured amounts by the servings factor", () => {
    expect(toShoppingInput({ name: "rice", quantity: "1 1/2", unit: "cups" }, 2)).toEqual({ name: "rice", quantity: 3, unit: "cups" });
    expect(toShoppingInput({ name: "eggs", quantity: 3, unit: null }, 2 / 3)).toEqual({ name: "eggs", quantity: 2, unit: null });
    expect(toShoppingInput({ name: "milk", quantity: "350ml", unit: "ml" }, 2)).toEqual({ name: "milk", quantity: 700, unit: "ml" });
  });

  it("takes a trailing word as the unit when there is none", () => {
    expect(toShoppingInput({ name: "cream cheese", quantity: "1 block", unit: null }, 1)).toEqual({
      name: "cream cheese",
      quantity: 1,
      unit: "block",
    });
  });

  it("keeps a container word alongside a size unit", () => {
    expect(toShoppingInput({ name: "dark beer", quantity: "1 bottle", unit: "22 oz" }, 2)).toEqual({
      name: "dark beer",
      quantity: 2,
      unit: "bottle (22 oz)",
    });
  });

  it("drops the unit when there is no amount", () => {
    expect(toShoppingInput({ name: "chives", quantity: "to garnish", unit: "amount" }, 1)).toEqual({ name: "chives", quantity: null, unit: null });
    expect(toShoppingInput({ name: "butter", quantity: "unspecified", unit: "knobs" }, 1)?.unit).toBeNull();
  });

  it("uses the upper end of a range", () => {
    expect(toShoppingInput({ name: "stock", quantity: "800-1000ml", unit: "ml" }, 1)?.quantity).toBe(1000);
  });

  it("gives no quantity for text amounts, at any factor", () => {
    expect(toShoppingInput({ name: "salt", quantity: "to taste", unit: null }, 2)).toEqual({ name: "salt", quantity: null, unit: null });
    expect(toShoppingInput({ name: "thyme", quantity: null, unit: null }, 3)?.quantity).toBeNull();
  });

  it("splits plain-text ingredients into amount, unit and name", () => {
    expect(toShoppingInput("2 cups flour", 2)).toEqual({ name: "flour", quantity: 4, unit: "cups" });
    expect(toShoppingInput("2 eggs", 1.5)).toEqual({ name: "eggs", quantity: 3, unit: null });
    expect(toShoppingInput("a pinch of salt", 2)).toEqual({ name: "a pinch of salt", quantity: null, unit: null });
  });

  it("drops nameless ingredients and caps long names", () => {
    expect(toShoppingInputs([{ name: "", quantity: 1 }, { name: "x".repeat(300) }], 1)).toEqual([
      { name: "x".repeat(120), quantity: null, unit: null },
    ]);
  });
});

describe("display and editing", () => {
  it("formats amounts with plural units", () => {
    expect(formatShoppingAmount(2, "clove")).toBe("2 cloves");
    expect(formatShoppingAmount(0.5, "cup")).toBe("1/2 cup");
    expect(formatShoppingAmount(200, "g")).toBe("200 g");
    expect(formatShoppingAmount(null, null)).toBe("");
    expect(formatShoppingAmount(null, "pinch")).toBe("pinch");
    expect(formatShoppingAmount(2, "large")).toBe("2 large");
    expect(formatShoppingAmount(2, "bottle (22 oz)")).toBe("2 bottle (22 oz)");
  });

  it("parses typed amounts", () => {
    expect(parseQuantityInput("1 1/2")).toBe(1.5);
    expect(parseQuantityInput(" ")).toBeNull();
    expect(parseQuantityInput("lots")).toBeUndefined();
    expect(parseQuantityInput("0")).toBeUndefined();
  });

  it("copies one checkbox line per item", () => {
    expect(
      shoppingListText([
        { name: "garlic", quantity: 2, unit: "clove", checked: false },
        { name: "salt", quantity: null, unit: null, checked: true },
      ]),
    ).toBe("☐ 2 cloves garlic\n☑ salt");
  });
});

describe("aisleFor", () => {
  it.each([
    ["garlic", "Produce"],
    ["eggplant", "Produce"],
    ["whole milk", "Dairy"],
    ["beef cheeks", "Meat & Fish"],
    ["chicken stock", "Pantry"],
    ["peanut butter", "Pantry"],
    ["dragonfruit", "Other"],
  ])("%s -> %s", (name, aisle) => {
    expect(aisleFor(name)).toBe(aisle);
  });
});
