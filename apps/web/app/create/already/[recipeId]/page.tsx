// Create · already made (/create/already/:recipeId): someone already turned
// this video into a recipe, so nothing was processed. Shows the recipe card
// and opens it. See docs/specs/recipes/share-link-create.md.
import { currentUserId } from "@project/auth";
import { getGeneratedRecipeForUser } from "@project/domain";
import AlreadyMade from "../../../../components/create/AlreadyMade";
import { recipeCoverUrl } from "../../../../lib/recipe-cover-url";

export const dynamic = "force-dynamic";

export default async function AlreadyMadePage({ params }: { params: Promise<{ recipeId: string }> }) {
  const { recipeId } = await params;
  const userId = await currentUserId();
  const recipe = /^[a-z0-9]{10,40}$/i.test(recipeId) ? await getGeneratedRecipeForUser(recipeId, userId) : null;
  if (!recipe) return <AlreadyMade recipe={null} />;
  const source = recipe.videoSource;
  return (
    <AlreadyMade
      recipe={{
        id: recipe.id,
        title: recipe.title,
        coverSrc: recipeCoverUrl(recipe),
        creator: source.sourceCreatorName ?? (source.sourceCreatorUsername ? `@${source.sourceCreatorUsername}` : null),
      }}
    />
  );
}
