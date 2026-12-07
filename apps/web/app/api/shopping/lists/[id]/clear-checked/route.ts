// POST /api/shopping/lists/:id/clear-checked — deletes the checked items of
// one of the user's lists ({ count }).
import { currentUserId } from "@project/auth";
import { clearCheckedShoppingItems, shoppingIdSchema } from "@project/domain";
import { errorResponse, unauthenticated } from "../../../http";

type Context = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Context) {
  const userId = await currentUserId();
  if (!userId) return unauthenticated();
  const id = shoppingIdSchema.safeParse((await params).id);
  if (!id.success) return errorResponse("NOT_FOUND", "Shopping list not found.", 404);
  try {
    const count = await clearCheckedShoppingItems(userId, id.data);
    return count === null ? errorResponse("NOT_FOUND", "Shopping list not found.", 404) : Response.json({ count });
  } catch (error) {
    console.error("Unable to clear checked items:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to clear checked items.", 500);
  }
}
