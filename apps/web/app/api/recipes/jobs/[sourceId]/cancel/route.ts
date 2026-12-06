// POST /api/recipes/jobs/:sourceId/cancel - the person who started a job
// (signed in, or a guest sending x-recipe-access-token) cancels it while it
// is queued or running. Its uploaded video is deleted. 204 when cancelled;
// 404 for someone else's job, an unknown one, or one that already finished.
import { currentUserId } from "@project/auth";
import { cancelVideoSource } from "@project/domain";
import { deleteAttachment } from "@project/services";

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request, { params }: { params: Promise<{ sourceId: string }> }) {
  const { sourceId } = await params;
  const token = request.headers.get("x-recipe-access-token");
  if (token && !/^[A-Za-z0-9_-]{32,64}$/.test(token)) {
    return errorResponse("NOT_FOUND", "Recipe job not found.", 404);
  }
  try {
    const cancelled = await cancelVideoSource(sourceId, await currentUserId(), token);
    if (!cancelled) return errorResponse("NOT_FOUND", "Recipe job not found.", 404);
    if (cancelled.uploadBlobKey) {
      await deleteAttachment(cancelled.uploadBlobKey).catch((error: unknown) =>
        console.warn("Cancelled job video cleanup failed:", error instanceof Error ? error.message : error),
      );
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Unable to cancel recipe job:", error instanceof Error ? error.message : error);
    return errorResponse("INTERNAL_ERROR", "Unable to cancel this recipe.", 500);
  }
}
