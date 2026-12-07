// POST /api/media/inspect: signed-out requests get 401 without a provider
// call, and each account gets RATE_LIMIT_INSPECTIONS provider calls per
// 24 hours (set to 2 here). The provider and URL parsing are mocked.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  process.env.RATE_LIMIT_INSPECTIONS = "2";
  return {
    userId: null as string | null,
    inspectVideoUrl: vi.fn(),
    normalizeVideoUrl: vi.fn(),
  };
});

vi.mock("../packages/auth/src/auth", () => ({
  auth: vi.fn(async () => (state.userId ? { user: { id: state.userId } } : null)),
}));
vi.mock("../apps/web/lib/inspect-video", () => ({
  inspectVideoUrl: state.inspectVideoUrl,
}));
vi.mock("@project/domain", () => ({
  normalizeVideoUrl: state.normalizeVideoUrl,
}));

let post: typeof import("../apps/web/app/api/media/inspect/route").POST;

beforeAll(async () => {
  ({ POST: post } = await import("../apps/web/app/api/media/inspect/route"));
});

beforeEach(() => {
  state.userId = null;
  state.inspectVideoUrl.mockReset();
  state.inspectVideoUrl.mockImplementation(async () =>
    Response.json({ platform: "tiktok", result: { title: "Video" } }),
  );
  state.normalizeVideoUrl.mockReset();
  state.normalizeVideoUrl.mockImplementation(async (url: string) => {
    if (!url.includes("tiktok.com")) throw new Error("Only TikTok video links are supported.");
    return { canonicalUrl: url };
  });
});

function inspect(url = "https://www.tiktok.com/@cook/video/7350000000000000001") {
  return post(
    new Request("http://localhost/api/media/inspect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    }),
  );
}

describe("POST /api/media/inspect", () => {
  it("returns 401 to a signed-out request and never calls the provider", async () => {
    const response = await inspect();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: "UNAUTHENTICATED", message: "Authentication required." },
    });
    expect(state.inspectVideoUrl).not.toHaveBeenCalled();
  });

  it("caps provider calls per account per day; other accounts are unaffected", async () => {
    state.userId = "inspect-capped-user";
    expect((await inspect()).status).toBe(200);
    expect((await inspect()).status).toBe(200);

    const blocked = await inspect();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(3600);
    expect(await blocked.json()).toMatchObject({ error: { code: "RATE_LIMITED" } });
    expect(state.inspectVideoUrl).toHaveBeenCalledTimes(2);

    state.userId = "inspect-other-user";
    expect((await inspect()).status).toBe(200);
    expect(state.inspectVideoUrl).toHaveBeenCalledTimes(3);
  });

  it("does not count a request rejected before the provider call", async () => {
    state.userId = "inspect-invalid-user";
    for (let index = 0; index < 3; index += 1) {
      expect((await inspect("https://example.com/video")).status).toBe(400);
    }
    expect(state.inspectVideoUrl).not.toHaveBeenCalled();
    expect((await inspect()).status).toBe(200);
  });
});
