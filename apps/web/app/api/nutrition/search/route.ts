import { currentUserId } from "@project/auth";
import {
  findNutritionMatch,
  nutritionCandidatesResponseSchema,
  nutritionSearchSchema,
} from "@project/domain";
import { recipeServiceUrl } from "../../recipes/service-url";

export const runtime = "nodejs";

const SERVICE_TIMEOUT_MS = 30_000;

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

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

  const parsed = nutritionSearchSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "INVALID_INGREDIENT",
      "Ingredient name must contain between 2 and 160 characters.",
      400,
    );
  }

  try {
    const local = await findNutritionMatch(userId, parsed.data.name);

    if (local.type === "mapped") {
      return Response.json({
        source: "mapping",
        nutrition: local.reference,
      });
    }

    if (local.candidates.length > 0) {
      return Response.json({
        source: "catalog",
        candidates: local.candidates,
      });
    }
  } catch (error) {
    console.error("Nutrition catalog lookup failed:", error);
    return errorResponse("DATABASE_ERROR", "Unable to search nutrition records.", 500);
  }

  let response: Response;
  try {
    response = await fetch(recipeServiceUrl("nutrition/search"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: parsed.data.name }),
      cache: "no-store",
      signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return errorResponse(
      timedOut ? "NUTRITION_TIMEOUT" : "SERVICE_UNAVAILABLE",
      timedOut
        ? "USDA nutrition search timed out. Please try again."
        : "Nutrition service is unavailable. Please try again.",
      timedOut ? 504 : 502,
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return errorResponse(
      "INVALID_SERVICE_RESPONSE",
      "Nutrition service returned an invalid response.",
      502,
    );
  }

  if (!response.ok) {
    const detail =
      data && typeof data === "object" && "detail" in data && typeof data.detail === "string"
        ? data.detail
        : "USDA nutrition search failed.";
    return errorResponse("USDA_SEARCH_FAILED", detail, response.status === 503 ? 503 : 502);
  }

  const candidates = nutritionCandidatesResponseSchema.safeParse(data);
  if (!candidates.success) {
    return errorResponse(
      "INVALID_SERVICE_RESPONSE",
      "Nutrition service returned invalid food candidates.",
      502,
    );
  }

  return Response.json({
    source: "usda",
    candidates: candidates.data.results,
  });
}
