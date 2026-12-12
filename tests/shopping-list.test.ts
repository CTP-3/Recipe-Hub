// Shopping lists end to end on in-memory PGlite with only the session mocked:
// one list per user and recipe, built on the server from the stored recipe at
// the chosen servings; re-adding replaces it; typed items; check, edit,
// delete, clear checked; validation; and owner scoping (404 for anyone
// else's list, item or unreadable recipe). See docs/specs/recipes/shopping-list.md.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { selectionAfterRemoval } from "../apps/web/lib/shopping";

const session = vi.hoisted(() => ({ userId: "shopper" as string | null }));
vi.mock("../packages/auth/src/auth", () => ({
  auth: vi.fn(async () => (session.userId ? { user: { id: session.userId } } : null)),
}));

type Routes = {
  lists: typeof import("../apps/web/app/api/shopping/lists/route");
  list: typeof import("../apps/web/app/api/shopping/lists/[id]/route");
  items: typeof import("../apps/web/app/api/shopping/lists/[id]/items/route");
  clear: typeof import("../apps/web/app/api/shopping/lists/[id]/clear-checked/route");
  item: typeof import("../apps/web/app/api/shopping/items/[id]/route");
};
let routes: Routes;
let prisma: typeof import("@project/db").prisma;

type Item = { id: string; name: string; quantity: number | null; unit: string | null; checked: boolean };
type List = { id: string; recipeId: string; title: string; servings: number; recipeServings: number | null };

const request = (method: string, body?: unknown) =>
  new Request("http://localhost/api/shopping", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function addToList(recipeId: string, servings: number) {
  const response = await routes.lists.POST(request("POST", { recipeId, servings }));
  return { status: response.status, json: await response.json() };
}
async function lists(): Promise<List[]> {
  const response = await routes.lists.GET();
  expect(response.status).toBe(200);
  return (await response.json()).lists;
}
async function open(id: string): Promise<{ status: number; list?: List; items?: Item[] }> {
  const response = await routes.list.GET(request("GET"), ctx(id));
  return { status: response.status, ...(response.ok ? await response.json() : {}) };
}
async function patch(id: string, body: unknown) {
  const response = await routes.item.PATCH(request("PATCH", body), ctx(id));
  return { status: response.status, json: await response.json() };
}

let sequence = 0;
// A published recipe as the extraction stores it.
async function recipe(title: string, data: Record<string, unknown>, visibility: "PUBLIC" | "PRIVATE" = "PUBLIC") {
  sequence += 1;
  const source = await prisma.videoSource.create({
    data: { sourceType: "LINK", platform: "tiktok", videoId: `77${sequence}`, sourceHash: `shop-${sequence}`, status: "READY" },
  });
  return prisma.generatedRecipe.create({
    data: { videoSourceId: source.id, title, recipe: { title, ...data }, visibility, ownerId: "someone-else" },
  });
}

let stew: { id: string };
let soup: { id: string };

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  prisma = (await import("@project/db")).prisma;
  routes = {
    lists: await import("../apps/web/app/api/shopping/lists/route"),
    list: await import("../apps/web/app/api/shopping/lists/[id]/route"),
    items: await import("../apps/web/app/api/shopping/lists/[id]/items/route"),
    clear: await import("../apps/web/app/api/shopping/lists/[id]/clear-checked/route"),
    item: await import("../apps/web/app/api/shopping/items/[id]/route"),
  };
  await prisma.user.create({ data: { id: "shopper" } });
  await prisma.user.create({ data: { id: "someone-else" } });
  stew = await recipe("Beef stew", {
    servings: "3",
    ingredients: [
      { name: "rice", quantity: "1 1/2", unit: "cups" },
      { name: "salt", quantity: "to taste", unit: null },
      { name: "garlic", quantity: "2", unit: "cloves" },
      { name: "milk", quantity: 8, unit: "fl_oz" },
    ],
    instructions: ["Cook."],
  });
  soup = await recipe("Soup", { ingredients: ["2 cups stock", "1 onion"], instructions: ["Simmer."] });
}, 30_000);

beforeEach(async () => {
  session.userId = "shopper";
  await prisma.shoppingList.deleteMany({});
});

describe("shopping lists API", () => {
  it("requires sign-in", async () => {
    session.userId = null;
    expect((await routes.lists.GET()).status).toBe(401);
    expect((await addToList(stew.id, 3)).status).toBe(401);
    expect((await routes.clear.POST(request("POST"), ctx("x"))).status).toBe(401);
    expect((await routes.item.DELETE(request("DELETE"), ctx("x"))).status).toBe(401);
  });

  it("validates input", async () => {
    expect((await routes.lists.POST(request("POST", "{not json"))).status).toBe(400);
    expect((await addToList(stew.id, 0)).status).toBe(400);
    expect((await addToList(stew.id, 49)).status).toBe(400);
    expect((await addToList(stew.id, 1.5)).status).toBe(400);
    expect((await routes.lists.POST(request("POST", { recipeId: stew.id, servings: 2, items: [] }))).status).toBe(400);
    expect(await lists()).toEqual([]);
  });

  it("makes a recipe's list scaled to the servings, with no-amount rows as just a name", async () => {
    const made = await addToList(stew.id, 6);
    expect(made.status).toBe(201);
    expect(made.json.list).toMatchObject({ recipeId: stew.id, title: "Beef stew", servings: 6, recipeServings: 3 });

    const { items } = await open(made.json.list.id);
    expect(items!.map(({ name, quantity, unit }) => ({ name, quantity, unit }))).toEqual([
      { name: "rice", quantity: 3, unit: "cups" },
      { name: "salt", quantity: null, unit: null },
      { name: "garlic", quantity: 4, unit: "cloves" },
      { name: "milk", quantity: 16, unit: "fl oz" },
    ]);
  });

  it("re-adding the same recipe replaces the list instead of making another", async () => {
    const first = await addToList(stew.id, 6);
    const again = await addToList(stew.id, 3);
    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({ created: false, list: { id: first.json.list.id, servings: 3 } });
    const { items } = await open(first.json.list.id);
    expect(items!.find((item) => item.name === "rice")).toMatchObject({ quantity: 1.5 });
    expect(await lists()).toHaveLength(1);
  });

  it("keeps a separate list per recipe, newest first; no servings counts batches", async () => {
    await addToList(stew.id, 3);
    const second = await addToList(soup.id, 2);
    expect(second.json.list).toMatchObject({ title: "Soup", servings: 2, recipeServings: null });
    expect((await lists()).map((list) => list.title)).toEqual(["Soup", "Beef stew"]);
    const { items } = await open(second.json.list.id);
    expect(items!.map(({ name, quantity }) => [name, quantity])).toEqual([
      ["stock", 4],
      ["onion", 2],
    ]);
  });

  it("adds typed items, checks, edits, deletes and clears checked; checked rows list last", async () => {
    const { json } = await addToList(soup.id, 1);
    const listId = json.list.id;
    const typed = await routes.items.POST(request("POST", { name: "lemons", quantity: 2, unit: null }), ctx(listId));
    expect(typed.status).toBe(201);
    expect((await routes.items.POST(request("POST", { name: "" }), ctx(listId))).status).toBe(400);

    const [stock, onion] = (await open(listId)).items!;
    expect((await patch(stock.id, { checked: true })).json.item).toMatchObject({ checked: true });
    expect((await open(listId)).items!.map((item) => item.name)).toEqual(["onion", "lemons", "stock"]);
    expect((await patch(onion.id, { quantity: 2.5 })).json.item).toMatchObject({ quantity: 2.5 });
    expect((await patch(onion.id, { quantity: null })).json.item).toMatchObject({ quantity: null });
    expect((await patch(onion.id, { quantity: 0 })).status).toBe(400);
    expect((await patch(onion.id, { name: "x" })).status).toBe(400);

    const cleared = await routes.clear.POST(request("POST"), ctx(listId));
    expect(await cleared.json()).toEqual({ count: 1 });
    expect((await routes.item.DELETE(request("DELETE"), ctx(onion.id))).status).toBe(204);
    expect((await open(listId)).items!.map((item) => item.name)).toEqual(["lemons"]);
  });

  it("removes the owner's whole list with its items; an unknown or already removed list is 404", async () => {
    const { json } = await addToList(stew.id, 3);
    const listId = json.list.id;
    await addToList(soup.id, 1);

    expect((await routes.list.DELETE(request("DELETE"), ctx(listId))).status).toBe(204);
    expect((await open(listId)).status).toBe(404);
    expect(await prisma.shoppingListItem.count({ where: { listId } })).toBe(0);
    expect((await lists()).map((list) => list.title)).toEqual(["Soup"]);
    expect((await routes.list.DELETE(request("DELETE"), ctx(listId))).status).toBe(404);
    expect((await routes.list.DELETE(request("DELETE"), ctx("no-such-list"))).status).toBe(404);
  });

  it("scopes everything to the owner: 404 for someone else's list, item or private recipe", async () => {
    const { json } = await addToList(soup.id, 1);
    const listId = json.list.id;
    const [item] = (await open(listId)).items!;
    const hidden = await recipe("Unpublished", { ingredients: ["1 egg"], instructions: ["Boil."] }, "PRIVATE");

    session.userId = "someone-else";
    expect(await lists()).toEqual([]);
    expect((await open(listId)).status).toBe(404);
    expect((await patch(item.id, { checked: true })).status).toBe(404);
    expect((await routes.item.DELETE(request("DELETE"), ctx(item.id))).status).toBe(404);
    expect((await routes.items.POST(request("POST", { name: "x", quantity: null, unit: null }), ctx(listId))).status).toBe(404);
    expect((await routes.clear.POST(request("POST"), ctx(listId))).status).toBe(404);
    expect((await routes.list.DELETE(request("DELETE"), ctx(listId))).status).toBe(404);

    session.userId = "shopper";
    expect((await addToList(hidden.id, 1)).status).toBe(404);
    expect((await addToList("no-such-recipe", 1)).status).toBe(404);
    expect((await open(listId)).items).toHaveLength(2); // untouched by the other user
  });
});

describe("selectionAfterRemoval", () => {
  it("selects the next list, the previous one when the last is removed, or none", () => {
    expect(selectionAfterRemoval(["soup", "stew", "pie"], "soup")).toBe("stew");
    expect(selectionAfterRemoval(["soup", "stew", "pie"], "stew")).toBe("pie");
    expect(selectionAfterRemoval(["soup", "stew", "pie"], "pie")).toBe("stew");
    expect(selectionAfterRemoval(["soup"], "soup")).toBeNull();
  });
});
