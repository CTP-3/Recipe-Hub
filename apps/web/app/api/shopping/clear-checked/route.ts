// POST /api/shopping/clear-checked - deletes the signed-in user's checked
// shopping items and returns { deleted }.
import { currentUserId } from "@project/auth";
import { clearCheckedShoppingItems } from "@project/domain";

export async function POST() {
  const userId = await currentUserId();
  if (!userId) {
    return Response.json({ error: { code: "UNAUTHENTICATED", message: "Authentication required." } }, { status: 401 });
  }
  try {
    return Response.json({ deleted: await clearCheckedShoppingItems(userId) });
  } catch (error) {
    console.error("Unable to clear checked shopping items:", error);
    return Response.json(
      { error: { code: "INTERNAL_ERROR", message: "Unable to clear checked items." } },
      { status: 500 },
    );
  }
}
