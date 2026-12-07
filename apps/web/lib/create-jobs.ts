// Shared pieces of the Create flow (RecipeCreator, JobProcessing,
// GeneratedRecipeResult): the recipe and job shapes returned by
// /api/recipes/jobs, their shape checks, polling settings, and the
// in-progress job kept in localStorage.

// Ingredients and steps arrive either as plain text or structured objects
// from the extraction service.
export type Ingredient = string | {
  name?: string;
  item?: string;
  quantity?: string | number | null;
  unit?: string | null;
  estimated?: boolean;
  said?: string | null;
  notes?: string | null;
};

export type Instruction = string | {
  step?: number;
  instruction?: string;
};

// The recipe shape returned by the extraction service.
export type Recipe = {
  title: string;
  description?: string | null;
  servings?: string | number | null;
  prep_time?: string | null;
  cook_time?: string | null;
  prep_minutes?: number | null;
  cook_minutes?: number | null;
  temperature?: string | null;
  ingredients: Ingredient[];
  instructions: Instruction[];
  tips?: string[];
  equipment?: string[];
  dietary_tags?: string[];
  missing_information?: string[] | string | null;
};

// Text read from the video frames, with its timestamp in seconds.
export type OcrCandidate = {
  time: number;
  text: string;
};

// True for a plain object (not null, not an array).
export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

// True for a real value; hides blanks and the model's 'unknown' / 'not
// specified' placeholders.
export function hasKnownValue(value: string | number | null | undefined): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  const normalized = value?.trim().toLowerCase();
  return Boolean(normalized && normalized !== "unknown" && normalized !== "not specified");
}

// Shape check for one ingredient from the server.
export function isIngredient(value: unknown): value is Ingredient {
  if (typeof value === "string") return true;
  if (!isRecord(value)) return false;

  return (
    ((typeof value.name === "string" && value.name.trim().length > 0) ||
      (typeof value.item === "string" && value.item.trim().length > 0)) &&
    (value.quantity === undefined ||
      value.quantity === null ||
      (typeof value.quantity === "string" && value.quantity.trim().length > 0) ||
      (typeof value.quantity === "number" &&
        Number.isFinite(value.quantity) &&
        value.quantity >= 0)) &&
    (value.unit === undefined ||
      value.unit === null ||
      typeof value.unit === "string") &&
    (value.estimated === undefined || typeof value.estimated === "boolean") &&
    (value.said === undefined ||
      value.said === null ||
      typeof value.said === "string") &&
    (value.notes === undefined ||
      value.notes === null ||
      typeof value.notes === "string")
  );
}

// Shape check for one instruction from the server.
export function isInstruction(value: unknown): value is Instruction {
  if (typeof value === "string") return true;
  return (
    isRecord(value) &&
    (value.step === undefined || typeof value.step === "number") &&
    typeof value.instruction === "string"
  );
}

// Shape check for a whole recipe from the server.
export function isRecipe(value: unknown): value is Recipe {
  if (!isRecord(value)) return false;

  return (
    typeof value.title === "string" &&
    value.title.trim().length > 0 &&
    (value.description === undefined ||
      value.description === null ||
      typeof value.description === "string") &&
    (value.servings === undefined ||
      value.servings === null ||
      typeof value.servings === "string" ||
      typeof value.servings === "number") &&
    (value.prep_time === undefined ||
      value.prep_time === null ||
      typeof value.prep_time === "string") &&
    (value.cook_time === undefined ||
      value.cook_time === null ||
      typeof value.cook_time === "string") &&
    (value.temperature === undefined ||
      value.temperature === null ||
      typeof value.temperature === "string") &&
    Array.isArray(value.ingredients) &&
    value.ingredients.every(isIngredient) &&
    Array.isArray(value.instructions) &&
    value.instructions.every(isInstruction) &&
    (value.equipment === undefined ||
      (Array.isArray(value.equipment) &&
        value.equipment.every((item) => typeof item === "string"))) &&
    (value.tips === undefined ||
      (Array.isArray(value.tips) &&
        value.tips.every((item) => typeof item === "string"))) &&
    (value.dietary_tags === undefined ||
      (Array.isArray(value.dietary_tags) &&
        value.dietary_tags.every((item) => typeof item === "string"))) &&
    (value.missing_information === undefined ||
      value.missing_information === null ||
      typeof value.missing_information === "string" ||
      (Array.isArray(value.missing_information) &&
        value.missing_information.every((item) => typeof item === "string")))
  );
}

// Upload limit and job polling settings.
export const MAX_SIZE = 25 * 1024 * 1024;
export const JOB_POLL_INTERVAL_MS = 2_000;
export const JOB_MAX_POLL_FAILURES = 5;
export const JOB_MAX_WAIT_MS = 20 * 60 * 1_000;

// The finished recipe inside a job status response.
export type JobRecipe = {
  id: string;
  title: string;
  recipe: Recipe;
  transcript: string;
  ocrCandidates: OcrCandidate[];
  model: string;
  coverImageUrl: string | null;
  visibility?: string;
};

export type JobStatus = "queued" | "processing" | "ready" | "failed" | "not_a_recipe";
// Original-video credit returned with a job.
export type SourceAttribution = {
  sourcePlatform: string | null;
  sourceVideoUrl: string | null;
  sourceCreatorUsername: string | null;
  sourceCreatorName: string | null;
  sourceCreatorProfileUrl: string | null;
};

// Picks the attribution fields out of a job response, using null for missing
// ones.
export function readSourceAttribution(value: Record<string, unknown>): SourceAttribution {
  return {
    sourcePlatform:
      typeof value.sourcePlatform === "string" ? value.sourcePlatform : null,
    sourceVideoUrl:
      typeof value.sourceVideoUrl === "string" ? value.sourceVideoUrl : null,
    sourceCreatorUsername:
      typeof value.sourceCreatorUsername === "string"
        ? value.sourceCreatorUsername
        : null,
    sourceCreatorName:
      typeof value.sourceCreatorName === "string" ? value.sourceCreatorName : null,
    sourceCreatorProfileUrl:
      typeof value.sourceCreatorProfileUrl === "string"
        ? value.sourceCreatorProfileUrl
        : null,
  };
}

// True for a known job status.
export function isJobStatus(value: unknown): value is JobStatus {
  return (
    value === "queued" ||
    value === "processing" ||
    value === "ready" ||
    value === "failed" ||
    value === "not_a_recipe"
  );
}

// Shape check for the recipe inside a job response.
export function isJobRecipe(value: unknown): value is JobRecipe {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    isRecipe(value.recipe) &&
    typeof value.transcript === "string" &&
    typeof value.model === "string" &&
    (value.coverImageUrl === null || typeof value.coverImageUrl === "string") &&
    Array.isArray(value.ocrCandidates) &&
    value.ocrCandidates.every(
      (candidate) =>
        isRecord(candidate) &&
        typeof candidate.time === "number" &&
        typeof candidate.text === "string",
    )
  );
}

// The error message from an API error response, or a generic one.
export function jobError(value: unknown): string {
  if (
    isRecord(value) &&
    isRecord(value.error) &&
    typeof value.error.message === "string"
  ) {
    return value.error.message;
  }
  if (isRecord(value) && typeof value.error === "string") return value.error;
  return "Recipe extraction failed. Please try again.";
}


// localStorage key for the job in progress, so Create can send the user back
// to its processing screen, and the processing screen can read the guest
// access token after a refresh. Holds only the job id, its guest access token
// and the source type - never the video link.
export const ACTIVE_JOB_KEY = "recipe-hub:active-job";

export type ActiveJob = { sourceId: string; accessToken: string; sourceType: "LINK" | "UPLOAD" };
export type Progress = "submitting" | "queued" | "processing";

export const EMPTY_ATTRIBUTION: SourceAttribution = {
  sourcePlatform: null,
  sourceVideoUrl: null,
  sourceCreatorUsername: null,
  sourceCreatorName: null,
  sourceCreatorProfileUrl: null,
};

// Reads the saved in-progress job, ignoring anything malformed.
export function readActiveJob(): ActiveJob | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(ACTIVE_JOB_KEY) ?? "null");
    if (
      isRecord(value) &&
      typeof value.sourceId === "string" &&
      typeof value.accessToken === "string" &&
      (value.sourceType === "LINK" || value.sourceType === "UPLOAD")
    ) {
      return value as ActiveJob;
    }
  } catch {
    // Unreadable storage is treated as no job.
  }
  return null;
}

// Remembers the job in progress (see ACTIVE_JOB_KEY).
export function writeActiveJob(job: ActiveJob) {
  try {
    localStorage.setItem(ACTIVE_JOB_KEY, JSON.stringify(job));
  } catch {
    // Private mode without storage: the job still runs; resuming won't.
  }
}

// Forgets the job in progress.
export function clearActiveJob() {
  try {
    localStorage.removeItem(ACTIVE_JOB_KEY);
  } catch {
    // Nothing to clear.
  }
}
