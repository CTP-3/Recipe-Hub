// POST /api/nutrition/recipe { names: string[] } - a USDA match (or none) for
// each of a recipe's ingredients, for the nutrition card on the recipe page.
// Signed-in users only (401 otherwise). Matching rules: lib/nutrition-lookup.ts
// and lib/nutrition-matching.ts. The USDA key stays in the Python service.
import { currentUserId } from "@project/auth";
import { nutritionRecipeSchema } from "@project/domain";
import { resolveNutritionItems } from "../../../../lib/nutrition-lookup";

export const runtime = "nodejs";

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  }
  const parsed = nutritionRecipeSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("INVALID_INGREDIENTS", "Send between 1 and 40 ingredient names.", 400);
  }
  return Response.json({ items: await resolveNutritionItems(userId, parsed.data.names) });
}
