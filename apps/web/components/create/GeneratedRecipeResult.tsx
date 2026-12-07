"use client";

// A finished recipe shown inside the Create flow, for visitors who cannot
// open /recipe/:id (guests, who only hold the job's access token) and after
// signing in to save. Same recipe page as everywhere else; the only actions
// are Save to cookbook and Add to list (the recipe is already on Explore).
import type { OcrCandidate, Recipe, SourceAttribution } from "../../lib/create-jobs";
import OriginalVideoAttribution from "../OriginalVideoAttribution";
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
