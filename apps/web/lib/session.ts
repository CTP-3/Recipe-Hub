// Server-only helpers for reading the signed-in user without crashing when
// Google sign-in is not configured (a fresh clone without .env.local).
import { auth } from "@project/auth";

// True when all three Auth.js / Google settings are present.
export function authConfigured(): boolean {
  return Boolean(
    process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET && process.env.AUTH_SECRET,
  );
}

// The signed-in user's display details, or null when signed out, when auth
// is not configured, or when the session store cannot be reached.
export async function sessionUser(): Promise<{
  name: string | null;
  email: string | null;
  image: string | null;
} | null> {
  if (!authConfigured()) return null;
  try {
    const session = await auth();
    if (!session?.user) return null;
    return {
      name: session.user.name ?? null,
      email: session.user.email ?? null,
      image: session.user.image ?? null,
    };
  } catch {
    return null;
  }
}
