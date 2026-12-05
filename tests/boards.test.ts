// Cookbook boards end to end: the /api/boards routes and PATCH
// /api/recipes/saved/:id on an in-memory PGlite database with only the session
// mocked. Covers creation, duplicate names, recipe counts, moving recipes in
// and out, owner scoping (404 for anyone else's board or bookmark), and
// deleting a board without deleting its recipes.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "board-owner" as string | null }));
vi.mock("../packages/auth/src/auth", () => ({
  auth: vi.fn(async () => (session.userId ? { user: { id: session.userId } } : null)),
}));

type Routes = {
  boards: typeof import("../apps/web/app/api/boards/route");
  board: typeof import("../apps/web/app/api/boards/[id]/route");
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

// Creates a board through POST /api/boards.
async function createBoard(name: unknown) {
  const response = await routes.boards.POST(
    new Request("http://localhost/api/boards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }),
  );
  return { status: response.status, json: await response.json() };
}

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  prisma = (await import("@project/db")).prisma;
  routes = {
    boards: await import("../apps/web/app/api/boards/route"),
    board: await import("../apps/web/app/api/boards/[id]/route"),
    saved: await import("../apps/web/app/api/recipes/saved/[id]/route"),
  };
  await prisma.user.create({ data: { id: "board-owner" } });
  await prisma.user.create({ data: { id: "board-other" } });
  ownerRecipeId = (
    await prisma.savedRecipe.create({
      data: { userId: "board-owner", fingerprint: "b1", title: "Owner soup", recipe: {} },
    })
  ).id;
  otherRecipeId = (
    await prisma.savedRecipe.create({
      data: { userId: "board-other", fingerprint: "b2", title: "Other soup", recipe: {} },
    })
  ).id;
}, 30_000);

beforeEach(() => {
  session.userId = "board-owner";
});

describe("boards API", () => {
  it("requires sign-in", async () => {
    session.userId = null;
    expect((await routes.boards.GET()).status).toBe(401);
    expect((await createBoard("Weeknight")).status).toBe(401);
    expect((await call(routes.saved.PATCH, ownerRecipeId, "PATCH", { boardId: null })).status).toBe(401);
  });

  it("creates boards, rejects bad and duplicate names, and counts recipes", async () => {
    const created = await createBoard("  Weeknight  ");
    expect(created.status).toBe(201);
    expect(created.json.board).toMatchObject({ name: "Weeknight", recipeCount: 0 });

    expect((await createBoard("")).status).toBe(400);
    expect((await createBoard("x".repeat(61))).status).toBe(400);
    expect((await createBoard("Weeknight")).status).toBe(409);

    const moved = await call(routes.saved.PATCH, ownerRecipeId, "PATCH", {
      boardId: created.json.board.id,
    });
    expect(moved.status).toBe(200);
    const listed = await (await routes.boards.GET()).json();
    expect(listed.boards).toEqual([
      expect.objectContaining({ name: "Weeknight", recipeCount: 1 }),
    ]);

    expect(
      (await call(routes.saved.PATCH, ownerRecipeId, "PATCH", { boardId: null })).status,
    ).toBe(200);
    const saved = await prisma.savedRecipe.findUniqueOrThrow({ where: { id: ownerRecipeId } });
    expect(saved.boardId).toBeNull();
  });

  it("hides other users' boards and bookmarks behind 404", async () => {
    session.userId = "board-other";
    const foreignBoard = (await createBoard("Theirs")).json.board.id;
    session.userId = "board-owner";

    expect((await routes.boards.GET().then((r) => r.json())).boards).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "Theirs" })]),
    );
    expect(
      (await call(routes.saved.PATCH, ownerRecipeId, "PATCH", { boardId: foreignBoard })).status,
    ).toBe(404);
    const mine = (await createBoard("Mine")).json.board.id;
    expect(
      (await call(routes.saved.PATCH, otherRecipeId, "PATCH", { boardId: mine })).status,
    ).toBe(404);
    expect((await call(routes.board.DELETE, foreignBoard, "DELETE")).status).toBe(404);
    expect((await call(routes.saved.PATCH, ownerRecipeId, "PATCH", { boardId: 7 })).status).toBe(400);
  });

  it("deleting a board keeps its recipes saved and unsorted", async () => {
    const board = (await createBoard("Desserts")).json.board.id;
    await call(routes.saved.PATCH, ownerRecipeId, "PATCH", { boardId: board });

    expect((await call(routes.board.DELETE, board, "DELETE")).status).toBe(204);
    const saved = await prisma.savedRecipe.findUniqueOrThrow({ where: { id: ownerRecipeId } });
    expect(saved.boardId).toBeNull();
    expect((await call(routes.board.DELETE, board, "DELETE")).status).toBe(404);
  });

});
