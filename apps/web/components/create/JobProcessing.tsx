"use client";

// "Making your recipe": the processing screen for one job. Polls
// GET /api/recipes/jobs/:id (the job lives in the database, so a refresh or
// coming back later resumes it; a guest's access token is read from
// localStorage). Shows the link card, a vertical stepper (Fetched video ->
// Transcribing -> Building recipe), "Usually under a minute" and Cancel.
// When the job ends: the recipe page (/recipe/:id) if this visitor can open
// it, otherwise the recipe right here (guests); "This doesn't look like a
// recipe" for a video with no recipe in it; or the error with a way back.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  EMPTY_ATTRIBUTION,
  JOB_MAX_POLL_FAILURES,
  JOB_MAX_WAIT_MS,
  JOB_POLL_INTERVAL_MS,
  clearActiveJob,
  isJobRecipe,
  isJobStatus,
  isRecord,
  jobError,
  readActiveJob,
  readSourceAttribution,
  type JobStatus,
} from "../../lib/create-jobs";
import { BackIcon, CheckIcon, VideoIcon } from "../icons";
import GeneratedRecipeResult, { type GeneratedResult } from "./GeneratedRecipeResult";
import NotARecipe from "./NotARecipe";

type View =
  | { kind: "waiting"; status: "queued" | "processing" }
  | { kind: "result"; result: GeneratedResult }
  | { kind: "not_a_recipe"; ingredients: number; steps: number; transcript: boolean }
  | { kind: "error"; message: string; gone?: boolean };

const ROUND =
  "flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-line bg-paper hover:bg-sage-soft";

export default function JobProcessing({ jobId, signedIn }: { jobId: string; signedIn: boolean }) {
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: "waiting", status: "queued" });
  const [link, setLink] = useState<{ type: "LINK" | "UPLOAD" | null; url: string | null }>({ type: null, url: null });
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const token = useRef<string | null>(null);

  useEffect(() => {
    const active = readActiveJob();
    token.current = active?.sourceId === jobId ? active.accessToken : null;
    if (active?.sourceId === jobId) setLink((current) => ({ ...current, type: active.sourceType }));
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = Date.now() + JOB_MAX_WAIT_MS;
    let failures = 0;

    const finish = () => {
      if (active?.sourceId === jobId) clearActiveJob();
    };

    async function poll() {
      if (stopped) return;
      let response: Response;
      try {
        response = await fetch(`/api/recipes/jobs/${encodeURIComponent(jobId)}`, {
          cache: "no-store",
          headers: token.current ? { "x-recipe-access-token": token.current } : {},
          signal: AbortSignal.timeout(15_000),
        });
        if (response.status >= 500) throw new Error("unavailable");
      } catch {
        failures += 1;
        if (failures >= JOB_MAX_POLL_FAILURES) {
          setView({ kind: "error", message: "Recipe Hub stopped responding. Check your connection, then try again." });
          return;
        }
        timer = setTimeout(poll, JOB_POLL_INTERVAL_MS);
        return;
      }
      failures = 0;
      const body: unknown = await response.json().catch(() => null);
      if (stopped) return;
      if (response.status === 404) {
        finish();
        setView({ kind: "error", message: "That recipe job isn't available. Start a new one.", gone: true });
        return;
      }
      if (!response.ok || !isRecord(body) || !isJobStatus(body.status)) {
        setView({ kind: "error", message: jobError(body) });
        return;
      }
      const status: JobStatus = body.status;
      setLink({
        type: body.sourceType === "LINK" || body.sourceType === "UPLOAD" ? body.sourceType : null,
        url: typeof body.sourceVideoUrl === "string" ? body.sourceVideoUrl : null,
      });

      if (status === "queued" || status === "processing") {
        setView({ kind: "waiting", status });
        if (Date.now() >= deadline) {
          setView({ kind: "error", message: "This recipe is taking longer than expected. Check back in a few minutes." });
          return;
        }
        timer = setTimeout(poll, JOB_POLL_INTERVAL_MS);
        return;
      }
      finish();
      if (status === "not_a_recipe") {
        const summary = isRecord(body.notARecipe) ? body.notARecipe : {};
        setView({
          kind: "not_a_recipe",
          ingredients: typeof summary.ingredients === "number" ? summary.ingredients : 0,
          steps: typeof summary.steps === "number" ? summary.steps : 0,
          transcript: summary.transcript === true,
        });
        return;
      }
      // Ready, but the recipe was taken off Explore and isn't this user's.
      if (status === "ready" && body.available === false) {
        router.replace("/create/already/unavailable");
        return;
      }
      if (status === "failed" || !isJobRecipe(body.recipe)) {
        setView({ kind: "error", message: typeof body.error === "string" ? body.error : jobError(body) });
        return;
      }
      const generated = body.recipe;
      // Open the recipe page when it will show this recipe to this visitor.
      const pagePath = `/recipe/${encodeURIComponent(generated.id)}`;
      const page = await fetch(pagePath, { method: "HEAD", cache: "no-store" }).catch(() => null);
      if (stopped) return;
      if (page?.ok) {
        router.replace(pagePath);
        return;
      }
      setView({
        kind: "result",
        result: {
          recipe: generated.recipe,
          generatedRecipeId: generated.id,
          transcript: generated.transcript,
          ocrCandidates: generated.ocrCandidates,
          model: generated.model,
          sourceVideo: typeof body.sourceVideoUrl === "string" ? body.sourceVideoUrl : null,
          accessToken: token.current,
          coverImageUrl: generated.coverImageUrl,
          sourceType: body.sourceType === "LINK" || body.sourceType === "UPLOAD" ? body.sourceType : null,
          sourceAttribution: readSourceAttribution(body) ?? EMPTY_ATTRIBUTION,
          visibility: generated.visibility === "public" ? "public" : "private",
        },
      });
    }

    void poll();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [jobId, router, attempt]);

  async function cancel() {
    setCancelling(true);
    setCancelError("");
    try {
      const response = await fetch(`/api/recipes/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: "POST",
        headers: token.current ? { "x-recipe-access-token": token.current } : {},
      });
      // 404: it already finished or was never ours; leaving is still right.
      if (!response.ok && response.status !== 404) throw new Error("failed");
      if (readActiveJob()?.sourceId === jobId) clearActiveJob();
      router.push("/create");
    } catch {
      setCancelError("Couldn't cancel. Try again.");
      setCancelling(false);
    }
  }

  if (view.kind === "result") {
    return <GeneratedRecipeResult result={view.result} signedIn={signedIn} onBack={() => router.push("/create")} />;
  }
  if (view.kind === "not_a_recipe") {
    return <NotARecipe ingredients={view.ingredients} steps={view.steps} transcript={view.transcript} />;
  }

  const fetched = view.kind === "waiting" && view.status === "processing";
  const steps = [
    {
      title: fetched ? "Fetched video" : "Fetching video",
      detail: fetched ? "Done" : link.type === "UPLOAD" ? "Reading your upload" : "Getting the video",
      state: fetched ? "done" : "active",
    },
    { title: "Transcribing", detail: "Listening for ingredients and steps", state: fetched ? "active" : "pending" },
    { title: "Building recipe", detail: "Ingredients, steps and nutrition", state: "pending" },
  ] as const;

  return (
    <div className="px-5">
      <div className="flex items-center gap-4">
        <Link href="/create" aria-label="Back to Create" className={ROUND}>
          <BackIcon width={22} height={22} />
        </Link>
        <h1 className="font-display text-[2.25rem] font-bold leading-tight">Making your recipe</h1>
      </div>

      <div className="mt-5 flex items-center gap-4 rounded-[22px] border-[1.5px] border-line bg-paper p-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[14px] bg-tint-sky">
          <VideoIcon width={26} height={26} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-lg font-bold">{link.type === "UPLOAD" ? "Uploaded video" : "TikTok video"}</p>
          {link.url && <p className="truncate text-sm text-ink-soft">{link.url.replace(/^https?:\/\/(www\.)?/, "")}</p>}
        </div>
      </div>

      {view.kind === "error" ? (
        <div className="mt-6 rounded-[18px] bg-terracotta-soft p-4">
          <p role="alert" className="font-bold">
            {view.message}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {!view.gone && (
              <button
                type="button"
                onClick={() => {
                  setView({ kind: "waiting", status: "queued" });
                  setAttempt((value) => value + 1);
                }}
                className="min-h-11 rounded-full bg-brand px-5 font-bold text-white hover:bg-brand-dark"
              >
                Check again
              </button>
            )}
            <Link
              href="/create"
              className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-brand px-5 font-bold text-brand"
            >
              Try another link
            </Link>
          </div>
        </div>
      ) : (
        <>
          <ol aria-label="Progress" className="mt-7 space-y-6">
            {steps.map((step, index) => (
              <li key={step.title} aria-current={step.state === "active" ? "step" : undefined} className="flex items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center">
                  {step.state === "done" ? (
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand text-white">
                      <CheckIcon width={24} height={24} strokeWidth={3} />
                    </span>
                  ) : step.state === "active" ? (
                    <span className="h-9 w-9 animate-spin rounded-full border-4 border-sage-soft border-t-brand motion-reduce:animate-none" />
                  ) : (
                    <span className="flex h-11 w-11 items-center justify-center rounded-full border-[2.5px] border-field font-bold text-ink-soft">
                      {index + 1}
                    </span>
                  )}
                </span>
                <span className="min-w-0">
                  <span className={`block text-lg font-bold ${step.state === "pending" ? "text-ink-soft" : ""}`}>
                    {step.title}
                    <span className="sr-only">
                      {step.state === "done" ? " (done)" : step.state === "active" ? " (in progress)" : " (waiting)"}
                    </span>
                  </span>
                  <span className="block text-base text-ink-soft">{step.detail}</span>
                </span>
              </li>
            ))}
          </ol>
          <p role="status" aria-live="polite" className="mt-7 text-center text-base text-ink-soft">
            Usually under a minute
          </p>
          <button
            type="button"
            onClick={() => void cancel()}
            disabled={cancelling}
            className="mt-4 flex min-h-[52px] w-full items-center justify-center rounded-full border-[1.5px] border-ink-soft text-base font-bold text-ink-soft hover:bg-paper disabled:opacity-60"
          >
            {cancelling ? "Cancelling…" : "Cancel"}
          </button>
          {cancelError && (
            <p role="alert" className="mt-2 text-center text-sm font-bold text-terracotta-dark">
              {cancelError}
            </p>
          )}
        </>
      )}
    </div>
  );
}
