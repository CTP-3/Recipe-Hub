// POST /api/recipes/extract-link - direct, synchronous extraction from a
// provider download URL: forwards it to the Python service and waits for the
// recipe. The app UI now uses the queued /api/recipes/jobs flow instead; this
// route is kept for the video-inspection spec and its tests.

import { recipeServiceUrl } from "../service-url";

export const runtime = "nodejs";

const MAX_DOWNLOAD_URL_LENGTH = 16_384;
const MAX_DESCRIPTION_LENGTH = 10_000;
// Only download URLs from this provider host are accepted, so the route
// cannot be used to fetch arbitrary URLs.
const DOWNLOAD_HOST = "edge-api-v3.smvd.xyz";
const EXTRACTION_TIMEOUT_MS = 15 * 60 * 1000;

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

// True for a non-null object.
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

// True when the service returned a recipe with a title, ingredients and
// instructions.
function isValidRecipeResponse(value: unknown): boolean {
  if (!isRecord(value) || !isRecord(value.recipe)) return false;

  const { recipe } = value;
  return (
    typeof recipe.title === "string" &&
    recipe.title.trim().length > 0 &&
    Array.isArray(recipe.ingredients) &&
    Array.isArray(recipe.instructions)
  );
}

// Validates the download URL and description, calls the extraction service,
// and returns its recipe or a safe error.
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  }

  if (
    !body ||
    typeof body !== "object" ||
    !("downloadUrl" in body) ||
    typeof body.downloadUrl !== "string" ||
    body.downloadUrl.length > MAX_DOWNLOAD_URL_LENGTH ||
    !("description" in body) ||
    typeof body.description !== "string" ||
    body.description.length > MAX_DESCRIPTION_LENGTH
  ) {
    return errorResponse(
      "INVALID_REQUEST",
      "Provide a video download URL and description.",
      400,
    );
  }

  let downloadUrl: URL;
  try {
    downloadUrl = new URL(body.downloadUrl);
  } catch {
    return errorResponse("INVALID_URL", "Provide a valid video download URL.", 400);
  }

  if (
    downloadUrl.protocol !== "https:" ||
    downloadUrl.hostname.toLowerCase() !== DOWNLOAD_HOST ||
    !downloadUrl.pathname.startsWith("/rproxy/") ||
    downloadUrl.username ||
    downloadUrl.password
  ) {
    return errorResponse(
      "UNSUPPORTED_URL",
      "The video download URL is not supported.",
      400,
    );
  }

  let response: Response;
  try {
    response = await fetch(recipeServiceUrl("extract-link"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        download_url: downloadUrl.toString(),
        description: body.description,
      }),
      signal: AbortSignal.timeout(EXTRACTION_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    return errorResponse("SERVICE_UNAVAILABLE", "Recipe extraction service is unavailable.", 502);
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    return errorResponse(
      "INVALID_SERVICE_RESPONSE",
      "Recipe extraction service returned an invalid response.",
      502,
    );
  }

  if (!response.ok) {
    const detail =
      result &&
      typeof result === "object" &&
      "detail" in result &&
      typeof result.detail === "string"
        ? result.detail
        : "Recipe extraction failed.";
    return errorResponse("EXTRACTION_FAILED", detail, response.status);
  }

  if (!isValidRecipeResponse(result)) {
    return errorResponse(
      "INVALID_SERVICE_RESPONSE",
      "Recipe extraction service did not return a valid recipe.",
      502,
    );
  }

  return Response.json(result);
}