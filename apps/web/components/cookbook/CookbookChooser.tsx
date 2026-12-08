"use client";

// "Save to cookbook" chooser, opened after a recipe is saved (or by tapping
// Save again): the user's cookbooks as buttons (the current one pressed),
// "Just Recipes" (no cookbook), "New cookbook" (creates one and files the
// recipe in it) and "Remove from saved recipes". Files the bookmark with
// PATCH /api/recipes/saved/:id { cookbookId }.
import { useEffect, useState } from "react";
import Sheet from "../Sheet";
import { BookmarkIcon, CheckIcon, PlusIcon } from "../icons";
import CookbookSheet, { type CookbookSummary } from "./CookbookSheet";
import { COOKBOOK_TINTS, cookbookIconFor } from "./cookbook-icons";

export default function CookbookChooser({
  open,
  onClose,
  savedId,
  cookbookId,
  onFiled,
  onRemove,
}: {
  open: boolean;
  onClose: () => void;
  savedId: string;
  cookbookId: string | null;
  onFiled: (cookbookId: string | null, name: string | null) => void;
  onRemove: () => void;
}) {
  const [cookbooks, setCookbooks] = useState<CookbookSummary[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    fetch("/api/cookbooks", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { cookbooks?: CookbookSummary[] } | null;
        if (!response.ok || !Array.isArray(body?.cookbooks)) throw new Error("failed");
        setCookbooks(body.cookbooks);
      })
      .catch(() => setError("Couldn't load your cookbooks."));
  }, [open]);

  async function file(target: CookbookSummary | null) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/recipes/saved/${encodeURIComponent(savedId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookbookId: target?.id ?? null }),
      });
      if (!response.ok) throw new Error("failed");
      onFiled(target?.id ?? null, target?.name ?? null);
      window.dispatchEvent(new Event("recipe-hub:saved-changed"));
      onClose();
    } catch {
      setError("Couldn't move this recipe. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const option =
    "flex min-h-14 w-full items-center gap-3 rounded-[18px] border-[1.5px] px-3 py-2 text-left text-base font-bold disabled:opacity-60";

  return (
    <>
        <Sheet
        open={open && !creating}
        onClose={() => {
          if (!creating) onClose();
        }}
        title="Save to cookbook"
        >
        <p className="text-sm text-ink-soft">Saved to your Recipes. Add it to a cookbook too?</p>
        {error && (
          <p role="alert" className="mt-3 text-sm font-bold text-terracotta-dark">
            {error}
          </p>
        )}
        <ul className="mt-3 space-y-2">
          <li>
            <button
              type="button"
              disabled={busy}
              aria-pressed={cookbookId === null}
              onClick={() => void file(null)}
              className={`${option} ${cookbookId === null ? "border-brand bg-sage-soft" : "border-line bg-paper"}`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cream">
                <BookmarkIcon width={20} height={20} aria-hidden="true" />
              </span>
              <span className="flex-1">Just Recipes</span>
              {cookbookId === null && <CheckIcon width={20} height={20} className="text-brand" aria-hidden="true" />}
            </button>
          </li>
          {(cookbooks ?? []).map((cookbook, index) => {
            const Icon = cookbookIconFor(cookbook.icon);
            const current = cookbook.id === cookbookId;
            return (
              <li key={cookbook.id}>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={current}
                  onClick={() => void file(cookbook)}
                  className={`${option} ${current ? "border-brand bg-sage-soft" : "border-line bg-paper"}`}
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                      COOKBOOK_TINTS[index % COOKBOOK_TINTS.length]
                    }`}
                  >
                    <Icon width={20} height={20} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 break-words">{cookbook.name}</span>
                  {current && <CheckIcon width={20} height={20} className="text-brand" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              disabled={busy}
              onClick={() => setCreating(true)}
              className={`${option} border-dashed border-sage text-brand`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center">
                <PlusIcon width={22} height={22} aria-hidden="true" />
              </span>
              New cookbook
            </button>
          </li>
        </ul>
        <button
          type="button"
          disabled={busy}
          onClick={onRemove}
          className="mt-4 flex min-h-12 w-full items-center justify-center rounded-full border-[1.5px] border-terracotta-dark text-base font-bold text-terracotta-dark hover:bg-terracotta-soft"
        >
          Remove from saved recipes
        </button>
      </Sheet>
      <CookbookSheet
        open={open && creating}
        onClose={() => setCreating(false)}
        onSaved={(cookbook) => {
          setCreating(false);
          setCookbooks((list) => [...(list ?? []), cookbook]);
          void file(cookbook);
        }}
      />
    </>
  );
}
