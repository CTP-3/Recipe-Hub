"use client";

// The Create screen (/create): turn a TikTok link or an uploaded video into a
// recipe. Paste a link (share-sheet and clipboard links are offered for
// confirmation) or upload a video; "Make recipe" starts a job with
// POST /api/recipes/jobs and goes to its processing screen
// (/create/processing/:id, JobProcessing.tsx). A job still running from
// earlier is offered as a link. After signing in to save (resumeSave=1) the
// parked recipe is shown here to finish saving.
// See docs/specs/recipes/share-link-create.md.
import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { parseVideoUrl } from "@project/domain/video-url";
import GeneratedRecipeResult, { type GeneratedResult } from "./create/GeneratedRecipeResult";
import { ChevronRightIcon, DownloadIcon, LinkIcon, ListIcon, MicIcon, PlayIcon, ShareIcon, UploadIcon } from "./icons";
import {
  EMPTY_ATTRIBUTION,
  MAX_SIZE,
  isRecipe,
  isRecord,
  jobError,
  readActiveJob,
  readSourceAttribution,
  writeActiveJob,
  type ActiveJob,
  type OcrCandidate,
} from "../lib/create-jobs";
import { PENDING_RECIPE_KEY } from "../lib/saved-recipes";
import { extractTikTokUrl } from "../lib/tiktok-url";

type Props = {
  // A TikTok link found in share-target params (/create?url=&text=&title=).
  sharedLink?: string | null;
  // True when something was shared but it held no TikTok link.
  shareHadNoLink?: boolean;
  // Signed in: the restored result can show nutrition and the shopping list.
  signedIn?: boolean;
};

// Reads a recipe parked in sessionStorage before sign-in, or null.
function readParkedRecipe(): GeneratedResult | null {
  const draft = sessionStorage.getItem(PENDING_RECIPE_KEY);
  sessionStorage.removeItem(PENDING_RECIPE_KEY);
  if (!draft) return null;
  const value: unknown = JSON.parse(draft);
  if (!isRecord(value) || !isRecipe(value.recipe)) throw new Error("invalid");
  return {
    recipe: value.recipe,
    generatedRecipeId: typeof value.generatedRecipeId === "string" ? value.generatedRecipeId : null,
    transcript: typeof value.transcript === "string" ? value.transcript : "",
    ocrCandidates: Array.isArray(value.ocrCandidates)
      ? value.ocrCandidates.filter(
          (c): c is OcrCandidate => isRecord(c) && typeof c.time === "number" && typeof c.text === "string",
        )
      : [],
    model: typeof value.model === "string" ? value.model : "",
    sourceVideo: typeof value.sourceVideo === "string" ? value.sourceVideo : null,
    accessToken: typeof value.accessToken === "string" ? value.accessToken : null,
    coverImageUrl: typeof value.coverImageUrl === "string" ? value.coverImageUrl : null,
    sourceType: value.sourceType === "LINK" || value.sourceType === "UPLOAD" ? value.sourceType : null,
    sourceAttribution: isRecord(value.sourceAttribution)
      ? readSourceAttribution(value.sourceAttribution)
      : EMPTY_ATTRIBUTION,
    visibility: value.visibility === "public" ? "public" : "private",
  };
}

export default function RecipeCreator({ sharedLink = null, shareHadNoLink = false, signedIn = false }: Props) {
  const inputId = useId();
  const router = useRouter();
  const [video, setVideo] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState(sharedLink ?? "");
  const [preview, setPreview] = useState<string | null>(null);
  const [offeredLink, setOfferedLink] = useState<{ url: string; from: "share" | "clipboard" } | null>(
    sharedLink ? { url: sharedLink, from: "share" } : null,
  );
  const [clipboardNote, setClipboardNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [inProgress, setInProgress] = useState<ActiveJob | null>(null);
  const [restoredResult, setRestoredResult] = useState<GeneratedResult | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [error, setError] = useState(
    shareHadNoLink ? "We couldn't find a TikTok link in what you shared. Paste the link below." : "",
  );

  // Sends the job request, remembers the job and opens its processing screen.
  const start = useCallback(
    async (request: () => Promise<Response>, type: "LINK" | "UPLOAD", retryWith: () => void) => {
      setSubmitting(true);
      setError("");
      setRetry(null);
      try {
        const response = await request();
        const value: unknown = await response.json().catch(() => null);
        if (!response.ok) throw new Error(jobError(value));
        if (!isRecord(value) || typeof value.sourceId !== "string" || typeof value.accessToken !== "string") {
          throw new Error("Recipe service returned an invalid job.");
        }
        // Someone already made this video into a recipe: nothing to wait for.
        if (value.kind === "already_made") {
          // An admin is told the id of an unpublished recipe (the page checks
          // admin again); everyone else sees "unavailable".
          const recipeId =
            isRecord(value.recipe) && typeof value.recipe.id === "string"
              ? value.recipe.id
              : typeof value.adminRecipeId === "string"
                ? value.adminRecipeId
                : "unavailable";
          router.push(`/create/already/${encodeURIComponent(recipeId)}`);
          return;
        }
        // New, in progress (possibly someone else's job) or judged before:
        // the processing screen polls it and shows the outcome.
        writeActiveJob({ sourceId: value.sourceId, accessToken: value.accessToken, sourceType: type });
        router.push(`/create/processing/${encodeURIComponent(value.sourceId)}`);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Something went wrong. Please try again.");
        setRetry(() => retryWith);
        setSubmitting(false);
      }
    },
    [router],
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
      setOfferedLink(null);
      const previousToken = readActiveJob()?.accessToken;
      void start(
        () =>
          fetch("/api/recipes/jobs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: link, ...(previousToken ? { accessToken: previousToken } : {}) }),
          }),
        "LINK",
        () => submitLink(link),
      );
    },
    [start],
  );

  // Uploads the selected video as a new job.
  const submitUpload = useCallback(() => {
    if (!video) {
      setError("Choose a video first.");
      return;
    }
    const previousToken = readActiveJob()?.accessToken;
    void start(
      () => {
        const formData = new FormData();
        formData.append("video", video);
        if (previousToken) formData.append("accessToken", previousToken);
        return fetch("/api/recipes/jobs", { method: "POST", body: formData });
      },
      "UPLOAD",
      submitUpload,
    );
  }, [start, video]);

  // On arrival: restore a recipe parked before sign-in (resumeSave=1), and
  // offer a job that was still running when the user left.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("resumeSave") === "1") {
      window.history.replaceState(null, "", "/create");
      try {
        setRestoredResult(readParkedRecipe());
      } catch {
        setError("The recipe saved before sign-in could not be restored.");
      }
    }
    if (!sharedLink) setInProgress(readActiveJob());
  }, [sharedLink]);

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

  // "Paste": reads the clipboard on a user tap and offers any TikTok link.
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

  if (restoredResult) {
    return (
      <GeneratedRecipeResult
        result={restoredResult}
        signedIn={signedIn}
        onBack={() => setRestoredResult(null)}
        message="Welcome back. Your recipe is ready to save."
      />
    );
  }

  return (
    <div className="px-5">
      <h1 className="font-display text-[2.5rem] font-bold leading-tight">Make a recipe</h1>
      <p className="mt-1 text-base leading-[1.4] text-ink-soft">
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

      {inProgress && (
        <Link
          href={`/create/processing/${encodeURIComponent(inProgress.sourceId)}`}
          className="mt-5 flex min-h-12 items-center justify-between gap-3 rounded-[16px] bg-sage-soft px-4 py-3 text-sm font-bold"
        >
          A recipe is still being made. See how it&apos;s going
          <ChevronRightIcon width={20} height={20} className="shrink-0" />
        </Link>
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
          disabled={submitting}
          className="mt-3 inline-flex h-[54px] w-full items-center justify-center gap-2 rounded-[27px] bg-brand text-base font-bold text-white hover:bg-brand-dark"
        >
          <PlayIcon width={18} height={18} />
          {submitting ? "Starting…" : "Make recipe"}
        </button>
      </section>

      <div className="my-4 flex items-center gap-4 text-[13px] text-ink-soft" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>

      <section id="upload" aria-label="Upload a video" className="scroll-mt-20 space-y-3">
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
              disabled={!video || submitting}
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
