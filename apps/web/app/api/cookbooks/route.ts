// /api/cookbooks - the signed-in user's cookbooks. GET lists them with recipe
// counts and icons; POST { name, icon? } creates one (icon defaults to
// "book"; 409 if the name is taken). See docs/specs/recipes/cookbooks.md.
import { currentUserId } from "@project/auth";
import { cookbookCreateSchema, createCookbookForUser, listCookbooksForUser } from "@project/domain";

// Builds the standard { error: { code, message } } JSON response.
function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return errorResponse("UNAUTHENTICATED", "Authentication required.", 401);
  try {
    return Response.json({ cookbooks: await listCookbooksForUser(userId) });
  } catch (error) {
    console.error("Unable to list cookbooks:", error instanceof Error ? error.message : error);
    return errorResponse("INTERNAL_ERROR", "Unable to load your cookbooks.", 500);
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
  const parsed = cookbookCreateSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("INVALID_COOKBOOK", "Give a name of 1 to 60 characters and one of the listed icons.", 400);
  }
  try {
    const cookbook = await createCookbookForUser(userId, parsed.data);
    if (cookbook === "duplicate") {
      return errorResponse("DUPLICATE_COOKBOOK", "You already have a cookbook with that name.", 409);
    }
    return Response.json({ cookbook }, { status: 201 });
  } catch (error) {
    console.error("Unable to create cookbook:", error instanceof Error ? error.message : error);
    return errorResponse("INTERNAL_ERROR", "Unable to create this cookbook.", 500);
  }
}
