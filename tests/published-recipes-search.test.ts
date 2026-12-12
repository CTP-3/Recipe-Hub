// listPublishedRecipes on PGlite: search covers every published recipe (not
// just the newest page) by title, creator name or username, case-insensitive
// and literal; private recipes never match; pages follow nextCursor.

import { beforeAll, describe, expect, it } from "vitest";

type Domain = typeof import("@project/domain");
let domain: Domain;
let prisma: import("@project/db").PrismaClient;

let made = 0;
async function recipe(
  title: string,
  creator: { username?: string; name?: string } = {},
  visibility: "PUBLIC" | "PRIVATE" = "PUBLIC",
) {
  made += 1;
  const source = await prisma.videoSource.create({
    data: {
      sourceType: "LINK",
      platform: "tiktok",
      sourceHash: `search-${made}-${process.pid}`,
      status: "READY",
      sourceCreatorUsername: creator.username ?? null,
      sourceCreatorName: creator.name ?? null,
    },
  });
  return prisma.generatedRecipe.create({
    data: {
      videoSourceId: source.id,
      title,
      recipe: { title, ingredients: ["1 egg"], instructions: ["Cook."] },
      visibility,
      // Spread out so "newest first" is deterministic.
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, made)),
    },
  });
}

const titles = (page: { recipes: { title: string }[] }) => page.recipes.map((r) => r.title);

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  domain = await import("@project/domain");
  prisma = (await import("@project/db")).prisma;
  await recipe("Creamy Pasta Bake", { username: "chefjo", name: "Jo Rivera" });
  for (let index = 0; index < 14; index += 1) await recipe(`Filler ${index}`);
  await recipe("Tomato soup", { username: "souplady" });
  await recipe("Secret pasta", {}, "PRIVATE");
  await recipe("50% Whole Wheat Bread");
  await recipe("Weeknight pasta", { name: "Sam" });
}, 30_000);

describe("listPublishedRecipes search", () => {
  it("finds a recipe older than the newest page, case-insensitively, newest first", async () => {
    const newest = await domain.listPublishedRecipes(undefined, 12);
    expect(titles(newest)).not.toContain("Creamy Pasta Bake");

    const found = await domain.listPublishedRecipes(undefined, 12, "PASTA");
    expect(titles(found)).toEqual(["Weeknight pasta", "Creamy Pasta Bake"]);
  });

  it("matches the creator's username or name, and never a private recipe", async () => {
    expect(titles(await domain.listPublishedRecipes(undefined, 12, "chefjo"))).toEqual(["Creamy Pasta Bake"]);
    expect(titles(await domain.listPublishedRecipes(undefined, 12, "jo rivera"))).toEqual(["Creamy Pasta Bake"]);
    expect(titles(await domain.listPublishedRecipes(undefined, 12, "secret"))).toEqual([]);
  });

  it("treats %, _ and \\ literally", async () => {
    expect(titles(await domain.listPublishedRecipes(undefined, 12, "50%"))).toEqual(["50% Whole Wheat Bread"]);
    expect(titles(await domain.listPublishedRecipes(undefined, 12, "%"))).toEqual(["50% Whole Wheat Bread"]);
    expect(titles(await domain.listPublishedRecipes(undefined, 12, "_"))).toEqual([]);
    expect(titles(await domain.listPublishedRecipes(undefined, 12, "\\"))).toEqual([]);
  });

  it("pages search results with nextCursor", async () => {
    const first = await domain.listPublishedRecipes(undefined, 10, "filler");
    expect(first.recipes).toHaveLength(10);
    expect(first.nextCursor).toBe(first.recipes.at(-1)?.id);
    const second = await domain.listPublishedRecipes(first.nextCursor!, 10, "filler");
    expect(titles(second)).toEqual(["Filler 3", "Filler 2", "Filler 1", "Filler 0"]);
    expect(second.nextCursor).toBeNull();
  });
});
