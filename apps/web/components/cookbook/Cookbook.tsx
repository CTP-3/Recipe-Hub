"use client";

// The Cookbook screen: "Cookbook" / "Your saved recipes and cookbooks" and a
// two-segment control.
// - Recipes (/cookbook): "N saved recipes" and every saved recipe (including
//   ones the user transcribed and saved) as a row with a filled bookmark that
//   removes it.
// - Cookbooks (/cookbook/cookbooks): a 2-column grid of pastel cookbook cards
//   (icon in a cream circle, name, recipe count) ending in a dashed "New
//   cookbook" card that opens the New cookbook sheet. Tapping a card opens
//   the book view (CookbookBook.tsx).
// Data comes from the owner-scoped /api/recipes/saved and /api/cookbooks.
// See docs/specs/recipes/cookbook.md and cookbooks.md.
import { useCallback, useEffect, useState } from "react";
import RecipeCard from "../RecipeCard";
import { PotIllustration } from "../illustrations";
import { BookmarkIcon, PlusIcon } from "../icons";
import CookbookBook from "./CookbookBook";
import CookbookSheet, { type CookbookSummary } from "./CookbookSheet";
import { COOKBOOK_TINTS, cookbookIconFor } from "./cookbook-icons";

export type CookbookTab = "recipes" | "cookbooks";

type SavedRecipe = {
  id: string;
  title: string;
  image: string | null;
  totalMinutes: number | null;
  recipeId: string | null;
  cookbookId: string | null;
};

const TABS: Array<{ key: CookbookTab; label: string; path: string }> = [
  { key: "recipes", label: "Recipes", path: "/cookbook" },
  { key: "cookbooks", label: "Cookbooks", path: "/cookbook/cookbooks" },
];

// The `message` from an API error body, or `fallback`.
function apiError(body: unknown, fallback: string): string {
  const error = body && typeof body === "object" && "error" in body ? (body as { error: unknown }).error : null;
  return error && typeof error === "object" && "message" in error && typeof error.message === "string"
    ? error.message
    : fallback;
}

// GETs a list endpoint and returns body[key] as an array, or throws.
async function fetchList<T>(url: string, key: string, fallback: string): Promise<T[]> {
  const response = await fetch(url, { cache: "no-store" });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(apiError(body, fallback));
  const list = body && typeof body === "object" ? (body as Record<string, unknown>)[key] : null;
  if (!Array.isArray(list)) throw new Error(fallback);
  return list as T[];
}

// A saved recipe opens its public page when it has one.
const recipeHref = (recipe: SavedRecipe) =>
  recipe.recipeId ? `/recipe/${encodeURIComponent(recipe.recipeId)}` : `/my-recipes/saved/${encodeURIComponent(recipe.id)}`;

export default function Cookbook({ initialTab }: { initialTab: CookbookTab }) {
  const [tab, setTab] = useState<CookbookTab>(initialTab);
  const [saved, setSaved] = useState<SavedRecipe[]>([]);
  const [cookbooks, setCookbooks] = useState<CookbookSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<CookbookSummary | null>(null);
  const [openBook, setOpenBook] = useState<CookbookSummary | null>(null);

  const loadAll = useCallback(async () => {
    setError("");
    try {
      const [savedList, cookbookList] = await Promise.all([
        fetchList<SavedRecipe>("/api/recipes/saved", "recipes", "Unable to load saved recipes."),
        fetchList<CookbookSummary>("/api/cookbooks", "cookbooks", "Unable to load your cookbooks."),
      ]);
      setSaved(savedList);
      setCookbooks(cookbookList);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load your cookbook.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    // Other screens announce saves and removals with this event.
    const refresh = () => void loadAll();
    window.addEventListener("recipe-hub:saved-changed", refresh);
    return () => window.removeEventListener("recipe-hub:saved-changed", refresh);
  }, [loadAll]);

  // Switches segment and mirrors it in the URL without a history entry.
  function selectTab(next: CookbookTab) {
    setTab(next);
    setStatus("");
    window.history.replaceState(null, "", TABS.find((item) => item.key === next)!.path);
  }

  // Removes a bookmark (the recipe itself stays), optimistically.
  async function removeRecipe(recipe: SavedRecipe) {
    setError("");
    const before = { saved, cookbooks };
    setSaved((list) => list.filter((item) => item.id !== recipe.id));
    setCookbooks((list) =>
      list.map((book) => (book.id === recipe.cookbookId ? { ...book, recipeCount: book.recipeCount - 1 } : book)),
    );
    const response = await fetch(`/api/recipes/saved/${encodeURIComponent(recipe.id)}`, { method: "DELETE" }).catch(
      () => null,
    );
    if (!response || (!response.ok && response.status !== 404)) {
      setSaved(before.saved);
      setCookbooks(before.cookbooks);
      setError(`Couldn't remove “${recipe.title}”. Try again.`);
      return;
    }
    setStatus(`Removed “${recipe.title}” from your recipes.`);
  }

  // A cookbook was created or edited in the sheet.
  function onSaved(cookbook: CookbookSummary) {
    setCookbooks((list) =>
      list.some((item) => item.id === cookbook.id)
        ? list.map((item) => (item.id === cookbook.id ? cookbook : item))
        : [...list, cookbook],
    );
    setOpenBook((current) => (current?.id === cookbook.id ? cookbook : current));
    setStatus(editing ? `Saved “${cookbook.name}”.` : `Created “${cookbook.name}”.`);
  }

  // Deletes a cookbook from the book view; its recipes stay saved.
  async function deleteCookbook(cookbook: CookbookSummary) {
    const response = await fetch(`/api/cookbooks/${encodeURIComponent(cookbook.id)}`, { method: "DELETE" }).catch(
      () => null,
    );
    if (!response || (!response.ok && response.status !== 404)) {
      setError(`Couldn't delete “${cookbook.name}”. Try again.`);
      return;
    }
    // Leaves the book view through its history entry.
    window.history.back();
    setCookbooks((list) => list.filter((item) => item.id !== cookbook.id));
    setSaved((list) => list.map((item) => (item.cookbookId === cookbook.id ? { ...item, cookbookId: null } : item)));
    setStatus(`Deleted “${cookbook.name}”. Its recipes are still in Recipes.`);
  }

  return (
    <div className="px-5">
      <h1 className="font-display text-[2.5rem] font-bold leading-tight">Cookbook</h1>
      <p className="text-base text-ink-soft">Your saved recipes and cookbooks</p>

      <div role="tablist" aria-label="Cookbook sections" className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-track p-1">
        {TABS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls="cookbook-panel"
            onClick={() => selectTab(key)}
            className={`min-h-11 rounded-full px-3 text-base font-bold ${
              tab === key ? "bg-paper text-ink shadow-card" : "text-ink-soft hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
      {error && (
        <div role="alert" className="mt-3 rounded-[14px] bg-terracotta-soft p-3 text-sm">
          {error}{" "}
          <button type="button" onClick={() => void loadAll()} className="min-h-11 font-bold text-brand underline">
            Try again
          </button>
        </div>
      )}

      <div id="cookbook-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="mt-4">
        {loading ? (
          <div aria-hidden="true" className="space-y-3">
            {[0, 1, 2].map((key) => (
              <div key={key} className="h-[86px] animate-pulse rounded-[18px] bg-paper/70" />
            ))}
            <p className="sr-only" role="status">
              Loading…
            </p>
          </div>
        ) : tab === "recipes" ? (
          <>
            <p className="text-base text-ink-soft">
              {saved.length} saved recipe{saved.length === 1 ? "" : "s"}
            </p>
            {saved.length ? (
              <ul className="mt-3 space-y-3">
                {saved.map((recipe, index) => (
                  <li key={recipe.id}>
                    <RecipeCard
                      variant="compact"
                      index={index}
                      recipe={{ ...recipe, href: recipeHref(recipe) }}
                      action={
                        <button
                          type="button"
                          onClick={() => void removeRecipe(recipe)}
                          aria-label={`Remove ${recipe.title} from saved recipes`}
                          className="flex h-11 w-11 items-center justify-center rounded-full text-brand hover:bg-sage-soft"
                        >
                          <BookmarkIcon width={24} height={24} fill="currentColor" />
                        </button>
                      }
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-4 flex flex-col items-center rounded-[18px] bg-paper px-6 py-10 text-center shadow-card">
                <PotIllustration />
                <p className="mt-4 font-display text-lg font-bold">No saved recipes yet</p>
                <p className="mt-1 text-sm text-ink-soft">Tap “Save to cookbook” on any recipe to keep it here.</p>
              </div>
            )}
          </>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:gap-4">
            {cookbooks.map((cookbook, index) => {
              const Icon = cookbookIconFor(cookbook.icon);
              return (
                <li key={cookbook.id}>
                  <button
                    type="button"
                    onClick={() => setOpenBook(cookbook)}
                    aria-haspopup="dialog"
                    className={`flex aspect-[4/3] w-full flex-col items-start justify-between rounded-[24px] p-4 text-left hover:brightness-[0.98] ${
                      COOKBOOK_TINTS[index % COOKBOOK_TINTS.length]
                    }`}
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-paper">
                      <Icon width={24} height={24} aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block break-words font-display text-lg font-bold leading-tight">
                        {cookbook.name}
                      </span>
                      <span className="mt-0.5 block text-sm text-ink-soft">
                        {cookbook.recipeCount} recipe{cookbook.recipeCount === 1 ? "" : "s"}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            <li>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setSheetOpen(true);
                }}
                aria-haspopup="dialog"
                className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-[24px] border-2 border-dashed border-sage text-base font-bold text-brand hover:bg-sage-soft/40"
              >
                <PlusIcon width={32} height={32} aria-hidden="true" />
                New cookbook
              </button>
            </li>
          </ul>
        )}
      </div>

      <CookbookSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onSaved={onSaved}
        editing={editing}
      />
      {openBook && (
        <CookbookBook
          cookbook={openBook}
          onClose={() => setOpenBook(null)}
          onEdit={() => {
            setEditing(openBook);
            setSheetOpen(true);
          }}
          onDelete={() => void deleteCookbook(openBook)}
        />
      )}
    </div>
  );
}
