// recipeServiceUrl builds the right endpoint URL from different
// RECIPE_SERVICE_URL values.

import { afterEach, describe, expect, it } from "vitest";
import { recipeServiceUrl } from "../apps/web/app/api/recipes/service-url";

const originalServiceUrl = process.env.RECIPE_SERVICE_URL;

afterEach(() => {
  if (originalServiceUrl === undefined) {
    delete process.env.RECIPE_SERVICE_URL;
  } else {
    process.env.RECIPE_SERVICE_URL = originalServiceUrl;
  }
});

describe("recipeServiceUrl", () => {
  it("resolves nutrition endpoints from the default service URL", () => {
    delete process.env.RECIPE_SERVICE_URL;

    expect(recipeServiceUrl("nutrition/search").toString()).toBe(
      "http://127.0.0.1:8001/nutrition/search",
    );
    expect(recipeServiceUrl("nutrition/foods/123456").toString()).toBe(
      "http://127.0.0.1:8001/nutrition/foods/123456",
    );
  });

  it("resolves endpoints from a configured service base URL", () => {
    process.env.RECIPE_SERVICE_URL = "https://recipes.example/v1/";

    expect(recipeServiceUrl("nutrition/search").toString()).toBe(
      "https://recipes.example/v1/nutrition/search",
    );
  });

  it("replaces an explicitly configured extraction endpoint", () => {
    process.env.RECIPE_SERVICE_URL = "https://recipes.example/v1/extract/";
    expect(recipeServiceUrl("nutrition/search").toString()).toBe(
      "https://recipes.example/v1/nutrition/search",
    );
    process.env.RECIPE_SERVICE_URL = "https://recipes.example/v1/extract-link";
    expect(recipeServiceUrl("nutrition/search").toString()).toBe(
      "https://recipes.example/v1/nutrition/search",
    );
  });

  it("replaces an explicitly configured nutrition endpoint", () => {
    process.env.RECIPE_SERVICE_URL = "https://recipes.example/v1/nutrition/search";

    expect(recipeServiceUrl("nutrition/foods/123456").toString()).toBe(
      "https://recipes.example/v1/nutrition/foods/123456",
    );
  });
});
