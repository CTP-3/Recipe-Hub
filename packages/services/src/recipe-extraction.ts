// HTTP client for the Python recipe-extraction service (services/recipe-
// extraction). The worker calls it to turn a video link or an uploaded video
// into recipe JSON. Errors come back as plain messages that are safe to show
// users.

import { Agent } from "undici";

// The two endpoints the Python service exposes.
type Endpoint = "extract" | "extract-link";

const EXTRACTION_TIMEOUT_MS = 15 * 60 * 1_000;
export const EXTRACTION_UNAVAILABLE_MESSAGE =
  "Recipe extraction service is unavailable.";
export const EXTRACTION_TIMEOUT_MESSAGE = "Recipe extraction timed out.";

// Node's fetch gives up after 5 minutes without response headers, which is
// shorter than a long transcription; the AbortSignal is the real limit.
const extractionAgent = new Agent({
  headersTimeout: EXTRACTION_TIMEOUT_MS,
  bodyTimeout: EXTRACTION_TIMEOUT_MS,
});

// POSTs to the extraction service with a 15-minute limit, turning timeouts
// and connection failures into the friendly messages above.
async function postToExtractionService(
  endpoint: Endpoint,
  init: RequestInit,
): Promise<Response> {
  const options: RequestInit & { dispatcher: Agent } = {
    ...init,
    method: "POST",
    signal: AbortSignal.timeout(EXTRACTION_TIMEOUT_MS),
    cache: "no-store",
    dispatcher: extractionAgent,
  };
  try {
    return await fetch(recipeServiceUrl(endpoint), options);
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error(EXTRACTION_TIMEOUT_MESSAGE, { cause: error });
    }
    throw new Error(EXTRACTION_UNAVAILABLE_MESSAGE, { cause: error });
  }
}

export const LINK_VIDEO_TOO_LARGE_MESSAGE =
  "Linked video exceeds the 250 MB limit. Choose a video no larger than 250 MB.";
const UPLOAD_VIDEO_TOO_LARGE_MESSAGE =
  "Uploaded video exceeds the 25 MB limit. Choose a video no larger than 25 MB.";

// Builds the full endpoint URL from RECIPE_SERVICE_URL (default
// http://127.0.0.1:8001). Accepts a base URL with or without an /extract
// suffix already on it.
export function recipeServiceUrl(endpoint: Endpoint): URL {
  const serviceUrl = new URL(process.env.RECIPE_SERVICE_URL ?? "http://127.0.0.1:8001");
  const pathname = serviceUrl.pathname.replace(/\/+$/, "");
  const endpointIndex = pathname.lastIndexOf("/extract");
  const hasEndpoint =
    endpointIndex >= 0 &&
    (pathname.slice(endpointIndex) === "/extract" ||
      pathname.slice(endpointIndex) === "/extract-link");
  serviceUrl.pathname = `${hasEndpoint ? pathname.slice(0, endpointIndex) : pathname}/${endpoint}`;
  return serviceUrl;
}

// Turns the service's HTTP response into parsed JSON, or throws a readable
// error (too large, the service's own detail message, or the HTTP status).
async function readExtractionResponse(
  response: Response,
  tooLargeMessage: string,
): Promise<unknown> {
  if (!response.ok) {
    if (response.status === 413) {
      throw new Error(tooLargeMessage);
    }
    let detail: unknown;
    try {
      const body: unknown = await response.json();
      if (body && typeof body === "object" && "detail" in body) {
        detail = body.detail;
      }
    } catch {
      // Some proxies return an HTML error page instead of the service JSON.
    }
    if (typeof detail === "string" && detail.trim()) {
      throw new Error(detail.slice(0, 500));
    }
    throw new Error(`Recipe extraction failed (HTTP ${response.status}).`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error("Recipe extraction service returned invalid JSON.");
  }
  return body;
}

// Asks the service to download a video from `downloadUrl` and extract a
// recipe. `description` is the post caption, used as extra context.
export async function extractRecipeFromLink(
  downloadUrl: string,
  description: string,
): Promise<unknown> {
  const response = await postToExtractionService("extract-link", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ download_url: downloadUrl, description }),
  });
  return readExtractionResponse(response, LINK_VIDEO_TOO_LARGE_MESSAGE);
}

// Sends an uploaded video file to the service as multipart form data and
// returns the extracted recipe JSON.
export async function extractRecipeFromUpload(
  data: Uint8Array,
  filename: string,
): Promise<unknown> {
  const formData = new FormData();
  const bytes = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  ) as ArrayBuffer;
  formData.append("video", new Blob([bytes], { type: "video/mp4" }), filename);
  const response = await postToExtractionService("extract", { body: formData });
  return readExtractionResponse(response, UPLOAD_VIDEO_TOO_LARGE_MESSAGE);
}
