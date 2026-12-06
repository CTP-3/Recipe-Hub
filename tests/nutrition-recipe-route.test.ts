// POST /api/nutrition/recipe: per-ingredient USDA matches for the recipe
// summary. Saved choices win, then cached records, then USDA (generic foods
// preferred, cached but not saved as the user's choice). Bad names and
// failed lookups come back empty without failing the response.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  userId: "nutrition-user" as string | null,
  findNutritionMatch: vi.fn(),
  findNutritionReference: vi.fn(),
  cacheNutritionReference: vi.fn(),
}));

vi.mock("../packages/auth/src/auth", () => ({
  auth: vi.fn(async () => (state.userId ? { user: { id: state.userId } } : null)),
}));

vi.mock("@project/domain", async () => {
  const actual = await vi.importActual<typeof import("../packages/domain/src/nutrition")>(
    "../packages/domain/src/nutrition",
  );
  return {
    cleanIngredientName: actual.cleanIngredientName,
    normalizeIngredientName: actual.normalizeIngredientName,
    nutritionCandidatesResponseSchema: actual.nutritionCandidatesResponseSchema,
    nutritionFoodSchema: actual.nutritionFoodSchema,
    nutritionRecipeSchema: actual.nutritionRecipeSchema,
    findNutritionMatch: state.findNutritionMatch,
    findNutritionReference: state.findNutritionReference,
    cacheNutritionReference: state.cacheNutritionReference,
  };
});

import { POST } from "../apps/web/app/api/nutrition/recipe/route";

const fetchMock = vi.fn<typeof fetch>();

const reference = (fdcId: number, description: string, dataType = "SR Legacy") => ({
  fdcId,
  description,
  dataType,
  nutrients: [
    { nutrientId: 1008, name: "Energy", amount: 100, unit: "kcal" },
    { nutrientId: 1003, name: "Protein", amount: 10, unit: "g" },
  ],
  portions: [],
  basisQuantity: 100,
  basisUnit: "g",
  servingSize: null,
  servingSizeUnit: null,
  sourceRelease: null,
});

function call(body: unknown) {
  return POST(
    new Request("http://localhost/api/nutrition/recipe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  state.userId = "nutrition-user";
  state.findNutritionMatch.mockReset().mockResolvedValue({ type: "catalog", candidates: [] });
  state.findNutritionReference.mockReset().mockResolvedValue(null);
  state.cacheNutritionReference.mockReset().mockImplementation(async (food) => food);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/nutrition/recipe", () => {
  it("requires sign-in and a list of names", async () => {
    state.userId = null;
    expect((await call({ names: ["rice"] })).status).toBe(401);
    state.userId = "nutrition-user";
    expect((await call({ names: [] })).status).toBe(400);
    expect((await call({ names: Array(41).fill("rice") })).status).toBe(400);
  });

  it("uses the user's saved choice before anything else", async () => {
    state.findNutritionMatch.mockResolvedValue({ type: "mapped", reference: reference(7, "Rice, white") });
    const body = await (await call({ names: ["Rice"] })).json();
    expect(body.items[0]).toMatchObject({ name: "Rice", source: "mapped", food: { fdcId: 7 } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks USDA, prefers a generic food, and caches it without saving a choice", async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({
          results: [
            { fdcId: 1, description: "OLIVE OIL BRAND X", dataType: "Branded" },
            { fdcId: 2, description: "Oil, olive", dataType: "SR Legacy" },
          ],
        }),
      )
      .mockResolvedValueOnce(Response.json(reference(2, "Oil, olive")));

    const body = await (await call({ names: ["olive oil"] })).json();

    expect(String(fetchMock.mock.calls[1][0])).toMatch(/\/nutrition\/foods\/2$/);
    expect(state.cacheNutritionReference).toHaveBeenCalledWith(expect.objectContaining({ fdcId: 2 }));
    expect(body.items[0]).toMatchObject({
      source: "auto",
      food: { fdcId: 2, macros: { calories: 100, protein: 10, carbs: 0, fat: 0 }, basisGrams: 100 },
    });
  });

  it("returns empty items for bad names and failed lookups without failing", async () => {
    fetchMock.mockRejectedValueOnce(new Error("service down"));
    const body = await (await call({ names: ["<>{}", "salt"] })).json();
    expect(body.items).toEqual([
      { name: "<>{}", source: "none", food: null },
      { name: "salt", source: "none", food: null },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks for generic foods first and uses Branded only if none matches well", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ results: [{ fdcId: 3, description: "Mustard greens, raw", dataType: "SR Legacy" }] }))
      .mockResolvedValueOnce(Response.json({ results: [{ fdcId: 4, description: "DIJON MUSTARD", dataType: "Branded" }] }))
      .mockResolvedValueOnce(Response.json(reference(4, "DIJON MUSTARD")));
    const body = await (await call({ names: ["dijon mustard"] })).json();
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).dataTypes).toEqual(["Foundation", "SR Legacy", "Survey (FNDDS)"]);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).dataTypes).toEqual(["Branded"]);
    expect(body.items[0]).toMatchObject({ source: "auto", food: { fdcId: 4 } });
  });

  it("reports no match rather than a poor one", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ results: [{ fdcId: 8, description: "Veggie burger, on bun", dataType: "Survey (FNDDS)" }] }))
      .mockResolvedValueOnce(Response.json({ results: [] }));
    const body = await (await call({ names: ["hamburger relish"] })).json();
    expect(body.items[0]).toEqual({ name: "hamburger relish", source: "none", food: null });
    expect(state.cacheNutritionReference).not.toHaveBeenCalled();
  });

  it("uses the pinned food for names that search badly", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(reference(173468, "Salt, table")));
    const body = await (await call({ names: ["Salt"] })).json();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/nutrition\/foods\/173468$/);
    expect(body.items[0]).toMatchObject({ source: "auto", food: { fdcId: 173468 } });
  });

  it("ignores a cached record that does not really match", async () => {
    state.findNutritionMatch.mockResolvedValue({
      type: "catalog",
      candidates: [reference(9, "Peppers, sweet, green, cooked, boiled, drained, with salt")],
    });
    fetchMock.mockResolvedValue(Response.json({ results: [] }));
    const body = await (await call({ names: ["sea foam salt"] })).json();
    expect(body.items[0].food).toBeNull();
  });

  it("looks a repeated ingredient up once", async () => {
    state.findNutritionMatch.mockResolvedValue({ type: "catalog", candidates: [reference(5, "Garlic, raw")] });
    const body = await (await call({ names: ["Garlic", "garlic "] })).json();
    expect(state.findNutritionMatch).toHaveBeenCalledTimes(1);
    expect(body.items.map((item: { food: { fdcId: number } }) => item.food.fdcId)).toEqual([5, 5]);
  });
});
