// Admins are the accounts whose email is in ADMIN_EMAILS (comma-separated,
// server-only). Empty or unset means nobody is an admin. Admins can take a
// recipe off Explore; see docs/specs/recipes/video-recipes.md.

export function adminEmails(value = process.env.ADMIN_EMAILS): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email.includes("@")),
  );
}

export function isAdmin(email: string | null | undefined, value = process.env.ADMIN_EMAILS): boolean {
  return Boolean(email) && adminEmails(value).has(email!.trim().toLowerCase());
}
