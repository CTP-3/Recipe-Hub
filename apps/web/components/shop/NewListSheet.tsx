"use client";

// "New list" bottom sheet on Shop: the user's saved recipes as a
// single-select list, a servings stepper (starting at the recipe's servings,
// 1–48), and "Create list", which does what Add to list does for that recipe
// (POST /api/shopping/lists). Saved recipes with no shared recipe behind them
// can't have a list and are not offered. See docs/specs/recipes/shopping-list.md.
import { useEffect, useId, useState } from "react";
import Sheet from "../Sheet";
import { CheckIcon, MinusIcon, PlusIcon } from "../icons";
import { isListSummary, type ListSummary } from "../../lib/shopping-lists";

type Choice = { recipeId: string; title: string; servings: number | null };

const MAX_SERVINGS = 48;

export default function NewListSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (list: ListSummary) => void;
}) {
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [servings, setServings] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const groupId = useId();

  // Each opening starts fresh and loads the saved recipes.
  useEffect(() => {
    if (!open) return;
    setChosen(null);
    setServings(1);
    setError("");
    setLoadError("");
    setChoices(null);
    fetch("/api/recipes/saved", { cache: "no-store" })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        const recipes = body && typeof body === "object" ? (body as { recipes?: unknown }).recipes : null;
        if (!response.ok || !Array.isArray(recipes)) throw new Error("bad response");
        const seen = new Set<string>();
        setChoices(
          recipes.flatMap((value) => {
            const item = value as { generatedRecipeId?: unknown; title?: unknown; servings?: unknown };
            if (typeof item.generatedRecipeId !== "string" || seen.has(item.generatedRecipeId)) return [];
            seen.add(item.generatedRecipeId);
            return [
              {
                recipeId: item.generatedRecipeId,
                title: typeof item.title === "string" && item.title.trim() ? item.title : "Recipe",
                servings: typeof item.servings === "number" && item.servings > 0 ? item.servings : null,
              },
            ];
          }),
        );
      })
      .catch(() => setLoadError("Couldn't load your saved recipes."));
  }, [open]);

  function choose(choice: Choice) {
    setChosen(choice.recipeId);
    setServings(Math.min(MAX_SERVINGS, choice.servings ?? 1));
    setError("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!chosen) {
      setError("Choose a recipe for this list.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/shopping/lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipeId: chosen, servings }),
      });
      const body = (await response.json().catch(() => null)) as { list?: unknown; error?: { message?: string } } | null;
      if (!response.ok || !isListSummary(body?.list)) {
        setError(body?.error?.message ?? "Couldn't make this list. Try again.");
        return;
      }
      onCreated(body.list);
      onClose();
    } catch {
      setError("Couldn't make this list. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const selected = choices?.find((choice) => choice.recipeId === chosen) ?? null;
  const unit = selected && !selected.servings ? "× batch" : servings === 1 ? " serving" : " servings";
  const stepButton =
    "flex h-11 w-11 items-center justify-center rounded-full border-[1.5px] border-brand text-brand disabled:opacity-40";

  return (
    <Sheet open={open} onClose={onClose} title="New list">
      <form onSubmit={(event) => void submit(event)} noValidate>
        <fieldset>
          <legend id={groupId} className="text-base font-bold">
            Choose a saved recipe
          </legend>
          {loadError ? (
            <p role="alert" className="mt-3 text-sm font-bold text-terracotta-dark">
              {loadError}
            </p>
          ) : choices === null ? (
            <p className="mt-3 text-sm text-ink-soft">Loading your recipes…</p>
          ) : choices.length === 0 ? (
            <p className="mt-3 text-sm text-ink-soft">Save a recipe first, then make a list from it.</p>
          ) : (
            <ul className="mt-3 max-h-[40vh] space-y-2 overflow-y-auto">
              {choices.map((choice) => {
                const active = choice.recipeId === chosen;
                return (
                  <li key={choice.recipeId}>
                    <label
                      className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-[16px] border-[1.5px] px-4 py-2.5 ${
                        active ? "border-brand bg-sage-soft" : "border-line bg-paper hover:bg-sage-soft/50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="new-list-recipe"
                        value={choice.recipeId}
                        checked={active}
                        onChange={() => choose(choice)}
                        className="peer sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-brand peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand ${
                          active ? "bg-brand text-white" : ""
                        }`}
                      >
                        {active && <CheckIcon width={14} height={14} strokeWidth={3} />}
                      </span>
                      <span className="min-w-0 break-words font-bold">{choice.title}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>

        <div className="mt-5 flex items-center justify-between gap-3">
          <span id="new-list-servings" className="text-base font-bold">
            Servings
          </span>
          <div className="flex items-center gap-3" role="group" aria-labelledby="new-list-servings">
            <button
              type="button"
              onClick={() => setServings((value) => Math.max(1, value - 1))}
              disabled={servings <= 1}
              aria-label="Fewer servings"
              className={stepButton}
            >
              <MinusIcon width={18} height={18} />
            </button>
            <output aria-live="polite" className="min-w-[6.5rem] text-center font-bold">
              {servings}
              {unit}
            </output>
            <button
              type="button"
              onClick={() => setServings((value) => Math.min(MAX_SERVINGS, value + 1))}
              disabled={servings >= MAX_SERVINGS}
              aria-label="More servings"
              className={`${stepButton} bg-brand text-white`}
            >
              <PlusIcon width={18} height={18} />
            </button>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-sm font-bold text-terracotta-dark">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="mt-6 inline-flex h-[54px] w-full items-center justify-center rounded-full bg-brand px-6 text-base font-bold text-white hover:bg-brand-dark disabled:opacity-60"
        >
          {saving ? "Creating…" : "Create list"}
        </button>
      </form>
    </Sheet>
  );
}
