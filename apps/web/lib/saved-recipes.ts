// Browser storage key for the sign-in-to-save flow: when a signed-out user
// saves a generated recipe, SaveGeneratedRecipeButton parks it in
// sessionStorage under this key, and RecipeCreator finishes the save after
// the user comes back from sign-in.
export const PENDING_RECIPE_KEY = 'recipe-hub:pending-recipe';
