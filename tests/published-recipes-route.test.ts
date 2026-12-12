// GET /api/recipes/published: pagination, the limit check, the search text
// (q) check, and the fields exposed on each card. The domain is mocked.

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  listPublishedRecipes: vi.fn(),
}));

vi.mock("@project/domain", () => ({
  listPublishedRecipes: state.listPublishedRecipes,
  MAX_RECIPE_SEARCH_LENGTH: 80,
}));

const get = (query: string) => GET(new Request(`http://localhost/api/recipes/published${query}`));

import { GET } from "../apps/web/app/api/recipes/published/route";

beforeEach(() => {
  state.listPublishedRecipes.mockReset().mockResolvedValue({
    recipes: [
      {
        id: "published-recipe",
        title: "Creamy One Pot Soup",
        recipe: { description: "A cozy soup." },
        coverImageKey: "cover.jpg",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-02T00:00:00.000Z"),
        videoSource: {
          platform: "tiktok",
          canonicalUrl: "https://www.tiktok.com/@recipechef/video/123456789",
          videoId: "123456789",
          sourcePlatform: "tiktok",
          sourceVideoUrl:
            "https://www.tiktok.com/@recipechef/video/123456789",
          sourceVideoId: "123456789",
          sourceCreatorUsername: "recipechef",
          sourceCreatorName: "Recipe Chef",
          sourceCreatorProfileUrl: "https://www.tiktok.com/@recipechef",
        },
      },
    ],
    nextCursor: null,
  });
});

describe("GET /api/recipes/published", () => {
  it("returns original video and creator attribution for Explore cards", async () => {
    const response = await GET(
      new Request("http://localhost/api/recipes/published?limit=12"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      recipes: [
        {
          id: "published-recipe",
          image: `/api/recipes/media/published-recipe?v=${Date.parse("2026-01-02T00:00:00.000Z")}`,
          sourcePlatform: "tiktok",
          sourceVideoUrl:
            "https://www.tiktok.com/@recipechef/video/123456789",
          sourceVideoId: "123456789",
          sourceCreatorUsername: "recipechef",
          sourceCreatorName: "Recipe Chef",
          sourceCreatorProfileUrl: "https://www.tiktok.com/@recipechef",
        },
      ],
    });
  });

  it("passes a trimmed search, the cursor and the limit to the query", async () => {
    const response = await get("?q=%20%20Pasta%20Bake%20&cursor=abc&limit=12");
    expect(response.status).toBe(200);
    expect(state.listPublishedRecipes).toHaveBeenCalledWith("abc", 12, "Pasta Bake");
  });

  it("treats a missing or blank search as no search", async () => {
    await get("?limit=12");
    await get("?q=%20%20%20&limit=12");
    expect(state.listPublishedRecipes).toHaveBeenNthCalledWith(1, undefined, 12, undefined);
    expect(state.listPublishedRecipes).toHaveBeenNthCalledWith(2, undefined, 12, undefined);
  });

  it("accepts 80 characters and refuses 81 with INVALID_REQUEST", async () => {
    expect((await get(`?q=${"a".repeat(80)}`)).status).toBe(200);
    const response = await get(`?q=${"a".repeat(81)}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "INVALID_REQUEST", message: "Search text must be at most 80 characters." },
    });
    expect(state.listPublishedRecipes).toHaveBeenCalledTimes(1);
  });

  it("returns nextCursor for Show more", async () => {
    state.listPublishedRecipes.mockResolvedValueOnce({ recipes: [], nextCursor: "next-id" });
    expect(await (await get("?q=soup")).json()).toEqual({ recipes: [], nextCursor: "next-id" });
  });
});
