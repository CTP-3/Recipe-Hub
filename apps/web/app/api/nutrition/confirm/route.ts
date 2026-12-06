import { currentUserId } from "@project/auth";
import {
  findNutritionReference,
  linkExistingNutrition,
  nutritionConfirmSchema,
  nutritionFoodSchema,
  saveNutritionSelection,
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

  const parsed = nutritionConfirmSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "INVALID_SELECTION",
      "Provide an ingredient name and a positive USDA FDC ID.",
      400,
    );
  }

  const { name, fdcId } = parsed.data;

  try {
    // Reuse a complete record already cached by this or another user.
    const existing = await findNutritionReference(fdcId);
    if (existing) {
      const linked = await linkExistingNutrition(userId, name, fdcId);
      if (!linked) {
        return errorResponse("REFERENCE_NOT_FOUND", "Nutrition reference not found.", 404);
      }
      return Response.json({ source: "catalog", nutrition: linked.reference });
    }
  } catch (error) {
    console.error("Existing nutrition reference lookup failed:", error);
    return errorResponse("DATABASE_ERROR", "Unable to look up nutrition reference.", 500);
  }

  let response: Response;
  try {
    response = await fetch(recipeServiceUrl(`nutrition/foods/${fdcId}`), {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return errorResponse(
      timedOut ? "NUTRITION_TIMEOUT" : "SERVICE_UNAVAILABLE",
      timedOut
        ? "Retrieving USDA food details timed out. Please try again."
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

  if (response.status === 404) {
    return errorResponse("REFERENCE_NOT_FOUND", "USDA food record not found.", 404);
  }
  if (!response.ok) {
    const detail =
      data && typeof data === "object" && "detail" in data && typeof data.detail === "string"
        ? data.detail
        : "Unable to retrieve USDA food details.";
    return errorResponse("USDA_DETAIL_FAILED", detail, response.status === 503 ? 503 : 502);
  }

  const food = nutritionFoodSchema.safeParse(data);
  if (!food.success || food.data.fdcId !== fdcId) {
    return errorResponse(
      "INVALID_SERVICE_RESPONSE",
      "USDA returned an invalid or mismatched food record.",
      502,
    );
  }

  try {
    const saved = await saveNutritionSelection(userId, name, food.data);
    return Response.json({ source: "usda", nutrition: saved.reference }, { status: 201 });
  } catch (error) {
    console.error("Unable to save USDA nutrition reference:", error);
    return errorResponse("DATABASE_ERROR", "Unable to save nutrition reference.", 500);
  }
}
