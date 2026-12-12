"use client";

// Admin-only "Regenerate from video" on a recipe page. Asks inline, then
// calls POST /api/admin/recipes/:id/regenerate and polls GET on the same path
// every 3 s: Queued… → Regenerating… → Done (and the page refreshes), or the
// failure message with "The recipe was not changed." and Try again. Opening
// the page while a regeneration runs (or after one failed) shows that state.
// See docs/specs/recipes/video-recipes.md.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export type RegenerateState =
  | { status: "idle" | "confirming" | "starting" | "queued" | "processing" | "done"; message?: null }
  | { status: "failed"; message: string };

const POLL_MS = 3_000;
const BUTTON =
  "inline-flex min-h-11 items-center rounded-full border-[1.5px] border-brand px-4 text-sm font-bold text-brand hover:bg-sage-soft disabled:opacity-60";

function errorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "error" in body) {
    const error = (body as { error?: { message?: unknown } }).error;
    if (error && typeof error.message === "string") return error.message;
  }
  return fallback;
}

export default function RegenerateRecipeButton({
  recipeId,
  initial = { status: "idle" },
}: {
  recipeId: string;
  initial?: RegenerateState;
}) {
  const router = useRouter();
  const [state, setState] = useState<RegenerateState>(initial);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const path = `/api/admin/recipes/${encodeURIComponent(recipeId)}/regenerate`;
  const running = state.status === "queued" || state.status === "processing";

  useEffect(() => {
    if (state.status === "confirming") confirmRef.current?.focus();
  }, [state.status]);

  // While queued or running, poll until it ends.
  useEffect(() => {
    if (!running) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(path, { cache: "no-store" });
        const body: unknown = await response.json().catch(() => null);
        if (!active) return;
        if (!response.ok || !body || typeof body !== "object") {
          setState({ status: "failed", message: errorMessage(body, "Couldn't check the regeneration. Reload the page.") });
          return;
        }
        const next = body as { status?: string; message?: string | null };
        if (next.status === "queued" || next.status === "processing") setState({ status: next.status });
        else if (next.status === "failed") setState({ status: "failed", message: next.message ?? "The regeneration failed." });
        else {
          setState({ status: "done" });
          router.refresh();
        }
      } catch {
        // A network blip: keep polling.
        if (active) setState({ status: state.status === "queued" ? "queued" : "processing" });
      }
    }, POLL_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [running, state, path, router]);

  async function start() {
    setState({ status: "starting" });
    try {
      const response = await fetch(path, { method: "POST" });
      const body: unknown = await response.json().catch(() => null);
      if (response.status === 202) setState({ status: "queued" });
      else if (response.status === 409) setState({ status: "processing" });
      else setState({ status: "failed", message: errorMessage(body, "Couldn't start the regeneration. Try again.") });
    } catch {
      setState({ status: "failed", message: "Couldn't start the regeneration. Check your connection and try again." });
    }
  }

  const progress =
    state.status === "starting" || state.status === "queued"
      ? "Queued…"
      : state.status === "processing"
        ? "Regenerating from the video… This can take a few minutes."
        : state.status === "done"
          ? "Done. This is the new version."
          : "";

  return (
    <div className="flex w-full flex-col gap-2">
      {state.status === "confirming" ? (
        <div role="group" aria-label="Regenerate from video" className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-bold">Replace this recipe with a new version from the video?</p>
          <button ref={confirmRef} type="button" onClick={() => void start()} className={`${BUTTON} bg-brand text-white hover:bg-brand`}>
            Replace
          </button>
          <button type="button" onClick={() => setState({ status: "idle" })} className={BUTTON}>
            Cancel
          </button>
        </div>
      ) : (
        <div>
          <button
            type="button"
            onClick={() => setState({ status: "confirming" })}
            disabled={running || state.status === "starting"}
            className={BUTTON}
          >
            {state.status === "failed" ? "Try again" : "Regenerate from video"}
          </button>
        </div>
      )}
      <p role="status" aria-live="polite" className="text-sm text-ink-soft empty:hidden">
        {progress}
      </p>
      {state.status === "failed" && (
        <p role="alert" className="text-sm font-bold text-terracotta-dark">
          {state.message} The recipe was not changed.
        </p>
      )}
    </div>
  );
}
