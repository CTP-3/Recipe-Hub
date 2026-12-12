// Video recipe jobs. A VideoSource row is one video (a link or an upload)
// moving through QUEUED -> PROCESSING -> READY or FAILED; when ready it has
// one GeneratedRecipe, shared by everyone and published to Explore. The same
// video (same sourceHash) is never processed twice. This file deduplicates
// submissions and records results from the worker. Signed-out visitors are
// identified by a random access token, whose hash is stored.
// See docs/specs/recipes/video-recipes.md.

import { createHash, randomBytes } from "node:crypto";
import { Prisma, prisma } from "@project/db";
import { isRealRecipe, NOT_A_RECIPE } from "./recipe-validity";
import {
  isTikTokHost,
  parseVideoUrl,
  VIDEO_PLATFORM_HOSTS,
  type VideoPlatform,
} from "./video-url";
const MAX_URL_LENGTH = 2_048;

// A running worker refreshes statusUpdatedAt every 30 s, so a PROCESSING row
// this old has no worker behind it.
export const PROCESSING_STALE_MS = 5 * 60 * 1_000;
// QUEUED rows can legitimately wait behind other jobs.
export const QUEUED_STALE_MS = 30 * 60 * 1_000;
export const INTERRUPTED_MESSAGE =
  "Recipe extraction was interrupted. Retry the extraction.";

// A validated, canonical video link ready to be stored.
export type NormalizedVideoSource = {
  sourceType: "LINK";
  platform: "youtube" | "tiktok" | "instagram";
  originalUrl: string;
  canonicalUrl: string;
  videoId: string;
  sourceHash: string;
  // Set only when TikTok's own redirect named the account; a handle typed into
  // a URL is not verified by TikTok and is never used as attribution.
  resolvedCreatorUsername: string | null;
};

// SHA-256 of a string; used for dedup keys and token hashes.
function hashSource(identity: string): string {
  return createHash("sha256").update(identity).digest("hex");
}

// True for Prisma's unique-constraint error (P2002), meaning another request
// created the same row first.
function isUniqueConstraintError(
  error: unknown,
): error is { code: "P2002" } {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "P2002"
  );
}

// Creates a new job row, or returns the existing one if another request
// created it at the same moment. `created` says which happened.
async function findOrCreateVideoSource(
  input: VideoSourceInput,
  sourceHash: string,
) {
  try {
    const source = await prisma.videoSource.create({
      data: {
        sourceType: input.sourceType,
        platform: input.platform,
        originalUrl: input.originalUrl,
        canonicalUrl: input.canonicalUrl,
        videoId: input.videoId,
        ...sourceIdentity(input),
        sourceHash,
        requestedById: input.requestedById,
        accessTokenHash: hashVideoAccessToken(input.accessToken),
      },
      include: { generatedRecipe: true },
    });
    return { source, created: true };
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const source = await prisma.videoSource.findUnique({
      where: { sourceHash },
      include: { generatedRecipe: true },
    });
    if (!source) {
      throw new Error("Video source uniqueness conflict could not be resolved.");
    }
    return { source, created: false };
  }
}

// True when a job has gone too long without progress and nobody is working on
// it.
function isStale(source: { status: string; statusUpdatedAt: Date }): boolean {
  const age = Date.now() - source.statusUpdatedAt.getTime();
  return (
    (source.status === "PROCESSING" && age > PROCESSING_STALE_MS) ||
    (source.status === "QUEUED" && age > QUEUED_STALE_MS)
  );
}

// Puts a failed or stale job back in the queue for this requester. Returns
// shouldQueue true only for the request that won the reset.
async function requeueVideoSource(existing: VideoSourceWithRecipe, input: VideoSourceInput) {
  const reset = await prisma.videoSource.updateMany({
    where: { id: existing.id, status: existing.status, statusUpdatedAt: existing.statusUpdatedAt },
    data: {
      status: "QUEUED",
      statusUpdatedAt: new Date(),
      errorMessage: null,
      outcome: null,
      outcomeDetails: Prisma.DbNull,
      requestedById: input.requestedById,
      accessTokenHash: hashVideoAccessToken(input.accessToken),
    },
  });
  const source = await prisma.videoSource.findUniqueOrThrow({
    where: { id: existing.id },
    include: { generatedRecipe: true },
  });
  return { source, shouldQueue: reset.count === 1 };
}

// Follows a TikTok short link (up to 5 redirects, TikTok hosts only) to the
// full video URL.
async function resolveTikTokShortUrl(input: URL): Promise<URL> {
  let current = input;
  for (let redirects = 0; redirects < 5; redirects += 1) {
    if (
      !isTikTokHost(current.hostname) ||
      current.protocol !== "https:" ||
      current.username ||
      current.password ||
      current.port
    ) {
      throw new Error("Unsupported short video URL.");
    }
    const parsedCurrent = parseVideoUrl(current.toString());
    if (parsedCurrent && !parsedCurrent.requiresResolution) return current;

    const response = await fetch(current, {
      method: "GET",
      redirect: "manual",
      headers: { Range: "bytes=0-0" },
      signal: AbortSignal.timeout(5_000),
    });
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (!location) {
      throw new Error("The short video URL did not resolve to a video.");
    }
    const next = new URL(location, current);
    if (
      next.protocol !== "https:" ||
      !isTikTokHost(next.hostname) ||
      next.username ||
      next.password ||
      next.port
    ) {
      throw new Error("The short video URL resolved to an unsupported host.");
    }
    current = next;
  }
  throw new Error("The short video URL has too many redirects.");
}

// Validates a pasted video link, resolves TikTok short links, and returns its
// canonical form and dedup hash. Throws a user-facing message if the link is
// not supported.
export async function normalizeVideoUrl(input: string): Promise<NormalizedVideoSource> {
  if (!input.trim() || input.length > MAX_URL_LENGTH) {
    throw new Error("Provide a supported video URL.");
  }

  let parsed = parseVideoUrl(input);
  let resolvedCreatorUsername: string | null = null;
  if (!parsed) {
    throw new Error("Provide a public YouTube, TikTok, or Instagram video URL.");
  }
  const originalUrl = new URL(input).toString();
  if (parsed.requiresResolution) {
    const resolved = await resolveTikTokShortUrl(new URL(input));
    parsed = parseVideoUrl(resolved.toString());
    if (!parsed || parsed.requiresResolution) {
      throw new Error("The TikTok short link did not resolve to a video.");
    }
    resolvedCreatorUsername =
      resolved.pathname.match(/^\/@([A-Za-z0-9._-]+)\/video\//)?.[1] ?? null;
  }

  const { platform, videoId, canonicalUrl } = parsed;
  if (!videoId || !canonicalUrl) {
    throw new Error("The video URL could not be normalized.");
  }

  return {
    sourceType: "LINK",
    platform,
    originalUrl,
    canonicalUrl,
    videoId,
    sourceHash: hashSource(`link\n${platform}\n${videoId}`),
    resolvedCreatorUsername,
  };
}

// Dedup key for an uploaded file, based on its bytes.
export function hashUploadedVideo(data: Uint8Array): string {
  return hashSource(`upload\n${createHash("sha256").update(data).digest("hex")}`);
}

// Random token handed to signed-out visitors so they can poll their own job.
export function createVideoAccessToken(): string {
  return randomBytes(32).toString("base64url");
}

// Only this hash of an access token is stored in the database.
export function hashVideoAccessToken(token: string): string {
  return hashSource(`access\n${token}`);
}

// Everything needed to create or look up a job. requestedById is null for
// signed-out visitors, who are identified by accessToken.
type VideoSourceInput = {
  sourceType: "LINK" | "UPLOAD";
  platform?: string | null;
  originalUrl?: string | null;
  canonicalUrl?: string | null;
  videoId?: string | null;
  sourcePlatform?: string | null;
  sourceVideoUrl?: string | null;
  sourceVideoId?: string | null;
  sourceHash: string;
  requestedById: string | null;
  accessToken: string;
};

// Who posted the original video, shown on the recipe for credit.
export type VideoSourceAttribution = {
  sourcePlatform: string;
  sourceVideoUrl: string;
  sourceVideoId: string;
  sourceCreatorUsername?: string | null;
  sourceCreatorName?: string | null;
  sourceCreatorProfileUrl?: string | null;
};

type VideoSourceWithRecipe = Prisma.VideoSourceGetPayload<{
  include: { generatedRecipe: true };
}>;

// Fills the attribution columns from whichever URL fields are available.
function sourceIdentity(input: VideoSourceInput) {
  return {
    sourcePlatform: input.sourcePlatform ?? input.platform ?? null,
    sourceVideoUrl: input.sourceVideoUrl ?? input.canonicalUrl ?? input.originalUrl ?? null,
    sourceVideoId: input.sourceVideoId ?? input.videoId ?? null,
  };
}

// Accepts a creator profile URL only if it is a plain https profile page on
// the same platform; otherwise null.
function validCreatorProfileUrl(
  value: string | null | undefined,
  platform: VideoPlatform,
): string | null {
  if (!value || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash ||
      !(VIDEO_PLATFORM_HOSTS[platform] as readonly string[]).includes(url.hostname)
    ) {
      return null;
    }
    const validPath =
      platform === "tiktok"
        ? /^\/@[A-Za-z0-9._-]+\/?$/.test(url.pathname)
        : platform === "instagram"
          ? /^\/[A-Za-z0-9._]+\/?$/.test(url.pathname)
          : /^\/(?:@[A-Za-z0-9._-]+|channel\/[A-Za-z0-9_-]+|c\/[A-Za-z0-9._-]+|user\/[A-Za-z0-9._-]+)\/?$/.test(
              url.pathname,
            );
    return validPath ? url.toString() : null;
  } catch {
    return null;
  }
}

// Fills in missing creator attribution for a link job. Only empty columns are
// written, and only when the attribution matches the stored video. Runs in
// one transaction.
export async function updateVideoSourceAttribution(
  sourceId: string,
  attribution: VideoSourceAttribution,
) {
  const parsed = parseVideoUrl(attribution.sourceVideoUrl);
  if (
    !parsed ||
    parsed.requiresResolution ||
    parsed.platform !== attribution.sourcePlatform ||
    parsed.videoId !== attribution.sourceVideoId
  ) {
    throw new Error("Video source attribution does not match the canonical video.");
  }
  const username = attribution.sourceCreatorUsername?.trim().replace(/^@/, "") ?? null;
  if (
    username !== null &&
    (!/^[A-Za-z0-9._-]{1,100}$/.test(username) ||
      attribution.sourcePlatform === "instagram" && !/^[A-Za-z0-9._]{1,100}$/.test(username))
  ) {
    throw new Error("Video source creator username is invalid.");
  }
  const creatorName = attribution.sourceCreatorName?.trim().slice(0, 200) || null;
  const profileUrl = validCreatorProfileUrl(
    attribution.sourceCreatorProfileUrl,
    parsed.platform,
  );

  return prisma.$transaction(async (transaction) => {
    const source = await transaction.videoSource.findUnique({
      where: { id: sourceId },
    });
    if (!source || source.sourceType !== "LINK") return null;
    const storedUrl =
      source.sourceVideoUrl ?? source.canonicalUrl ?? source.originalUrl;
    const storedVideo = storedUrl ? parseVideoUrl(storedUrl) : null;
    if (
      (source.platform !== null && source.platform !== parsed.platform) ||
      (source.videoId !== null && source.videoId !== parsed.videoId) ||
      (source.sourcePlatform !== null &&
        source.sourcePlatform !== parsed.platform) ||
      (source.sourceVideoId !== null &&
        source.sourceVideoId !== parsed.videoId) ||
      (storedVideo &&
        !storedVideo.requiresResolution &&
        (storedVideo.platform !== parsed.platform ||
          storedVideo.videoId !== parsed.videoId))
    ) {
      throw new Error("Video source attribution does not match the stored source.");
    }

    await transaction.videoSource.updateMany({
      where: { id: sourceId, sourcePlatform: null },
      data: { sourcePlatform: parsed.platform },
    });
    await transaction.videoSource.updateMany({
      where: { id: sourceId, sourceVideoUrl: null },
      data: { sourceVideoUrl: parsed.canonicalUrl },
    });
    await transaction.videoSource.updateMany({
      where: { id: sourceId, sourceVideoId: null },
      data: { sourceVideoId: parsed.videoId },
    });
    if (username) {
      await transaction.videoSource.updateMany({
        where: { id: sourceId, sourceCreatorUsername: null },
        data: { sourceCreatorUsername: username },
      });
    }
    if (creatorName) {
      await transaction.videoSource.updateMany({
        where: { id: sourceId, sourceCreatorName: null },
        data: { sourceCreatorName: creatorName },
      });
    }
    if (profileUrl) {
      await transaction.videoSource.updateMany({
        where: { id: sourceId, sourceCreatorProfileUrl: null },
        data: { sourceCreatorProfileUrl: profileUrl },
      });
    }
    return transaction.videoSource.findUniqueOrThrow({
      where: { id: sourceId },
      include: { generatedRecipe: true },
    });
  });
}

// Pages through TikTok jobs that still lack creator details; used by
// scripts/backfill-tiktok-attribution.ts.
export async function listTikTokSourcesMissingAttribution(
  afterId?: string,
  limit = 50,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("Attribution backfill limit must be between 1 and 100.");
  }
  return prisma.videoSource.findMany({
    where: {
      sourceType: "LINK",
      platform: "tiktok",
      OR: [
        { sourceCreatorUsername: null },
        { sourceCreatorName: null },
        { sourceCreatorProfileUrl: null },
      ],
      ...(afterId ? { id: { gt: afterId } } : {}),
    },
    orderBy: { id: "asc" },
    take: limit,
    select: {
      id: true,
      canonicalUrl: true,
      originalUrl: true,
      sourceVideoUrl: true,
    },
  });
}

// What a submission found: "already_made" (a ready recipe — no work),
// "not_a_recipe" (judged before — no work), "in_progress" (someone's job is
// queued or running — attach to it) or "queued" (new or retried — the caller
// must enqueue it).
export type VideoSubmission = {
  kind: "already_made" | "not_a_recipe" | "in_progress" | "queued";
  source: VideoSourceWithRecipe;
  shouldQueue: boolean;
};

// The job for this video, if one exists. Older rows from before dedupe was
// global may hold the same link under another hash; a ready one wins.
export async function findKnownVideoSource(input: Pick<VideoSourceInput, "sourceHash" | "sourceType" | "platform" | "videoId">) {
  const exact = await prisma.videoSource.findUnique({
    where: { sourceHash: input.sourceHash },
    include: { generatedRecipe: true },
  });
  if (exact?.status === "READY" && exact.generatedRecipe) return exact;
  if (input.sourceType === "LINK" && input.platform && input.videoId) {
    const ready = await prisma.videoSource.findFirst({
      where: {
        sourceType: "LINK",
        platform: input.platform,
        videoId: input.videoId,
        status: "READY",
        generatedRecipe: { isNot: null },
      },
      orderBy: { createdAt: "asc" },
      include: { generatedRecipe: true },
    });
    if (ready) return ready;
  }
  return exact;
}

// Sorts an existing job into what the submitter gets.
async function classify(existing: VideoSourceWithRecipe, input: VideoSourceInput): Promise<VideoSubmission> {
  // A recipe exists: it is the answer, even while an admin regenerates it
  // (nobody is attached to that job).
  if (existing.generatedRecipe) {
    return { kind: "already_made", source: existing, shouldQueue: false };
  }
  if (existing.outcome === "not_a_recipe") return { kind: "not_a_recipe", source: existing, shouldQueue: false };
  if ((existing.status === "QUEUED" || existing.status === "PROCESSING") && !isStale(existing)) {
    return { kind: "in_progress", source: existing, shouldQueue: false };
  }
  // Failed for a transient reason (timeout, provider, cancelled) or stale:
  // never cached, so it runs again.
  const requeued = await requeueVideoSource(existing, input);
  return { kind: requeued.shouldQueue ? "queued" : "in_progress", ...requeued };
}

// Entry point when someone submits a video. One row per video for everyone:
// a known video is never processed again; a new one is created and queued.
export async function createOrReuseVideoSource(input: VideoSourceInput): Promise<VideoSubmission> {
  const known = await findKnownVideoSource(input);
  if (known) return classify(known, input);
  const created = await findOrCreateVideoSource(input, input.sourceHash);
  if (created.created) return { kind: "queued", source: created.source, shouldQueue: true };
  return classify(created.source, input);
}

// Records where an uploaded video was stored in blob storage, while the job
// is still queued.
export async function setVideoUploadBlob(sourceId: string, uploadBlobKey: string) {
  return prisma.videoSource.update({
    where: { id: sourceId, status: "QUEUED" },
    data: { uploadBlobKey },
  });
}

// Worker claims a queued job. Matching on status means only one worker can
// win.
export async function markVideoSourceProcessing(sourceId: string) {
  return prisma.videoSource.updateMany({
    where: { id: sourceId, status: "QUEUED" },
    data: {
      status: "PROCESSING",
      statusUpdatedAt: new Date(),
      attempts: { increment: 1 },
    },
  });
}

/** Takes over a job whose worker stopped refreshing it. */
export async function reclaimVideoSource(sourceId: string, idleMs: number) {
  return prisma.videoSource.updateMany({
    where: {
      id: sourceId,
      status: "PROCESSING",
      statusUpdatedAt: { lt: new Date(Date.now() - idleMs) },
    },
    data: { statusUpdatedAt: new Date(), attempts: { increment: 1 } },
  });
}

// Heartbeat: the worker calls this while working so the job is not treated as
// stale.
export async function touchVideoSource(sourceId: string) {
  return prisma.videoSource.updateMany({
    where: { id: sourceId, status: "PROCESSING" },
    data: { statusUpdatedAt: new Date() },
  });
}

/** Puts an in-progress job back in the queue when its worker shuts down. */
export async function releaseVideoSource(sourceId: string) {
  return prisma.videoSource.updateMany({
    where: { id: sourceId, status: "PROCESSING" },
    data: { status: "QUEUED", statusUpdatedAt: new Date() },
  });
}

/** Ends jobs that no worker or queue message will ever finish. */
export async function failStaleVideoSources(): Promise<number> {
  const now = Date.now();
  const stale = await prisma.videoSource.findMany({
    where: {
      OR: [
        {
          status: "PROCESSING",
          statusUpdatedAt: { lt: new Date(now - PROCESSING_STALE_MS) },
        },
        {
          status: "QUEUED",
          statusUpdatedAt: { lt: new Date(now - QUEUED_STALE_MS) },
        },
      ],
    },
    select: { id: true },
  });
  for (const { id } of stale) await failVideoSource(id, INTERRUPTED_MESSAGE);
  return stale.length;
}

// What the worker hands back after extraction succeeds.
export type GeneratedRecipeExtraction = {
  recipe: unknown;
  transcript?: string;
  ocrCandidates?: unknown;
  model?: string;
  coverImageKey?: string | null;
};

// True for a plain object (not null, not an array).
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

// Stores the extracted recipe and marks the job READY in one transaction. A
// recipe that passes validation is published (PUBLIC) at the same moment.
export async function completeVideoSource(
  sourceId: string,
  result: GeneratedRecipeExtraction,
) {
  const recipe = result.recipe;
  if (!isRecord(recipe)) {
    throw new Error("Extraction returned an invalid recipe.");
  }
  const title = recipe.title;
  if (typeof title !== "string") {
    throw new Error("Extraction returned an invalid recipe.");
  }

  return prisma.$transaction(async (transaction) => {
    const source = await transaction.videoSource.findUniqueOrThrow({
      where: { id: sourceId },
    });
    const generatedRecipe = await transaction.generatedRecipe.upsert({
      where: { videoSourceId: sourceId },
      create: {
        videoSourceId: sourceId,
        ownerId: source.requestedById,
        title,
        recipe: recipe as Prisma.InputJsonValue,
        transcript: result.transcript ?? null,
        ocrCandidates: result.ocrCandidates as Prisma.InputJsonValue | undefined,
        model: result.model ?? null,
        coverImageKey: result.coverImageKey ?? null,
        visibility: isRealRecipe(recipe) ? "PUBLIC" : "PRIVATE",
        updatedAt: new Date(),
      },
      // An existing recipe means an admin regeneration: new content and
      // evidence, published again, same id and cover; bookmarks get the new
      // title below.
      update: {
        title,
        recipe: recipe as Prisma.InputJsonValue,
        transcript: result.transcript ?? null,
        ocrCandidates: result.ocrCandidates as Prisma.InputJsonValue | undefined,
        model: result.model ?? null,
        ...(isRealRecipe(recipe) ? { visibility: "PUBLIC" as const } : {}),
        updatedAt: new Date(),
      },
    });
    await transaction.savedRecipe.updateMany({
      where: { generatedRecipeId: generatedRecipe.id, NOT: { title } },
      data: { title },
    });
    await transaction.videoSource.update({
      where: { id: sourceId },
      data: {
        status: "READY",
        statusUpdatedAt: new Date(),
        errorMessage: null,
        outcome: null,
        outcomeDetails: Prisma.DbNull,
        lastProcessedAt: new Date(),
        uploadBlobKey: null,
      },
    });
    return generatedRecipe;
  });
}

// Stored on a job the user cancelled.
export const CANCELLED_MESSAGE = "Cancelled.";

// The requester (signed-in user who started it, or the guest holding its
// access token) cancels a queued or running job. Returns the job's uploaded-video key (for the
// caller to delete) or null when the job is not theirs or already finished.
export async function cancelVideoSource(sourceId: string, userId: string | null, accessToken: string | null) {
  const source = await prisma.videoSource.findUnique({ where: { id: sourceId }, include: { generatedRecipe: { select: { id: true } } } });
  // A source with a recipe is only ever running an admin regeneration.
  if (!source || source.generatedRecipe) return null;
  const mine =
    (userId !== null && source.requestedById === userId) ||
    (accessToken !== null && source.accessTokenHash === hashVideoAccessToken(accessToken));
  if (!mine || (source.status !== "QUEUED" && source.status !== "PROCESSING")) return null;
  await failVideoSource(sourceId, CANCELLED_MESSAGE);
  await prisma.videoSource.update({ where: { id: sourceId }, data: { uploadBlobKey: null } });
  return { uploadBlobKey: source.uploadBlobKey };
}

// Ends a job whose video had no usable recipe (fewer ingredients or steps
// than RECIPE_MINIMUMS): nothing is stored as a recipe; the job becomes
// FAILED with outcome "not_a_recipe" and the counts for the result screen.
// Later submissions of the same video get this result without reprocessing.
export async function markVideoSourceNotARecipe(
  sourceId: string,
  details: { ingredients: number; steps: number; transcript: boolean },
) {
  const regenerated = await endRegeneration(
    sourceId,
    `No recipe was found in the video this time (${details.ingredients} ingredients, ${details.steps} steps).`,
  );
  if (regenerated) return "not_a_recipe" as const;
  await prisma.videoSource.updateMany({
    where: { id: sourceId, status: { not: "READY" }, generatedRecipe: { is: null } },
    data: {
      status: "FAILED",
      statusUpdatedAt: new Date(),
      errorMessage: null,
      outcome: "not_a_recipe",
      outcomeDetails: details,
      uploadBlobKey: null,
      lastProcessedAt: new Date(),
    },
  });
  return "not_a_recipe" as const;
}

// A regenerated source whose last regeneration failed keeps the message in
// outcomeDetails as { regenerationError } (outcome stays null: the column only
// allows 'not_a_recipe'). See docs/specs/recipes/video-recipes.md.
function regenerationError(details: Prisma.JsonValue | null): string | null {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const message = (details as Record<string, unknown>).regenerationError;
  return typeof message === "string" ? message : null;
}

// Ends a failed admin regeneration: a source that has a recipe goes back to
// READY with the recipe untouched and the message kept for the admin (never
// FAILED or not_a_recipe, and errorMessage stays empty so users polling the
// job see no error). True when the source was a running regeneration.
async function endRegeneration(sourceId: string, message: string): Promise<boolean> {
  const ended = await prisma.videoSource.updateMany({
    where: { id: sourceId, status: { not: "READY" }, generatedRecipe: { isNot: null } },
    data: {
      status: "READY",
      statusUpdatedAt: new Date(),
      errorMessage: null,
      outcome: null,
      outcomeDetails: { regenerationError: message.slice(0, 2_000) },
      uploadBlobKey: null,
    },
  });
  return ended.count > 0;
}

// Records an error for a job that has not finished. It becomes FAILED and a
// later submission retries it.
export async function failVideoSource(sourceId: string, message: string) {
  if (await endRegeneration(sourceId, message)) return { count: 1 };
  return prisma.videoSource.updateMany({
    where: { id: sourceId, status: { not: "READY" }, generatedRecipe: { is: null } },
    data: { status: "FAILED", statusUpdatedAt: new Date(), errorMessage: message.slice(0, 2_000) },
  });
}

// Unscoped read for the worker only; never call this from a web route.
export async function getVideoSourceForWorker(sourceId: string) {
  return prisma.videoSource.findUnique({
    where: { id: sourceId },
    include: { generatedRecipe: { select: { id: true } } },
  });
}

// A job's status for polling. Jobs are shared — anyone who submitted the
// same video polls the same row by its unguessable id — so the job itself is
// readable to anyone holding the id. Its recipe is included only while it is
// published, or for its contributor, a user who saved it, or the guest
// holding the access token.
export async function getVideoRecipeJob(
  sourceId: string,
  userId: string | null,
  accessToken: string | null,
) {
  const source = await prisma.videoSource.findUnique({
    where: { id: sourceId },
    include: { generatedRecipe: true },
  });
  if (!source) return null;
  const recipe = source.generatedRecipe;
  if (!recipe || recipe.visibility === "PUBLIC") return source;
  const canRead =
    (userId !== null &&
      (recipe.ownerId === userId ||
        (await prisma.savedRecipe.count({ where: { userId, generatedRecipeId: recipe.id } })) > 0)) ||
    (accessToken !== null && source.accessTokenHash === hashVideoAccessToken(accessToken));
  return canRead ? source : { ...source, generatedRecipe: null, unpublished: true as const };
}

// One generated recipe if the caller may read it: public, owned, bookmarked,
// or opened with the guest access token.
export async function getGeneratedRecipeForUser(
  id: string,
  userId: string | null,
  accessToken: string | null = null,
) {
  const accessTokenHash = accessToken
    ? hashVideoAccessToken(accessToken)
    : null;
  return prisma.generatedRecipe.findFirst({
    where: {
      id,
      OR: [
        { visibility: "PUBLIC" },
        ...(userId
          ? [{ ownerId: userId }, { bookmarks: { some: { userId } } }]
          : []),
        ...(accessTokenHash
          ? [{ videoSource: { accessTokenHash } }]
          : []),
      ],
    },
    include: {
      videoSource: true,
      owner: { select: { name: true, username: true } },
    },
  });
}

// Bookmarks a generated recipe. If a guest made it and then signed in,
// ownership moves to their account first. Saving twice returns the existing
// bookmark.
export async function saveGeneratedRecipeForUser(
  userId: string,
  generatedRecipeId: string,
  accessToken?: string,
) {
  return prisma.$transaction(async (transaction) => {
    let recipe = await transaction.generatedRecipe.findFirst({
      // No source-status check: a recipe exists only once made, and stays
      // savable while an admin regenerates it.
      where: { id: generatedRecipeId },
      include: { videoSource: true },
    });
    if (!recipe) return null;

    // An unpublished recipe made by a guest moves to the guest's new account.
    if (!recipe.ownerId && recipe.visibility === "PRIVATE") {
      if (
        recipe.videoSource.requestedById !== userId &&
        (!accessToken ||
          recipe.videoSource.accessTokenHash !== hashVideoAccessToken(accessToken))
      ) {
        return null;
      }
      await transaction.generatedRecipe.updateMany({
        where: { id: recipe.id, ownerId: null },
        data: { ownerId: userId },
      });
      recipe = await transaction.generatedRecipe.findUniqueOrThrow({
        where: { id: recipe.id },
        include: { videoSource: true },
      });
    }
    if (recipe.visibility === "PRIVATE" && recipe.ownerId !== userId) return null;
    if (!isRealRecipe(recipe.recipe)) return NOT_A_RECIPE;

    const fingerprint = hashSource(`generated-recipe\n${recipe.id}\n${userId}`);
    return transaction.savedRecipe.upsert({
      where: {
        userId_generatedRecipeId: { userId, generatedRecipeId: recipe.id },
      },
      create: {
        userId,
        fingerprint,
        title: recipe.title,
        sourceVideo: recipe.videoSource.originalUrl,
        generatedRecipeId: recipe.id,
      },
      update: {},
      select: { id: true, title: true, createdAt: true },
    });
  });
}

// Recipes this user owns (My Recipes > Created), newest first.
export async function listCreatedRecipesForUser(userId: string) {
  return prisma.generatedRecipe.findMany({
    where: { ownerId: userId },
    orderBy: { createdAt: "desc" },
    include: { videoSource: true },
  });
}

// Admin only (the route checks isAdmin): takes a recipe off Explore and
// public reads. It stays readable to its contributor and to users who saved
// it, and the same video is still answered as already made. Returns false for
// an unknown recipe.
// ---------------------------------------------------------------------------
// Admin regeneration (POST/GET /api/admin/recipes/:id/regenerate). Callers
// must have checked the admin session first.
// ---------------------------------------------------------------------------

// Any recipe by id, whatever its visibility, for an admin's recipe page.
export async function getGeneratedRecipeForAdmin(id: string) {
  return prisma.generatedRecipe.findUnique({
    where: { id },
    include: { videoSource: true, owner: { select: { name: true, username: true } } },
  });
}

// What a regeneration would run on: the recipe's video source, or null for
// an unknown recipe.
export async function getRegenerationSource(recipeId: string) {
  const recipe = await prisma.generatedRecipe.findUnique({
    where: { id: recipeId },
    select: { videoSource: true },
  });
  return recipe?.videoSource ?? null;
}

// Puts a READY source with a recipe back in the queue for regeneration,
// clearing the last failure. False when it is not READY (already queued or
// running), so a double press starts one job.
export async function queueRecipeRegeneration(sourceId: string): Promise<boolean> {
  const queued = await prisma.videoSource.updateMany({
    where: { id: sourceId, status: "READY", generatedRecipe: { isNot: null } },
    data: {
      status: "QUEUED",
      statusUpdatedAt: new Date(),
      errorMessage: null,
      outcome: null,
      outcomeDetails: Prisma.DbNull,
    },
  });
  return queued.count === 1;
}

// A regeneration that could not be queued (provider or queue error after
// the source was reset) ends like a failed one: recipe untouched.
export async function failRecipeRegeneration(sourceId: string, message: string) {
  await endRegeneration(sourceId, message);
}

export type RegenerationStatus =
  | { status: "idle" | "queued" | "processing"; message: null }
  | { status: "failed"; message: string };

// The progress of a recipe's regeneration, or null for an unknown recipe.
export async function getRegenerationStatus(recipeId: string): Promise<RegenerationStatus | null> {
  const source = await getRegenerationSource(recipeId);
  if (!source) return null;
  if (source.status === "QUEUED") return { status: "queued", message: null };
  if (source.status === "PROCESSING") return { status: "processing", message: null };
  const failure = regenerationError(source.outcomeDetails);
  if (failure) return { status: "failed", message: failure };
  return { status: "idle", message: null };
}

export async function unpublishGeneratedRecipe(id: string) {
  const updated = await prisma.generatedRecipe.updateMany({ where: { id }, data: { visibility: "PRIVATE" } });
  return updated.count === 1;
}

// How many new videos this account submitted in the last `windowMs`, for the
// new-recipes rate limit.
export async function countRecentSubmissions(userId: string, windowMs: number) {
  return prisma.videoSource.count({
    where: { requestedById: userId, createdAt: { gt: new Date(Date.now() - windowMs) } },
  });
}

// Longest search text GET /api/recipes/published accepts.
export const MAX_RECIPE_SEARCH_LENGTH = 80;

// Published recipes for the home page, newest first, `limit` per page.
// `search` (already trimmed, non-empty) keeps those whose title, creator name
// or creator username contains it, case-insensitively and literally.
// nextCursor is the id to pass for the next page, or null at the end.
export async function listPublishedRecipes(cursor?: string, limit = 12, search?: string) {
  // Prisma's `contains` passes LIKE wildcards through; escape them so "50%"
  // means the text "50%" (backslash is Postgres's default LIKE escape).
  const literal = search?.replace(/[\\%_]/g, (char) => `\\${char}`);
  const contains = literal ? { contains: literal, mode: "insensitive" as const } : null;
  const recipes = await prisma.generatedRecipe.findMany({
    where: {
      // Stays listed while an admin regenerates it.
      visibility: "PUBLIC",
      ...(contains
        ? {
            OR: [
              { title: contains },
              { videoSource: { sourceCreatorName: contains } },
              { videoSource: { sourceCreatorUsername: contains } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: { videoSource: true },
  });
  const hasMore = recipes.length > limit;
  const page = hasMore ? recipes.slice(0, limit) : recipes;
  return { recipes: page, nextCursor: hasMore ? page.at(-1)?.id ?? null : null };
}
