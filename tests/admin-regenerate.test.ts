// Admin "Regenerate from video" (docs/specs/recipes/video-recipes.md) on
// PGlite, with the queue and video provider mocked and the worker's steps run
// through the same domain calls the worker makes: admins only (404
// otherwise), the normal recipe.extraction job queued with a fresh download
// URL, the recipe replaced in place (same id, bookmarks renamed, cover kept,
// published again), a failed or empty extraction leaving it unchanged, one
// job at a time, no regeneration for uploads, the shared inspections cap, and
// users unaffected while it runs. Also the Create answer for an unpublished
// recipe: unchanged for non-admins, with the id for admins.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email?: string } } | null,
  enqueue: vi.fn(),
  inspectVideoUrl: vi.fn(),
  getDownloadableVideo: vi.fn(),
  fetchSourceCreatorMetadata: vi.fn(),
}));
vi.mock("../packages/auth/src/auth", () => ({ auth: vi.fn(async () => state.session) }));
vi.mock("../packages/services/src/queue", () => ({ enqueue: state.enqueue }));
vi.mock("../apps/web/lib/inspect-video", () => ({
  inspectVideoUrl: state.inspectVideoUrl,
  getDownloadableVideo: state.getDownloadableVideo,
  fetchSourceCreatorMetadata: state.fetchSourceCreatorMetadata,
}));

type Domain = typeof import("@project/domain");
let domain: Domain;
let prisma: import("@project/db").PrismaClient;
let route: typeof import("../apps/web/app/api/admin/recipes/[id]/regenerate/route");
let jobs: typeof import("../apps/web/app/api/recipes/jobs/route");
let limits: typeof import("../apps/web/lib/rate-limit");

const ADMIN = { user: { id: "regen-admin", email: "chef@example.com" } };
const MEMBER = { user: { id: "regen-member", email: "member@example.com" } };
const OWNER = "regen-owner";
const SAVER = "regen-saver";

const OLD = {
  title: "Cinnamon Rolls",
  servings: 12,
  ingredients: [{ name: "flour", quantity: 4, unit: "cups" }],
  instructions: [{ step: 1, instruction: "Make the dough." }],
  steps: ["Make the dough."],
  tips: [],
};
const NEW = {
  title: "Classic Cinnamon Rolls",
  description: null,
  servings: 12,
  ingredients: [
    { name: "flour", quantity: 4, unit: "cups", section: "Dough" },
    { name: "butter", quantity: "1/2", unit: "cup", section: "Filling" },
    { name: "cream cheese", quantity: 4, unit: "oz", section: "Icing" },
  ],
  instructions: [
    { step: 1, instruction: "Make the dough.", section: "Dough" },
    { step: 1, instruction: "Spread the filling.", section: "Filling" },
    { step: 1, instruction: "Ice the rolls.", section: "Icing" },
  ],
  steps: ["Make the dough.", "Spread the filling.", "Ice the rolls."],
  tips: [],
};

let link: string;
let sourceId: string;
let recipeId: string;

const call = (method: "POST" | "GET", id = recipeId) =>
  route[method](new Request(`http://localhost/api/admin/recipes/${id}/regenerate`, { method }), {
    params: Promise.resolve({ id }),
  });
const read = () => prisma.generatedRecipe.findUniqueOrThrow({ where: { id: recipeId } });
const source = () => prisma.videoSource.findUniqueOrThrow({ where: { id: sourceId } });
const status = async () => (await call("GET")).json();
const submit = (url: string) =>
  jobs.POST(
    new Request("http://localhost/api/recipes/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    }),
  );

// The worker's steps for one job (apps/worker/src/index.ts).
async function workerSucceeds(recipe: unknown = NEW) {
  await domain.markVideoSourceProcessing(sourceId);
  await domain.completeVideoSource(sourceId, { recipe, transcript: "new transcript", model: "summarize" });
}

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  process.env.ADMIN_EMAILS = "chef@example.com";
  delete process.env.DATABASE_URL;
  domain = await import("@project/domain");
  prisma = (await import("@project/db")).prisma;
  route = await import("../apps/web/app/api/admin/recipes/[id]/regenerate/route");
  jobs = await import("../apps/web/app/api/recipes/jobs/route");
  limits = await import("../apps/web/lib/rate-limit");
  for (const id of [OWNER, SAVER, ADMIN.user.id, MEMBER.user.id]) {
    await prisma.user.upsert({ where: { id }, create: { id }, update: {} });
  }
}, 30_000);

let counter = 0;
beforeEach(async () => {
  state.session = ADMIN;
  state.enqueue.mockReset().mockResolvedValue(undefined);
  state.inspectVideoUrl.mockReset().mockImplementation(async () => Response.json({ result: {} }));
  state.getDownloadableVideo.mockReset().mockReturnValue({ url: "https://edge.example/fresh.mp4", description: "caption" });
  state.fetchSourceCreatorMetadata.mockReset().mockResolvedValue({});

  // A made, published recipe with a cover and one bookmark.
  link = `https://www.tiktok.com/@cook/video/${Date.now()}${++counter}`;
  const made = await domain.createOrReuseVideoSource({
    ...(await domain.normalizeVideoUrl(link)),
    requestedById: OWNER,
    accessToken: domain.createVideoAccessToken(),
  });
  sourceId = made.source.id;
  await domain.markVideoSourceProcessing(sourceId);
  recipeId = (
    await domain.completeVideoSource(sourceId, { recipe: OLD, transcript: "old", coverImageKey: "covers/old.jpg" })
  ).id;
  await prisma.savedRecipe.create({
    data: { userId: SAVER, fingerprint: `fp-${counter}`, title: OLD.title, generatedRecipeId: recipeId },
  });
});

describe("who may regenerate", () => {
  it.each([
    ["a non-admin", MEMBER],
    ["a signed-out visitor", null],
  ])("is 404 for %s, POST and GET, with no provider call or job", async (_who, session) => {
    state.session = session;
    for (const method of ["POST", "GET"] as const) {
      const response = await call(method);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: { code: "NOT_FOUND", message: "Not found." } });
    }
    expect(state.inspectVideoUrl).not.toHaveBeenCalled();
    expect(state.enqueue).not.toHaveBeenCalled();
    expect((await source()).status).toBe("READY");
  });

  it("is 404 for an unknown recipe", async () => {
    expect((await call("POST", "missing-recipe-id")).status).toBe(404);
    expect((await call("GET", "missing-recipe-id")).status).toBe(404);
  });

  it("is under the per-IP extraction limit", () => {
    expect(limits.ruleFor("POST", `/api/admin/recipes/${recipeId}/regenerate`)).toBe(limits.EXTRACTION_RULE);
  });
});

describe("a successful regeneration", () => {
  it("queues the normal extraction job with a fresh download URL", async () => {
    const response = await call("POST");
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: "queued" });
    expect(state.inspectVideoUrl).toHaveBeenCalledWith(expect.stringContaining("tiktok.com"));
    expect(state.enqueue).toHaveBeenCalledExactlyOnceWith("recipe.extraction", {
      sourceId,
      downloadUrl: "https://edge.example/fresh.mp4",
      description: "caption",
    });
    expect(await status()).toEqual({ status: "queued", message: null });
    await domain.markVideoSourceProcessing(sourceId);
    expect(await status()).toEqual({ status: "processing", message: null });
  });

  it("replaces the content in place: same id, sections, bookmarks renamed, cover kept", async () => {
    const before = await read();
    await call("POST");
    await workerSucceeds();

    const after = await read();
    expect(after.id).toBe(recipeId);
    expect(after.title).toBe("Classic Cinnamon Rolls");
    expect(after.recipe).toEqual(NEW);
    expect(after.transcript).toBe("new transcript");
    expect(after.coverImageKey).toBe("covers/old.jpg");
    expect(after.visibility).toBe("PUBLIC");
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());

    const bookmark = await prisma.savedRecipe.findFirstOrThrow({ where: { userId: SAVER, generatedRecipeId: recipeId } });
    expect(bookmark).toMatchObject({ generatedRecipeId: recipeId, title: "Classic Cinnamon Rolls" });
    expect((await source()).status).toBe("READY");
    expect(await status()).toEqual({ status: "idle", message: null });
  });

  it("publishes an unpublished recipe again", async () => {
    await domain.unpublishGeneratedRecipe(recipeId);
    expect((await call("POST")).status).toBe(202);
    await workerSucceeds();
    expect((await read()).visibility).toBe("PUBLIC");
    expect((await domain.listPublishedRecipes()).recipes.map((recipe) => recipe.id)).toContain(recipeId);
  });
});

describe("a failed regeneration leaves the recipe unchanged", () => {
  const unchanged = async (before: Awaited<ReturnType<typeof read>>) => {
    const after = await read();
    expect(after).toEqual(before);
    expect((await source()).status).toBe("READY");
  };

  it("when extraction fails: the admin sees the message, users see no error", async () => {
    await domain.unpublishGeneratedRecipe(recipeId);
    const before = await read();
    await call("POST");
    await domain.markVideoSourceProcessing(sourceId);
    await domain.failVideoSource(sourceId, "This video is too long to turn into a recipe.");

    await unchanged(before);
    expect(await status()).toEqual({ status: "failed", message: "This video is too long to turn into a recipe." });
    expect((await source()).errorMessage).toBeNull();
    // A later submission still gets the recipe as already made.
    state.session = MEMBER;
    expect(await (await submit(link)).json()).toMatchObject({ kind: "already_made" });
  });

  it("when the video gives no recipe this time: never cached as not_a_recipe", async () => {
    const before = await read();
    await call("POST");
    await domain.markVideoSourceProcessing(sourceId);
    await domain.markVideoSourceNotARecipe(sourceId, { ingredients: 0, steps: 0, transcript: true });

    await unchanged(before);
    expect((await source()).outcome).not.toBe("not_a_recipe");
    expect(await status()).toMatchObject({ status: "failed" });
  });

  it("when the job goes stale", async () => {
    const before = await read();
    await call("POST");
    await domain.markVideoSourceProcessing(sourceId);
    await prisma.videoSource.update({ where: { id: sourceId }, data: { statusUpdatedAt: new Date(0) } });
    await domain.failStaleVideoSources();
    await unchanged(before);
    expect(await status()).toMatchObject({ status: "failed" });
  });

  it("when the provider lookup fails: nothing queued, nothing changed", async () => {
    const before = await read();
    state.inspectVideoUrl.mockResolvedValue(
      Response.json({ error: { code: "VIDEO_UNAVAILABLE", message: "The video was removed." } }, { status: 404 }),
    );
    const response = await call("POST");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "VIDEO_UNAVAILABLE", message: "The video was removed." } });
    expect(state.enqueue).not.toHaveBeenCalled();
    await unchanged(before);
    expect(await status()).toEqual({ status: "idle", message: null });
  });

  it("when the queue is down: 503 and the recipe unchanged", async () => {
    const before = await read();
    state.enqueue.mockRejectedValue(new Error("queue down"));
    const response = await call("POST");
    expect(response.status).toBe(503);
    await unchanged(before);
    expect(await status()).toMatchObject({ status: "failed" });
  });

  it("then succeeds on the next try", async () => {
    await call("POST");
    await domain.markVideoSourceProcessing(sourceId);
    await domain.failVideoSource(sourceId, "Classroom AI recipe generation failed.");
    expect((await call("POST")).status).toBe(202);
    await workerSucceeds();
    expect((await read()).title).toBe("Classic Cinnamon Rolls");
    expect(await status()).toEqual({ status: "idle", message: null });
  });
});

describe("limits and conflicts", () => {
  it("answers a second press with 409 while the first runs; one job", async () => {
    expect((await call("POST")).status).toBe(202);
    const again = await call("POST");
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({
      error: { code: "CONFLICT", message: "This recipe is already being regenerated." },
    });
    expect(state.enqueue).toHaveBeenCalledTimes(1);
    // The second press is refused before the paid provider lookup.
    expect(state.inspectVideoUrl).toHaveBeenCalledTimes(1);
  });

  it("refuses a recipe made from an uploaded video with 422", async () => {
    await prisma.videoSource.update({
      where: { id: sourceId },
      data: { sourceType: "UPLOAD", platform: null, originalUrl: null, canonicalUrl: null },
    });
    const response = await call("POST");
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: {
        code: "VIDEO_UNAVAILABLE",
        message: "This recipe was made from an uploaded video, which is not kept, so it can't be regenerated.",
      },
    });
    expect(state.inspectVideoUrl).not.toHaveBeenCalled();
    expect((await source()).status).toBe("READY");
  });

  it("shares the admin's daily inspections cap with /api/media/inspect", async () => {
    state.session = { user: { id: "regen-capped-admin", email: "chef@example.com" } };
    for (let i = 0; i < limits.INSPECTIONS_RULE.limit; i++) {
      limits.accountInspections.hit(limits.INSPECTIONS_RULE, "regen-capped-admin");
    }
    const response = await call("POST");
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: { code: "RATE_LIMITED" } });
    expect(state.inspectVideoUrl).not.toHaveBeenCalled();
    expect(state.enqueue).not.toHaveBeenCalled();
  });

  it("does not count toward the new-recipes limit", async () => {
    const before = await domain.countRecentSubmissions(ADMIN.user.id, 24 * 60 * 60 * 1000);
    await call("POST");
    expect(await domain.countRecentSubmissions(ADMIN.user.id, 24 * 60 * 60 * 1000)).toBe(before);
  });
});

describe("users while a regeneration runs", () => {
  it("keep the recipe on Explore, can save it, get it as already made, and cannot cancel the job", async () => {
    await call("POST");
    await domain.markVideoSourceProcessing(sourceId);

    expect((await domain.listPublishedRecipes()).recipes.map((recipe) => recipe.id)).toContain(recipeId);
    expect(await domain.saveGeneratedRecipeForUser(MEMBER.user.id, recipeId)).not.toBeNull();
    state.session = MEMBER;
    expect(await (await submit(link)).json()).toMatchObject({ kind: "already_made", recipe: { id: recipeId } });
    expect(await domain.cancelVideoSource(sourceId, OWNER, null)).toBeNull();
    expect((await source()).status).toBe("PROCESSING");
  });
});

describe("Create answer for an unpublished recipe", () => {
  it("is unchanged for a non-admin: no recipe id", async () => {
    await domain.unpublishGeneratedRecipe(recipeId);
    state.session = MEMBER;
    const response = await submit(link);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(Object.keys(body)).toEqual(["sourceId", "kind", "status", "queued", "accessToken", "available", "recipe"]);
    expect(body).toEqual({
      sourceId,
      kind: "already_made",
      status: "ready",
      queued: false,
      accessToken: body.accessToken,
      available: false,
      recipe: null,
    });
    expect(JSON.stringify(body)).not.toContain(recipeId);
  });

  it("carries adminRecipeId for an admin", async () => {
    await domain.unpublishGeneratedRecipe(recipeId);
    const body = await (await submit(link)).json();
    expect(body).toMatchObject({ available: false, recipe: null, adminRecipeId: recipeId });
  });
});
