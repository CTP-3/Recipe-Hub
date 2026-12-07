// /api/shopping/lists — the signed-in user's shopping lists, one per recipe.
// GET returns them newest first. POST { recipeId, servings } creates the
// recipe's list (201) or replaces an existing one's servings and items (200),
// with every ingredient scaled from the recipe's servings to `servings`. The
// items are built here from the stored recipe, never taken from the client.
// A recipe the user cannot read is 404.
import { currentUserId } from "@project/auth";
import {
  getGeneratedRecipeForUser,
  listShoppingLists,
  shoppingItemsSchema,
  shoppingListCreateSchema,
  upsertRecipeShoppingList,
} from "@project/domain";
import { baseServings } from "../../../../lib/scale-quantity";
import { toShoppingInputs } from "../../../../lib/shopping";
import { errorResponse, readJson, unauthenticated } from "../http";

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthenticated();
  try {
    return Response.json({ lists: await listShoppingLists(userId) });
  } catch (error) {
    console.error("Unable to list shopping lists:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to load your shopping lists.", 500);
  }
}

export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return unauthenticated();
  const body = await readJson(request);
  if (body === undefined) return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  const parsed = shoppingListCreateSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("INVALID_LIST", "Send a recipeId and servings from 1 to 48.", 400);
  }
  const { recipeId, servings } = parsed.data;
  try {
    const recipe = await getGeneratedRecipeForUser(recipeId, userId);
    const data = recipe?.recipe && typeof recipe.recipe === "object" ? (recipe.recipe as Record<string, unknown>) : null;
    if (!recipe || !data) return errorResponse("NOT_FOUND", "Recipe not found.", 404);
    const base = baseServings(data.servings as string | number | null | undefined);
    // With stated servings, scale to them; without, `servings` counts batches.
    const factor = base ? servings / base : servings;
    const ingredients = Array.isArray(data.ingredients) ? data.ingredients : [];
    const items = shoppingItemsSchema.safeParse(toShoppingInputs(ingredients, factor));
    if (!items.success) return errorResponse("INVALID_LIST", "This recipe's ingredients can't be listed.", 422);
    const result = await upsertRecipeShoppingList(userId, recipeId, servings, items.data);
    return Response.json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    console.error("Unable to create shopping list:", error);
    return errorResponse("INTERNAL_ERROR", "Unable to make this list.", 500);
  }
}
