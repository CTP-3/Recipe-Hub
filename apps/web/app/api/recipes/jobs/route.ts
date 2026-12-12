// POST /api/recipes/jobs - starts recipe extraction. Accepts JSON { url } for
// a video link or multipart form data with a `video` file. One recipe per
// video for everyone (docs/specs/recipes/video-recipes.md): `kind` says
// whether it was already made (200, nothing processed), is in progress
// (attach and poll), was judged not a recipe, or was queued now (202).
// New videos count toward RATE_LIMIT_NEW_RECIPES per account (or guest IP)
// per 24 hours. Signed-out visitors get an access token to poll with.

import { auth, currentUserId } from "@project/auth";
import {
  countRecentSubmissions,
  createOrReuseVideoSource,
  findKnownVideoSource,
  getGeneratedRecipeForUser,
  createVideoAccessToken,
  isAdmin,
  failVideoSource,
  hashUploadedVideo,
  normalizeVideoUrl,
  setVideoUploadBlob,
  updateVideoSourceAttribution,
  type NormalizedVideoSource,
  type VideoSourceAttribution,
  type VideoSubmission,
} from "@project/domain";
import {
  enqueue,
  uploadAttachment,
} from "@project/services";
import {
  getDownloadableVideo,
  fetchSourceCreatorMetadata,
  inspectVideoUrl,
} from "../../../../lib/inspect-video";
import { NEW_RECIPES_RULE, RateLimiter, clientIp } from "../../../../lib/rate-limit";
import { recipeCoverUrl } from "../../../../lib/recipe-cover-url";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

// Guests have no account to count against, so they are counted per IP here.
const guestNewRecipes = new RateLimiter();

// Null when this requester may start another new recipe, else a 429.
async function newRecipeLimit(request: Request, userId: string | null): Promise<Response | null> {
  if (userId) {
    const recent = await countRecentSubmissions(userId, NEW_RECIPES_RULE.windowMs);
    if (recent < NEW_RECIPES_RULE.limit) return null;
    return Response.json(
      { error: { code: "RATE_LIMITED", message: "You've added a lot of recipes today. Try again tomorrow." } },
      { status: 429, headers: { "Retry-After": "3600" } },
    );
  }
  const hit = guestNewRecipes.hit(NEW_RECIPES_RULE, clientIp(request.headers));
  if (hit.ok) return null;
  return Response.json(
    { error: { code: "RATE_LIMITED", message: "You've added a lot of recipes today. Try again tomorrow." } },
    { status: 429, headers: { "Retry-After": String(hit.retryAfter) } },
  );
}
// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

// True for a non-null object.
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

// Reuses the guest's existing access token if it looks valid, otherwise
// issues a new one.
function priorAccessToken(value: unknown): string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{32,64}$/.test(value)
    ? value
    : createVideoAccessToken();
}

// Shapes a job (and its recipe, if ready) into the JSON the browser polls.
// Only includes the access token for guests.
function sourceResponse(
  source: {
    id: string;
    status: string;
    sourcePlatform: string | null;
    sourceVideoUrl: string | null;
    sourceVideoId: string | null;
    sourceCreatorUsername: string | null;
    sourceCreatorName: string | null;
    sourceCreatorProfileUrl: string | null;
    generatedRecipe?: {
      id: string;
      title: string;
      recipe: unknown;
      transcript: string | null;
      ocrCandidates: unknown;
      model: string | null;
      coverImageKey: string | null;
      updatedAt: Date;
      visibility: string;
    } | null;
  },
  accessToken: string,
  queued: boolean,
  userId: string | null,
  kind: VideoSubmission["kind"],
) {
  const privateCoverNeedsToken =
    userId === null &&
    source.generatedRecipe?.visibility.toLowerCase() === "private";
  return Response.json(
    {
      sourceId: source.id,
      kind,
      status: kind === "not_a_recipe" ? "not_a_recipe" : source.status.toLowerCase(),
      queued,
      accessToken,
      sourcePlatform: source.sourcePlatform,
      sourceVideoUrl: source.sourceVideoUrl,
      sourceVideoId: source.sourceVideoId,
      sourceCreatorUsername: source.sourceCreatorUsername,
      sourceCreatorName: source.sourceCreatorName,
      sourceCreatorProfileUrl: source.sourceCreatorProfileUrl,
      recipe: source.generatedRecipe
        ? {
            id: source.generatedRecipe.id,
            title: source.generatedRecipe.title,
            recipe: source.generatedRecipe.recipe,
            transcript: source.generatedRecipe.transcript ?? "",
            ocrCandidates: source.generatedRecipe.ocrCandidates ?? [],
            model: source.generatedRecipe.model ?? "",
            coverImageUrl: recipeCoverUrl(
              source.generatedRecipe,
              privateCoverNeedsToken ? accessToken : null,
            ),
            visibility: source.generatedRecipe.visibility.toLowerCase(),
          }
        : null,
    },
    { status: queued ? 202 : 200 },
  );
}

// Creator credit learned from a TikTok short-link redirect, used when the
// provider has no creator info.
function redirectAttribution(
  normalized: NormalizedVideoSource,
): VideoSourceAttribution {
  const username = normalized.resolvedCreatorUsername;
  return {
    sourcePlatform: normalized.platform,
    sourceVideoUrl: normalized.canonicalUrl,
    sourceVideoId: normalized.videoId,
    sourceCreatorUsername: username,
    sourceCreatorProfileUrl: username
      ? `https://www.tiktok.com/@${username}`
      : null,
  };
}

// The answer for a video that needs no new work. An already-made recipe that
// was unpublished, and that this user has not saved or contributed, is
// reported as unavailable without its contents; an admin's answer also
// carries `adminRecipeId` so Create can link to the recipe page (which checks
// admin again). Everyone else's answer is unchanged and carries no id.
async function knownResponse(result: VideoSubmission, accessToken: string, userId: string | null) {
  const { source, kind } = result;
  if (kind === "already_made" && source.generatedRecipe?.visibility === "PRIVATE") {
    const readable = await getGeneratedRecipeForUser(source.generatedRecipe.id, userId, accessToken);
    if (!readable) {
      const admin = userId !== null && isAdmin((await auth())?.user?.email);
      return Response.json({
        sourceId: source.id,
        kind,
        status: "ready",
        queued: false,
        accessToken,
        available: false,
        recipe: null,
        ...(admin ? { adminRecipeId: source.generatedRecipe.id } : {}),
      });
    }
  }
  return sourceResponse(source, accessToken, kind === "in_progress", userId, kind);
}

// Link flow: normalise the URL, reuse or create the job, then inspect the
// video with the provider, store creator attribution, and enqueue the job
// with the provider's download URL.
async function submitLink(
  request: Request,
  url: string,
  accessToken: string,
  userId: string | null,
) {
  let normalized;
  try {
    normalized = await normalizeVideoUrl(url);
  } catch (error) {
    // The parser's own messages ("The TikTok short link did not resolve to a
    // video.") are shown; its every-platform message and unexpected errors
    // (a failed fetch) become the TikTok-only one.
    const message =
      error instanceof Error && error.constructor === Error && !/YouTube|Instagram/.test(error.message)
        ? error.message
        : "Only TikTok video links are supported.";
    return errorResponse("UNSUPPORTED_URL", message, 400);
  }
  // Only TikTok links are accepted for extraction (tiktok.com, vm./vt. short
  // links and tiktok.com/t/); the parser knows other platforms for attribution.
  if (normalized.platform !== "tiktok") {
    return errorResponse("UNSUPPORTED_URL", "Only TikTok video links are supported.", 400);
  }

  if (!(await findKnownVideoSource({ ...normalized }))) {
    const limited = await newRecipeLimit(request, userId);
    if (limited) return limited;
  }

  let result: VideoSubmission;
  try {
    result = await createOrReuseVideoSource({
      ...normalized,
      requestedById: userId,
      accessToken,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Video recipe not found.") {
      return errorResponse("NOT_FOUND", "Video recipe not found.", 404);
    }
    console.error("Unable to create video source:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to process this video.", 500);
  }

  if (!result.shouldQueue) {
    let source = result.source;
    if (!source.sourceCreatorUsername) {
      try {
        const attribution =
          normalized.resolvedCreatorUsername
            ? redirectAttribution(normalized)
            : await fetchSourceCreatorMetadata(normalized.canonicalUrl);
        source = (await updateVideoSourceAttribution(source.id, attribution)) ?? source;
      } catch (error) {
        console.warn("Unable to refresh cached recipe attribution:", error);
      }
    }
    return knownResponse({ ...result, source }, accessToken, userId);
  }

  try {
    const inspection = await inspectVideoUrl(normalized.canonicalUrl);
    const inspected: unknown = await inspection.json();
    if (!inspection.ok || !isRecord(inspected) || !("result" in inspected)) {
      const inspectionError =
        isRecord(inspected) && isRecord(inspected.error)
          ? inspected.error
          : null;
      const code =
        inspectionError && typeof inspectionError.code === "string"
          ? inspectionError.code
          : "VIDEO_UNAVAILABLE";
      const message =
        inspectionError &&
        typeof inspectionError.message === "string" &&
        inspectionError.message.trim()
          ? inspectionError.message
          : "The video is unavailable from the source platform. Confirm the link is public and try again.";
      await failVideoSource(result.source.id, message);
      return errorResponse(
        code,
        message,
        inspection.status >= 400 ? inspection.status : 502,
      );
    }
    const downloadable = getDownloadableVideo(inspected.result);
    if (!downloadable) {
      await failVideoSource(result.source.id, "No supported video download was found.");
      return errorResponse(
        "VIDEO_UNAVAILABLE",
        "The video service did not return a downloadable video.",
        422,
      );
    }

    const attribution = await fetchSourceCreatorMetadata(
      normalized.canonicalUrl,
      inspected.result,
    );
    const source =
      (await updateVideoSourceAttribution(result.source.id, attribution)) ??
      result.source;
    await enqueue("recipe.extraction", {
      sourceId: source.id,
      downloadUrl: downloadable.url,
      description: downloadable.description,
    });
    return sourceResponse(source, accessToken, true, userId, "queued");
  } catch (error) {
    // A fixed message: the job's error is shown to the client, raw errors
    // never are (they are logged below).
    await failVideoSource(result.source.id, "Unable to queue video extraction.");
    console.error("Unable to queue video extraction:", error);
    return errorResponse("QUEUE_UNAVAILABLE", "Unable to start recipe extraction.", 503);
  }
}

// Upload flow: validate the file (video type, max 25 MB), dedupe by content
// hash, store the file in blob storage, and enqueue the job.
async function submitUpload(
  request: Request,
  accessToken: string,
  userId: string | null,
) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request must contain form data.", 400);
  }
  const file = formData.get("video");
  if (!(file instanceof File)) {
    return errorResponse("INVALID_REQUEST", "A video file is required.", 400);
  }
  if (
    !file.type.startsWith("video/") ||
    !/\.(mp4|mov|webm|m4v)$/i.test(file.name)
  ) {
    return errorResponse(
      "UNSUPPORTED_MEDIA_TYPE",
      "Upload an MP4, MOV, WebM, or M4V video.",
      400,
    );
  }
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return errorResponse(
      file.size === 0 ? "EMPTY_FILE" : "FILE_TOO_LARGE",
      file.size === 0 ? "The selected video is empty." : "Maximum video size is 25 MB.",
      file.size === 0 ? 400 : 413,
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const sourceHash = hashUploadedVideo(bytes);
  if (!(await findKnownVideoSource({ sourceHash, sourceType: "UPLOAD" }))) {
    const limited = await newRecipeLimit(request, userId);
    if (limited) return limited;
  }
  let result: VideoSubmission;
  try {
    result = await createOrReuseVideoSource({
      sourceType: "UPLOAD",
      platform: null,
      originalUrl: null,
      canonicalUrl: null,
      videoId: null,
      sourceHash,
      requestedById: userId,
      accessToken,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Video recipe not found.") {
      return errorResponse("NOT_FOUND", "Video recipe not found.", 404);
    }
    console.error("Unable to create uploaded video source:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to process this video.", 500);
  }
  if (!result.shouldQueue) return knownResponse(result, accessToken, userId);

  try {
    const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "mp4";
    const blobKey = await uploadAttachment(
      result.source.id,
      `source.${extension}`,
      file.type,
      bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer,
    );
    await setVideoUploadBlob(result.source.id, blobKey);
    await enqueue("recipe.extraction", { sourceId: result.source.id });
    return sourceResponse(result.source, accessToken, true, userId, "queued");
  } catch (error) {
    // A fixed message: the job's error is shown to the client, raw errors
    // never are (they are logged below).
    await failVideoSource(result.source.id, "Unable to store uploaded video.");
    console.error("Unable to queue uploaded video:", error);
    return errorResponse("QUEUE_UNAVAILABLE", "Unable to start recipe extraction.", 503);
  }
}

// Picks the upload or link flow based on the request's content type.
export async function POST(request: Request) {
  const userId = await currentUserId();
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.clone().formData().catch(() => null);
    return submitUpload(
      request,
      priorAccessToken(formData?.get("accessToken")),
      userId,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  }
  if (
    !isRecord(body) ||
    typeof body.url !== "string" ||
    body.url.length > 2_048
  ) {
    return errorResponse("INVALID_REQUEST", "Provide a supported video URL.", 400);
  }
  return submitLink(
    request,
    body.url,
    priorAccessToken(body.accessToken),
    userId,
  );
}
