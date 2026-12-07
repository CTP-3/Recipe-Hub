// Automatic publishing on PGlite: the one-off migration that publishes the
// existing valid private recipes, ADMIN_EMAILS parsing, and the admin-only
// unpublish route (404 for everyone else). See docs/specs/recipes/video-recipes.md.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ user: null as { id: string; email: string } | null }));
vi.mock("../packages/auth/src/auth", () => ({ auth: vi.fn(async () => (session.user ? { user: session.user } : null)) }));

let domain: typeof import("@project/domain");
let prisma: typeof import("@project/db").prisma;
let unpublish: typeof import("../apps/web/app/api/admin/recipes/[id]/unpublish/route").POST;

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  process.env.ADMIN_EMAILS = " Admin@Example.com , other@example.com";
  domain = await import("@project/domain");
  prisma = (await import("@project/db")).prisma;
  ({ POST: unpublish } = await import("../apps/web/app/api/admin/recipes/[id]/unpublish/route"));
  await prisma.user.create({ data: { id: "publisher" } });
}, 30_000);

let sequence = 0;
async function storedRecipe(recipe: unknown, visibility: "PUBLIC" | "PRIVATE") {
  sequence += 1;
  const source = await prisma.videoSource.create({
    data: { sourceType: "LINK", platform: "tiktok", videoId: `88${sequence}`, sourceHash: `publishing-${sequence}`, status: "READY" },
  });
  return prisma.generatedRecipe.create({
    data: { videoSourceId: source.id, ownerId: "publisher", title: "R", recipe: recipe as object, visibility },
  });
}

describe("publishing existing recipes (migration)", () => {
  it("publishes private recipes with an ingredient and a step, and only those", async () => {
    const valid = await storedRecipe({ ingredients: [{ name: "egg" }], instructions: ["Boil."] }, "PRIVATE");
    const plain = await storedRecipe({ ingredients: ["1 egg"], instructions: [{ instruction: "Boil." }] }, "PRIVATE");
    const noSteps = await storedRecipe({ ingredients: ["1 egg"], instructions: [] }, "PRIVATE");
    const blanks = await storedRecipe({ ingredients: [" "], instructions: [{ instruction: "" }] }, "PRIVATE");
    const missing = await storedRecipe({ title: "Vlog" }, "PRIVATE");

    const sql = readFileSync(
      join(__dirname, "../packages/db/prisma/migrations/20261208110000_publish_existing_recipes.sql"),
      "utf8",
    );
    await prisma.$executeRawUnsafe(sql);

    const visibility = async (id: string) => (await prisma.generatedRecipe.findUniqueOrThrow({ where: { id } })).visibility;
    expect(await visibility(valid.id)).toBe("PUBLIC");
    expect(await visibility(plain.id)).toBe("PUBLIC");
    expect(await visibility(noSteps.id)).toBe("PRIVATE");
    expect(await visibility(blanks.id)).toBe("PRIVATE");
    expect(await visibility(missing.id)).toBe("PRIVATE");
  });
});

describe("admins", () => {
  it("reads ADMIN_EMAILS case-insensitively; empty means nobody", () => {
    expect(domain.isAdmin("admin@example.com")).toBe(true);
    expect(domain.isAdmin("ADMIN@EXAMPLE.COM ")).toBe(true);
    expect(domain.isAdmin("someone@example.com")).toBe(false);
    expect(domain.isAdmin(null)).toBe(false);
    expect(domain.isAdmin("admin@example.com", "")).toBe(false);
    expect(domain.isAdmin("admin@example.com", undefined)).toBe(true);
  });

  it("lets only an admin unpublish, and 404s everyone else", async () => {
    const recipe = await storedRecipe({ ingredients: ["1 egg"], instructions: ["Boil."] }, "PUBLIC");
    const call = (id: string) =>
      unpublish(new Request(`http://localhost/api/admin/recipes/${id}/unpublish`, { method: "POST" }), {
        params: Promise.resolve({ id }),
      });

    session.user = null;
    expect((await call(recipe.id)).status).toBe(404);
    session.user = { id: "publisher", email: "publisher@example.com" };
    const denied = await call(recipe.id);
    expect(denied.status).toBe(404);
    expect(await denied.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect((await prisma.generatedRecipe.findUniqueOrThrow({ where: { id: recipe.id } })).visibility).toBe("PUBLIC");

    session.user = { id: "publisher", email: "admin@example.com" };
    expect((await call(recipe.id)).status).toBe(204);
    expect((await prisma.generatedRecipe.findUniqueOrThrow({ where: { id: recipe.id } })).visibility).toBe("PRIVATE");
    expect((await call("no-such-recipe")).status).toBe(404);
  });
});
