// POST /api/recipes/jobs and GET /api/recipes/jobs/:sourceId end to end:
// links and uploads, one shared job per video (already made, attach to a
// running job), the new-recipes limit, guest access tokens, and safe error
// messages. Runs on in-memory PGlite with the queue and video provider
// mocked.

import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { LINK_VIDEO_TOO_LARGE_MESSAGE } from "../packages/services/src/recipe-extraction";

const routeState = vi.hoisted(() => ({
  userId: `video-job-requester-${process.pid}` as string | null,
  enqueue: vi.fn(),
  inspectVideoUrl: vi.fn(),
  getDownloadableVideo: vi.fn(),
  fetchSourceCreatorMetadata: vi.fn(),
}));

vi.mock("../packages/auth/src/auth", () => ({
  auth: vi.fn(async () =>
    routeState.userId ? { user: { id: routeState.userId } } : null,
  ),
}));
vi.mock("../packages/services/src/queue", () => ({
  enqueue: routeState.enqueue,
}));
vi.mock("../apps/web/lib/inspect-video", () => ({
  inspectVideoUrl: routeState.inspectVideoUrl,
  getDownloadableVideo: routeState.getDownloadableVideo,
  fetchSourceCreatorMetadata: routeState.fetchSourceCreatorMetadata,
}));

type VideoRecipeDomain = typeof import("@project/domain");
type PrismaClient = import("@project/db").PrismaClient;

let domain: VideoRecipeDomain;
let prisma: PrismaClient;
let post: typeof import("../apps/web/app/api/recipes/jobs/route").POST;
let getStatus: typeof import("../apps/web/app/api/recipes/jobs/[sourceId]/route").GET;
const ownerId = "video-job-private-owner";
const requesterId = `video-job-requester-${process.pid}`;

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  domain = await import("@project/domain");
  ({ POST: post } = await import("../apps/web/app/api/recipes/jobs/route"));
  ({ GET: getStatus } = await import(
    "../apps/web/app/api/recipes/jobs/[sourceId]/route"
  ));
  const db = await import("@project/db");
  prisma = db.prisma;
  await prisma.user.upsert({
    where: { id: ownerId },
    create: { id: ownerId },
    update: {},
  });
  await prisma.user.upsert({
    where: { id: requesterId },
    create: { id: requesterId },
    update: {},
  });
}, 30_000);

beforeEach(() => {
  routeState.userId = requesterId;
  routeState.enqueue.mockReset().mockResolvedValue(undefined);
  routeState.inspectVideoUrl
    .mockReset()
    .mockResolvedValue(Response.json({ result: {} }));
  routeState.getDownloadableVideo
    .mockReset()
    .mockReturnValue({
      url: "https://edge-api-v3.smvd.xyz/rproxy/video",
      description: "video",
    });
  routeState.fetchSourceCreatorMetadata.mockReset().mockImplementation(
    async (url: string) => ({
      sourcePlatform: "tiktok",
      sourceVideoUrl: url,
      sourceVideoId: url.match(/\/video\/(\d+)/)?.[1] ?? "",
      sourceCreatorUsername: "cook",
      sourceCreatorName: "Cook",
      sourceCreatorProfileUrl: "https://www.tiktok.com/@cook",
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/recipes/jobs", () => {
  it.each([
    "https://www.youtube.com/watch?v=abcdefghijk",
    "https://www.instagram.com/reel/AbC123/",
    "https://example.com/@cook/video/123",
    "http://127.0.0.1:5433/",
    "https://169.254.169.254/latest/meta-data/",
    "https://tiktok.com.evil.example/@a/video/1",
  ])("accepts TikTok links only (%s is refused, nothing queued)", async (url) => {
    const response = await post(
      new Request("http://localhost/api/recipes/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "UNSUPPORTED_URL", message: "Only TikTok video links are supported." },
    });
    expect(routeState.inspectVideoUrl).not.toHaveBeenCalled();
    expect(routeState.enqueue).not.toHaveBeenCalled();
  });

  const submitUrl = (url: string, headers: Record<string, string> = {}) =>
    post(
      new Request("http://localhost/api/recipes/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ url }),
      }),
    );

  it("answers a video someone already made as already_made, without inspecting or queueing", async () => {
    const sourceInfo = await domain.normalizeVideoUrl(
      `https://www.tiktok.com/@cook/video/${Date.now()}${process.pid}`,
    );
    const made = await domain.createOrReuseVideoSource({
      ...sourceInfo,
      requestedById: ownerId,
      accessToken: domain.createVideoAccessToken(),
    });
    await domain.markVideoSourceProcessing(made.source.id);
    const recipe = await domain.completeVideoSource(made.source.id, {
      recipe: { title: "Shared recipe", ingredients: ["1 egg"], instructions: ["Cook."] },
    });

    for (const userId of [requesterId, null]) {
      routeState.userId = userId;
      const response = await submitUrl(`${sourceInfo.originalUrl}?is_from_webapp=1&sender_device=pc`);
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body).toMatchObject({
        kind: "already_made",
        sourceId: made.source.id,
        status: "ready",
        recipe: { id: recipe.id, visibility: "public" },
      });
    }
    expect(routeState.inspectVideoUrl).not.toHaveBeenCalled();
    expect(routeState.enqueue).not.toHaveBeenCalled();
  });

  it("attaches a second user to a job already in progress", async () => {
    const sourceInfo = await domain.normalizeVideoUrl(
      `https://www.tiktok.com/@cook/video/${Date.now()}${process.pid}77`,
    );
    const running = await domain.createOrReuseVideoSource({
      ...sourceInfo,
      requestedById: ownerId,
      accessToken: domain.createVideoAccessToken(),
    });
    await domain.markVideoSourceProcessing(running.source.id);
    routeState.userId = null;

    const response = await submitUrl(sourceInfo.originalUrl);
    const body = await response.json();
    expect(response.status).toBe(202);
    expect(body).toMatchObject({ kind: "in_progress", sourceId: running.source.id, status: "processing" });
    expect(routeState.enqueue).not.toHaveBeenCalled();

    // The attached guest can poll the shared job.
    const status = await getStatus(new Request(`http://localhost/api/recipes/jobs/${running.source.id}`), {
      params: Promise.resolve({ sourceId: running.source.id }),
    });
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ status: "processing", available: true });
  });

  it("limits new recipes per account per day, but still answers known videos", async () => {
    const limitedUser = `video-job-limited-${process.pid}`;
    await prisma.user.upsert({ where: { id: limitedUser }, create: { id: limitedUser }, update: {} });
    const base = `${Date.now()}${process.pid}`;
    for (let index = 0; index < 20; index += 1) {
      const info = await domain.normalizeVideoUrl(`https://www.tiktok.com/@cook/video/${base}${String(index).padStart(2, "0")}`);
      await domain.createOrReuseVideoSource({ ...info, requestedById: limitedUser, accessToken: domain.createVideoAccessToken() });
    }
    routeState.userId = limitedUser;
    const blocked = await submitUrl(`https://www.tiktok.com/@cook/video/${base}99`);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    expect(await blocked.json()).toMatchObject({ error: { code: "RATE_LIMITED" } });

    const known = await submitUrl(`https://www.tiktok.com/@cook/video/${base}00`);
    expect(known.status).toBe(202);
    expect(await known.json()).toMatchObject({ kind: "in_progress" });
  });

  it("returns an explicit unavailable-video error instead of a recipe-not-found error", async () => {
    const sourceInfo = await domain.normalizeVideoUrl(
      `https://www.tiktok.com/@cook/video/${Date.now()}${process.pid}88`,
    );
    routeState.inspectVideoUrl.mockResolvedValue(
      Response.json(
        {
          error: {
            code: "VIDEO_UNAVAILABLE",
            message:
              "The video is unavailable from the source platform. Confirm the link is public and try again.",
          },
        },
        { status: 404 },
      ),
    );

    const response = await post(
      new Request("http://localhost/api/recipes/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: sourceInfo.originalUrl }),
      }),
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        code: "VIDEO_UNAVAILABLE",
        message:
          "The video is unavailable from the source platform. Confirm the link is public and try again.",
      },
    });
    expect(routeState.enqueue).not.toHaveBeenCalled();
  });

  it("resolves TikTok share links before inspecting and queuing them", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: {
          location:
            "https://www.tiktok.com/@cook/video/1234567899876543210?share=1",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await post(
      new Request("http://localhost/api/recipes/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://www.tiktok.com/t/ShareCode/" }),
      }),
    );
    const body: unknown = await response.json();

    expect(response.status).toBe(202);
    expect(body).toMatchObject({ status: "queued", queued: true });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(routeState.inspectVideoUrl).toHaveBeenCalledWith(
      "https://www.tiktok.com/@cook/video/1234567899876543210",
    );
  });

  describe("GET /api/recipes/jobs/[sourceId]", () => {
    it("shows the supported maximum when a linked video exceeds the download limit", async () => {
      const sourceInfo = await domain.normalizeVideoUrl(
        `https://www.tiktok.com/@cook/video/${Date.now()}${process.pid}99`,
      );
      const job = await domain.createOrReuseVideoSource({
        ...sourceInfo,
        requestedById: requesterId,
        accessToken: domain.createVideoAccessToken(),
      });
      await domain.failVideoSource(job.source.id, LINK_VIDEO_TOO_LARGE_MESSAGE);

      const response = await getStatus(
        new Request("http://localhost/api/recipes/jobs/status"),
        { params: Promise.resolve({ sourceId: job.source.id }) },
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        status: "failed",
        error: LINK_VIDEO_TOO_LARGE_MESSAGE,
      });
    });

    it("shows a safe extraction-service failure reason", async () => {
      const sourceInfo = await domain.normalizeVideoUrl(
        `https://www.tiktok.com/@cook/video/${Date.now()}${process.pid}98`,
      );
      const job = await domain.createOrReuseVideoSource({
        ...sourceInfo,
        requestedById: requesterId,
        accessToken: domain.createVideoAccessToken(),
      });
      await domain.failVideoSource(job.source.id, "Panoscribe API request failed.");

      const response = await getStatus(
        new Request("http://localhost/api/recipes/jobs/status"),
        { params: Promise.resolve({ sourceId: job.source.id }) },
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        status: "failed",
        error: "Panoscribe API request failed.",
      });
    });

    it("does not expose unexpected internal failure details", async () => {
      const sourceInfo = await domain.normalizeVideoUrl(
        `https://www.tiktok.com/@cook/video/${Date.now()}${process.pid}97`,
      );
      const job = await domain.createOrReuseVideoSource({
        ...sourceInfo,
        requestedById: requesterId,
        accessToken: domain.createVideoAccessToken(),
      });
      await domain.failVideoSource(job.source.id, "/private/path/to/video.mp4");

      const response = await getStatus(
        new Request("http://localhost/api/recipes/jobs/status"),
        { params: Promise.resolve({ sourceId: job.source.id }) },
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        status: "failed",
        error: "Recipe extraction failed. Retry the extraction.",
      });
    });
  });
});
