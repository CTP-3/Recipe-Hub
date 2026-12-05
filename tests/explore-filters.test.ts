// Explore's filter chips select recipes using only real recipe data.
import { describe, expect, it } from "vitest";
import { applyExploreFilter, type FilterableRecipe } from "../apps/web/lib/explore-filters";

const recipe = (overrides: Partial<FilterableRecipe> & { title: string }): FilterableRecipe => ({
  description: "",
  totalMinutes: null,
  dietaryTags: [],
  sourcePlatform: "tiktok",
  ...overrides,
});

const quick = recipe({ title: "Garlic Rice Bowl", totalMinutes: 20 });
const slow = recipe({ title: "White Bean Stew", totalMinutes: 45, dietaryTags: ["vegetarian"] });
const untimed = recipe({ title: "Chicken noodle soup", sourcePlatform: "youtube" });
const soupish = recipe({ title: "Soupy rice", description: "A soupspoon helps", dietaryTags: ["vegan"] });
const all = [quick, slow, untimed, soupish];

describe("Explore filter chips", () => {
  it("shows everything with no chip selected", () => {
    expect(applyExploreFilter(all, null)).toEqual(all);
  });

  it("Under 30 min keeps only recipes with a known time of 30 minutes or less", () => {
    expect(applyExploreFilter(all, "Under 30 min")).toEqual([quick]);
  });

  it("Soups matches soup-like dish words, not words that merely contain them", () => {
    expect(applyExploreFilter(all, "Soups")).toEqual([slow, untimed]);
  });

  it("Vegetarian uses the dietary tags, counting vegan as vegetarian", () => {
    expect(applyExploreFilter(all, "Vegetarian")).toEqual([slow, soupish]);
  });

  it("From TikTok keeps TikTok recipes only", () => {
    expect(applyExploreFilter(all, "From TikTok")).toEqual([quick, slow, soupish]);
  });
});
