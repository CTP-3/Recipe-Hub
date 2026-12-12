// Recipe detail page (/recipe/:id) for a generated recipe. Visible if it is
// published, or the user contributed or saved it; otherwise 404. The only
// actions are Save to cookbook and Add to list; admins also get Unpublish,
// Change cover image and Edit recipe.
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@project/auth";
import { getAccountSettings, getGeneratedRecipeForUser, isAdmin, savedRecipePayloadSchema } from "@project/domain";
import OriginalVideoAttribution from "../../../components/OriginalVideoAttribution";
import RecipeDetail from "../../../components/RecipeDetail";
import SaveGeneratedRecipeButton from "../../../components/SaveGeneratedRecipeButton";
import UnpublishRecipeButton from "../../../components/UnpublishRecipeButton";
import ChangeCoverButton from "../../../components/admin/ChangeCoverButton";
import { recipeCoverUrl } from "../../../lib/recipe-cover-url";

export const dynamic = "force-dynamic";

// Loads the recipe the current user may read and renders it with save, add
// to list and the video credit.
export default async function RecipeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  const userId = session?.user?.id ?? null;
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
  const coverSrc = recipeCoverUrl(generated);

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
        isAdmin(session?.user?.email) ? (
          <UnpublishRecipeButton recipeId={generated.id} published={generated.visibility === "PUBLIC"}>
            <ChangeCoverButton recipeId={generated.id} />
            <Link
              href={`/recipe/${encodeURIComponent(generated.id)}/edit`}
              className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-brand px-4 text-sm font-bold text-brand hover:bg-sage-soft"
            >
              Edit recipe
            </Link>
          </UnpublishRecipeButton>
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
