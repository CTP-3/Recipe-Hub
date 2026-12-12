// Admin edit page (/recipe/:id/edit) for a shared recipe, any visibility.
// The admin check runs on the server before anything is loaded: anyone who
// is not an admin (signed out included), and an unknown recipe, get the
// not-found page, the same as the API. See docs/specs/recipes/video-recipes.md.
import { notFound } from "next/navigation";
import { getRecipeForAdminEdit } from "@project/domain";
import RecipeEditForm from "../../../../components/admin/RecipeEditForm";
import { isAdminSession } from "../../../../lib/admin-session";
import { toEditForm } from "../../../../lib/recipe-edit-form";

export const dynamic = "force-dynamic";

export default async function EditRecipePage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminSession())) notFound();
  const { id } = await params;
  const recipe = await getRecipeForAdminEdit(id);
  if (!recipe) notFound();
  return <RecipeEditForm recipeId={recipe.id} initial={toEditForm(recipe.recipe, recipe.title)} />;
}
