// Saved recipe detail page (/my-recipes/saved/:id): one of the signed-in
// user's bookmarks in full. Someone else's bookmark shows 404.
import { notFound } from "next/navigation";
import { currentUserId } from "@project/auth";
import { getAccountSettings, getSavedRecipeForUser, savedRecipePayloadSchema } from "@project/domain";
import OriginalVideoAttribution from "../../../../components/OriginalVideoAttribution";
import RecipeDetail from "../../../../components/RecipeDetail";
import { recipeCoverUrl } from "../../../../lib/recipe-cover-url";

export const dynamic = "force-dynamic";

// Loads the bookmark for the current user and renders the recipe and its
// video credit.
export default async function SavedRecipePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const userId = await currentUserId();
  if (!userId) notFound();

  const { id } = await params;
  const [saved, settings] = await Promise.all([getSavedRecipeForUser(userId, id), getAccountSettings(userId)]);
  if (!saved) notFound();

  const generated = saved.generatedRecipe;
  const payload = savedRecipePayloadSchema.safeParse(
    generated
      ? {
          recipe: generated.recipe,
          transcript: generated.transcript ?? "",
          ocrCandidates: generated.ocrCandidates ?? [],
          model: generated.model ?? "",
          sourceVideo: saved.sourceVideo,
        }
      : saved.recipe,
  );
  if (!payload.success) notFound();

  const { recipe } = payload.data;
  const source = generated?.videoSource;

  return (
    <RecipeDetail
      recipe={recipe}
      coverSrc={generated ? recipeCoverUrl(generated) : null}
      backHref="/cookbook"
      backLabel="Back to Cookbook"
      signedIn
      defaultServings={settings?.defaultServings ?? null}
      shoppingKey={generated?.id}
      attribution={
        source ? (
          <OriginalVideoAttribution
            platform={source.sourcePlatform ?? source.platform}
            videoUrl={source.sourceVideoUrl ?? source.canonicalUrl ?? saved.sourceVideo}
            creatorUsername={source.sourceCreatorUsername}
            creatorName={source.sourceCreatorName}
            creatorProfileUrl={source.sourceCreatorProfileUrl}
          />
        ) : saved.sourceVideo ? (
          <p className="text-sm text-ink-soft">Source video: {saved.sourceVideo}</p>
        ) : null
      }
      footer={
        <>
          <p className="text-xs text-ink-soft">
            AI-generated recipes may contain mistakes. Check ingredients, amounts,
            temperatures and cooking times before you cook.
          </p>
        </>
      }
    />
  );
}
