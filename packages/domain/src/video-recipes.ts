// Video recipe jobs. A VideoSource row is one video (a link or an upload)
// moving through QUEUED -> PROCESSING -> READY or FAILED; when ready it has
// one GeneratedRecipe. This file decides who may read or reuse a job,
// deduplicates the same video, and records results from the worker. Signed-
// out visitors are identified by a random access token, whose hash is stored.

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

// Dedup key for a private copy of a video that belongs to one user.
function userScopedSourceHash(sourceHash: string, userId: string): string {
  return hashSource(`private-link\n${userId}\n${sourceHash}`);
}

// Dedup key for a private copy: per user when signed in, per access token for
// guests.
function privateSourceHash(input: VideoSourceInput): string {
  return input.requestedById !== null
    ? userScopedSourceHash(input.sourceHash, input.requestedById)
    : hashSource(
        `private-link-access\n${hashVideoAccessToken(input.accessToken)}\n${input.sourceHash}`,
      );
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

// Decides whether the requester may use an existing job. Returns null if they
// may not read it. Ready or still-running jobs are returned as-is; failed or
// stale jobs are reset to QUEUED (shouldQueue tells the caller to enqueue
// it).
async function reuseVideoSource(
  existing: VideoSourceWithRecipe,
  input: VideoSourceInput,
) {
  const userCanRead =
    existing.generatedRecipe?.visibility === "PUBLIC"
      ? true
      : input.requestedById !== null &&
        (existing.requestedById === input.requestedById ||
          existing.generatedRecipe?.ownerId === input.requestedById);
  const tokenCanRead =
    input.requestedById === null &&
    existing.accessTokenHash === hashVideoAccessToken(input.accessToken);

  if (!userCanRead && !tokenCanRead) return null;
  if (existing.status === "READY" || (existing.status !== "FAILED" && !isStale(existing))) {
    return { source: existing, shouldQueue: false };
  }

  const reset = await prisma.videoSource.updateMany({
    where: {
      id: existing.id,
      status: existing.status,
      statusUpdatedAt: existing.statusUpdatedAt,
    },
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

// A finished, published recipe for the same link video, if someone already
// made one.
async function findPublicVideoRecipe(input: VideoSourceInput) {
  if (
    input.sourceType !== "LINK" ||
    !input.platform ||
    !input.videoId
  ) {
    return null;
  }
  return prisma.videoSource.findFirst({
    where: {
      sourceType: "LINK",
      platform: input.platform,
      videoId: input.videoId,
      status: "READY",
      generatedRecipe: { is: { visibility: "PUBLIC" } },
    },
    include: { generatedRecipe: true },
  });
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

// A finished recipe the requester may already read, whichever row holds it.
async function findReadableRecipe(input: VideoSourceInput) {
  if (input.sourceType !== "LINK" || !input.platform || !input.videoId) return null;
  const own = await prisma.videoSource.findFirst({
    where: {
      sourceType: "LINK",
      platform: input.platform,
      videoId: input.videoId,
      status: "READY",
      generatedRecipe: { isNot: null },
      OR:
        input.requestedById !== null
          ? [
              { requestedById: input.requestedById },
              { generatedRecipe: { is: { ownerId: input.requestedById } } },
            ]
          : [
              {
                requestedById: null,
                accessTokenHash: hashVideoAccessToken(input.accessToken),
              },
            ],
    },
    orderBy: { createdAt: "asc" },
    include: { generatedRecipe: true },
  });
  return own ?? findPublicVideoRecipe(input);
}

/**
 * Completes a queued link source from an extraction a guest already ran on the
 * same video. The guest's row is copied, never exposed, and recipes that belong
 * to an account are never used. Returns null when there is nothing to copy.
 */
export async function completeFromGuestExtraction(sourceId: string) {
  const target = await prisma.videoSource.findUnique({
    where: { id: sourceId },
    include: { generatedRecipe: true },
  });
  if (
    !target ||
    target.sourceType !== "LINK" ||
    !target.platform ||
    !target.videoId ||
    target.generatedRecipe
  ) {
    return null;
  }
  const donor = await prisma.videoSource.findFirst({
    where: {
      id: { not: sourceId },
      sourceType: "LINK",
      platform: target.platform,
      videoId: target.videoId,
      status: "READY",
      requestedById: null,
      generatedRecipe: { is: { ownerId: null } },
    },
    orderBy: { createdAt: "asc" },
    include: { generatedRecipe: true },
  });
  const recipe = donor?.generatedRecipe;
  if (!donor || !recipe) return null;

  return prisma.$transaction(async (transaction) => {
    const now = new Date();
    const claimed = await transaction.videoSource.updateMany({
      where: { id: sourceId, status: { in: ["QUEUED", "PROCESSING"] } },
      data: {
        status: "READY",
        statusUpdatedAt: now,
        lastProcessedAt: now,
        errorMessage: null,
        sourceCreatorUsername:
          target.sourceCreatorUsername ?? donor.sourceCreatorUsername,
        sourceCreatorName: target.sourceCreatorName ?? donor.sourceCreatorName,
        sourceCreatorProfileUrl:
          target.sourceCreatorProfileUrl ?? donor.sourceCreatorProfileUrl,
      },
    });
    if (claimed.count === 0) return null;
    await transaction.generatedRecipe.create({
      data: {
        videoSourceId: sourceId,
        ownerId: target.requestedById,
        title: recipe.title,
        recipe: recipe.recipe as Prisma.InputJsonValue,
        transcript: recipe.transcript,
        ocrCandidates: (recipe.ocrCandidates ?? undefined) as
          | Prisma.InputJsonValue
          | undefined,
        model: recipe.model,
        coverImageKey: recipe.coverImageKey,
        updatedAt: now,
      },
    });
    return transaction.videoSource.findUniqueOrThrow({
      where: { id: sourceId },
      include: { generatedRecipe: true },
    });
  });
}

// Entry point when someone submits a video. Returns an existing recipe they
// can already read, otherwise finds or creates a job. shouldQueue is true
// only when the caller must enqueue work for the worker.
export async function createOrReuseVideoSource(input: VideoSourceInput) {
  const readable = await findReadableRecipe(input);
  if (readable) return { source: readable, shouldQueue: false };

  const result = await resolveVideoSource(input);
  if (!result.shouldQueue) return result;
  const copied = await completeFromGuestExtraction(result.source.id);
  return copied ? { source: copied, shouldQueue: false } : result;
}

// Finds or creates the job row. Tries the shared row for this video first; if
// the requester may not use it, falls back to a private per-user (or per-
// guest) row so private recipes are never leaked.
async function resolveVideoSource(input: VideoSourceInput) {
  const existing = await prisma.videoSource.findUnique({
    where: { sourceHash: input.sourceHash },
    include: { generatedRecipe: true },
  });
  if (existing) {
    const reusable = await reuseVideoSource(existing, input);
    if (reusable) return reusable;

    const publicSource = await findPublicVideoRecipe(input);
    if (publicSource) return { source: publicSource, shouldQueue: false };
    const scopedHash = privateSourceHash(input);
    const scoped = await findOrCreateVideoSource(input, scopedHash);
    if (scoped.created) return { source: scoped.source, shouldQueue: true };
    const scopedReusable = await reuseVideoSource(scoped.source, input);
    if (scopedReusable) return scopedReusable;
    throw new Error("Video recipe not found.");
  }

  const scopedHash = privateSourceHash(input);
  const scopedSource = await prisma.videoSource.findUnique({
    where: { sourceHash: scopedHash },
    include: { generatedRecipe: true },
  });
  if (scopedSource) {
    const reusable = await reuseVideoSource(scopedSource, input);
    if (reusable) return reusable;
    throw new Error("Video recipe not found.");
  }

  const result = await findOrCreateVideoSource(input, input.sourceHash);
  if (result.created) return { source: result.source, shouldQueue: true };
  const reusable = await reuseVideoSource(result.source, input);
  if (reusable) return reusable;

  const publicSource = await findPublicVideoRecipe(input);
  if (publicSource) return { source: publicSource, shouldQueue: false };
  const scoped = await findOrCreateVideoSource(input, scopedHash);
  if (scoped.created) return { source: scoped.source, shouldQueue: true };
  const scopedReusable = await reuseVideoSource(scoped.source, input);
  if (scopedReusable) return scopedReusable;
  throw new Error("Video recipe not found.");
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

// Stores the extracted recipe and marks the job READY in one transaction. Re-
// running replaces the recipe (used by regeneration).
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
        updatedAt: new Date(),
      },
      update: {
        title,
        recipe: recipe as Prisma.InputJsonValue,
        transcript: result.transcript ?? null,
        ocrCandidates: result.ocrCandidates as Prisma.InputJsonValue | undefined,
        model: result.model ?? null,
        ...(result.coverImageKey
          ? { coverImageKey: result.coverImageKey }
          : {}),
        updatedAt: new Date(),
      },
    });
    await transaction.videoSource.update({
      where: { id: sourceId },
      data: {
        status: "READY",
        statusUpdatedAt: new Date(),
        errorMessage: null,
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
// access token) cancels a queued or running job. A cancelled regeneration
// keeps the earlier recipe. Returns the job's uploaded-video key (for the
// caller to delete) or null when the job is not theirs or already finished.
export async function cancelVideoSource(sourceId: string, userId: string | null, accessToken: string | null) {
  const source = await prisma.videoSource.findUnique({ where: { id: sourceId } });
  if (!source) return null;
  const mine =
    (userId !== null && source.requestedById === userId) ||
    (accessToken !== null && source.accessTokenHash === hashVideoAccessToken(accessToken));
  if (!mine || (source.status !== "QUEUED" && source.status !== "PROCESSING")) return null;
  await failVideoSource(sourceId, CANCELLED_MESSAGE);
  await prisma.videoSource.update({ where: { id: sourceId }, data: { uploadBlobKey: null } });
  return { uploadBlobKey: source.uploadBlobKey };
}

// Shown when a regeneration finds no recipe; the earlier recipe is kept.
export const REGENERATED_NOT_A_RECIPE_MESSAGE =
  "The new extraction found no recipe in this video, so the earlier recipe was kept.";

// Ends a job whose video had no usable recipe (fewer ingredients or steps
// than RECIPE_MINIMUMS): nothing is stored as a recipe; the job becomes
// FAILED with outcome "not_a_recipe" and the counts for the result screen.
// When a regeneration finds no recipe, the earlier recipe stays as it was.
export async function markVideoSourceNotARecipe(
  sourceId: string,
  details: { ingredients: number; steps: number; transcript: boolean },
) {
  const kept = await failVideoSource(sourceId, REGENERATED_NOT_A_RECIPE_MESSAGE);
  if (kept.count > 0) {
    const source = await prisma.videoSource.findUnique({ where: { id: sourceId }, select: { status: true } });
    if (source?.status === "READY") return "kept_previous" as const;
  }
  await prisma.videoSource.update({
    where: { id: sourceId },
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

// Records an error for a job. If a recipe already exists (a regeneration
// failed), the job goes back to READY so the old recipe stays usable;
// otherwise it becomes FAILED.
export async function failVideoSource(sourceId: string, message: string) {
  const data = {
    statusUpdatedAt: new Date(),
    errorMessage: message.slice(0, 2_000),
  };
  // A failed regeneration keeps the recipe that already exists usable.
  const kept = await prisma.videoSource.updateMany({
    where: {
      id: sourceId,
      status: { not: "READY" },
      generatedRecipe: { isNot: null },
    },
    data: { ...data, status: "READY" },
  });
  if (kept.count > 0) return kept;
  return prisma.videoSource.updateMany({
    where: {
      id: sourceId,
      status: { not: "READY" },
      generatedRecipe: { is: null },
    },
    data: { ...data, status: "FAILED" },
  });
}

// Owner asks to re-run extraction for their own ready link recipe. Returns
// the re-queued job, or null if not allowed.
export async function queueRecipeRegeneration(userId: string, sourceId: string) {
  const source = await prisma.videoSource.findFirst({
    where: {
      id: sourceId,
      sourceType: "LINK",
      status: "READY",
      generatedRecipe: { ownerId: userId },
    },
  });
  if (!source) return null;
  const updated = await prisma.videoSource.updateMany({
    where: {
      id: sourceId,
      sourceType: "LINK",
      status: "READY",
      generatedRecipe: { is: { ownerId: userId } },
    },
    data: { status: "QUEUED", statusUpdatedAt: new Date(), errorMessage: null },
  });
  return updated.count === 1
    ? prisma.videoSource.findUnique({ where: { id: sourceId } })
    : null;
}

// Unscoped read for the worker only; never call this from a web route.
export async function getVideoSourceForWorker(sourceId: string) {
  return prisma.videoSource.findUnique({ where: { id: sourceId } });
}

// A job's status for polling. Readable if the recipe is public, the user
// requested or owns it, or the guest holds the access token; otherwise null
// (404).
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

  const canRead =
    source.generatedRecipe?.visibility === "PUBLIC" ||
    (userId !== null &&
      (source.requestedById === userId ||
        source.generatedRecipe?.ownerId === userId)) ||
    (accessToken !== null &&
      source.accessTokenHash === hashVideoAccessToken(accessToken));
  return canRead ? source : null;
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
      where: { id: generatedRecipeId, videoSource: { status: "READY" } },
      include: { videoSource: true },
    });
    if (!recipe) return null;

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

// Owner publishes or unpublishes their own ready link recipe. Uploads can
// never be published. Returns null if not allowed.
export async function publishGeneratedRecipe(userId: string, id: string, publish: boolean) {
  const recipe = await prisma.generatedRecipe.findFirst({
    where: { id, ownerId: userId, videoSource: { sourceType: "LINK", status: "READY" } },
  });
  if (!recipe) return null;
  if (publish && !isRealRecipe(recipe.recipe)) return NOT_A_RECIPE;
  return prisma.generatedRecipe.update({
    where: { id },
    data: { visibility: publish ? "PUBLIC" : "PRIVATE" },
  });
}

// Published recipes for the home page, newest first, `limit` per page.
// nextCursor is the id to pass for the next page, or null at the end.
export async function listPublishedRecipes(cursor?: string, limit = 12) {
  const recipes = await prisma.generatedRecipe.findMany({
    where: {
      visibility: "PUBLIC",
      videoSource: { sourceType: "LINK", status: "READY" },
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
