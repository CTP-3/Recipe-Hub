// /api/shopping - the signed-in user's shopping list. GET lists it (unchecked
// first); POST { recipe: { key, title }, items: [{ name, quantity, unit }] }
// adds a recipe's ingredients, merging by name + unit, and replaces that
// recipe's earlier contribution when it is added again.
import { currentUserId } from "@project/auth";
import { addRecipeToShoppingList, listShoppingItems, shoppingAddSchema } from "@project/domain";

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  try {
    return Response.json({ items: await listShoppingItems(userId) });
  } catch (error) {
    console.error("Unable to list shopping items:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to load your shopping list.", 500);
  }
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
  const parsed = shoppingAddSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "INVALID_ITEMS",
      "Send a recipe and 1 to 100 items with a name (up to 120 characters), a positive quantity or null, and a unit (up to 24 characters) or null.",
      400,
    );
  }
  try {
    const result = await addRecipeToShoppingList(userId, parsed.data);
    return Response.json(result, { status: 201 });
  } catch (error) {
    console.error("Unable to add to shopping list:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to add these ingredients.", 500);
  }
}
