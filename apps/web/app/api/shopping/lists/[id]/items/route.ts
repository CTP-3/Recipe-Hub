// POST /api/shopping/lists/:id/items { name, quantity, unit } — adds one item
// typed into "Add an item" to one of the user's lists (201 { item }).
import { currentUserId } from "@project/auth";
import { addShoppingListItem, shoppingIdSchema, shoppingItemInputSchema } from "@project/domain";
import { errorResponse, readJson, unauthenticated } from "../../../http";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  const userId = await currentUserId();
  if (!userId) return unauthenticated();
  const id = shoppingIdSchema.safeParse((await params).id);
  if (!id.success) return errorResponse("NOT_FOUND", "Shopping list not found.", 404);
  const body = await readJson(request);
  if (body === undefined) return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  const input = shoppingItemInputSchema.safeParse(body);
  if (!input.success) {
    return errorResponse(
      "INVALID_ITEM",
      "Send a name (up to 120 characters), a positive quantity or null, and a unit (up to 24 characters) or null.",
      400,
    );
  }
  try {
    const item = await addShoppingListItem(userId, id.data, input.data);
    if (item === "FULL") return errorResponse("LIST_FULL", "A list holds at most 100 items.", 409);
    return item ? Response.json({ item }, { status: 201 }) : errorResponse("NOT_FOUND", "Shopping list not found.", 404);
  } catch (error) {
    console.error("Unable to add shopping item:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to add this item.", 500);
  }
}
