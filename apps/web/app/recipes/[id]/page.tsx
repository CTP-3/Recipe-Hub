// Old recipe URL (/recipes/:id), kept so earlier links keep working: sends
// the visitor to /recipe/:id.
import { redirect } from "next/navigation";

export default async function OldRecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/recipe/${encodeURIComponent(id)}`);
}
