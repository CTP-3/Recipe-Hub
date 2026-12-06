// /api/account on in-memory PGlite with only the session mocked: Settings
// changes are validated and scoped to the signed-in user, and deleting the
// account removes the user's data but never another user's.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "settings-user" as string | null }));
vi.mock("../packages/auth/src/auth", () => ({
  auth: vi.fn(async () => (session.userId ? { user: { id: session.userId } } : null)),
}));

let route: typeof import("../apps/web/app/api/account/route");
let prisma: typeof import("@project/db").prisma;

const patch = (body: unknown) =>
  route.PATCH(
    new Request("http://localhost/api/account", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  prisma = (await import("@project/db")).prisma;
  route = await import("../apps/web/app/api/account/route");
  await prisma.user.create({ data: { id: "settings-user", name: "Ada" } });
  await prisma.user.create({ data: { id: "bystander", name: "Bea" } });
}, 30_000);

beforeEach(() => {
  session.userId = "settings-user";
});

describe("account settings", () => {
  it("requires sign-in", async () => {
    session.userId = null;
    expect((await patch({ units: "metric" })).status).toBe(401);
    expect((await route.DELETE()).status).toBe(401);
  });

  it("saves the name and preferences and rejects anything else", async () => {
    const response = await patch({ name: "  Ada L  ", units: "metric", defaultServings: 4 });
    expect(response.status).toBe(200);
    expect((await response.json()).settings).toEqual({ name: "Ada L", units: "metric", defaultServings: 4 });

    expect((await patch({ units: "imperial" })).status).toBe(400);
    expect((await patch({ defaultServings: 0 })).status).toBe(400);
    expect((await patch({ name: "" })).status).toBe(400);
    expect((await patch({ email: "x@example.com" })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    await expect(prisma.user.findUnique({ where: { id: "bystander" } })).resolves.toMatchObject({ units: "us" });
  });

  it("deletes the account and its data, and nobody else's", async () => {
    await prisma.cookbook.create({ data: { userId: "settings-user", name: "Mine" } });
    await prisma.shoppingItem.create({
      data: { userId: "settings-user", name: "rice", normalizedName: "rice" },
    });
    await prisma.cookbook.create({ data: { userId: "bystander", name: "Theirs" } });

    expect((await route.DELETE()).status).toBe(204);
    await expect(prisma.user.findUnique({ where: { id: "settings-user" } })).resolves.toBeNull();
    await expect(prisma.cookbook.count({ where: { userId: "settings-user" } })).resolves.toBe(0);
    await expect(prisma.shoppingItem.count({ where: { userId: "settings-user" } })).resolves.toBe(0);
    await expect(prisma.cookbook.count({ where: { userId: "bystander" } })).resolves.toBe(1);
    expect((await route.DELETE()).status).toBe(404);
  });
});
