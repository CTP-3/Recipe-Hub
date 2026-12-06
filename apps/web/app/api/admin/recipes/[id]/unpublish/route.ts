// POST /api/admin/recipes/:id/unpublish — an admin (ADMIN_EMAILS) takes a
// recipe off Explore and public reads (204). Anyone else gets 404, so the
// route does not reveal that it exists. See docs/specs/recipes/video-recipes.md.
import { auth } from "@project/auth";
import { isAdmin, unpublishGeneratedRecipe } from "@project/domain";

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id || !isAdmin(session.user.email)) {
    return errorResponse("NOT_FOUND", "Not found.", 404);
  }
  const { id } = await params;
  try {
    if (!(await unpublishGeneratedRecipe(id))) return errorResponse("NOT_FOUND", "Recipe not found.", 404);
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Unable to unpublish recipe:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to unpublish the recipe.", 500);
  }
}
