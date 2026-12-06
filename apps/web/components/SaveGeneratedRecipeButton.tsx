"use client";

// "Save to cookbook" for a generated recipe. Saving bookmarks it (it shows in
// Cookbook > Recipes) and opens the cookbook chooser; tapping it again once
// saved reopens the chooser, which can also remove the bookmark. If the user
// is signed out, the recipe is parked in sessionStorage and the user is sent
// to sign in; RecipeCreator finishes the save afterwards.

import { useEffect, useState } from "react";
import { signInToSaveGeneratedRecipe } from "../app/auth-actions";
import { PENDING_RECIPE_KEY } from "../lib/saved-recipes";
import type { OcrCandidate, Recipe } from "../lib/create-jobs";
import { BookmarkIcon } from "./icons";
import CookbookChooser from "./cookbook/CookbookChooser";

// Either generatedRecipeId (preferred) or the full recipe payload identifies
// what to save.
type Props = {
  recipe: Recipe;
  transcript: string;
  ocrCandidates: OcrCandidate[];
  model: string;
  sourceVideo: string | null;
  generatedRecipeId: string | null;
  accessToken: string | null;
  coverImageUrl: string | null;
  sourceType: "LINK" | "UPLOAD" | null;
  sourceAttribution?: {
    sourcePlatform: string | null;
    sourceVideoUrl: string | null;
    sourceCreatorUsername: string | null;
    sourceCreatorName: string | null;
    sourceCreatorProfileUrl: string | null;
  };
};

// Checks on mount whether this recipe is already bookmarked.
export default function SaveGeneratedRecipeButton(props: Props) {
  const [status, setStatus] = useState<
    "checking" | "ready" | "saving" | "removing" | "saved"
  >(props.generatedRecipeId ? "checking" : "ready");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [cookbookId, setCookbookId] = useState<string | null>(null);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!props.generatedRecipeId) {
      setStatus("ready");
      setSavedId(null);
      return;
    }

    let active = true;
    void fetch("/api/recipes/saved", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          if (active) setStatus("ready");
          return;
        }
        if (!response.ok) throw new Error("Unable to check your saved recipes.");
        const result: unknown = await response.json();
        if (
          !result ||
          typeof result !== "object" ||
          !("recipes" in result) ||
          !Array.isArray(result.recipes)
        ) {
          throw new Error("The server returned an invalid saved recipe list.");
        }
        const savedRecipe = result.recipes.find(
          (item) =>
            item &&
            typeof item === "object" &&
            "recipeId" in item &&
            item.recipeId === props.generatedRecipeId &&
            "id" in item &&
            typeof item.id === "string",
        );
        if (!active) return;
        setSavedId(
          savedRecipe && typeof savedRecipe === "object" && "id" in savedRecipe
            ? String(savedRecipe.id)
            : null,
        );
        setCookbookId(
          savedRecipe && typeof savedRecipe === "object" && "cookbookId" in savedRecipe && typeof savedRecipe.cookbookId === "string"
            ? savedRecipe.cookbookId
            : null,
        );
        setStatus(savedRecipe ? "saved" : "ready");
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setStatus("ready");
        setError(
          caught instanceof Error
            ? caught.message
            : "Unable to check your saved recipes.",
        );
      });

    return () => {
      active = false;
    };
  }, [props.generatedRecipeId]);

  // Saves the recipe, or opens the chooser when it is already saved.
  // Changes are announced with the recipe-hub:saved-changed event.
  async function toggleSaved() {
    if (status === "checking" || status === "saving" || status === "removing") return;
    setError("");
    setMessage("");

    if (status === "saved" && savedId) {
      setChooserOpen(true);
      return;
    }

    await save();
  }

  // Removes the bookmark (from the chooser).
  async function remove() {
    if (!savedId) return;
    setChooserOpen(false);
    setError("");
    setMessage("");
    setStatus("removing");
      try {
        const response = await fetch(
          `/api/recipes/saved/${encodeURIComponent(savedId)}`,
          { method: "DELETE" },
        );
        if (!response.ok) {
          throw new Error("Unable to remove this recipe from Saved.");
        }
        setSavedId(null);
        setCookbookId(null);
        setStatus("ready");
        setMessage("Removed from your saved recipes.");
        window.dispatchEvent(new Event("recipe-hub:saved-changed"));
      } catch (caught) {
        setStatus("saved");
        setError(
          caught instanceof Error
            ? caught.message
            : "Unable to remove this recipe from Saved.",
        );
      }
  }

  // Bookmarks the recipe, then opens the cookbook chooser.
  async function save() {
    setStatus("saving");

    const payload = {
      recipe: props.recipe,
      transcript: props.transcript,
      ocrCandidates: props.ocrCandidates,
      model: props.model,
      sourceVideo: props.sourceVideo,
      generatedRecipeId: props.generatedRecipeId,
      accessToken: props.accessToken,
      coverImageUrl: props.coverImageUrl,
      sourceType: props.sourceType,
      sourceAttribution: props.sourceAttribution ?? null,
    };

    try {
      const response = await fetch("/api/recipes/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          props.generatedRecipeId
            ? {
                generatedRecipeId: props.generatedRecipeId,
                accessToken: props.accessToken,
              }
            : payload,
        ),
      });

      if (response.status === 401) {
        sessionStorage.setItem(PENDING_RECIPE_KEY, JSON.stringify(payload));
        await signInToSaveGeneratedRecipe();
        return;
      }

      const result: unknown = await response.json();
      if (!response.ok) {
        const message =
          result &&
          typeof result === "object" &&
          "error" in result &&
          result.error &&
          typeof result.error === "object" &&
          "message" in result.error &&
          typeof result.error.message === "string"
            ? result.error.message
            : "Unable to save this recipe. Please try again.";
        throw new Error(message);
      }

      if (
        !result ||
        typeof result !== "object" ||
        !("savedRecipe" in result) ||
        !result.savedRecipe ||
        typeof result.savedRecipe !== "object" ||
        !("id" in result.savedRecipe) ||
        typeof result.savedRecipe.id !== "string"
      ) {
        throw new Error("The server returned an invalid saved recipe.");
      }

      setSavedId(result.savedRecipe.id);
      setCookbookId(null);
      setStatus("saved");
      setMessage("Saved to your recipes.");
      setChooserOpen(true);
      window.dispatchEvent(new Event("recipe-hub:saved-changed"));
    } catch (caught) {
      setStatus("ready");
      setError(
        caught instanceof Error
          ? caught.message
          : "Unable to save this recipe. Please try again.",
      );
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void toggleSaved()}
        disabled={status === "checking" || status === "saving" || status === "removing"}
        aria-pressed={status === "saved"}
        aria-haspopup={status === "saved" ? "dialog" : undefined}
        className="inline-flex h-[52px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-brand px-4 text-base font-bold text-white transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-70"
      >
        <BookmarkIcon width={20} height={20} fill={status === "saved" ? "currentColor" : "none"} />
        {status === "checking"
          ? "Checking..."
          : status === "saving"
          ? "Saving..."
          : status === "removing"
            ? "Removing..."
            : status === "saved"
              ? "Saved"
              : "Save to cookbook"}
      </button>
      <p role="status" className="sr-only">
        {message}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm font-bold text-terracotta-dark">
          {error}
        </p>
      )}
      {savedId && (
        <CookbookChooser
          open={chooserOpen}
          onClose={() => setChooserOpen(false)}
          savedId={savedId}
          cookbookId={cookbookId}
          onFiled={(id, name) => {
            setCookbookId(id);
            setMessage(name ? `Added to ${name}.` : "Saved to your recipes.");
          }}
          onRemove={() => void remove()}
        />
      )}
    </div>
  );
}
