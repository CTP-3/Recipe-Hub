// GET /api/recipes/created - the signed-in user's own generated recipes (My
// Recipes > Created). 401 when signed out.

import { currentUserId } from "@project/auth";
import { listCreatedRecipesForUser } from "@project/domain";
import { totalMinutes } from "../../../../lib/recipe-minutes";
import { recipeCoverUrl } from "../../../../lib/recipe-cover-url";

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

// Lists the user's recipes with their status, visibility and video
// attribution.
export async function GET() {
  const userId = await currentUserId();
  if (!userId) {
    return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  }
  try {
    const recipes = await listCreatedRecipesForUser(userId);
    return Response.json({
      recipes: recipes.map((recipe) => ({
        id: recipe.id,
        title: recipe.title,
        totalMinutes: totalMinutes(recipe.recipe),
        sourceVideo:
          recipe.videoSource.sourceVideoUrl ??
          recipe.videoSource.canonicalUrl ??
          recipe.videoSource.originalUrl,
        sourcePlatform:
          recipe.videoSource.sourcePlatform ?? recipe.videoSource.platform,
        sourceVideoUrl:
          recipe.videoSource.sourceVideoUrl ??
          recipe.videoSource.canonicalUrl ??
          recipe.videoSource.originalUrl,
        sourceVideoId: recipe.videoSource.sourceVideoId ?? recipe.videoSource.videoId,
        sourceCreatorUsername: recipe.videoSource.sourceCreatorUsername,
        sourceCreatorName: recipe.videoSource.sourceCreatorName,
        sourceCreatorProfileUrl: recipe.videoSource.sourceCreatorProfileUrl,
        createdAt: recipe.createdAt,
        visibility: recipe.visibility.toLowerCase(),
        image: recipeCoverUrl(recipe),
        sourceType: recipe.videoSource.sourceType,
      })),
    });
  } catch (error) {
    console.error("Unable to load created recipes:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to load created recipes.", 500);
  }
}
