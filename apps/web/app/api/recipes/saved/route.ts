// /api/recipes/saved - the signed-in user's bookmarks. GET lists them; POST
// saves one, either an existing generated recipe ({ generatedRecipeId }) or a
// full recipe payload. Something that is not a recipe (fewer ingredients or
// steps than RECIPE_MINIMUMS) is refused with 422 NOT_A_RECIPE and never stored.

import { currentUserId } from "@project/auth";
import {
  isRealRecipe,
  listSavedRecipesForUser,
  NOT_A_RECIPE,
  saveGeneratedRecipeForUser,
  saveRecipeForUser,
  savedRecipePayloadSchema,
} from "@project/domain";
import { baseServings } from "../../../../lib/scale-quantity";
import { totalMinutes } from "../../../../lib/recipe-minutes";
import { recipeCoverUrl } from "../../../../lib/recipe-cover-url";

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

// 422 for a recipe with fewer ingredients or steps than RECIPE_MINIMUMS.
const notARecipe = () =>
  errorResponse(NOT_A_RECIPE, "This doesn't look like a recipe, so it can't be saved.", 422);

// Lists the user's bookmarks, merged with their generated recipe and
// attribution, for the Saved tab.
export async function GET() {
  const userId = await currentUserId();
  if (!userId) {
    return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  }

  try {
    const recipes = await listSavedRecipesForUser(userId);
    return Response.json({
      recipes: recipes.map((saved) => {
        const recipe = saved.generatedRecipe?.recipe ?? saved.recipe;
        const image =
          saved.generatedRecipe?.coverImageKey
            ? recipeCoverUrl(saved.generatedRecipe)
            : recipe &&
                typeof recipe === "object" &&
                !Array.isArray(recipe) &&
                "image" in recipe &&
                typeof recipe.image === "string"
              ? recipe.image
              : null;
        const category =
          recipe &&
          typeof recipe === "object" &&
          !Array.isArray(recipe) &&
          "category" in recipe &&
          typeof recipe.category === "string"
            ? recipe.category
            : saved.generatedRecipe
              ? "Created from video"
              : "Recipe";
        return {
          id: saved.id,
          title: saved.title,
          // The shared recipe a shopping list can belong to (null for an
          // old saved copy with none), and its stated servings.
          generatedRecipeId: saved.generatedRecipe?.id ?? null,
          servings:
            recipe && typeof recipe === "object" && !Array.isArray(recipe) && "servings" in recipe
              ? baseServings(recipe.servings as string | number | null)
              : null,
          sourceVideo: saved.sourceVideo,
          createdAt: saved.createdAt,
          cookbookId: saved.cookbookId,
          recipeId:
            saved.generatedRecipe?.id ??
            (recipe &&
            typeof recipe === "object" &&
            !Array.isArray(recipe) &&
            "id" in recipe &&
            typeof recipe.id === "string"
              ? recipe.id
              : null),
          image,
          category,
          totalMinutes: totalMinutes(recipe),
          sourcePlatform:
            saved.generatedRecipe?.videoSource.sourcePlatform ?? null,
          sourceVideoUrl:
            saved.generatedRecipe?.videoSource.sourceVideoUrl ?? null,
          sourceCreatorUsername:
            saved.generatedRecipe?.videoSource.sourceCreatorUsername ?? null,
          sourceCreatorName:
            saved.generatedRecipe?.videoSource.sourceCreatorName ?? null,
          sourceCreatorProfileUrl:
            saved.generatedRecipe?.videoSource.sourceCreatorProfileUrl ?? null,
        };
      }),
    });
  } catch (error) {
    console.error("Unable to load saved recipes:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to load saved recipes.", 500);
  }
}

// Saves a bookmark. Saving the same recipe twice returns the existing
// bookmark.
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

  if (
    body &&
    typeof body === "object" &&
    "generatedRecipeId" in body &&
    typeof body.generatedRecipeId === "string"
  ) {
    const accessToken =
      "accessToken" in body && typeof body.accessToken === "string"
        ? body.accessToken
        : undefined;
    try {
      const savedRecipe = await saveGeneratedRecipeForUser(
        userId,
        body.generatedRecipeId,
        accessToken,
      );
      if (savedRecipe === NOT_A_RECIPE) return notARecipe();
      return savedRecipe
        ? Response.json({ savedRecipe }, { status: 201 })
        : errorResponse("NOT_FOUND", "Recipe not found.", 404);
    } catch (error) {
      console.error("Unable to bookmark generated recipe:", error);
      return errorResponse("INTERNAL_ERROR", "Unable to save this recipe.", 500);
    }
  }

  const parsed = savedRecipePayloadSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("INVALID_RECIPE", "Recipe details are invalid.", 400);
  }
  // Never store something that is not a recipe.
  if (!isRealRecipe(parsed.data.recipe)) return notARecipe();

  try {
    const savedRecipe = await saveRecipeForUser(userId, parsed.data);
    return Response.json({ savedRecipe }, { status: 201 });
  } catch (error) {
    console.error("Unable to save recipe:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to save this recipe.", 500);
  }
}
