// /my-recipes is kept so old links still work. Its tabs moved: Create is now
// /create, Created is Cookbook > My transcriptions, and Saved is /cookbook.
// Query params such as resumeSave=1 are carried over.
import { redirect } from "next/navigation";

export default async function MyRecipesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { tab, ...rest } = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(rest)) {
    if (typeof value === "string") query.set(key, value);
  }
  if (tab === "create") redirect(`/create${query.size ? `?${query}` : ""}`);
  if (tab === "created") query.set("tab", "transcriptions");
  redirect(`/cookbook${query.size ? `?${query}` : ""}`);
}
