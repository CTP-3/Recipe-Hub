// Recipe detail page (/recipe/:id) for a generated recipe. Visible if it is
// published, owned or bookmarked by the user; otherwise 404. Owners of link
// recipes also get Publish/Unpublish and the regenerate control.
import { notFound } from "next/navigation";
import { currentUserId } from "@project/auth";
import { getAccountSettings, getGeneratedRecipeForUser, savedRecipePayloadSchema } from "@project/domain";
import OriginalVideoAttribution from "../../../components/OriginalVideoAttribution";
import RecipeDetail from "../../../components/RecipeDetail";
import PublishToggle from "../../../components/PublishToggle";
import RegenerateRecipeButton from "../../../components/RegenerateRecipeButton";
import SaveGeneratedRecipeButton from "../../../components/SaveGeneratedRecipeButton";

export const dynamic = "force-dynamic";

// Loads the recipe the current user may read and renders it with save,
// regenerate (owner only) and the video credit.
export default async function RecipeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const userId = await currentUserId();
  const [generated, settings] = await Promise.all([
    getGeneratedRecipeForUser(id, userId),
    userId ? getAccountSettings(userId) : null,
  ]);
  if (!generated) notFound();

  const parsed = savedRecipePayloadSchema.safeParse({
    recipe: generated.recipe,
    transcript: generated.transcript ?? "",
    ocrCandidates: generated.ocrCandidates ?? [],
    model: generated.model ?? "",
    sourceVideo: generated.videoSource.originalUrl,
  });
  if (!parsed.success) notFound();

  const { recipe, transcript, ocrCandidates, model, sourceVideo } = parsed.data;
  const source = generated.videoSource;
  const coverSrc = generated.coverImageKey ? `/api/recipes/media/${generated.id}` : null;

  return (
    <RecipeDetail
      recipe={recipe}
      coverSrc={coverSrc}
      backHref="/"
      backLabel="Back to Explore"
      sharePath={`/recipe/${generated.id}`}
      signedIn={Boolean(userId)}
      defaultServings={settings?.defaultServings ?? null}
      shoppingKey={generated.id}
      attribution={
        <OriginalVideoAttribution
          platform={source.sourcePlatform ?? source.platform}
          videoUrl={source.sourceVideoUrl ?? source.canonicalUrl ?? sourceVideo ?? null}
          creatorUsername={source.sourceCreatorUsername}
          creatorName={source.sourceCreatorName}
          creatorProfileUrl={source.sourceCreatorProfileUrl}
        />
      }
      primaryAction={
        <SaveGeneratedRecipeButton
          recipe={recipe}
          transcript={transcript ?? ""}
          ocrCandidates={ocrCandidates ?? []}
          model={model ?? ""}
          sourceVideo={sourceVideo ?? null}
          generatedRecipeId={generated.id}
          accessToken={null}
          coverImageUrl={coverSrc}
          sourceType={source.sourceType}
          sourceAttribution={{
            sourcePlatform: source.sourcePlatform,
            sourceVideoUrl: source.sourceVideoUrl ?? source.canonicalUrl,
            sourceCreatorUsername: source.sourceCreatorUsername,
            sourceCreatorName: source.sourceCreatorName,
            sourceCreatorProfileUrl: source.sourceCreatorProfileUrl,
          }}
        />
      }
      actions={
        userId && generated.ownerId === userId && source.sourceType === "LINK" ? (
          <div className="space-y-3">
            <PublishToggle
              generatedRecipeId={generated.id}
              initialVisibility={generated.visibility === "PUBLIC" ? "public" : "private"}
            />
            <RegenerateRecipeButton sourceId={source.id} />
          </div>
        ) : undefined
      }
      footer={
        <>
          <p className="text-xs text-ink-soft">
            Added to Recipe Hub by{" "}
            <strong>{generated.owner?.username ?? generated.owner?.name ?? "a Recipe Hub member"}</strong>,
            not the video&apos;s creator. AI-generated recipes may contain mistakes. Check ingredients, amounts,
            temperatures and cooking times before you cook.
          </p>
        </>
      }
    />
  );
}
