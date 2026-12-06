// Shopping list API end to end on an in-memory PGlite database with only the
// session mocked: adding a recipe, re-adding it without duplicates, merging
// with a second recipe, different units staying apart, check/edit/delete,
// clear checked, items typed into "Add an item", validation, and owner scoping (404 for anyone else's item).
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "shopper" as string | null }));
vi.mock("../packages/auth/src/auth", () => ({
  auth: vi.fn(async () => (session.userId ? { user: { id: session.userId } } : null)),
}));

type Routes = {
  list: typeof import("../apps/web/app/api/shopping/route");
  item: typeof import("../apps/web/app/api/shopping/[id]/route");
  clear: typeof import("../apps/web/app/api/shopping/clear-checked/route");
  manual: typeof import("../apps/web/app/api/shopping/items/route");
};
let routes: Routes;
let prisma: typeof import("@project/db").prisma;

type Item = { id: string; name: string; quantity: number | null; unit: string | null; checked: boolean; recipes: string[] };

const json = (method: string, body?: unknown) =>
  new Request("http://localhost/api/shopping", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

async function add(key: string, title: string, items: unknown[]) {
  const response = await routes.list.POST(json("POST", { recipe: { key, title }, items }));
  return { status: response.status, json: await response.json() };
}
async function list(): Promise<Item[]> {
  const response = await routes.list.GET();
  expect(response.status).toBe(200);
  return (await response.json()).items;
}
async function patch(id: string, body: unknown) {
  const response = await routes.item.PATCH(json("PATCH", body), { params: Promise.resolve({ id }) });
  return { status: response.status, json: await response.json() };
}
async function remove(id: string) {
  return (await routes.item.DELETE(json("DELETE"), { params: Promise.resolve({ id }) })).status;
}
const find = (items: Item[], name: string, unit: string | null = null) =>
  items.find((item) => item.name.toLowerCase().startsWith(name) && item.unit === unit);

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  prisma = (await import("@project/db")).prisma;
  routes = {
    list: await import("../apps/web/app/api/shopping/route"),
    item: await import("../apps/web/app/api/shopping/[id]/route"),
    clear: await import("../apps/web/app/api/shopping/clear-checked/route"),
    manual: await import("../apps/web/app/api/shopping/items/route"),
  };
  await prisma.user.create({ data: { id: "shopper" } });
  await prisma.user.create({ data: { id: "someone-else" } });
}, 30_000);

beforeEach(async () => {
  session.userId = "shopper";
  await prisma.shoppingItem.deleteMany({});
});

describe("shopping list API", () => {
  it("requires sign-in", async () => {
    session.userId = null;
    expect((await routes.list.GET()).status).toBe(401);
    expect((await add("r", "R", [{ name: "rice", quantity: 1, unit: null }])).status).toBe(401);
    expect((await routes.clear.POST()).status).toBe(401);
  });

  it("validates input", async () => {
    expect((await routes.list.POST(json("POST", "{not json"))).status).toBe(400);
    expect((await add("r", "R", [])).status).toBe(400);
    expect((await add("r", "R", [{ name: "", quantity: 1, unit: null }])).status).toBe(400);
    expect((await add("r", "R", [{ name: "x".repeat(121), quantity: 1, unit: null }])).status).toBe(400);
    expect((await add("r", "R", [{ name: "rice", quantity: "2", unit: null }])).status).toBe(400);
    expect((await add("r", "R", [{ name: "rice", quantity: -1, unit: null }])).status).toBe(400);
    expect((await add("r", "R", [{ name: "rice", quantity: 1, unit: "u".repeat(25) }])).status).toBe(400);
    expect(await list()).toEqual([]);
  });

  it("adds a recipe, and re-adding it updates amounts instead of duplicating", async () => {
    const first = await add("stew", "Beef stew", [
      { name: "garlic cloves", quantity: 4, unit: "cloves" },
      { name: "salt", quantity: null, unit: null },
    ]);
    expect(first).toEqual({ status: 201, json: { count: 2, updated: false } });

    // Same recipe at 2x servings.
    const again = await add("stew", "Beef stew", [
      { name: "Garlic clove", quantity: 8, unit: "clove" },
      { name: "salt", quantity: null, unit: null },
    ]);
    expect(again.json).toEqual({ count: 2, updated: true });
    const items = await list();
    expect(items).toHaveLength(2);
    expect(find(items, "garlic", "clove")).toMatchObject({ quantity: 8, recipes: ["Beef stew"] });
    expect(find(items, "salt")).toMatchObject({ quantity: null });
  });

  it("merges a second recipe's shared ingredient and keeps other units apart", async () => {
    await add("stew", "Beef stew", [
      { name: "rice", quantity: 1, unit: "cup" },
      { name: "garlic", quantity: 2, unit: "clove" },
    ]);
    await add("curry", "Curry", [
      { name: "Rice", quantity: 200, unit: "g" },
      { name: "garlic", quantity: 3, unit: "cloves" },
    ]);
    const items = await list();
    expect(items).toHaveLength(3);
    expect(find(items, "garlic", "clove")).toMatchObject({ quantity: 5, recipes: ["Beef stew", "Curry"] });
    expect(find(items, "rice", "cup")).toMatchObject({ quantity: 1, recipes: ["Beef stew"] });
    expect(find(items, "rice", "g")).toMatchObject({ quantity: 200, recipes: ["Curry"] });

    // Removing garlic from the stew and re-adding keeps only Curry's share.
    await add("stew", "Beef stew", [{ name: "rice", quantity: 2, unit: "cup" }]);
    expect(find(await list(), "garlic", "clove")).toMatchObject({ quantity: 3, recipes: ["Curry"] });
  });

  it("checks, edits, deletes and clears checked items; checked items list last", async () => {
    await add("r", "R", [
      { name: "onion", quantity: 1, unit: null },
      { name: "carrot", quantity: 2, unit: null },
      { name: "leek", quantity: 1, unit: null },
    ]);
    const [onion, carrot, leek] = await list();
    expect((await patch(onion.id, { checked: true })).json.item).toMatchObject({ checked: true });
    expect((await list()).map((item) => item.name)).toEqual(["carrot", "leek", "onion"]);

    expect((await patch(carrot.id, { quantity: 2.5 })).json.item).toMatchObject({ quantity: 2.5 });
    expect((await patch(carrot.id, { quantity: null })).json.item).toMatchObject({ quantity: null });
    expect((await patch(carrot.id, { quantity: 0 })).status).toBe(400);
    expect((await patch(carrot.id, {})).status).toBe(400);
    expect((await patch(carrot.id, { checked: true, name: "hack" })).status).toBe(400);

    expect(await remove(leek.id)).toBe(204);
    expect(await remove(leek.id)).toBe(404);

    const cleared = await routes.clear.POST();
    expect(await cleared.json()).toEqual({ deleted: 1 });
    expect((await list()).map((item) => item.name)).toEqual(["carrot"]);
  });

  it("never shows or changes another user's items", async () => {
    await add("r", "R", [{ name: "rice", quantity: 1, unit: null }]);
    const [mine] = await list();

    session.userId = "someone-else";
    expect(await list()).toEqual([]);
    expect((await patch(mine.id, { checked: true })).status).toBe(404);
    expect(await remove(mine.id)).toBe(404);
    expect(await (await routes.clear.POST()).json()).toEqual({ deleted: 0 });
    // Their own add of the same recipe key does not touch my row.
    await add("r", "R", [{ name: "rice", quantity: 5, unit: null }]);

    session.userId = "shopper";
    expect(await list()).toMatchObject([{ id: mine.id, quantity: 1, checked: false }]);
  });

  it("adds typed items, merging with a recipe row and keeping the amount on re-add", async () => {
    const typed = async (body: unknown) => {
      const response = await routes.manual.POST(json("POST", body));
      return { status: response.status, json: await response.json() };
    };
    expect((await typed({ name: "", quantity: null, unit: null })).status).toBe(400);
    expect((await typed({ name: "milk", quantity: -1, unit: null })).status).toBe(400);
    expect((await typed({ name: "milk", quantity: 1, unit: null, userId: "someone-else" })).status).toBe(400);

    await add("peppers", "Stuffed Peppers", [{ name: "lemons", quantity: 1, unit: null }]);
    const merged = await typed({ name: "Lemon", quantity: 2, unit: null });
    expect(merged.status).toBe(201);
    // The recipe label lists recipes only; the typed amount is added in.
    expect(merged.json.item).toMatchObject({ name: "lemons", quantity: 3, recipes: ["Stuffed Peppers"] });

    // Re-adding the recipe replaces only its own contribution.
    await add("peppers", "Stuffed Peppers", [{ name: "lemons", quantity: 2, unit: null }]);
    expect(find(await list(), "lemon")?.quantity).toBe(4);

    const alone = await typed({ name: "dish soap", quantity: null, unit: null });
    expect(alone.json.item).toMatchObject({ name: "dish soap", quantity: null, recipes: [] });
  });
});
