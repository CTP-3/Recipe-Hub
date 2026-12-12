// Create · already made (/create/already/:recipeId): someone already turned
// this video into a recipe, so nothing was processed. Shows the recipe card
// and opens it. An admin on an unpublished recipe they cannot otherwise read
// sees "isn't available" plus Open recipe (admin). See
// docs/specs/recipes/share-link-create.md and video-recipes.md.
import { auth } from "@project/auth";
import { getGeneratedRecipeForAdmin, getGeneratedRecipeForUser, isAdmin } from "@project/domain";
import AlreadyMade from "../../../../components/create/AlreadyMade";
import { recipeCoverUrl } from "../../../../lib/recipe-cover-url";

export const dynamic = "force-dynamic";

export default async function AlreadyMadePage({ params }: { params: Promise<{ recipeId: string }> }) {
  const { recipeId } = await params;
  const session = await auth();
  const userId = session?.user?.id ?? null;
  const validId = /^[a-z0-9]{10,40}$/i.test(recipeId);
  const recipe = validId ? await getGeneratedRecipeForUser(recipeId, userId) : null;
  if (!recipe) {
    const adminRecipe =
      validId && userId && isAdmin(session?.user?.email) ? await getGeneratedRecipeForAdmin(recipeId) : null;
    return <AlreadyMade recipe={null} adminRecipeId={adminRecipe?.id ?? null} />;
  }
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
