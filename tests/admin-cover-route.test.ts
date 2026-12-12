// POST /api/admin/recipes/:id/cover on PGlite with blob storage mocked:
// admins only (404 otherwise), the image checked by magic bytes and size,
// stored through the storage seam, the cover key and updatedAt moved, and the
// old cover blob removed.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string } } | null,
  uploadAttachment: vi.fn(),
  deleteAttachment: vi.fn(),
}));

vi.mock("../packages/auth/src/auth", () => ({ auth: vi.fn(async () => state.session) }));
vi.mock("../packages/services/src/storage", () => ({
  storageAvailable: vi.fn(),
  safeBlobName: vi.fn(),
  downloadAttachment: vi.fn(),
  MAX_ATTACHMENT_BYTES: 5 * 1024 * 1024,
  uploadAttachment: state.uploadAttachment,
  deleteAttachment: state.deleteAttachment,
}));

let prisma: import("@project/db").PrismaClient;
let post: typeof import("../apps/web/app/api/admin/recipes/[id]/cover/route").POST;
let recipeId: string;

const ADMIN = { user: { id: "admin-user", email: "Chef@Example.com" } };
const MEMBER = { user: { id: "member-user", email: "member@example.com" } };
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff, 0xe0];

const file = (bytes: number[] | Uint8Array, name = "photo.png", type = "image/png") =>
  new File([new Uint8Array(bytes)], name, { type });

function send(id: string, image?: File, field = "image") {
  const form = new FormData();
  if (image) form.append(field, image);
  return post(new Request(`http://localhost/api/admin/recipes/${id}/cover`, { method: "POST", body: form }), {
    params: Promise.resolve({ id }),
  });
}

async function stored() {
  return prisma.generatedRecipe.findUniqueOrThrow({ where: { id: recipeId }, select: { coverImageKey: true, updatedAt: true } });
}

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  process.env.ADMIN_EMAILS = "chef@example.com";
  delete process.env.DATABASE_URL;
  prisma = (await import("@project/db")).prisma;
  ({ POST: post } = await import("../apps/web/app/api/admin/recipes/[id]/cover/route"));
  const source = await prisma.videoSource.create({
    data: { sourceType: "LINK", platform: "tiktok", sourceHash: `admin-cover-${process.pid}`, status: "READY" },
  });
  recipeId = (
    await prisma.generatedRecipe.create({
      data: {
        videoSourceId: source.id,
        title: "Soup",
        recipe: { title: "Soup", ingredients: ["1 onion"], instructions: ["Simmer."] },
        coverImageKey: `${source.id}/cover.jpg`,
        visibility: "PUBLIC",
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    })
  ).id;
}, 30_000);

beforeEach(() => {
  state.session = ADMIN;
  state.uploadAttachment.mockReset().mockImplementation(async (itemId: string, name: string) => `${itemId}/${name}`);
  state.deleteAttachment.mockReset().mockResolvedValue(undefined);
});

describe("POST /api/admin/recipes/:id/cover", () => {
  it("is 404 for a non-admin or signed-out caller, and stores nothing", async () => {
    for (const session of [MEMBER, null]) {
      state.session = session;
      const response = await send(recipeId, file(PNG));
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    }
    expect(state.uploadAttachment).not.toHaveBeenCalled();
    expect((await stored()).coverImageKey).toMatch(/\/cover\.jpg$/);
  });

  it("is 404 for an unknown recipe", async () => {
    expect((await send("no-such-recipe", file(PNG))).status).toBe(404);
    expect(state.uploadAttachment).not.toHaveBeenCalled();
  });

  it("refuses a missing or empty image with 400", async () => {
    const missing = await send(recipeId);
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
    expect((await send(recipeId, file(PNG), "photo")).status).toBe(400);
    expect((await send(recipeId, file([]))).status).toBe(400);
    expect(state.uploadAttachment).not.toHaveBeenCalled();
  });

  it("refuses an image over 5 MB with 413", async () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(JPEG);
    const response = await send(recipeId, file(big, "big.jpg", "image/jpeg"));
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { code: "FILE_TOO_LARGE" } });
    expect(state.uploadAttachment).not.toHaveBeenCalled();
  });

  it("refuses a file whose bytes are not JPEG, PNG or WebP, whatever its name and type say", async () => {
    const html = Array.from(new TextEncoder().encode("<html><script>alert(1)</script></html>"));
    const response = await send(recipeId, file(html, "photo.jpg", "image/jpeg"));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "UNSUPPORTED_MEDIA_TYPE" } });
    expect(state.uploadAttachment).not.toHaveBeenCalled();
  });

  it("stores a valid image with the type from its bytes, moves the cover key and updatedAt, and deletes the old blob", async () => {
    const before = await stored();
    // A PNG sent with a misleading name and type is stored as PNG.
    const response = await send(recipeId, file([...PNG, 1, 2, 3], "photo.jpg", "image/jpeg"));
    expect(response.status).toBe(204);

    expect(state.uploadAttachment).toHaveBeenCalledTimes(1);
    const [itemId, name, contentType, data] = state.uploadAttachment.mock.calls[0];
    expect(itemId).toBe(recipeId);
    expect(name).toMatch(/^cover-\d+\.png$/);
    expect(contentType).toBe("image/png");
    expect((data as ArrayBuffer).byteLength).toBe(PNG.length + 3);

    const after = await stored();
    expect(after.coverImageKey).toBe(`${recipeId}/${name}`);
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(state.deleteAttachment).toHaveBeenCalledWith(before.coverImageKey);
  });

  it("answers 503 and keeps the recipe unchanged when storage fails", async () => {
    const before = await stored();
    state.uploadAttachment.mockRejectedValueOnce(new Error("storage down"));
    const response = await send(recipeId, file([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]));
    expect(response.status).toBe(503);
    expect(await stored()).toEqual(before);
  });
});
