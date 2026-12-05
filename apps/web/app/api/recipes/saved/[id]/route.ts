// /api/recipes/saved/:id - read (GET), move to a board (PATCH { boardId }) or
// remove (DELETE) one of the signed-in user's bookmarks. Someone else's
// bookmark or board returns 404.

import { currentUserId } from "@project/auth";
import {
  deleteSavedRecipeForUser,
  getSavedRecipeForUser,
  moveSavedRecipeToBoard,
} from "@project/domain";

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

// One bookmark with its full recipe.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await currentUserId();
  if (!userId) {
    return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  }

  const { id } = await params;
  try {
    const recipe = await getSavedRecipeForUser(userId, id);
    return recipe
      ? Response.json({ recipe })
      : errorResponse("NOT_FOUND", "Recipe not found.", 404);
  } catch (error) {
    console.error("Unable to load saved recipe:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to load this recipe.", 500);
  }
}

// Files the bookmark into one of the user's boards, or takes it out of any
// board with { boardId: null }.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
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
    !body ||
    typeof body !== "object" ||
    !("boardId" in body) ||
    (body.boardId !== null &&
      (typeof body.boardId !== "string" || body.boardId.length > 100))
  ) {
    return errorResponse("INVALID_REQUEST", "Provide a board id or null.", 400);
  }

  const { id } = await params;
  try {
    const moved = await moveSavedRecipeToBoard(
      userId,
      id,
      body.boardId as string | null,
    );
    return moved
      ? Response.json({ savedRecipe: moved })
      : errorResponse("NOT_FOUND", "Recipe or board not found.", 404);
  } catch (error) {
    console.error("Unable to move saved recipe:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to move this recipe.", 500);
  }
}

// Removes the bookmark; the recipe itself is not deleted.
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await currentUserId();
  if (!userId) {
    return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  }

  const { id } = await params;
  try {
    const deleted = await deleteSavedRecipeForUser(userId, id);
    return deleted
      ? new Response(null, { status: 204 })
      : errorResponse("NOT_FOUND", "Recipe not found.", 404);
  } catch (error) {
    console.error("Unable to delete saved recipe:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to remove this recipe.", 500);
  }
}
