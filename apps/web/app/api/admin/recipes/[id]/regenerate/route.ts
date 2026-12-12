// POST /api/admin/recipes/:id/regenerate — an admin (ADMIN_EMAILS) re-runs
// the recipe's original video through the normal `recipe.extraction` job
// (202). The worker replaces the recipe's content in place, same id, and
// publishes it; a failure leaves it unchanged. GET reports progress:
// { status: "idle" | "queued" | "processing" | "failed", message }.
// Anyone else gets 404. See docs/specs/recipes/video-recipes.md.
import { auth } from "@project/auth";
import {
  failRecipeRegeneration,
  getRegenerationSource,
  getRegenerationStatus,
  isAdmin,
  queueRecipeRegeneration,
} from "@project/domain";
import { enqueue } from "@project/services";
import { getDownloadableVideo, inspectVideoUrl } from "../../../../../../lib/inspect-video";
import { INSPECTIONS_RULE, accountInspections } from "../../../../../../lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(code: string, message: string, status: number, headers?: HeadersInit) {
  return Response.json({ error: { code, message } }, { status, headers });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

// The admin's user id, or null for anyone else (who gets 404).
async function adminId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id && isAdmin(session.user.email) ? session.user.id : null;
}

const notFound = () => errorResponse("NOT_FOUND", "Not found.", 404);
const BUSY = "This recipe is already being regenerated.";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await adminId();
  if (!userId) return notFound();
  const { id } = await params;

  const source = await getRegenerationSource(id);
  if (!source) return errorResponse("NOT_FOUND", "Recipe not found.", 404);
  if (source.status === "QUEUED" || source.status === "PROCESSING") return errorResponse("CONFLICT", BUSY, 409);
  const link = source.canonicalUrl ?? source.originalUrl;
  if (source.sourceType !== "LINK" || !link) {
    return errorResponse(
      "VIDEO_UNAVAILABLE",
      "This recipe was made from an uploaded video, which is not kept, so it can't be regenerated.",
      422,
    );
  }

  // The provider lookup is the paid call new recipes make; it shares the
  // account's daily inspections cap.
  const hit = accountInspections.hit(INSPECTIONS_RULE, userId);
  if (!hit.ok) {
    return errorResponse(
      "RATE_LIMITED",
      "You've checked a lot of videos today. Try again tomorrow.",
      429,
      { "Retry-After": String(hit.retryAfter) },
    );
  }

  // A fresh download URL and description, exactly as Create gets them. Any
  // failure here leaves the recipe and its source as they were.
  let downloadable: ReturnType<typeof getDownloadableVideo>;
  try {
    const inspection = await inspectVideoUrl(link);
    const inspected: unknown = await inspection.json();
    if (!inspection.ok || !isRecord(inspected) || !("result" in inspected)) {
      const problem = isRecord(inspected) && isRecord(inspected.error) ? inspected.error : null;
      return errorResponse(
        problem && typeof problem.code === "string" ? problem.code : "VIDEO_UNAVAILABLE",
        problem && typeof problem.message === "string" && problem.message.trim()
          ? problem.message
          : "The video is unavailable from the source platform. Confirm the link is public and try again.",
        inspection.status >= 400 ? inspection.status : 502,
      );
    }
    downloadable = getDownloadableVideo(inspected.result);
  } catch (error) {
    console.error("Unable to inspect video for regeneration:", error);
    return errorResponse("VIDEO_UNAVAILABLE", "The video could not be inspected.", 502);
  }
  if (!downloadable) {
    return errorResponse("VIDEO_UNAVAILABLE", "The video service did not return a downloadable video.", 422);
  }

  if (!(await queueRecipeRegeneration(source.id))) return errorResponse("CONFLICT", BUSY, 409);
  try {
    await enqueue("recipe.extraction", {
      sourceId: source.id,
      downloadUrl: downloadable.url,
      description: downloadable.description,
    });
  } catch (error) {
    console.error("Unable to queue recipe regeneration:", error);
    await failRecipeRegeneration(source.id, "Unable to start the regeneration. Try again.");
    return errorResponse("QUEUE_UNAVAILABLE", "Unable to start the regeneration.", 503);
  }
  return Response.json({ status: "queued" }, { status: 202 });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminId())) return notFound();
  const { id } = await params;
  const status = await getRegenerationStatus(id);
  if (!status) return errorResponse("NOT_FOUND", "Recipe not found.", 404);
  return Response.json(status, { headers: { "Cache-Control": "no-store" } });
}
