// /api/shopping/items/:id — one item on one of the user's lists. PATCH
// { checked?, quantity? } updates it; DELETE removes it. Someone else's or an
// unknown item is 404.
import { currentUserId } from "@project/auth";
import { deleteShoppingItem, shoppingIdSchema, shoppingPatchSchema, updateShoppingItem } from "@project/domain";
import { errorResponse, readJson, unauthenticated } from "../../http";

type Context = { params: Promise<{ id: string }> };
const notFound = () => errorResponse("NOT_FOUND", "Shopping item not found.", 404);

export async function PATCH(request: Request, { params }: Context) {
  const userId = await currentUserId();
  if (!userId) return unauthenticated();
  const id = shoppingIdSchema.safeParse((await params).id);
  if (!id.success) return notFound();
  const body = await readJson(request);
  if (body === undefined) return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  const patch = shoppingPatchSchema.safeParse(body);
  if (!patch.success) {
    return errorResponse("INVALID_UPDATE", "Send checked (true/false) and/or quantity (a positive number or null).", 400);
  }
  try {
    const item = await updateShoppingItem(userId, id.data, patch.data);
    return item ? Response.json({ item }) : notFound();
  } catch (error) {
    console.error("Unable to update shopping item:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to update this item.", 500);
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  const userId = await currentUserId();
  if (!userId) return unauthenticated();
  const id = shoppingIdSchema.safeParse((await params).id);
  if (!id.success) return notFound();
  try {
    return (await deleteShoppingItem(userId, id.data)) ? new Response(null, { status: 204 }) : notFound();
  } catch (error) {
    console.error("Unable to delete shopping item:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to delete this item.", 500);
  }
}
