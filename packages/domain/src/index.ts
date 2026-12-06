// Public entry point for @project/domain: validation and owner-scoped
// database queries for saved recipes, boards, video recipe jobs, video URL
// parsing and USDA nutrition lookups. The web app and worker import from here.

export {
  boardNameSchema,
  createBoardForUser,
  deleteBoardForUser,
  listBoardsForUser,
  moveSavedRecipeToBoard,
} from "./boards";
export {
  deleteSavedRecipeForUser,
  getSavedRecipeForUser,
  listSavedRecipesForUser,
  saveRecipeForUser,
  savedRecipePayloadSchema,
  type SavedRecipePayload,
} from "./saved-recipes";
export {
  completeFromGuestExtraction,
  completeVideoSource,
  createOrReuseVideoSource,
  createVideoAccessToken,
  failStaleVideoSources,
  failVideoSource,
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
  publishGeneratedRecipe,
  queueRecipeRegeneration,
  saveGeneratedRecipeForUser,
  setVideoUploadBlob,
  updateVideoSourceAttribution,
} from "./video-recipes";
export type {
  GeneratedRecipeExtraction,
  NormalizedVideoSource,
  VideoSourceAttribution,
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
  linkExistingNutrition,
  normalizeIngredientName,
  nutritionCandidateSchema,
  nutritionCandidatesResponseSchema,
  nutritionConfirmSchema,
  nutritionFoodSchema,
  nutritionRecipeSchema,
  nutritionSearchSchema,
  saveNutritionSelection,
  type NutritionFood,
} from "./nutrition";
