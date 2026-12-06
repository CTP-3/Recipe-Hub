"use client";

// Admin-only "Unpublish from Explore" on a recipe page. Calls
// POST /api/admin/recipes/:id/unpublish; afterwards the recipe is off
// Explore and public reads. See docs/specs/recipes/video-recipes.md.
import { useState } from "react";

export default function UnpublishRecipeButton({ recipeId, published }: { recipeId: string; published: boolean }) {
  const [state, setState] = useState<"idle" | "working" | "done" | "error">(published ? "idle" : "done");

  async function unpublish() {
    if (!window.confirm("Take this recipe off Explore? People who saved it keep it.")) return;
    setState("working");
    try {
      const response = await fetch(`/api/admin/recipes/${encodeURIComponent(recipeId)}/unpublish`, { method: "POST" });
      setState(response.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="rounded-[18px] border-[1.5px] border-line bg-paper px-4 py-3">
      <p className="text-sm font-bold">Admin</p>
      {state === "done" ? (
        <p role="status" className="mt-1 text-sm text-ink-soft">
          Not on Explore.
        </p>
      ) : (
        <button
          type="button"
          onClick={() => void unpublish()}
          disabled={state === "working"}
          className="mt-2 inline-flex min-h-11 items-center rounded-full border-[1.5px] border-terracotta px-4 text-sm font-bold text-terracotta-dark hover:bg-terracotta-soft disabled:opacity-60"
        >
          {state === "working" ? "Unpublishing…" : "Unpublish from Explore"}
        </button>
      )}
      {state === "error" && (
        <p role="alert" className="mt-2 text-sm font-bold text-terracotta-dark">
          Couldn&apos;t unpublish. Try again.
        </p>
      )}
    </div>
  );
}
