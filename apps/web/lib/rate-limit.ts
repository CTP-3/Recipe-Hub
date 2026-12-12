// Per-client-IP request limits, applied by apps/web/middleware.ts before any
// route runs. Fixed one-window counters kept in memory: right for the single
// web container in docs/specs/deploy.md; several replicas would each count
// separately. Limits come from env so a server can tighten them without a
// rebuild. Over the limit: 429 { error: { code: "RATE_LIMITED", message } }.

export type RateRule = { name: string; limit: number; windowMs: number };

// Positive integer from env, or `fallback`.
function envInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

// Starting a video extraction is expensive (download, transcription, model);
// inspecting a link is a paid provider call.
export const EXTRACTION_RULE: RateRule = {
  name: "extraction",
  limit: envInt(process.env.RATE_LIMIT_EXTRACTIONS, 10),
  windowMs: envInt(process.env.RATE_LIMIT_EXTRACTIONS_WINDOW_SECONDS, 600) * 1000,
};

// Every other API call.
export const API_RULE: RateRule = {
  name: "api",
  limit: envInt(process.env.RATE_LIMIT_API_PER_MINUTE, 300),
  windowMs: 60_000,
};

// Starting a sign-in or finishing one (Auth.js sign-in and OAuth callback
// routes, any method). The session poll (/api/auth/session) is not counted.
export const SIGNIN_RULE: RateRule = {
  name: "signin",
  limit: envInt(process.env.RATE_LIMIT_SIGNIN, 30),
  windowMs: 10 * 60 * 1000,
};

// New recipes added to Explore per account (or guest IP) per 24 hours,
// checked by POST /api/recipes/jobs only for videos not already known.
export const NEW_RECIPES_RULE: RateRule = {
  name: "new-recipes",
  limit: envInt(process.env.RATE_LIMIT_NEW_RECIPES, 20),
  windowMs: 24 * 60 * 60 * 1000,
};

// Link inspections (a paid provider call) per signed-in account per 24
// hours, checked by POST /api/media/inspect and an admin's
// POST /api/admin/recipes/:id/regenerate (one shared count: accountInspections). Kept in memory, so a web restart
// starts every count again.
export const INSPECTIONS_RULE: RateRule = {
  name: "inspections",
  limit: envInt(process.env.RATE_LIMIT_INSPECTIONS, 20),
  windowMs: 24 * 60 * 60 * 1000,
};

const EXTRACTION_PATHS = [
  /^\/api\/recipes\/jobs\/?$/,
  /^\/api\/media\/inspect\/?$/,
  /^\/api\/admin\/recipes\/[^/]+\/regenerate\/?$/,
];

const SIGNIN_PATHS = /^\/api\/auth\/(signin|callback)(\/|$)/;

// The rule for a request, or null when it is not limited (pages, assets,
// health checks).
export function ruleFor(method: string, pathname: string): RateRule | null {
  if (!pathname.startsWith("/api/") || pathname === "/api/health") return null;
  if (SIGNIN_PATHS.test(pathname)) return SIGNIN_RULE;
  if (method === "POST" && EXTRACTION_PATHS.some((pattern) => pattern.test(pathname))) return EXTRACTION_RULE;
  return API_RULE;
}

// The client address. The reverse proxy is the only way in and overwrites
// X-Real-IP with the connecting address, so a client cannot choose its own.
export function clientIp(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

type Window = { count: number; resetAt: number };

// One counter per rule + IP. Expired entries are dropped as they are seen
// and in a sweep once the map grows large.
export class RateLimiter {
  private windows = new Map<string, Window>();
  constructor(private maxKeys = 50_000) {}

  // Counts one request. Returns the seconds to wait when it is over the limit.
  hit(rule: RateRule, ip: string, now = Date.now()): { ok: true } | { ok: false; retryAfter: number } {
    const key = `${rule.name}:${ip}`;
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      if (this.windows.size >= this.maxKeys) this.sweep(now);
      window = { count: 0, resetAt: now + rule.windowMs };
      this.windows.set(key, window);
    }
    window.count += 1;
    if (window.count > rule.limit) return { ok: false, retryAfter: Math.ceil((window.resetAt - now) / 1000) };
    return { ok: true };
  }

  private sweep(now: number) {
    for (const [key, window] of this.windows) if (window.resetAt <= now) this.windows.delete(key);
    // Still full of live windows: start over rather than grow without bound.
    if (this.windows.size >= this.maxKeys) this.windows.clear();
  }
}

// The per-account inspections count (INSPECTIONS_RULE), shared by every
// route that makes the paid provider lookup for a signed-in account.
export const accountInspections = new RateLimiter();
