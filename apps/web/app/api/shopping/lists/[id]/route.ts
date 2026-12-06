// /api/shopping/lists/:id — one of the signed-in user's lists. GET returns it
// with its items; DELETE removes it (204). Someone else's or an unknown list
// is 404.
import { currentUserId } from "@project/auth";
import { deleteShoppingList, getShoppingList, shoppingIdSchema } from "@project/domain";
import { errorResponse, unauthenticated } from "../../http";

type Context = { params: Promise<{ id: string }> };
const notFound = () => errorResponse("NOT_FOUND", "Shopping list not found.", 404);

export async function GET(_request: Request, { params }: Context) {
  const userId = await currentUserId();
  if (!userId) return unauthenticated();
  const id = shoppingIdSchema.safeParse((await params).id);
  if (!id.success) return notFound();
  try {
    const found = await getShoppingList(userId, id.data);
    return found ? Response.json(found) : notFound();
  } catch (error) {
    console.error("Unable to load shopping list:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to load this list.", 500);
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  const userId = await currentUserId();
  if (!userId) return unauthenticated();
  const id = shoppingIdSchema.safeParse((await params).id);
  if (!id.success) return notFound();
  try {
    return (await deleteShoppingList(userId, id.data)) ? new Response(null, { status: 204 }) : notFound();
  } catch (error) {
    console.error("Unable to delete shopping list:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to delete this list.", 500);
  }
}
