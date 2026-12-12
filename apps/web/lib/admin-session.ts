// True when the signed-in session's email is listed in ADMIN_EMAILS. The only
// source of admin identity: never a client-supplied id or flag.
// See docs/specs/recipes/video-recipes.md.
import { auth } from "@project/auth";
import { isAdmin } from "@project/domain";

export async function isAdminSession(): Promise<boolean> {
  const session = await auth();
  return Boolean(session?.user?.id) && isAdmin(session?.user?.email);
}
