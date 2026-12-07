// Runs before every API route: per-IP rate limits (lib/rate-limit.ts).
import { NextResponse, type NextRequest } from "next/server";
import { RateLimiter, clientIp, ruleFor } from "./lib/rate-limit";

const limiter = new RateLimiter();

export function middleware(request: NextRequest) {
  const rule = ruleFor(request.method, request.nextUrl.pathname);
  if (!rule) return NextResponse.next();
  const result = limiter.hit(rule, clientIp(request.headers));
  if (result.ok) return NextResponse.next();
  return NextResponse.json(
    {
      error: {
        code: "RATE_LIMITED",
        message:
          rule.name === "extraction"
            ? "You've made a lot of recipes in a short time. Try again in a few minutes."
            : rule.name === "signin"
              ? "Too many sign-in attempts. Try again in a few minutes."
              : "Too many requests. Try again in a moment.",
      },
    },
    { status: 429, headers: { "Retry-After": String(result.retryAfter) } },
  );
}

export const config = { matcher: "/api/:path*" };
