// Public entry point for @project/domain: validation and owner-scoped
// database queries for saved recipes, cookbooks, video recipe jobs, video URL
// parsing, USDA nutrition lookups and the shopping list. The web app and worker import from here.

export {
  COOKBOOK_ICONS,
  cookbookCreateSchema,
  cookbookIcon,
  cookbookIconSchema,
  cookbookNameSchema,
  cookbookUpdateSchema,
  createCookbookForUser,
  deleteCookbookForUser,
  getCookbookForUser,
  listCookbooksForUser,
  moveSavedRecipeToCookbook,
  updateCookbookForUser,
  type CookbookIcon,
} from "./cookbooks";
export {
  deleteSavedRecipeForUser,
  getSavedRecipeForUser,
  listSavedRecipesForUser,
  saveRecipeForUser,
  savedRecipePayloadSchema,
  type SavedRecipePayload,
} from "./saved-recipes";
export {
  completeVideoSource,
  createOrReuseVideoSource,
  createVideoAccessToken,
  failStaleVideoSources,
  failVideoSource,
  cancelVideoSource,
  CANCELLED_MESSAGE,
  markVideoSourceNotARecipe,
  INTERRUPTED_MESSAGE,
  PROCESSING_STALE_MS,
  QUEUED_STALE_MS,
  reclaimVideoSource,
  releaseVideoSource,
  touchVideoSource,
  getGeneratedRecipeForUser,
  getVideoRecipeJob,
  getVideoSourceForWorker,
  hashUploadedVideo,
  hashVideoAccessToken,
  listTikTokSourcesMissingAttribution,
  listCreatedRecipesForUser,
  listPublishedRecipes,
  markVideoSourceProcessing,
  normalizeVideoUrl,
  unpublishGeneratedRecipe,
  countRecentSubmissions,
  findKnownVideoSource,
  saveGeneratedRecipeForUser,
  setVideoUploadBlob,
  updateVideoSourceAttribution,
} from "./video-recipes";
export type {
  GeneratedRecipeExtraction,
  NormalizedVideoSource,
  VideoSourceAttribution,
  VideoSubmission,
} from "./video-recipes";
export {
  isTikTokHost,
  isSupportedVideoUrl,
  parseVideoUrl,
  VIDEO_PLATFORM_HOSTS,
} from "./video-url";
export type { ParsedVideoUrl, VideoPlatform } from "./video-url";
export {
  cacheNutritionReference,
  cleanIngredientName,
  findNutritionMatch,
  findNutritionReference,
  normalizeIngredientName,
  nutritionCandidateSchema,
  nutritionCandidatesResponseSchema,
  nutritionFoodSchema,
  nutritionRecipeSchema,
  type NutritionFood,
} from "./nutrition";
export {
  addManualShoppingItem,
  addRecipeToShoppingList,
  MANUAL_SOURCE_PREFIX,
  shoppingManualSchema,
  clearCheckedShoppingItems,
  cleanShoppingText,
  deleteShoppingItem,
  listShoppingItems,
  mergeShoppingInputs,
  normalizeShoppingName,
  normalizeShoppingUnit,
  SHOPPING_LIMITS,
  shoppingAddSchema,
  shoppingItemIdSchema,
  shoppingPatchSchema,
  singularize,
  sumQuantities,
  updateShoppingItem,
  type ShoppingAddInput,
  type ShoppingItemView,
} from "./shopping";
export { isRealRecipe, NOT_A_RECIPE, RECIPE_MINIMUMS, recipeCounts } from "./recipe-validity";
export {
  accountSettingsSchema,
  deleteAccount,
  getAccountSettings,
  UNITS,
  updateAccountSettings,
  type AccountSettingsPatch,
} from "./account";
export { adminEmails, isAdmin } from "./admin";
