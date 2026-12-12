"use client";

// Admin-only "Change cover image" on a recipe page: picks a JPEG, PNG or WebP
// file, sends it to POST /api/admin/recipes/:id/cover, shows progress and any
// error inline, and refreshes the page when it is stored.
// See docs/specs/recipes/video-recipes.md.
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { UploadIcon } from "../icons";

const MAX_BYTES = 5 * 1024 * 1024;

export default function ChangeCoverButton({ recipeId }: { recipeId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "uploading" | "done">("idle");
  const [error, setError] = useState("");

  async function upload(file: File) {
    setError("");
    if (file.size > MAX_BYTES) {
      setError("The image must be 5 MB or smaller.");
      return;
    }
    setState("uploading");
    try {
      const form = new FormData();
      form.append("image", file);
      const response = await fetch(`/api/admin/recipes/${encodeURIComponent(recipeId)}/cover`, {
        method: "POST",
        body: form,
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const message =
          body && typeof body === "object" && "error" in body && body.error && typeof body.error === "object" &&
          "message" in body.error && typeof body.error.message === "string"
            ? body.error.message
            : "Couldn't change the cover. Try again.";
        throw new Error(message);
      }
      setState("done");
      router.refresh();
    } catch (caught) {
      setState("idle");
      setError(caught instanceof Error ? caught.message : "Couldn't change the cover. Try again.");
    }
  }

  return (
    <div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={state === "uploading"}
        className="inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-brand px-4 text-sm font-bold text-brand hover:bg-sage-soft disabled:opacity-60"
      >
        <UploadIcon width={18} height={18} aria-hidden="true" />
        {state === "uploading" ? "Uploading…" : "Change cover image"}
      </button>
      <p role="status" className="sr-only">
        {state === "uploading" ? "Uploading the new cover." : state === "done" ? "Cover changed." : ""}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm font-bold text-terracotta-dark">
          {error}
        </p>
      )}
    </div>
  );
}
