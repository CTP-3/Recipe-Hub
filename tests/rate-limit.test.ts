// Per-IP rate limits applied by apps/web/middleware.ts.
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  API_RULE,
  EXTRACTION_RULE,
  RateLimiter,
  SIGNIN_RULE,
  clientIp,
  ruleFor,
} from "../apps/web/lib/rate-limit";
import { middleware } from "../apps/web/middleware";

describe("ruleFor", () => {
  it("puts extraction starts under the strict rule", () => {
    expect(ruleFor("POST", "/api/recipes/jobs")).toBe(EXTRACTION_RULE);
    expect(ruleFor("POST", "/api/recipes/jobs/abc/regenerate")).toBe(API_RULE); // route removed
    expect(ruleFor("POST", "/api/recipes/extract")).toBe(API_RULE); // route removed
    expect(ruleFor("POST", "/api/recipes/extract-link")).toBe(API_RULE); // route removed
    expect(ruleFor("POST", "/api/media/inspect")).toBe(EXTRACTION_RULE);
  });
  it("puts sign-in and OAuth callbacks under the sign-in rule, not the session poll", () => {
    expect(ruleFor("POST", "/api/auth/signin/google")).toBe(SIGNIN_RULE);
    expect(ruleFor("GET", "/api/auth/signin")).toBe(SIGNIN_RULE);
    expect(ruleFor("GET", "/api/auth/callback/google")).toBe(SIGNIN_RULE);
    expect(ruleFor("GET", "/api/auth/session")).toBe(API_RULE);
    expect(ruleFor("GET", "/api/auth/signinx")).toBe(API_RULE);
  });
  it("uses the general rule for other API calls and none for pages or health", () => {
    expect(ruleFor("GET", "/api/recipes/jobs/abc")).toBe(API_RULE);
    expect(ruleFor("POST", "/api/recipes/jobs/abc/cancel")).toBe(API_RULE);
    expect(ruleFor("GET", "/api/health")).toBeNull();
    expect(ruleFor("GET", "/cookbook")).toBeNull();
  });
});

describe("RateLimiter", () => {
  const rule = { name: "t", limit: 2, windowMs: 1000 };
  it("allows up to the limit per IP, then refuses until the window ends", () => {
    const limiter = new RateLimiter();
    expect(limiter.hit(rule, "1.1.1.1", 0).ok).toBe(true);
    expect(limiter.hit(rule, "1.1.1.1", 10).ok).toBe(true);
    expect(limiter.hit(rule, "1.1.1.1", 20)).toEqual({ ok: false, retryAfter: 1 });
    expect(limiter.hit(rule, "2.2.2.2", 20).ok).toBe(true);
    expect(limiter.hit(rule, "1.1.1.1", 1000).ok).toBe(true);
  });
  it("stays bounded in memory", () => {
    const limiter = new RateLimiter(3);
    for (let i = 0; i < 10; i++) limiter.hit(rule, `ip${i}`, 0);
    expect((limiter as unknown as { windows: Map<string, unknown> }).windows.size).toBeLessThanOrEqual(3);
  });
});

describe("clientIp", () => {
  it("prefers the proxy's X-Real-IP", () => {
    expect(clientIp(new Headers({ "x-real-ip": "9.9.9.9", "x-forwarded-for": "1.2.3.4" }))).toBe("9.9.9.9");
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});

describe("middleware", () => {
  it("returns 429 in the standard error shape once an IP starts too many extractions", async () => {
    const request = () =>
      new NextRequest("http://localhost/api/recipes/jobs", { method: "POST", headers: { "x-real-ip": "7.7.7.7" } });
    for (let i = 0; i < EXTRACTION_RULE.limit; i++) expect(middleware(request()).status).not.toBe(429);
    const blocked = middleware(request());
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(await blocked.json()).toMatchObject({ error: { code: "RATE_LIMITED" } });
    // A different client is unaffected.
    const other = new NextRequest("http://localhost/api/recipes/jobs", {
      method: "POST",
      headers: { "x-real-ip": "8.8.8.8" },
    });
    expect(middleware(other).status).not.toBe(429);
  });
});
