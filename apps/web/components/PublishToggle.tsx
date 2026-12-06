"use client";

// Publish to Explore / Unpublish from Explore for a link recipe the signed-in
// user owns (POST /api/recipes/published/:id). Used on the Create result and
// on the owner's recipe page. A 401 calls `onSignInNeeded` when given.
import { useState } from "react";

export default function PublishToggle({
  generatedRecipeId,
  initialVisibility,
  onSignInNeeded,
}: {
  generatedRecipeId: string;
  initialVisibility: "private" | "public";
  onSignInNeeded?: (visibility: "private" | "public") => Promise<void>;
}) {
  const [visibility, setVisibility] = useState(initialVisibility);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/recipes/published/${encodeURIComponent(generatedRecipeId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ published: visibility !== "public" }),
      });
      if (response.status === 401 && onSignInNeeded) {
        await onSignInNeeded(visibility);
        return;
      }
      if (!response.ok) {
        throw new Error(
          response.status === 404
            ? "Save this recipe to your cookbook before publishing it."
            : response.status === 422
              ? "This doesn't look like a recipe, so it can't be published."
              : "Unable to update Explore publication.",
        );
      }
      setVisibility(visibility === "public" ? "private" : "public");
      setMessage(visibility === "public" ? "Removed from Explore." : "Published to Explore.");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Unable to update Explore publication.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy}
        aria-pressed={visibility === "public"}
        className="min-h-12 w-full rounded-full border-2 border-brand font-bold text-brand hover:bg-sage-soft disabled:opacity-60"
      >
        {busy ? "Updating…" : visibility === "public" ? "Unpublish from Explore" : "Publish to Explore"}
      </button>
      <p role="status" className="mt-1 text-center text-xs text-ink-soft">
        {message || "Recipes stay private unless you publish them."}
      </p>
    </div>
  );
}
