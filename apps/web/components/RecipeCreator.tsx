"use client";

// The Create screen: turn a TikTok link or an uploaded video into a recipe.
// Three stages: choose (paste a link / upload a video, with share-sheet and
// clipboard links offered for confirmation) -> progress (submits to
// /api/recipes/jobs and polls /api/recipes/jobs/:id; the job runs on the
// server, so the user can leave and come back) -> the recipe page
// /recipe/:id when this visitor can open it, otherwise (guests) the result
// shown here with Save to cookbook and Publish. Works signed out; saving asks the user to
// sign in and resumes afterwards. See docs/specs/recipes/share-link-create.md.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { signInToSaveGeneratedRecipe } from "../app/auth-actions";
import { PENDING_RECIPE_KEY } from "../lib/saved-recipes";
import { extractTikTokUrl } from "../lib/tiktok-url";
import { parseVideoUrl } from "@project/domain/video-url";
import SaveGeneratedRecipeButton from "./SaveGeneratedRecipeButton";
import OriginalVideoAttribution from "./OriginalVideoAttribution";
import RecipeDetail from "./RecipeDetail";
import { CheckIcon, ChevronRightIcon, DownloadIcon, LinkIcon, ListIcon, MicIcon, PlayIcon, ShareIcon, UploadIcon } from "./icons";

// Ingredients and steps arrive either as plain text or structured objects
// from the extraction service.
type Ingredient = string | {
  name?: string;
  item?: string;
  quantity?: string | number | null;
  unit?: string | null;
  estimated?: boolean;
  said?: string | null;
  notes?: string | null;
};

type Instruction = string | {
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
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

// True for a real value; hides blanks and the model's 'unknown' / 'not
// specified' placeholders.
function hasKnownValue(value: string | number | null | undefined): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  const normalized = value?.trim().toLowerCase();
  return Boolean(normalized && normalized !== "unknown" && normalized !== "not specified");
}

// Shape check for one ingredient from the server.
function isIngredient(value: unknown): value is Ingredient {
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
function isInstruction(value: unknown): value is Instruction {
  if (typeof value === "string") return true;
  return (
    isRecord(value) &&
    (value.step === undefined || typeof value.step === "number") &&
    typeof value.instruction === "string"
  );
}

// Shape check for a whole recipe from the server.
function isRecipe(value: unknown): value is Recipe {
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
const MAX_SIZE = 25 * 1024 * 1024;
const JOB_POLL_INTERVAL_MS = 2_000;
const JOB_MAX_POLL_FAILURES = 5;
const JOB_MAX_WAIT_MS = 20 * 60 * 1_000;

// The finished recipe inside a job status response.
type JobRecipe = {
  id: string;
  title: string;
  recipe: Recipe;
  transcript: string;
  ocrCandidates: OcrCandidate[];
  model: string;
  coverImageUrl: string | null;
  visibility?: string;
};

type JobStatus = "queued" | "processing" | "ready" | "failed";
// Original-video credit returned with a job.
type SourceAttribution = {
  sourcePlatform: string | null;
  sourceVideoUrl: string | null;
  sourceCreatorUsername: string | null;
  sourceCreatorName: string | null;
  sourceCreatorProfileUrl: string | null;
};

// Picks the attribution fields out of a job response, using null for missing
// ones.
function readSourceAttribution(value: Record<string, unknown>): SourceAttribution {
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
function isJobStatus(value: unknown): value is JobStatus {
  return (
    value === "queued" ||
    value === "processing" ||
    value === "ready" ||
    value === "failed"
  );
}

// Shape check for the recipe inside a job response.
function isJobRecipe(value: unknown): value is JobRecipe {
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
function jobError(value: unknown): string {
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


// localStorage key for the job in progress, so the progress screen can resume
// after the user leaves Create. Holds only the job id, its guest access token
// and the source type - never the video link.
const ACTIVE_JOB_KEY = "recipe-hub:active-job";

type ActiveJob = { sourceId: string; accessToken: string; sourceType: "LINK" | "UPLOAD" };
type Progress = "submitting" | "queued" | "processing";

const EMPTY_ATTRIBUTION: SourceAttribution = {
  sourcePlatform: null,
  sourceVideoUrl: null,
  sourceCreatorUsername: null,
  sourceCreatorName: null,
  sourceCreatorProfileUrl: null,
};

// Reads the saved in-progress job, ignoring anything malformed.
function readActiveJob(): ActiveJob | null {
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

// Pauses polling for `ms`.
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Props = {
  // A TikTok link found in share-target params (/create?url=&text=&title=).
  sharedLink?: string | null;
  // True when something was shared but it held no TikTok link.
  shareHadNoLink?: boolean;
  // Signed in: the result shows nutrition (guests see a sign-in row).
  signedIn?: boolean;
};

// Holds the form state, the job progress and the finished recipe.
export default function RecipeCreator({ sharedLink = null, shareHadNoLink = false, signedIn = false }: Props) {
  const inputId = useId();

  const [video, setVideo] = useState<File | null>(null);
  const router = useRouter();
  const [videoUrl, setVideoUrl] = useState(sharedLink ?? "");
  const [preview, setPreview] = useState<string | null>(null);
  const [offeredLink, setOfferedLink] = useState<{ url: string; from: "share" | "clipboard" } | null>(
    sharedLink ? { url: sharedLink, from: "share" } : null,
  );
  const [clipboardNote, setClipboardNote] = useState("");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [generatedRecipeId, setGeneratedRecipeId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState("");
  const [ocrCandidates, setOcrCandidates] = useState<OcrCandidate[]>([]);
  const [model, setModel] = useState("");
  const [sourceVideo, setSourceVideo] = useState<string | null>(null);
  const [sourceAccessToken, setSourceAccessToken] = useState<string | null>(null);
  const [sourceAttribution, setSourceAttribution] = useState<SourceAttribution>(EMPTY_ATTRIBUTION);
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(null);
  const [sourceType, setSourceType] = useState<"LINK" | "UPLOAD" | null>(null);
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [publishing, setPublishing] = useState(false);
  const [publishMessage, setPublishMessage] = useState("");
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [error, setError] = useState(
    shareHadNoLink ? "We couldn't find a TikTok link in what you shared. Paste the link below." : "",
  );
  const [message, setMessage] = useState("");
  // Bumped when the user starts over or leaves Create. Each submit remembers
  // the value it started with; a poll loop whose value is out of date stops.
  const generation = useRef(0);
  // Guards the one-time sign-in restore against React's double-run in dev.
  const arrived = useRef(false);
  const restored = useRef(false);

  // Release the previous preview URL when it changes.
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  // Ticks the elapsed-time display while a job runs.
  useEffect(() => {
    if (!progress) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [progress]);

  // Drops share params from the address bar so the link is not kept in
  // history or re-offered on reload.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("url") || params.has("text") || params.has("title")) {
      window.history.replaceState(null, "", "/create");
    }
  }, []);

  // Clears the current result and job, back to an empty form.
  const resetResult = useCallback(() => {
    setRecipe(null);
    setGeneratedRecipeId(null);
    setTranscript("");
    setOcrCandidates([]);
    setModel("");
    setSourceAccessToken(null);
    setCoverImageUrl(null);
    setSourceType(null);
    setSourceAttribution(EMPTY_ATTRIBUTION);
    setVisibility("private");
    setPublishMessage("");
    setRetry(null);
    setError("");
    setMessage("");
  }, []);

  // Polls a job until it is ready or failed (giving up after 20 minutes or 5
  // failed polls in a row), then fills in the recipe. `job` is the first
  // status already in hand, or null to fetch it first.
  const followJob = useCallback(
    async (active: ActiveJob, job: Record<string, unknown> | null, stale: () => boolean) => {
      localStorage.setItem(ACTIVE_JOB_KEY, JSON.stringify(active));
      setSourceAccessToken(active.accessToken);
      setSourceType(active.sourceType);
      const deadline = Date.now() + JOB_MAX_WAIT_MS;
      let current = job;
      let pollFailures = 0;

      while (!current || current.status !== "ready") {
        if (stale()) return;
        if (current?.status === "failed") {
          localStorage.removeItem(ACTIVE_JOB_KEY);
          throw new Error(
            typeof current.error === "string" ? current.error : "Recipe extraction failed. Please try again.",
          );
        }
        if (Date.now() >= deadline) {
          throw new Error("This recipe is taking longer than expected. Check back in a few minutes.");
        }
        if (current) {
          setProgress(current.status === "processing" ? "processing" : "queued");
          await sleep(JOB_POLL_INTERVAL_MS);
          if (stale()) return;
        }

        // A brief network or server hiccup does not mean the job failed.
        let statusResponse: Response;
        try {
          statusResponse = await fetch(`/api/recipes/jobs/${encodeURIComponent(active.sourceId)}`, {
            cache: "no-store",
            headers: { "x-recipe-access-token": active.accessToken },
            signal: AbortSignal.timeout(15_000),
          });
          if (statusResponse.status >= 500) throw new Error("Status unavailable.");
        } catch {
          pollFailures += 1;
          if (pollFailures >= JOB_MAX_POLL_FAILURES) {
            throw new Error("Recipe Hub stopped responding. Check your connection, then retry.");
          }
          current = current ?? { status: "queued" };
          continue;
        }
        pollFailures = 0;
        const next: unknown = await statusResponse.json().catch(() => null);
        if (statusResponse.status === 404) {
          localStorage.removeItem(ACTIVE_JOB_KEY);
          throw new Error("That recipe job is no longer available. Start a new one.");
        }
        if (!statusResponse.ok) throw new Error(jobError(next));
        if (!isRecord(next) || !isJobStatus(next.status) || (next.recipe !== null && !isJobRecipe(next.recipe))) {
          throw new Error("Recipe service returned an invalid job status.");
        }
        current = next;
        setSourceAttribution(readSourceAttribution(next));
      }

      if (stale()) return;
      localStorage.removeItem(ACTIVE_JOB_KEY);
      if (!isJobRecipe(current.recipe)) throw new Error("Recipe extraction completed without a recipe.");
      const generated = current.recipe;
      // Open the recipe page when it will show this recipe to this visitor
      // (signed-in owners; published recipes). Guests' recipes are only
      // reachable with the access token, which a page visit cannot send.
      const pagePath = `/recipe/${encodeURIComponent(generated.id)}`;
      const page = await fetch(pagePath, { method: "HEAD", cache: "no-store" }).catch(() => null);
      if (stale()) return;
      if (page?.ok) {
        generation.current += 1; // keep the progress screen up while navigating
        router.push(pagePath);
        return;
      }
      setRecipe(generated.recipe);
      setGeneratedRecipeId(generated.id);
      setTranscript(generated.transcript);
      setOcrCandidates(generated.ocrCandidates);
      setModel(generated.model);
      setCoverImageUrl(generated.coverImageUrl);
      setVisibility(generated.visibility === "public" ? "public" : "private");
      setMessage("Your recipe is ready.");
    },
    [router],
  );

  // Runs a submit/resume step with progress, error and retry handling.
  const run = useCallback(
    async (work: (stale: () => boolean) => Promise<void>, retryWith: () => void) => {
      const mine = ++generation.current;
      const stale = () => generation.current !== mine;
      setProgress("submitting");
      setStartedAt(Date.now());
      setError("");
      setRetry(null);
      try {
        await work(stale);
      } catch (caught) {
        if (!stale()) {
          setError(caught instanceof Error ? caught.message : "Something went wrong while processing the video.");
          setRetry(() => retryWith);
        }
      } finally {
        if (!stale()) setProgress(null);
      }
    },
    [],
  );

  // Reads the job-creation response and follows the job.
  const startFromResponse = useCallback(
    async (response: Response, type: "LINK" | "UPLOAD", stale: () => boolean) => {
      const value: unknown = await response.json().catch(() => {
        throw new Error("Recipe service returned an invalid response.");
      });
      if (!response.ok) throw new Error(jobError(value));
      if (
        !isRecord(value) ||
        typeof value.sourceId !== "string" ||
        !isJobStatus(value.status) ||
        typeof value.accessToken !== "string" ||
        (value.recipe !== null && !isJobRecipe(value.recipe))
      ) {
        throw new Error("Recipe service returned an invalid job.");
      }
      setSourceAttribution(readSourceAttribution(value));
      await followJob({ sourceId: value.sourceId, accessToken: value.accessToken, sourceType: type }, value, stale);
    },
    [followJob],
  );

  // Submits a TikTok link (or text containing one) as a new job.
  const submitLink = useCallback(
    (input: string) => {
      const link = extractTikTokUrl(input) ?? input.trim();
      if (!link) {
        setError("Paste a TikTok video link first.");
        return;
      }
      if (parseVideoUrl(link)?.platform !== "tiktok") {
        setError("That doesn't look like a TikTok video link. Copy it from TikTok's Share button.");
        return;
      }
      resetResult();
      setOfferedLink(null);
      setSourceVideo(link);
      setSourceType("LINK");
      void run(async (stale) => {
        const previousToken = readActiveJob()?.accessToken ?? sourceAccessToken;
        const response = await fetch("/api/recipes/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: link, ...(previousToken ? { accessToken: previousToken } : {}) }),
        });
        await startFromResponse(response, "LINK", stale);
      }, () => submitLink(link));
    },
    [resetResult, run, sourceAccessToken, startFromResponse],
  );

  // Uploads the selected video as a new job.
  const submitUpload = useCallback(() => {
    if (!video) {
      setError("Choose a video first.");
      return;
    }
    resetResult();
    setSourceVideo(video.name);
    setSourceType("UPLOAD");
    void run(async (stale) => {
      const formData = new FormData();
      formData.append("video", video);
      if (sourceAccessToken) formData.append("accessToken", sourceAccessToken);
      const response = await fetch("/api/recipes/jobs", { method: "POST", body: formData });
      await startFromResponse(response, "UPLOAD", stale);
    }, submitUpload);
  }, [resetResult, run, sourceAccessToken, startFromResponse, video]);

  // On arrival: restore a recipe parked before sign-in (resumeSave=1), or
  // resume a job that was still running when the user left.
  // Leaving Create bumps the generation, which stops polling; the job itself
  // keeps running on the server.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const draft =
      !arrived.current && params.get("resumeSave") === "1"
        ? sessionStorage.getItem(PENDING_RECIPE_KEY)
        : null;
    arrived.current = true;
    if (draft) {
      restored.current = true;
      window.history.replaceState(null, "", "/create");
      try {
        const value: unknown = JSON.parse(draft);
        if (!isRecord(value) || !isRecipe(value.recipe)) throw new Error("invalid");
        setRecipe(value.recipe);
        setGeneratedRecipeId(typeof value.generatedRecipeId === "string" ? value.generatedRecipeId : null);
        setTranscript(typeof value.transcript === "string" ? value.transcript : "");
        setOcrCandidates(
          Array.isArray(value.ocrCandidates)
            ? value.ocrCandidates.filter(
                (c): c is OcrCandidate => isRecord(c) && typeof c.time === "number" && typeof c.text === "string",
              )
            : [],
        );
        setModel(typeof value.model === "string" ? value.model : "");
        setSourceVideo(typeof value.sourceVideo === "string" ? value.sourceVideo : null);
        setSourceAccessToken(typeof value.accessToken === "string" ? value.accessToken : null);
        setCoverImageUrl(typeof value.coverImageUrl === "string" ? value.coverImageUrl : null);
        setSourceType(value.sourceType === "LINK" || value.sourceType === "UPLOAD" ? value.sourceType : null);
        setSourceAttribution(
          isRecord(value.sourceAttribution) ? readSourceAttribution(value.sourceAttribution) : EMPTY_ATTRIBUTION,
        );
        setMessage("Welcome back - your recipe is ready to save.");
      } catch {
        setError("The recipe saved before sign-in could not be restored.");
      } finally {
        sessionStorage.removeItem(PENDING_RECIPE_KEY);
      }
    }
    const active = sharedLink || restored.current ? null : readActiveJob();
    if (active) {
      setSourceType(active.sourceType);
      submitResume(active);
    }
    return () => {
      generation.current += 1;
    };
    // Resuming once on mount is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Retry for a resumed job: just follow it again.
  function submitResume(active: ActiveJob) {
    void run((stale) => followJob(active, null, stale), () => submitResume(active));
  }

  // If the browser already allows clipboard reads (no prompt), check it once
  // for a TikTok link. Otherwise wait for the user to tap "Paste".
  useEffect(() => {
    if (sharedLink || !navigator.clipboard?.readText || !navigator.permissions?.query) return;
    let active = true;
    navigator.permissions
      .query({ name: "clipboard-read" as PermissionName })
      .then(async (permission) => {
        if (permission.state !== "granted" || !active) return;
        const link = extractTikTokUrl(await navigator.clipboard.readText());
        if (link && active) setOfferedLink({ url: link, from: "clipboard" });
      })
      .catch(() => {
        // Browsers without this permission name just skip the check.
      });
    return () => {
      active = false;
    };
  }, [sharedLink]);

  // "Paste from clipboard": reads it on a user tap and offers any TikTok link.
  async function pasteFromClipboard() {
    setClipboardNote("");
    try {
      const text = await navigator.clipboard.readText();
      const link = extractTikTokUrl(text);
      if (link) {
        setVideoUrl(link);
        setOfferedLink({ url: link, from: "clipboard" });
      } else {
        setClipboardNote("No TikTok link on your clipboard. Copy one from TikTok's Share button.");
      }
    } catch {
      setClipboardNote("Clipboard access isn't available here. Long-press the field and choose Paste.");
    }
  }

  // Accepts a chosen file: checks type and size, and shows a preview.
  function chooseFile(file?: File) {
    setError("");
    setVideo(null);
    setPreview(null);
    if (!file) return;
    if (
      !file.type.startsWith("video/") ||
      ![".mp4", ".mov", ".webm", ".m4v"].some((ext) => file.name.toLowerCase().endsWith(ext))
    ) {
      setError("Please choose an MP4, MOV, WebM or M4V video.");
      return;
    }
    if (file.size === 0) {
      setError("That video is empty.");
      return;
    }
    if (file.size > MAX_SIZE) {
      setError("Videos must be 25 MB or smaller.");
      return;
    }
    setVideo(file);
    setPreview(URL.createObjectURL(file));
  }

  // Stops watching the current job and returns to the start. A server job
  // keeps running; starting the same video again picks up its result.
  function startOver() {
    generation.current += 1;
    localStorage.removeItem(ACTIVE_JOB_KEY);
    setProgress(null);
    resetResult();
    setSourceVideo(null);
    setVideoUrl("");
    setVideo(null);
    setPreview(null);
  }

  // Publishes or unpublishes the generated link recipe; asks for sign-in first
  // if needed (parking the recipe so it can be restored afterwards).
  async function togglePublication() {
    if (!generatedRecipeId || sourceType !== "LINK" || publishing) return;
    setPublishing(true);
    setPublishMessage("");
    try {
      const response = await fetch(`/api/recipes/published/${encodeURIComponent(generatedRecipeId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ published: visibility !== "public" }),
      });
      if (response.status === 401) {
        sessionStorage.setItem(
          PENDING_RECIPE_KEY,
          JSON.stringify({
            recipe, transcript, ocrCandidates, model, sourceVideo, generatedRecipeId,
            accessToken: sourceAccessToken, coverImageUrl, sourceType, sourceAttribution,
          }),
        );
        await signInToSaveGeneratedRecipe();
        return;
      }
      if (!response.ok) {
        throw new Error(
          response.status === 404
            ? "Save this recipe to your cookbook before publishing it."
            : "Unable to update Explore publication.",
        );
      }
      setVisibility(visibility === "public" ? "private" : "public");
      setPublishMessage(visibility === "public" ? "Removed from Explore." : "Published to Explore.");
    } catch (caught) {
      setPublishMessage(caught instanceof Error ? caught.message : "Unable to update Explore publication.");
    } finally {
      setPublishing(false);
    }
  }

  // ---- Result stage ----
  if (recipe) {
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
          coverSrc={coverImageUrl}
          onBack={startOver}
          backLabel="Start a new recipe"
          signedIn={signedIn}
          shoppingKey={generatedRecipeId ?? undefined}
          attribution={
            sourceType === "LINK" ? (
              <OriginalVideoAttribution
                platform={sourceAttribution.sourcePlatform}
                videoUrl={sourceAttribution.sourceVideoUrl ?? sourceVideo}
                creatorUsername={sourceAttribution.sourceCreatorUsername}
                creatorName={sourceAttribution.sourceCreatorName}
                creatorProfileUrl={sourceAttribution.sourceCreatorProfileUrl}
              />
            ) : null
          }
          barAboveNav
          primaryAction={
            <SaveGeneratedRecipeButton
              recipe={recipe}
              transcript={transcript}
              ocrCandidates={ocrCandidates}
              model={model}
              sourceVideo={sourceVideo}
              generatedRecipeId={generatedRecipeId}
              accessToken={sourceAccessToken}
              coverImageUrl={coverImageUrl}
              sourceType={sourceType}
              sourceAttribution={sourceAttribution}
            />
          }
          actions={
            generatedRecipeId && sourceType === "LINK" ? (
              <div>
                <button
                  type="button"
                  onClick={() => void togglePublication()}
                  disabled={publishing}
                  aria-pressed={visibility === "public"}
                  className="min-h-12 w-full rounded-full border-2 border-brand font-bold text-brand disabled:opacity-60"
                >
                  {publishing ? "Updating..." : visibility === "public" ? "Unpublish from Explore" : "Publish to Explore"}
                </button>
                <p role="status" className="mt-1 text-center text-xs text-ink-soft">
                  {publishMessage || "Recipes stay private unless you publish them."}
                </p>
              </div>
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
                {model ? `Generated with ${model}. ` : ""}AI-generated recipes may contain mistakes.
                Check ingredients, amounts, temperatures and cooking times before you cook.
              </p>
            </>
          }
        />
      </>
    );
  }

  // ---- Progress stage ----
  if (progress) {
    const steps = [
      { label: "Fetching video", done: progress === "processing", active: progress !== "processing" },
      { label: "Transcribing", done: false, active: progress === "processing" },
      { label: "Building recipe", done: false, active: false },
    ];
    const elapsed = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
    return (
      <div className="px-5">
        <h1 className="font-display text-[34px] font-bold leading-tight">Making your recipe</h1>
        <p className="mt-2 text-ink-soft">
          Transcription takes a few minutes. You can leave this screen — come back to
          Create and we&apos;ll pick up where you left off.
        </p>
        <ol className="mt-6 space-y-3" aria-label="Progress">
          {steps.map((step, index) => (
            <li
              key={step.label}
              aria-current={step.active ? "step" : undefined}
              className={`flex min-h-16 items-center gap-3 rounded-[16px] p-4 ${
                step.active ? "bg-paper shadow-card" : "bg-sage-soft/60"
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display font-bold ${
                  step.done ? "bg-brand text-white" : step.active ? "bg-sage-soft text-brand" : "bg-paper text-ink-soft"
                }`}
              >
                {step.done ? <CheckIcon width={18} height={18} strokeWidth={2.6} /> : index + 1}
              </span>
              <span className="flex-1 font-bold">
                {step.label}
                <span className="sr-only">{step.done ? " (done)" : step.active ? " (in progress)" : " (waiting)"}</span>
              </span>
              {step.active && (
                <span
                  aria-hidden="true"
                  className="h-5 w-5 animate-spin rounded-full border-[3px] border-sage border-t-brand motion-reduce:animate-none"
                />
              )}
            </li>
          ))}
        </ol>
        <p role="status" aria-live="polite" className="mt-4 text-sm text-ink-soft">
          {progress === "submitting"
            ? "Sending your video…"
            : progress === "queued"
              ? "Waiting for a free kitchen…"
              : "Listening to the video and writing the recipe…"}{" "}
          <span aria-hidden="true">
            {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
          </span>
        </p>
        <button
          type="button"
          onClick={startOver}
          className="mt-8 min-h-12 w-full rounded-full border-2 border-sage font-bold text-ink"
        >
          Start over
        </button>
      </div>
    );
  }

  // ---- Choose stage ----
  return (
    <div className="px-5">
      <h1 className="font-display text-[34px] font-bold leading-tight">Make a recipe</h1>
      <p className="mt-1 text-[15px] leading-[1.4] text-ink-soft">
        Paste a TikTok link or upload a video. We turn it into a full recipe.
      </p>

      {offeredLink && (
        <section
          aria-labelledby="offer-heading"
          className="mt-5 rounded-[16px] border-2 border-brand bg-paper p-4 shadow-card"
        >
          <h2 id="offer-heading" className="font-display text-lg font-bold">
            Make a recipe from this link?
          </h2>
          <p className="mt-1 break-all text-sm text-ink-soft">{offeredLink.url}</p>
          <p className="mt-1 text-xs text-ink-soft">
            {offeredLink.from === "share" ? "Shared to Recipe Hub" : "Found on your clipboard"}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => submitLink(offeredLink.url)}
              className="min-h-12 flex-1 rounded-full bg-brand font-bold text-white hover:bg-brand-dark"
            >
              Make a recipe
            </button>
            <button
              type="button"
              onClick={() => setOfferedLink(null)}
              className="min-h-12 rounded-full px-4 font-bold text-ink-soft"
            >
              Not now
            </button>
          </div>
        </section>
      )}

      {error && (
        <div className="mt-5 rounded-[16px] bg-terracotta-soft p-4 text-sm">
          <p role="alert" id={`${inputId}-error`}>
            {error}
          </p>
          {retry && (
            <button type="button" onClick={retry} className="mt-1 min-h-11 font-bold text-brand underline">
              Try again
            </button>
          )}
        </div>
      )}

      <section aria-label="Make a recipe from a TikTok link" className="mt-5">
        <label htmlFor={`${inputId}-url`} className="block text-[13px] font-bold">
          TikTok link
        </label>
        <div className="mt-2 flex gap-2">
          <div className="relative min-w-0 flex-1">
            <LinkIcon
              width={20}
              height={20}
              className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-soft"
            />
            <input
              id={`${inputId}-url`}
              type="url"
              inputMode="url"
              autoComplete="off"
              value={videoUrl}
              onChange={(event) => setVideoUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitLink(videoUrl);
              }}
              placeholder="tiktok.com/@creator/video/…"
              aria-describedby={error ? `${inputId}-error` : undefined}
              className="h-[52px] w-full rounded-[26px] border-[1.5px] border-field bg-paper pl-12 pr-4 text-base placeholder:text-ink-soft"
            />
          </div>
          <button
            type="button"
            onClick={() => void pasteFromClipboard()}
            className="h-[52px] shrink-0 rounded-[26px] bg-sage-soft px-[18px] text-sm font-bold text-ink hover:bg-chip"
          >
            Paste
          </button>
        </div>
        {clipboardNote && (
          <p role="status" className="mt-2 text-sm text-ink-soft">
            {clipboardNote}
          </p>
        )}
        <button
          type="button"
          onClick={() => submitLink(videoUrl)}
          className="mt-3 inline-flex h-[54px] w-full items-center justify-center gap-2 rounded-[27px] bg-brand text-base font-bold text-white hover:bg-brand-dark"
        >
          <PlayIcon width={18} height={18} />
          Make recipe
        </button>
      </section>

      <div className="my-4 flex items-center gap-4 text-[13px] text-ink-soft" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>

      <section aria-label="Upload a video" className="space-y-3">
        <label
          htmlFor={`${inputId}-file`}
          className="flex cursor-pointer items-center gap-4 rounded-[22px] border-2 border-dashed border-sage p-4 focus-within:outline focus-within:outline-[3px] focus-within:outline-brand hover:bg-sage-soft/40"
        >
          <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-sage-soft text-brand">
            <UploadIcon />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-lg font-bold">
              {video ? video.name : "Upload a video"}
            </span>
            <span className="block text-[13px] text-ink-soft">
              {video ? "Tap to choose a different video" : "From your camera roll or files"}
            </span>
            <span className="sr-only">MP4, MOV, WebM or M4V, up to 25 MB.</span>
          </span>
          <ChevronRightIcon className="shrink-0 text-ink-soft" />
          <input
            id={`${inputId}-file`}
            type="file"
            accept=".mp4,.mov,.webm,.m4v,video/*"
            onChange={(event) => chooseFile(event.target.files?.[0])}
            className="sr-only"
          />
        </label>
        {preview && (
          <>
            <video
              key={preview}
              controls
              preload="metadata"
              src={preview}
              className="aspect-video w-full rounded-[16px] bg-ink"
            >
              Your browser can&apos;t play this preview.
            </video>
            <button
              type="button"
              onClick={submitUpload}
              disabled={!video}
              className="h-[54px] w-full rounded-[27px] bg-brand text-base font-bold text-white hover:bg-brand-dark disabled:opacity-50"
            >
              Make recipe from this video
            </button>
          </>
        )}
      </section>

      <section aria-labelledby="how-heading" className="mt-5">
        <h2 id="how-heading" className="font-display text-lg font-bold">
          How it works
        </h2>
        <ol className="mt-3 grid grid-cols-3 gap-2 text-center">
          {(
            [
              { label: "Fetch video", Icon: DownloadIcon, tint: "bg-tint-sky" },
              { label: "Transcribe", Icon: MicIcon, tint: "bg-tint-rose" },
              { label: "Build recipe", Icon: ListIcon, tint: "bg-tint-mint" },
            ] as const
          ).map(({ label, Icon, tint }) => (
            <li key={label} className="flex flex-col items-center gap-2">
              <span className={`flex h-12 w-12 items-center justify-center rounded-full ${tint}`}>
                <Icon width={22} height={22} />
              </span>
              <span className="text-xs font-bold">{label}</span>
            </li>
          ))}
        </ol>
      </section>

      <p className="mt-4 flex gap-3 rounded-[18px] bg-tint-rose p-3.5 text-[13px] leading-[1.45]">
        <ShareIcon width={20} height={20} className="shrink-0" />
        <span>
          <strong>Faster:</strong> in TikTok, tap Share and choose Recipe Hub. The link arrives here
          ready to go.
        </span>
      </p>
    </div>
  );
}
