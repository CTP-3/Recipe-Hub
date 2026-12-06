"use client";

// A finished recipe shown inside the Create flow, for visitors who cannot
// open /recipe/:id (guests, who only hold the job's access token) and after
// signing in to save. Same recipe page as everywhere else, with Save to
// cookbook, Add to list and, for link recipes, Publish to Explore.
import { signInToSaveGeneratedRecipe } from "../../app/auth-actions";
import { PENDING_RECIPE_KEY } from "../../lib/saved-recipes";
import type { OcrCandidate, Recipe, SourceAttribution } from "../../lib/create-jobs";
import OriginalVideoAttribution from "../OriginalVideoAttribution";
import PublishToggle from "../PublishToggle";
import RecipeDetail from "../RecipeDetail";
import SaveGeneratedRecipeButton from "../SaveGeneratedRecipeButton";

export type GeneratedResult = {
  recipe: Recipe;
  generatedRecipeId: string | null;
  transcript: string;
  ocrCandidates: OcrCandidate[];
  model: string;
  sourceVideo: string | null;
  accessToken: string | null;
  coverImageUrl: string | null;
  sourceType: "LINK" | "UPLOAD" | null;
  sourceAttribution: SourceAttribution;
  visibility: "private" | "public";
};

export default function GeneratedRecipeResult({
  result,
  signedIn,
  onBack,
  message = "",
}: {
  result: GeneratedResult;
  signedIn: boolean;
  onBack: () => void;
  message?: string;
}) {
  const { recipe, generatedRecipeId, sourceType, sourceAttribution } = result;
  const missing = Array.isArray(recipe.missing_information)
    ? recipe.missing_information
    : recipe.missing_information
      ? [recipe.missing_information]
      : [];

  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">
        {message}
      </p>
      <RecipeDetail
        recipe={{
          ...recipe,
          ingredients: recipe.ingredients ?? [],
          instructions: (recipe.instructions ?? []).map((step) =>
            typeof step === "string" ? step : { instruction: step.instruction ?? "" },
          ),
        }}
        coverSrc={result.coverImageUrl}
        onBack={onBack}
        backLabel="Make another recipe"
        signedIn={signedIn}
        shoppingKey={generatedRecipeId ?? undefined}
        attribution={
          sourceType === "LINK" ? (
            <OriginalVideoAttribution
              platform={sourceAttribution.sourcePlatform}
              videoUrl={sourceAttribution.sourceVideoUrl ?? result.sourceVideo}
              creatorUsername={sourceAttribution.sourceCreatorUsername}
              creatorName={sourceAttribution.sourceCreatorName}
              creatorProfileUrl={sourceAttribution.sourceCreatorProfileUrl}
            />
          ) : null
        }
        primaryAction={
          <SaveGeneratedRecipeButton
            recipe={recipe}
            transcript={result.transcript}
            ocrCandidates={result.ocrCandidates}
            model={result.model}
            sourceVideo={result.sourceVideo}
            generatedRecipeId={generatedRecipeId}
            accessToken={result.accessToken}
            coverImageUrl={result.coverImageUrl}
            sourceType={sourceType}
            sourceAttribution={sourceAttribution}
          />
        }
        actions={
          generatedRecipeId && sourceType === "LINK" ? (
            <PublishToggle
              generatedRecipeId={generatedRecipeId}
              initialVisibility={result.visibility}
              onSignInNeeded={async (visibility) => {
                // Park the recipe so it can be restored after signing in.
                sessionStorage.setItem(PENDING_RECIPE_KEY, JSON.stringify({ ...result, visibility }));
                await signInToSaveGeneratedRecipe();
              }}
            />
          ) : undefined
        }
        footer={
          <>
            {missing.length > 0 && (
              <section aria-labelledby="missing-heading" className="rounded-[16px] bg-terracotta-soft p-4">
                <h2 id="missing-heading" className="font-display text-lg font-bold">
                  The video didn&apos;t say
                </h2>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {missing.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </section>
            )}
            <p className="text-xs text-ink-soft">
              {result.model ? `Generated with ${result.model}. ` : ""}AI-generated recipes may contain mistakes. Check
              ingredients, amounts, temperatures and cooking times before you cook.
            </p>
          </>
        }
      />
    </>
  );
}
