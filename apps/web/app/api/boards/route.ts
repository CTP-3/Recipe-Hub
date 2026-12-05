// /api/boards - the signed-in user's Cookbook boards. GET lists them with
// recipe counts; POST { name } creates one (409 if the name is taken).
import { currentUserId } from "@project/auth";
import {
  boardNameSchema,
  createBoardForUser,
  listBoardsForUser,
} from "@project/domain";

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

// Lists the user's boards, oldest first.
export async function GET() {
  const userId = await currentUserId();
  if (!userId) {
    return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  }
  try {
    return Response.json({ boards: await listBoardsForUser(userId) });
  } catch (error) {
    console.error("Unable to list boards:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to load your boards.", 500);
  }
}

// Creates a board from a 1-60 character name.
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
  const name = boardNameSchema.safeParse(
    body && typeof body === "object" && "name" in body ? body.name : undefined,
  );
  if (!name.success) {
    return errorResponse("INVALID_NAME", "Board names are 1 to 60 characters.", 400);
  }
  try {
    const board = await createBoardForUser(userId, name.data);
    if (board === "duplicate") {
      return errorResponse("DUPLICATE_BOARD", "You already have a board with that name.", 409);
    }
    return Response.json({ board: { ...board, recipeCount: 0 } }, { status: 201 });
  } catch (error) {
    console.error("Unable to create board:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to create this board.", 500);
  }
}
