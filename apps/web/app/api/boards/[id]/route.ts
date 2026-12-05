// /api/boards/:id - DELETE removes one of the signed-in user's boards. Its
// recipes stay saved and go back to the unsorted list. Someone else's board
// returns 404.
import { currentUserId } from "@project/auth";
import { deleteBoardForUser } from "@project/domain";

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

// Deletes the board if it belongs to the caller.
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
    return (await deleteBoardForUser(userId, id))
      ? new Response(null, { status: 204 })
      : errorResponse("NOT_FOUND", "Board not found.", 404);
  } catch (error) {
    console.error("Unable to delete board:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to delete this board.", 500);
  }
}
