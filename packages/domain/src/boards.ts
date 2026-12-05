// Cookbook boards: owner-scoped folders for saved recipes. Every function takes
// the current user's id and only ever touches that user's rows; a board or
// bookmark belonging to someone else behaves exactly like one that does not
// exist (callers turn null/false into 404).
import { prisma } from "@project/db";
import { z } from "zod";

// A board name: trimmed, 1-60 characters.
export const boardNameSchema = z.string().trim().min(1).max(60);

// Prisma's unique-constraint error code (a board with this name already exists).
function isUniqueConstraintError(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "P2002"
  );
}

// The user's boards, oldest first, each with how many saved recipes it holds.
export async function listBoardsForUser(userId: string) {
  const boards = await prisma.board.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      createdAt: true,
      _count: { select: { savedRecipes: true } },
    },
  });
  return boards.map(({ _count, ...board }) => ({
    ...board,
    recipeCount: _count.savedRecipes,
  }));
}

// Creates a board. Returns "duplicate" when the user already has a board with
// this name, so the route can answer 409 instead of creating a second one.
export async function createBoardForUser(userId: string, name: string) {
  try {
    return await prisma.board.create({
      data: { userId, name },
      select: { id: true, name: true, createdAt: true },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) return "duplicate" as const;
    throw error;
  }
}

// Deletes one of the user's boards. Its recipes stay saved and return to the
// unsorted list (the foreign key is ON DELETE SET NULL). False if not theirs.
export async function deleteBoardForUser(userId: string, boardId: string) {
  const result = await prisma.board.deleteMany({
    where: { id: boardId, userId },
  });
  return result.count > 0;
}

// Moves one of the user's saved recipes into one of their boards, or out of
// any board when boardId is null. Returns null when either the bookmark or the
// board is missing or belongs to someone else.
export async function moveSavedRecipeToBoard(
  userId: string,
  savedRecipeId: string,
  boardId: string | null,
) {
  return prisma.$transaction(async (transaction) => {
    if (boardId !== null) {
      const board = await transaction.board.findFirst({
        where: { id: boardId, userId },
        select: { id: true },
      });
      if (!board) return null;
    }
    const moved = await transaction.savedRecipe.updateMany({
      where: { id: savedRecipeId, userId },
      data: { boardId },
    });
    if (moved.count === 0) return null;
    return { id: savedRecipeId, boardId };
  });
}
