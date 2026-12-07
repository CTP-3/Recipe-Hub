// Resolves the current user exclusively from the Auth.js database session.
import { auth } from "./auth";

// Returns the signed-in user's id, or null when nobody is signed in. Every
// owner-scoped query starts here.
export async function currentUserId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}
