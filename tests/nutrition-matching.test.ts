// USDA match scoring, data-type preference and overrides.
import { describe, expect, it } from "vitest";
import { MIN_MATCH_SCORE, chooseCandidate, matchScore, overrideFor } from "../apps/web/lib/nutrition-matching";

const c = (fdcId: number, description: string, dataType: string) => ({ fdcId, description, dataType });

describe("matchScore", () => {
  it("rejects the bad matches seen in the McChicken trace", () => {
    expect(matchScore("salt", "Peppers, sweet, green, cooked, boiled, drained, with salt")).toBeLessThan(MIN_MATCH_SCORE);
    expect(matchScore("burger sauce", "Veggie burger, on bun")).toBeLessThan(MIN_MATCH_SCORE);
    expect(matchScore("garlic & onion powder", "Spices, onion powder")).toBeLessThan(MIN_MATCH_SCORE);
  });
  it("accepts plain good matches", () => {
    expect(matchScore("salt", "Salt, table")).toBe(1);
    expect(matchScore("eggs", "Egg, whole, raw, fresh")).toBe(1);
    expect(matchScore("sunflower oil", "Oil, sunflower, linoleic, (approx. 65%)")).toBeGreaterThanOrEqual(MIN_MATCH_SCORE);
    expect(matchScore("bread crumbs", "Bread crumbs, dry, grated, plain")).toBe(1);
    expect(matchScore("corn starch", "Cornstarch")).toBe(1);
    expect(matchScore("chicken breast", "Chicken, broilers or fryers, breast, meat only, raw")).toBeGreaterThanOrEqual(MIN_MATCH_SCORE);
  });
});

describe("chooseCandidate", () => {
  it("prefers Foundation/SR Legacy over FNDDS over Branded", () => {
    const pick = chooseCandidate("eggs", [
      c(1, "EGGS", "Branded"),
      c(2, "Egg, whole, raw", "Survey (FNDDS)"),
      c(3, "Egg, whole, raw, fresh", "SR Legacy"),
    ]);
    expect(pick?.fdcId).toBe(3);
  });
  it("uses Branded only when no generic food reaches the minimum", () => {
    expect(chooseCandidate("dijon mustard", [c(1, "DIJON MUSTARD", "Branded"), c(2, "Mustard greens, raw", "SR Legacy")])?.fdcId).toBe(1);
  });
  it("returns null rather than a bad match", () => {
    expect(chooseCandidate("burger sauce", [c(1, "Veggie burger, on bun", "Survey (FNDDS)")])).toBeNull();
    expect(chooseCandidate("salt", [c(1, "Peppers, sweet, green, cooked, boiled, drained, with salt", "SR Legacy")])).toBeNull();
  });
});

describe("overrides", () => {
  it("pins known-bad names to a specific USDA food", () => {
    expect(overrideFor("Salt")?.fdcId).toBe(173468);
    expect(overrideFor("pepper")?.fdcId).toBe(170931);
    expect(overrideFor("Flour")?.fdcId).toBe(168894);
    expect(overrideFor("burger sauce")?.fdcId).toBe(171402);
    expect(overrideFor("salt & pepper")?.fdcId).toBe(173468);
    expect(overrideFor("Eggs")?.fdcId).toBe(171287);
    expect(overrideFor("chicken breast")?.fdcId).toBe(171077);
    expect(overrideFor("vinegar")?.fdcId).toBe(172237);
    expect(overrideFor("bell pepper")).toBeNull();
    expect(overrideFor("egg whites")).toBeNull();
  });
});
