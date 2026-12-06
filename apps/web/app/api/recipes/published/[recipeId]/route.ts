// POST /api/recipes/published/:recipeId { published } - the owner publishes
// or unpublishes one of their link recipes. Publishing something that is not
// a recipe returns 422 NOT_A_RECIPE.

import { currentUserId } from "@project/auth";
import { NOT_A_RECIPE, publishGeneratedRecipe } from "@project/domain";

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

// Requires sign-in. Returns 404 unless the recipe is the caller's own ready
// link recipe.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ recipeId: string }> },
) {
  const userId = await currentUserId();
  if (!userId) {
    return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  }
  const { recipeId } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  }
  if (
    !body ||
    typeof body !== "object" ||
    !("published" in body) ||
    typeof body.published !== "boolean"
  ) {
    return errorResponse("INVALID_REQUEST", "Provide a publication state.", 400);
  }

  try {
    const recipe = await publishGeneratedRecipe(userId, recipeId, body.published);
    if (recipe === NOT_A_RECIPE) {
      return errorResponse(NOT_A_RECIPE, "This doesn't look like a recipe, so it can't be published.", 422);
    }
    if (!recipe) {
      return errorResponse("NOT_FOUND", "Recipe not found.", 404);
    }
    return Response.json({
      recipe: { id: recipe.id, visibility: recipe.visibility.toLowerCase() },
    });
  } catch (error) {
    console.error("Unable to update recipe publication:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to update publication.", 500);
  }
}
