// Video recipe domain logic: URL normalisation and dedup identities (one
// source per video for everyone), automatic publishing, admin unpublishing,
// bookmarking, and completing or failing jobs. Runs against an in-memory PGlite database.

import { beforeAll, describe, expect, it, vi } from "vitest";

type VideoRecipeDomain = typeof import("@project/domain");
type PrismaClient = import("@project/db").PrismaClient;

let domain: VideoRecipeDomain;
let prisma: PrismaClient;
const ownerId = "video-recipe-owner";
const otherUserId = "video-recipe-other";

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  domain = await import("@project/domain");
  const db = await import("@project/db");
  prisma = db.prisma;
  await prisma.user.create({ data: { id: ownerId } });
  await prisma.user.create({ data: { id: otherUserId } });
}, 30_000);

describe("video source identities", () => {
  it("normalizes equivalent YouTube links and ignores tracking parameters", async () => {
    const watch = await domain.normalizeVideoUrl(
      "https://www.youtube.com/watch?v=abcdefghijk&utm_source=test",
    );
    const short = await domain.normalizeVideoUrl(
      "https://youtu.be/abcdefghijk?t=42",
    );

    expect(watch.canonicalUrl).toBe("https://www.youtube.com/watch?v=abcdefghijk");
    expect(short.sourceHash).toBe(watch.sourceHash);
    expect(short.videoId).toBe("abcdefghijk");
  });

  it("normalizes platform IDs for TikTok and Instagram", async () => {
    const tiktok = await domain.normalizeVideoUrl(
      "https://www.tiktok.com/@chef/video/123456789?is_from_webapp=1",
    );
    const tiktokCanonical = await domain.normalizeVideoUrl(
      "https://www.tiktok.com/video/123456789",
    );
    const instagram = await domain.normalizeVideoUrl(
      "https://www.instagram.com/reel/AbC123/?igsh=tracking",
    );

    expect(tiktok.sourceHash).toBe(tiktokCanonical.sourceHash);
    expect(tiktok.canonicalUrl).toBe(
      "https://www.tiktok.com/@chef/video/123456789",
    );
    expect(instagram.canonicalUrl).toBe("https://www.instagram.com/p/AbC123/");
  });

  it("resolves TikTok short links only through an allowed HTTPS redirect", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: {
          location: "https://www.tiktok.com/@cook/video/123456789?tracking=1",
        },
      }),
    );
    vi.stubGlobal("fetch", fetch);
    try {
      const source = await domain.normalizeVideoUrl("https://vm.tiktok.com/short/");
      expect(source.videoId).toBe("123456789");
      expect(fetch).toHaveBeenCalledOnce();

      fetch.mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: {
            location: "https://www.tiktok.com/@cook/video/987654321?tracking=1",
          },
        }),
      );
      const tiktokComShort = await domain.normalizeVideoUrl(
        "https://www.tiktok.com/t/AbCdEf/",
      );
      expect(tiktokComShort.videoId).toBe("987654321");
      expect(tiktokComShort.canonicalUrl).toBe(
        "https://www.tiktok.com/@cook/video/987654321",
      );
      const canonicalTiktok = await domain.normalizeVideoUrl(
        "https://www.tiktok.com/@cook/video/987654321",
      );
      expect(tiktokComShort.sourceHash).toBe(canonicalTiktok.sourceHash);

      fetch.mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://example.com/redirect" },
        }),
      );
      await expect(
        domain.normalizeVideoUrl("https://vt.tiktok.com/short/"),
      ).rejects.toThrow("resolved to an unsupported host");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps uploaded-content hashes in a distinct identity namespace", async () => {
    const first = domain.hashUploadedVideo(new TextEncoder().encode("video one"));
    const repeated = domain.hashUploadedVideo(new TextEncoder().encode("video one"));
    const changed = domain.hashUploadedVideo(new TextEncoder().encode("video two"));
    const link = await domain.normalizeVideoUrl(
      "https://youtu.be/abcdefghijk",
    );

    expect(first).toBe(repeated);
    expect(first).not.toBe(changed);
    expect(first).not.toBe(link.sourceHash);
  });

  it("reuses a source when a concurrent insert reports a Prisma P2002 code", async () => {
    const sourceInfo = await domain.normalizeVideoUrl(
      "https://youtu.be/qwertyuiop1",
    );
    const input = {
      ...sourceInfo,
      requestedById: ownerId,
      accessToken: domain.createVideoAccessToken(),
    };
    const created = await domain.createOrReuseVideoSource(input);
    const createSpy = vi
      .spyOn(prisma.videoSource, "create")
      .mockRejectedValueOnce(
        Object.assign(new Error("Unique constraint"), { code: "P2002" }),
      );

    try {
      const reused = await domain.createOrReuseVideoSource(input);
      expect(reused.source.id).toBe(created.source.id);
      expect(reused.shouldQueue).toBe(false);
    } finally {
      createSpy.mockRestore();
    }
  });

  it("rejects unsupported hosts and malformed video identifiers", async () => {
    await expect(domain.normalizeVideoUrl("https://example.com/video")).rejects.toThrow();
    await expect(domain.normalizeVideoUrl("https://youtube.com/watch?v=bad")).rejects.toThrow();
    await expect(
      domain.normalizeVideoUrl("https://www.tiktok.com/@chef/video/not-a-number"),
    ).rejects.toThrow();
    await expect(
      domain.normalizeVideoUrl("https://www.tiktok.com/video/123abc"),
    ).rejects.toThrow();
  });
});

describe("persisted video recipes", () => {
  const realRecipe = (title: string) => ({
    title,
    ingredients: [{ item: "beef", quantity: 1, unit: "lb", estimated: false }],
    instructions: ["Bake until cooked."],
  });

  it("publishes a valid recipe as soon as it is made, and saves without duplicating", async () => {
    const sourceInfo = await domain.normalizeVideoUrl(
      "https://www.tiktok.com/@originalcook/video/7480001234567890123",
    );
    const accessToken = domain.createVideoAccessToken();
    const source = await domain.createOrReuseVideoSource({ ...sourceInfo, requestedById: null, accessToken });
    expect(source).toMatchObject({ kind: "queued", shouldQueue: true });
    await domain.updateVideoSourceAttribution(source.source.id, {
      sourcePlatform: "tiktok",
      sourceVideoUrl: sourceInfo.canonicalUrl,
      sourceVideoId: sourceInfo.videoId,
      sourceCreatorUsername: "originalcook",
      sourceCreatorName: "Original Cook",
      sourceCreatorProfileUrl: "https://www.tiktok.com/@originalcook",
    });
    await domain.markVideoSourceProcessing(source.source.id);
    const generated = await domain.completeVideoSource(source.source.id, {
      recipe: realRecipe("Jamaican Meatloaf"),
      coverImageKey: `${source.source.id}/cover.jpg`,
    });
    expect(generated.visibility).toBe("PUBLIC");

    // Public: anyone can read it, and it is on Explore.
    await expect(domain.getGeneratedRecipeForUser(generated.id, null)).resolves.toMatchObject({
      coverImageKey: `${source.source.id}/cover.jpg`,
    });
    await expect(domain.listPublishedRecipes()).resolves.toMatchObject({
      recipes: expect.arrayContaining([expect.objectContaining({ id: generated.id })]),
    });

    const saved = await domain.saveGeneratedRecipeForUser(ownerId, generated.id, accessToken);
    const duplicate = await domain.saveGeneratedRecipeForUser(ownerId, generated.id, accessToken);
    expect(duplicate?.id).toBe(saved?.id);
    await expect(domain.getSavedRecipeForUser(ownerId, saved!.id)).resolves.toMatchObject({
      generatedRecipe: {
        id: generated.id,
        videoSource: { sourceCreatorUsername: "originalcook", sourceVideoUrl: sourceInfo.canonicalUrl },
      },
    });
    // Saving never changes the shared recipe.
    await expect(prisma.generatedRecipe.findUnique({ where: { id: generated.id } })).resolves.toMatchObject({
      title: "Jamaican Meatloaf",
      visibility: "PUBLIC",
    });
    const otherUserBookmark = await domain.saveGeneratedRecipeForUser(otherUserId, generated.id);
    expect(otherUserBookmark?.id).toBeTruthy();
  });

  it("only backfills missing TikTok creator fields and preserves completed attribution", async () => {
    const sourceInfo = await domain.normalizeVideoUrl(
      "https://www.tiktok.com/@recipechef/video/1234567899876543210",
    );
    const source = await domain.createOrReuseVideoSource({
      ...sourceInfo,
      requestedById: ownerId,
      accessToken: domain.createVideoAccessToken(),
    });

    await expect(domain.listTikTokSourcesMissingAttribution()).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: source.source.id })]),
    );
    await domain.updateVideoSourceAttribution(source.source.id, {
      sourcePlatform: "tiktok",
      sourceVideoUrl: sourceInfo.canonicalUrl,
      sourceVideoId: sourceInfo.videoId,
      sourceCreatorUsername: "recipechef",
      sourceCreatorName: "Recipe Chef",
      sourceCreatorProfileUrl: "https://www.tiktok.com/@recipechef",
    });
    const remaining = await domain.listTikTokSourcesMissingAttribution();
    expect(remaining.some((item) => item.id === source.source.id)).toBe(false);
  });

  it("keeps one source per video for everyone: attach while running, already made when ready", async () => {
    const source = await domain.normalizeVideoUrl("https://youtu.be/abcdefghijk");
    const input = { ...source, requestedById: ownerId, accessToken: domain.createVideoAccessToken() };
    const [first, concurrent] = await Promise.all([
      domain.createOrReuseVideoSource(input),
      domain.createOrReuseVideoSource(input),
    ]);
    expect(first.source.id).toBe(concurrent.source.id);
    expect([first.shouldQueue, concurrent.shouldQueue].filter(Boolean)).toHaveLength(1);
    await domain.updateVideoSourceAttribution(first.source.id, {
      sourcePlatform: "youtube",
      sourceVideoUrl: "https://www.youtube.com/watch?v=abcdefghijk",
      sourceVideoId: "abcdefghijk",
      sourceCreatorUsername: "originalchef",
      sourceCreatorName: "Original Chef",
      sourceCreatorProfileUrl: "https://www.youtube.com/@originalchef",
    });

    // Another user while it is queued: attached to the same job.
    const otherInput = { ...source, requestedById: otherUserId, accessToken: domain.createVideoAccessToken() };
    const attached = await domain.createOrReuseVideoSource(otherInput);
    expect(attached).toMatchObject({ kind: "in_progress", shouldQueue: false });
    expect(attached.source.id).toBe(first.source.id);
    await expect(domain.getVideoRecipeJob(first.source.id, otherUserId, null)).resolves.toMatchObject({
      id: first.source.id,
    });

    await domain.markVideoSourceProcessing(first.source.id);
    const generated = await domain.completeVideoSource(first.source.id, {
      recipe: {
        title: "Test video recipe",
        ingredients: [{ item: "Salmon", quantity: 2, unit: "fillets", estimated: true, said: "some salmon" }],
        instructions: ["Bake until done."],
      },
      transcript: "Use some salmon.",
      model: "summarize",
    });

    // The same video by its long form with tracking, from a guest: already made.
    const longForm = await domain.normalizeVideoUrl("https://www.youtube.com/watch?v=abcdefghijk&si=tracking");
    const cached = await domain.createOrReuseVideoSource({
      ...longForm,
      requestedById: null,
      accessToken: domain.createVideoAccessToken(),
    });
    expect(cached).toMatchObject({ kind: "already_made", shouldQueue: false });
    expect(cached.source.generatedRecipe?.id).toBe(generated.id);
    expect(cached.source).toMatchObject({ sourceCreatorUsername: "originalchef" });
    await expect(prisma.videoSource.count({ where: { videoId: "abcdefghijk" } })).resolves.toBe(1);
  });

  it("retries a source that failed for a transient reason, once", async () => {
    const sourceInfo = await domain.normalizeVideoUrl("https://youtu.be/abcdefghi99");
    const token = domain.createVideoAccessToken();
    const first = await domain.createOrReuseVideoSource({ ...sourceInfo, requestedById: ownerId, accessToken: token });
    await domain.markVideoSourceProcessing(first.source.id);
    await domain.failVideoSource(first.source.id, "Temporary failure.");

    const retried = await domain.createOrReuseVideoSource({
      ...sourceInfo,
      requestedById: otherUserId,
      accessToken: domain.createVideoAccessToken(),
    });
    const duplicateRetry = await domain.createOrReuseVideoSource({
      ...sourceInfo,
      requestedById: otherUserId,
      accessToken: domain.createVideoAccessToken(),
    });
    expect(retried).toMatchObject({ kind: "queued", shouldQueue: true });
    expect(retried.source.id).toBe(first.source.id);
    expect(duplicateRetry).toMatchObject({ kind: "in_progress", shouldQueue: false });
    expect(duplicateRetry.source.id).toBe(first.source.id);
  });

  it("publishes uploads too and dedupes them by file bytes", async () => {
    const upload = (bytes: string, requestedById: string | null) =>
      domain.createOrReuseVideoSource({
        sourceType: "UPLOAD",
        platform: null,
        originalUrl: null,
        canonicalUrl: null,
        videoId: null,
        sourceHash: domain.hashUploadedVideo(new TextEncoder().encode(bytes)),
        requestedById,
        accessToken: domain.createVideoAccessToken(),
      });
    const source = await upload("upload fixture", ownerId);
    await domain.markVideoSourceProcessing(source.source.id);
    const recipe = await domain.completeVideoSource(source.source.id, { recipe: realRecipe("Uploaded stew") });
    expect(recipe.visibility).toBe("PUBLIC");

    const same = await upload("upload fixture", otherUserId);
    expect(same).toMatchObject({ kind: "already_made", shouldQueue: false });
    expect(same.source.id).toBe(source.source.id);
    const different = await upload("another file", otherUserId);
    expect(different).toMatchObject({ kind: "queued", shouldQueue: true });
  });

  it("lets an admin unpublish: gone from Explore and the public, kept for savers, still already made", async () => {
    const sourceInfo = await domain.normalizeVideoUrl("https://youtu.be/zyxwvutsrq1");
    const source = await domain.createOrReuseVideoSource({
      ...sourceInfo,
      requestedById: ownerId,
      accessToken: domain.createVideoAccessToken(),
    });
    await domain.markVideoSourceProcessing(source.source.id);
    const recipe = await domain.completeVideoSource(source.source.id, { recipe: realRecipe("Taken down") });
    await domain.saveGeneratedRecipeForUser(otherUserId, recipe.id);

    await expect(domain.unpublishGeneratedRecipe(recipe.id)).resolves.toBe(true);
    await expect(domain.unpublishGeneratedRecipe("missing")).resolves.toBe(false);
    const { recipes } = await domain.listPublishedRecipes(undefined, 100);
    expect(recipes.some((item) => item.id === recipe.id)).toBe(false);
    await expect(domain.getGeneratedRecipeForUser(recipe.id, null)).resolves.toBeNull();
    await expect(domain.getGeneratedRecipeForUser(recipe.id, otherUserId)).resolves.toMatchObject({ id: recipe.id });

    const again = await domain.createOrReuseVideoSource({
      ...sourceInfo,
      requestedById: null,
      accessToken: domain.createVideoAccessToken(),
    });
    expect(again).toMatchObject({ kind: "already_made", shouldQueue: false });
    // A stranger polling the job does not get the unpublished recipe.
    await expect(domain.getVideoRecipeJob(source.source.id, null, null)).resolves.toMatchObject({
      generatedRecipe: null,
      unpublished: true,
    });
  });
});
