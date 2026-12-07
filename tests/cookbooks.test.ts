// Cookbooks end to end: the /api/cookbooks routes and PATCH
// /api/recipes/saved/:id on an in-memory PGlite database with only the session
// mocked. Covers creation (icon defaults to "book", only the 16 icon keys
// are accepted), editing the name and icon, duplicate names, recipe counts and
// book pages, moving recipes in and out, owner scoping (404 for anyone else's
// cookbook or bookmark), and deleting a cookbook without deleting its recipes.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "cookbook-owner" as string | null }));
vi.mock("../packages/auth/src/auth", () => ({
  auth: vi.fn(async () => (session.userId ? { user: { id: session.userId } } : null)),
}));

type Routes = {
  cookbooks: typeof import("../apps/web/app/api/cookbooks/route");
  cookbook: typeof import("../apps/web/app/api/cookbooks/[id]/route");
  saved: typeof import("../apps/web/app/api/recipes/saved/[id]/route");
};
let routes: Routes;
let prisma: typeof import("@project/db").prisma;
let ownerRecipeId: string;
let otherRecipeId: string;

// Calls a route handler with a JSON body and returns status + parsed body.
async function call(
  handler: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>,
  id: string,
  method: string,
  body?: unknown,
) {
  const response = await handler(
    new Request(`http://localhost/x/${id}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: response.status, json: response.status === 204 ? null : await response.json() };
}

// Creates a cookbook through POST /api/cookbooks.
async function createCookbook(name: unknown, icon?: unknown) {
  const response = await routes.cookbooks.POST(
    new Request("http://localhost/api/cookbooks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(icon === undefined ? { name } : { name, icon }),
    }),
  );
  return { status: response.status, json: await response.json() };
}

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  prisma = (await import("@project/db")).prisma;
  routes = {
    cookbooks: await import("../apps/web/app/api/cookbooks/route"),
    cookbook: await import("../apps/web/app/api/cookbooks/[id]/route"),
    saved: await import("../apps/web/app/api/recipes/saved/[id]/route"),
  };
  await prisma.user.create({ data: { id: "cookbook-owner" } });
  await prisma.user.create({ data: { id: "cookbook-other" } });
  ownerRecipeId = (
    await prisma.savedRecipe.create({
      data: { userId: "cookbook-owner", fingerprint: "b1", title: "Owner soup", recipe: {} },
    })
  ).id;
  otherRecipeId = (
    await prisma.savedRecipe.create({
      data: { userId: "cookbook-other", fingerprint: "b2", title: "Other soup", recipe: {} },
    })
  ).id;
}, 30_000);

beforeEach(() => {
  session.userId = "cookbook-owner";
});

describe("cookbooks API", () => {
  it("requires sign-in", async () => {
    session.userId = null;
    expect((await routes.cookbooks.GET()).status).toBe(401);
    expect((await createCookbook("Weeknight")).status).toBe(401);
    expect((await call(routes.saved.PATCH, ownerRecipeId, "PATCH", { cookbookId: null })).status).toBe(401);
  });

  it("creates cookbooks, rejects bad and duplicate names, and counts recipes", async () => {
    const created = await createCookbook("  Weeknight  ");
    expect(created.status).toBe(201);
    expect(created.json.cookbook).toMatchObject({ name: "Weeknight", icon: "book", recipeCount: 0 });

    expect((await createCookbook("")).status).toBe(400);
    expect((await createCookbook("x".repeat(61))).status).toBe(400);
    expect((await createCookbook("Weeknight")).status).toBe(409);

    const moved = await call(routes.saved.PATCH, ownerRecipeId, "PATCH", {
      cookbookId: created.json.cookbook.id,
    });
    expect(moved.status).toBe(200);
    const listed = await (await routes.cookbooks.GET()).json();
    expect(listed.cookbooks).toEqual([
      expect.objectContaining({ name: "Weeknight", recipeCount: 1 }),
    ]);

    expect(
      (await call(routes.saved.PATCH, ownerRecipeId, "PATCH", { cookbookId: null })).status,
    ).toBe(200);
    const saved = await prisma.savedRecipe.findUniqueOrThrow({ where: { id: ownerRecipeId } });
    expect(saved.cookbookId).toBeNull();
  });

  it("hides other users' cookbooks and bookmarks behind 404", async () => {
    session.userId = "cookbook-other";
    const foreignCookbook = (await createCookbook("Theirs")).json.cookbook.id;
    session.userId = "cookbook-owner";

    expect((await routes.cookbooks.GET().then((r) => r.json())).cookbooks).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "Theirs" })]),
    );
    expect(
      (await call(routes.saved.PATCH, ownerRecipeId, "PATCH", { cookbookId: foreignCookbook })).status,
    ).toBe(404);
    const mine = (await createCookbook("Mine")).json.cookbook.id;
    expect(
      (await call(routes.saved.PATCH, otherRecipeId, "PATCH", { cookbookId: mine })).status,
    ).toBe(404);
    expect((await call(routes.cookbook.DELETE, foreignCookbook, "DELETE")).status).toBe(404);
    expect((await call(routes.saved.PATCH, ownerRecipeId, "PATCH", { cookbookId: 7 })).status).toBe(400);
  });

  it("deleting a cookbook keeps its recipes saved and unsorted", async () => {
    const cookbook = (await createCookbook("Desserts")).json.cookbook.id;
    await call(routes.saved.PATCH, ownerRecipeId, "PATCH", { cookbookId: cookbook });

    expect((await call(routes.cookbook.DELETE, cookbook, "DELETE")).status).toBe(204);
    const saved = await prisma.savedRecipe.findUniqueOrThrow({ where: { id: ownerRecipeId } });
    expect(saved.cookbookId).toBeNull();
    expect((await call(routes.cookbook.DELETE, cookbook, "DELETE")).status).toBe(404);
  });

  it("accepts only the 16 icon keys and lets the owner change the icon", async () => {
    const soups = await createCookbook("Soups", "soup");
    expect(soups.status).toBe(201);
    expect(soups.json.cookbook.icon).toBe("soup");
    expect((await createCookbook("Bad icon", "skull")).status).toBe(400);
    expect((await createCookbook("Pizza night", "pizza")).json.cookbook.icon).toBe("pizza");
    expect((await createCookbook("Morning", "coffee")).json.cookbook.icon).toBe("coffee");
    expect((await createCookbook("Script", "<script>")).status).toBe(400);

    const id = soups.json.cookbook.id;
    const edited = await call(routes.cookbook.PATCH, id, "PATCH", { icon: "heart", name: "Favourite soups" });
    expect(edited.status).toBe(200);
    expect(edited.json.cookbook).toMatchObject({ icon: "heart", name: "Favourite soups" });
    expect((await call(routes.cookbook.PATCH, id, "PATCH", { icon: "rocket" })).status).toBe(400);
    expect((await call(routes.cookbook.PATCH, id, "PATCH", {})).status).toBe(400);

    session.userId = "cookbook-other";
    expect((await call(routes.cookbook.PATCH, id, "PATCH", { icon: "cake" })).status).toBe(404);
    expect((await call(routes.cookbook.GET, id, "GET")).status).toBe(404);
  });

  it("returns a cookbook's recipes as book pages in saved order", async () => {
    const book = (await createCookbook("Weeknight dinners", "utensils")).json.cookbook.id;
    const recipe = await prisma.savedRecipe.create({
      data: {
        userId: "cookbook-owner",
        fingerprint: "pages-1",
        title: "Stuffed Peppers",
        recipe: {
          title: "Stuffed Peppers",
          servings: 4,
          prep_minutes: 10,
          cook_minutes: 15,
          ingredients: ["4 bell peppers", "1 cup rice"],
          instructions: ["Fill.", "Bake."],
        },
        cookbookId: book,
      },
    });
    const opened = await call(routes.cookbook.GET, book, "GET");
    expect(opened.status).toBe(200);
    expect(opened.json.cookbook).toMatchObject({ name: "Weeknight dinners", icon: "utensils", recipeCount: 1 });
    expect(opened.json.cookbook.pages).toEqual([
      {
        savedId: recipe.id,
        title: "Stuffed Peppers",
        href: `/my-recipes/saved/${recipe.id}`,
        image: null,
        minutes: 25,
        servings: 4,
        ingredientCount: 2,
        stepCount: 2,
      },
    ]);
  });
});
