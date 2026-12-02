import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  userId: "nutrition-user" as string | null,
  findNutritionMatch: vi.fn(),
  findNutritionReference: vi.fn(),
  linkExistingNutrition: vi.fn(),
  saveNutritionSelection: vi.fn(),
}));

vi.mock("../packages/auth/src/auth", () => ({
  auth: vi.fn(async () =>
    state.userId ? { user: { id: state.userId } } : null,
  ),
}));

vi.mock("@project/domain", async () => {
  const { z } = await import("zod");
  return {
    findNutritionMatch: state.findNutritionMatch,
    findNutritionReference: state.findNutritionReference,
    linkExistingNutrition: state.linkExistingNutrition,
    saveNutritionSelection: state.saveNutritionSelection,
    nutritionSearchSchema: z.object({ name: z.string().trim().min(2).max(160) }),
    nutritionConfirmSchema: z.object({
      name: z.string().trim().min(2).max(160),
      fdcId: z.number().int().positive(),
    }),
    nutritionCandidatesResponseSchema: z.object({
      results: z.array(z.object({
        fdcId: z.number().int().positive(),
        description: z.string(),
        dataType: z.string().nullable(),
      })),
    }),
    nutritionFoodSchema: z.object({
      fdcId: z.number().int().positive(),
      description: z.string(),
      dataType: z.string().nullable(),
      nutrients: z.array(z.object({
        nutrientId: z.number().int().nullable(),
        name: z.string(),
        amount: z.number(),
        unit: z.string().nullable(),
      })),
      portions: z.array(z.unknown()),
      basisQuantity: z.number().nullable(),
      basisUnit: z.string().nullable(),
      servingSize: z.number().nullable(),
      servingSizeUnit: z.string().nullable(),
      sourceRelease: z.string().nullable(),
    }),
  };
});

import { POST as searchNutrition } from "../apps/web/app/api/nutrition/search/route";
import { POST as confirmNutrition } from "../apps/web/app/api/nutrition/confirm/route";

const originalServiceUrl = process.env.RECIPE_SERVICE_URL;
const fetchMock = vi.fn<typeof fetch>();

const candidate = {
  fdcId: 123456,
  description: "Chicken breast, cooked",
  dataType: "Foundation",
};

const food = {
  ...candidate,
  nutrients: [
    { nutrientId: 1003, name: "Protein", amount: 31, unit: "g" },
  ],
  portions: [],
  basisQuantity: 100,
  basisUnit: "g",
  servingSize: null,
  servingSizeUnit: null,
  sourceRelease: "2025-04-01",
};

function jsonRequest(path: string, body: unknown) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  state.userId = "nutrition-user";
  state.findNutritionMatch.mockReset().mockResolvedValue({
    type: "catalog",
    candidates: [],
  });
  state.findNutritionReference.mockReset().mockResolvedValue(null);
  state.linkExistingNutrition.mockReset();
  state.saveNutritionSelection.mockReset().mockResolvedValue({
    reference: { id: "reference-1", ...food },
    mapping: { id: "mapping-1" },
  });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  delete process.env.RECIPE_SERVICE_URL;
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalServiceUrl === undefined) {
    delete process.env.RECIPE_SERVICE_URL;
  } else {
    process.env.RECIPE_SERVICE_URL = originalServiceUrl;
  }
});

describe("POST /api/nutrition/search", () => {
  it("requires an authenticated user", async () => {
    state.userId = null;
    const response = await searchNutrition(
      jsonRequest("/api/nutrition/search", { name: "chicken breast" }),
    );
    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a saved user mapping without calling FastAPI", async () => {
    state.findNutritionMatch.mockResolvedValue({
      type: "mapped",
      reference: { id: "reference-1", ...food },
    });

    const response = await searchNutrition(
      jsonRequest("/api/nutrition/search", { name: "chicken breast" }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ source: "mapping" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("calls the existing FastAPI service when no local record exists", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ results: [candidate] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const response = await searchNutrition(
      jsonRequest("/api/nutrition/search", { name: "chicken breast" }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      source: "usda",
      candidates: [candidate],
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "http://127.0.0.1:8001/nutrition/search",
    );
  });
});

describe("POST /api/nutrition/confirm", () => {
  it("fetches full USDA details and saves the reference plus user mapping", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(food), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const response = await confirmNutrition(
      jsonRequest("/api/nutrition/confirm", {
        name: "chicken breast",
        fdcId: 123456,
      }),
    );

    expect(response.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledWith(
      new URL("http://127.0.0.1:8001/nutrition/foods/123456"),
      expect.objectContaining({ method: "GET" }),
    );
    expect(state.saveNutritionSelection).toHaveBeenCalledWith(
      "nutrition-user",
      "chicken breast",
      food,
    );
  });

  it("links a previously cached USDA record without calling FastAPI", async () => {
    state.findNutritionReference.mockResolvedValue({ id: "reference-1", ...food });
    state.linkExistingNutrition.mockResolvedValue({
      reference: { id: "reference-1", ...food },
      mapping: { id: "mapping-1" },
    });

    const response = await confirmNutrition(
      jsonRequest("/api/nutrition/confirm", {
        name: "chicken breast",
        fdcId: 123456,
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ source: "catalog" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
