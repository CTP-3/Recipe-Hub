// "Not a recipe" end to end on in-memory PGlite: a job whose video had no
// recipe ends as status not_a_recipe with its counts and no stored recipe,
// and the save path refuses a non-recipe with NOT_A_RECIPE without writing
// anything; a non-recipe is never published, and submitting the same video
// again returns the stored result without reprocessing.
import { beforeAll, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "not-recipe-owner" as string | null }));
vi.mock("../packages/auth/src/auth", () => ({
  auth: vi.fn(async () => (session.userId ? { user: { id: session.userId } } : null)),
}));

type Domain = typeof import("@project/domain");
let domain: Domain;
let prisma: typeof import("@project/db").prisma;
let getStatus: typeof import("../apps/web/app/api/recipes/jobs/[sourceId]/route").GET;
let saveRoute: typeof import("../apps/web/app/api/recipes/saved/route").POST;
const ownerId = "not-recipe-owner";

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  domain = await import("@project/domain");
  prisma = (await import("@project/db")).prisma;
  ({ GET: getStatus } = await import("../apps/web/app/api/recipes/jobs/[sourceId]/route"));
  ({ POST: saveRoute } = await import("../apps/web/app/api/recipes/saved/route"));
  await prisma.user.create({ data: { id: ownerId } });
}, 30_000);

// A link job owned by the test user, already claimed by the worker.
async function linkJob(videoId: string) {
  const info = await domain.normalizeVideoUrl(`https://www.tiktok.com/@cook/video/${videoId}`);
  const job = await domain.createOrReuseVideoSource({
    ...info,
    sourceType: "LINK",
    requestedById: ownerId,
    accessToken: domain.createVideoAccessToken(),
  });
  await domain.markVideoSourceProcessing(job.source.id);
  return job.source.id;
}

const post = (url: string, body: unknown) =>
  new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("not a recipe", () => {
  it("ends the job as not_a_recipe with counts and stores no recipe", async () => {
    const sourceId = await linkJob("7000000000000000001");
    await expect(
      domain.markVideoSourceNotARecipe(sourceId, { ingredients: 0, steps: 0, transcript: true }),
    ).resolves.toBe("not_a_recipe");

    const response = await getStatus(new Request(`http://localhost/api/recipes/jobs/${sourceId}`), {
      params: Promise.resolve({ sourceId }),
    });
    const body = await response.json();
    expect(body).toMatchObject({
      status: "not_a_recipe",
      notARecipe: { ingredients: 0, steps: 0, transcript: true },
      error: null,
      recipe: null,
    });
    await expect(prisma.generatedRecipe.count({ where: { videoSourceId: sourceId } })).resolves.toBe(0);

    // Another user submits the same video: the stored judgement, no new work.
    const info = await domain.normalizeVideoUrl("https://www.tiktok.com/@other/video/7000000000000000001?is_from_webapp=1");
    const again = await domain.createOrReuseVideoSource({
      ...info,
      sourceType: "LINK",
      requestedById: null,
      accessToken: domain.createVideoAccessToken(),
    });
    expect(again).toMatchObject({ kind: "not_a_recipe", shouldQueue: false });
    expect(again.source.id).toBe(sourceId);
  });

  it("refuses to save a payload with no ingredients or no steps, and stores nothing", async () => {
    const before = await prisma.savedRecipe.count();
    for (const recipe of [
      { title: "Chat", ingredients: [], instructions: ["Say hello."] },
      { title: "Haul", ingredients: ["eggs"], instructions: [] },
    ]) {
      const response = await saveRoute(post("http://localhost/api/recipes/saved", { recipe }));
      expect(response.status).toBe(422);
      expect((await response.json()).error.code).toBe("NOT_A_RECIPE");
    }
    await expect(prisma.savedRecipe.count()).resolves.toBe(before);
  });

  it("never publishes, and refuses to save, a stored recipe that is not a recipe", async () => {
    const sourceId = await linkJob("7000000000000000002");
    // An older row stored before the rule existed.
    const generated = await domain.completeVideoSource(sourceId, {
      recipe: { title: "Vlog", ingredients: [], instructions: [] },
    });

    const saved = await saveRoute(post("http://localhost/api/recipes/saved", { generatedRecipeId: generated.id }));
    expect(saved.status).toBe(422);
    expect((await saved.json()).error.code).toBe("NOT_A_RECIPE");
    await expect(prisma.savedRecipe.count({ where: { generatedRecipeId: generated.id } })).resolves.toBe(0);

    await expect(prisma.generatedRecipe.findUnique({ where: { id: generated.id } })).resolves.toMatchObject({
      visibility: "PRIVATE",
    });
  });

  it("still saves a real recipe", async () => {
    const response = await saveRoute(
      post("http://localhost/api/recipes/saved", {
        recipe: { title: "Toast", ingredients: ["1 slice bread"], instructions: ["Toast it."] },
      }),
    );
    expect(response.status).toBe(201);
  });
});
