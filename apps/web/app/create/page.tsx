// Create (/create): make a recipe from a TikTok link or an uploaded video.
// Also the share target: /create?url=&text=&title= (from the Android share
// sheet via the PWA manifest, or an iOS Shortcut) looks for a TikTok link in
// those params and offers to start with it. The params are read here and not
// logged or stored.
import RecipeCreator from "../../components/RecipeCreator";
import { sessionUser } from "../../lib/session";
import { extractTikTokUrlFrom } from "../../lib/tiktok-url";

export const dynamic = "force-dynamic";

// First value of a query param that may repeat.
function first(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

export default async function CreatePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const url = first(params.url);
  const text = first(params.text);
  const title = first(params.title);
  const sharedLink = extractTikTokUrlFrom(url, text, title);
  const somethingShared = Boolean(url?.trim() || text?.trim() || title?.trim());

  const signedIn = Boolean(await sessionUser());

  return (
    <RecipeCreator sharedLink={sharedLink} shareHadNoLink={somethingShared && !sharedLink} signedIn={signedIn} />
  );
}
