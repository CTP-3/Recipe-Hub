// /api/account - the signed-in user's own account. PATCH { name?, units?,
// defaultServings? } changes Settings; DELETE removes the account and all of
// its data (recipes, cookbooks, shopping list, sessions), then the client
// leaves. See docs/specs/account/settings.md.
import { currentUserId } from "@project/auth";
import { accountSettingsSchema, deleteAccount, updateAccountSettings } from "@project/domain";
import { deleteAttachment } from "@project/services";

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

export async function PATCH(request: Request) {
  const userId = await currentUserId();
  if (!userId) return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", "Request body must be JSON.", 400);
  }
  const parsed = accountSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      "INVALID_SETTINGS",
      "Names are 1 to 80 characters, units are US or metric, and servings are 1 to 48.",
      400,
    );
  }
  try {
    const settings = await updateAccountSettings(userId, parsed.data);
    return settings
      ? Response.json({ settings: { name: settings.name, units: settings.units, defaultServings: settings.defaultServings } })
      : errorResponse("NOT_FOUND", "Account not found.", 404);
  } catch (error) {
    console.error("Unable to update settings:", error instanceof Error ? error.message : error);
    return errorResponse("INTERNAL_ERROR", "Unable to save your settings.", 500);
  }
}

export async function DELETE() {
  const userId = await currentUserId();
  if (!userId) return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  try {
    const deleted = await deleteAccount(userId);
    if (!deleted) return errorResponse("NOT_FOUND", "Account not found.", 404);
    for (const key of deleted.blobs) {
      await deleteAttachment(key).catch((error: unknown) =>
        console.warn("Deleted account blob cleanup failed:", error instanceof Error ? error.message : error),
      );
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Unable to delete account:", error instanceof Error ? error.message : error);
    return errorResponse("INTERNAL_ERROR", "Unable to delete your account.", 500);
  }
}
