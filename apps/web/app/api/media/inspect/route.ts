// POST /api/media/inspect { url } - checks that a video link is supported and
// returns what the download provider knows about it (title, formats,
// creator). Signed-in users only (401 otherwise); each call that reaches the
// provider counts toward RATE_LIMIT_INSPECTIONS per account per 24 hours.
// See docs/specs/media/video-inspection.md.

import { currentUserId } from "@project/auth";
import { inspectVideoUrl } from "../../../../lib/inspect-video";
import { INSPECTIONS_RULE, RateLimiter } from "../../../../lib/rate-limit";
import { normalizeVideoUrl } from "@project/domain";

export const dynamic = "force-dynamic";

// Per-account counters (keyed by user id, not IP).
const inspections = new RateLimiter();

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

// Requires a session, validates the body, normalises the URL, counts the call
// against the account's daily cap, then asks the provider about the video.
export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) {
    return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  }

  if (
    !body ||
    typeof body !== "object" ||
    !("url" in body) ||
    typeof body.url !== "string" ||
    body.url.length > 2_048
  ) {
    return errorResponse("INVALID_URL", "Provide a video URL.", 400);
  }
  let canonicalUrl: string;
  try {
    canonicalUrl = (await normalizeVideoUrl(body.url)).canonicalUrl;
  } catch (error) {
    return errorResponse(
      "INVALID_URL",
      error instanceof Error
        ? error.message
        : "Provide a supported YouTube, TikTok, or Instagram video URL.",
      400,
    );
  }

  const hit = inspections.hit(INSPECTIONS_RULE, userId);
  if (!hit.ok) {
    return Response.json(
      { error: { code: "RATE_LIMITED", message: "You've checked a lot of videos today. Try again tomorrow." } },
      { status: 429, headers: { "Retry-After": String(hit.retryAfter) } },
    );
  }
  return inspectVideoUrl(canonicalUrl);
}
