// POST /api/shopping/items { name, quantity, unit } - adds one item typed
// into "Add an item" to the signed-in user's list, merging with a row of the
// same name and unit. 201 with the resulting row; 400 INVALID_ITEM.
import { currentUserId } from "@project/auth";
import { addManualShoppingItem, shoppingManualSchema } from "@project/domain";

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  }
  const parsed = shoppingManualSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("INVALID_ITEM", "Give the item a name (up to 120 characters) and a positive amount, if any.", 400);
  }
  try {
    const item = await addManualShoppingItem(userId, parsed.data);
    return item ? Response.json({ item }, { status: 201 }) : errorResponse("INVALID_ITEM", "Give the item a name.", 400);
  } catch (error) {
    console.error("Unable to add shopping item:", error instanceof Error ? error.message : error);
    return errorResponse("INTERNAL_ERROR", "Unable to add this item.", 500);
  }
}
