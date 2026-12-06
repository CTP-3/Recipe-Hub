// /api/cookbooks/:id - one of the signed-in user's cookbooks. GET returns it
// with its recipes in page order (for the book view); PATCH { name?, icon? }
// renames it or changes its icon; DELETE removes it (its recipes stay saved).
// Someone else's cookbook returns 404.
import { currentUserId } from "@project/auth";
import {
  cookbookUpdateSchema,
  deleteCookbookForUser,
  getCookbookForUser,
  updateCookbookForUser,
} from "@project/domain";
import { bookPage } from "../../../../lib/cookbook-pages";

type Context = { params: Promise<{ id: string }> };

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

const NOT_FOUND = () => errorResponse("NOT_FOUND", "Cookbook not found.", 404);

export async function GET(_request: Request, { params }: Context) {
  const userId = await currentUserId();
  if (!userId) return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  const { id } = await params;
  try {
    const cookbook = await getCookbookForUser(userId, id);
    if (!cookbook) return NOT_FOUND();
    const { savedRecipes, ...summary } = cookbook;
    return Response.json({ cookbook: { ...summary, pages: savedRecipes.map(bookPage) } });
  } catch (error) {
    console.error("Unable to load cookbook:", error instanceof Error ? error.message : error);
    return errorResponse("INTERNAL_ERROR", "Unable to load this cookbook.", 500);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  const userId = await currentUserId();
  if (!userId) return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  }
  const parsed = cookbookUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("INVALID_COOKBOOK", "Give a name of 1 to 60 characters or one of the listed icons.", 400);
  }
  const { id } = await params;
  try {
    const cookbook = await updateCookbookForUser(userId, id, parsed.data);
    if (cookbook === "duplicate") {
      return errorResponse("DUPLICATE_COOKBOOK", "You already have a cookbook with that name.", 409);
    }
    return cookbook ? Response.json({ cookbook }) : NOT_FOUND();
  } catch (error) {
    console.error("Unable to update cookbook:", error instanceof Error ? error.message : error);
    return errorResponse("INTERNAL_ERROR", "Unable to update this cookbook.", 500);
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  const userId = await currentUserId();
  if (!userId) return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  const { id } = await params;
  try {
    return (await deleteCookbookForUser(userId, id)) ? new Response(null, { status: 204 }) : NOT_FOUND();
  } catch (error) {
    console.error("Unable to delete cookbook:", error instanceof Error ? error.message : error);
    return errorResponse("INTERNAL_ERROR", "Unable to delete this cookbook.", 500);
  }
}
