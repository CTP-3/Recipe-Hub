// PUT /api/admin/recipes/:id — an admin (ADMIN_EMAILS) fixes a shared
// recipe's content: title, description, times, servings, ingredients, steps
// and tips (body validated by recipeEditSchema in packages/domain). 204 on
// success. Anyone else, and an unknown recipe, get 404.
// See docs/specs/recipes/video-recipes.md.
import { generatedRecipeExists, parseRecipeEdit, updateGeneratedRecipeContent } from "@project/domain";
import { isAdminSession } from "../../../../../lib/admin-session";

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminSession())) return errorResponse("NOT_FOUND", "Not found.", 404);
  const { id } = await params;
  try {
    if (!(await generatedRecipeExists(id))) return errorResponse("NOT_FOUND", "Recipe not found.", 404);
  } catch (error) {
    console.error("Unable to load recipe for edit:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to save the recipe.", 500);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  }
  const parsed = parseRecipeEdit(body);
  if (!parsed.ok) return errorResponse(parsed.code, parsed.message, parsed.code === "INVALID_REQUEST" ? 400 : 422);

  try {
    if (!(await updateGeneratedRecipeContent(id, parsed.edit))) {
      return errorResponse("NOT_FOUND", "Recipe not found.", 404);
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Unable to edit recipe:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to save the recipe.", 500);
  }
}
