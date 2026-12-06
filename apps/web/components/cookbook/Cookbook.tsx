"use client";

// The Cookbook screen: a segmented control with Saved (bookmarks, each movable
// into a board), Boards (pastel board tiles, a dashed "New board" tile, and
// the most recently saved recipes), and Transcribed (recipes the user
// generated, with publish/unpublish), and Shopping (the shopping list, see
// ShoppingList.tsx; at /cookbook/shopping). All data comes from the
// owner-scoped APIs: /api/recipes/saved, /api/boards, /api/recipes/created
// and /api/shopping. See docs/specs/recipes/cookbook.md, boards.md and
// shopping-list.md.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import RecipeCard from "../RecipeCard";
import { PeppersPlate, PotIllustration, RiceBowl, StewBowl } from "../illustrations";
import { BackIcon, BookmarkIcon, PlusIcon } from "../icons";
import ShoppingList from "./ShoppingList";

export type CookbookTab = "saved" | "boards" | "transcriptions" | "shopping";

type SavedRecipe = {
  id: string;
  title: string;
  image: string | null;
  totalMinutes: number | null;
  boardId: string | null;
  sourcePlatform: string | null;
  sourceVideoUrl: string | null;
  sourceCreatorUsername: string | null;
  sourceCreatorName: string | null;
  sourceCreatorProfileUrl: string | null;
};
type Board = { id: string; name: string; recipeCount: number };
type CreatedRecipe = {
  id: string;
  title: string;
  image: string | null;
  totalMinutes: number | null;
  visibility: "private" | "public";
  sourceType: "LINK" | "UPLOAD";
  sourcePlatform: string | null;
  sourceVideoUrl: string | null;
  sourceCreatorUsername: string | null;
  sourceCreatorName: string | null;
  sourceCreatorProfileUrl: string | null;
};

const TAB_LABELS: Record<CookbookTab, string> = {
  saved: "Saved",
  boards: "Boards",
  transcriptions: "Transcribed",
  shopping: "Shopping",
};

// Board tile colour and art, cycled in order.
const BOARD_STYLES = [
  { tint: "bg-tint-rose", Art: PeppersPlate },
  { tint: "bg-tint-mint", Art: StewBowl },
  { tint: "bg-tint-sand", Art: RiceBowl },
] as const;
// How many bookmarks "Recently saved" shows under the boards.
const RECENT_LIMIT = 2;

// The `message` from an API error body, or `fallback`.
function apiError(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "error" in body) {
    const error = (body as { error: unknown }).error;
    if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
      return error.message;
    }
  }
  return fallback;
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

// Friendly empty state with an illustration and an optional call to action.
function EmptyState({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="mt-6 flex flex-col items-center rounded-[16px] bg-paper px-6 py-10 text-center shadow-card">
      <PotIllustration />
      <p className="mt-4 font-display text-lg font-bold">{title}</p>
      <p className="mt-1 text-sm text-ink-soft">{text}</p>
      {action}
    </div>
  );
}

const CREATE_LINK = (
  <Link
    href="/create"
    className="mt-5 inline-flex min-h-12 items-center rounded-full bg-brand px-6 font-bold text-white hover:bg-brand-dark"
  >
    Make a recipe
  </Link>
);

// Loads everything once, then keeps local state in sync after each change.
export default function Cookbook({ initialTab }: { initialTab: CookbookTab }) {
  const [tab, setTab] = useState<CookbookTab>(initialTab);
  const [saved, setSaved] = useState<SavedRecipe[]>([]);
  const [boards, setBoards] = useState<Board[]>([]);
  const [created, setCreated] = useState<CreatedRecipe[]>([]);
  const [openBoard, setOpenBoard] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [newBoard, setNewBoard] = useState("");
  const [busy, setBusy] = useState(false);
  const [addingBoard, setAddingBoard] = useState(false);

  // Fetches bookmarks, boards and created recipes in parallel.
  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [savedList, boardList, createdList] = await Promise.all([
        fetchList<SavedRecipe>("/api/recipes/saved", "recipes", "Unable to load saved recipes."),
        fetchList<Board>("/api/boards", "boards", "Unable to load your boards."),
        fetchList<CreatedRecipe>("/api/recipes/created", "recipes", "Unable to load your transcriptions."),
      ]);
      setSaved(savedList);
      setBoards(boardList);
      setCreated(createdList);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load your cookbook.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    // Other screens announce saves/removals with this event.
    const refresh = () => void loadAll();
    window.addEventListener("recipe-hub:saved-changed", refresh);
    return () => window.removeEventListener("recipe-hub:saved-changed", refresh);
  }, [loadAll]);

  // Switches tab and mirrors it in the URL without adding history entries.
  function selectTab(next: CookbookTab) {
    setTab(next);
    setOpenBoard(null);
    setStatus("");
    const url = next === "boards" ? "/cookbook" : next === "shopping" ? "/cookbook/shopping" : `/cookbook?tab=${next}`;
    window.history.replaceState(null, "", url);
  }

  // Moves a bookmark into a board (or out of all boards with null).
  async function moveRecipe(recipe: SavedRecipe, boardId: string | null) {
    setError("");
    const response = await fetch(`/api/recipes/saved/${encodeURIComponent(recipe.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ boardId }),
    });
    if (!response.ok) {
      setError(apiError(await response.json().catch(() => null), "Unable to move this recipe."));
      return;
    }
    setSaved((list) => list.map((item) => (item.id === recipe.id ? { ...item, boardId } : item)));
    setBoards((list) =>
      list.map((board) => ({
        ...board,
        recipeCount:
          board.recipeCount + (board.id === boardId ? 1 : 0) - (board.id === recipe.boardId ? 1 : 0),
      })),
    );
    const target = boards.find((board) => board.id === boardId);
    setStatus(target ? `Moved “${recipe.title}” to ${target.name}.` : `Removed “${recipe.title}” from its board.`);
  }

  // Deletes a bookmark (the recipe itself stays).
  async function removeRecipe(recipe: SavedRecipe) {
    setError("");
    const response = await fetch(`/api/recipes/saved/${encodeURIComponent(recipe.id)}`, { method: "DELETE" });
    if (!response.ok && response.status !== 404) {
      setError("Unable to remove this recipe.");
      return;
    }
    setSaved((list) => list.filter((item) => item.id !== recipe.id));
    if (recipe.boardId) {
      setBoards((list) =>
        list.map((board) =>
          board.id === recipe.boardId ? { ...board, recipeCount: board.recipeCount - 1 } : board,
        ),
      );
    }
    setStatus(`Removed “${recipe.title}” from your cookbook.`);
  }

  // Creates a board from the name field.
  async function createBoard(event: React.FormEvent) {
    event.preventDefault();
    const name = newBoard.trim();
    if (!name || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/boards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(apiError(body, "Unable to create this board."));
      const board = (body as { board: Board }).board;
      setBoards((list) => [...list, board]);
      setNewBoard("");
      setAddingBoard(false);
      setStatus(`Created board ${board.name}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to create this board.");
    } finally {
      setBusy(false);
    }
  }

  // Deletes a board after confirmation; its recipes go back to unsorted.
  async function deleteBoard(board: Board) {
    if (!window.confirm(`Delete the board “${board.name}”? Its recipes stay saved.`)) return;
    const response = await fetch(`/api/boards/${encodeURIComponent(board.id)}`, { method: "DELETE" });
    if (!response.ok && response.status !== 404) {
      setError("Unable to delete this board.");
      return;
    }
    setBoards((list) => list.filter((item) => item.id !== board.id));
    setSaved((list) => list.map((item) => (item.boardId === board.id ? { ...item, boardId: null } : item)));
    setOpenBoard(null);
    setStatus(`Deleted board ${board.name}.`);
  }

  // Publishes or unpublishes one of the user's link recipes.
  async function togglePublication(recipe: CreatedRecipe) {
    const published = recipe.visibility !== "public";
    setError("");
    const response = await fetch(`/api/recipes/published/${encodeURIComponent(recipe.id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ published }),
    });
    if (!response.ok) {
      setError(
        response.status === 404
          ? "Only your finished recipes from video links can be published."
          : "Unable to update publication.",
      );
      return;
    }
    setCreated((list) =>
      list.map((item) => (item.id === recipe.id ? { ...item, visibility: published ? "public" : "private" } : item)),
    );
    setStatus(published ? `Published “${recipe.title}” to Explore.` : `“${recipe.title}” is private again.`);
  }

  // A saved-recipe row: a filled bookmark that removes it, and (unless
  // `withBoardPicker` is false) the board picker underneath.
  function savedCard(recipe: SavedRecipe, index: number, withBoardPicker = true) {
    const selectId = `board-${recipe.id}`;
    return (
      <li key={recipe.id}>
        <RecipeCard
          variant="compact"
          index={index}
          recipe={{ ...recipe, href: `/my-recipes/saved/${encodeURIComponent(recipe.id)}` }}
          action={
            <button
              type="button"
              onClick={() => void removeRecipe(recipe)}
              aria-label={`Remove ${recipe.title} from your cookbook`}
              className="flex h-11 w-11 items-center justify-center rounded-full text-brand hover:bg-sage-soft"
            >
              <BookmarkIcon fill="currentColor" />
            </button>
          }
          footer={
            withBoardPicker ? (
              <>
                <label htmlFor={selectId} className="sr-only">
                  Board for {recipe.title}
                </label>
                <select
                  id={selectId}
                  value={recipe.boardId ?? ""}
                  onChange={(event) => void moveRecipe(recipe, event.target.value || null)}
                  className="min-h-11 w-full rounded-full border border-sage bg-cream px-3 text-sm font-bold text-ink"
                >
                  <option value="">No board</option>
                  {boards.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </>
            ) : undefined
          }
        />
      </li>
    );
  }

  const board = boards.find((item) => item.id === openBoard) ?? null;

  return (
    <div className="px-5">
      <h1 className="font-display text-[34px] font-bold leading-tight">Cookbook</h1>
      <p className="text-sm text-ink-soft">Everything you saved or transcribed</p>

      <div role="tablist" aria-label="Cookbook sections" className="mt-4 grid grid-cols-4 rounded-[22px] bg-track p-1">
        {(Object.keys(TAB_LABELS) as CookbookTab[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => selectTab(key)}
            className={`min-h-9 rounded-[18px] px-1 text-[0.8125rem] font-bold leading-tight transition focus-visible:outline-2 focus-visible:outline-brand ${
              tab === key ? "bg-paper text-ink shadow-card" : "text-ink-soft hover:text-ink"
            }`}
          >
            {TAB_LABELS[key]}
          </button>
        ))}
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
      {error && tab !== "shopping" && (
        <div className="mt-4 rounded-2xl bg-terracotta-soft p-4 text-sm">
          <p role="alert">{error}</p>
          <button type="button" onClick={() => void loadAll()} className="mt-1 min-h-11 font-bold text-brand underline">
            Try again
          </button>
        </div>
      )}

      <div role="tabpanel" aria-label={TAB_LABELS[tab]} className="mt-5">
        {tab === "shopping" ? (
          <ShoppingList />
        ) : loading ? (
          <p className="text-sm text-ink-soft">Loading your cookbook…</p>
        ) : tab === "saved" ? (
          saved.length ? (
            <ul className="space-y-3">{saved.map((item, index) => savedCard(item, index))}</ul>
          ) : (
            <EmptyState
              title="Nothing saved yet"
              text="Save a recipe from Explore or one you made, and it will wait for you here."
              action={
                <Link href="/" className="mt-5 inline-flex min-h-12 items-center rounded-full bg-brand px-6 font-bold text-white hover:bg-brand-dark">
                  Explore recipes
                </Link>
              }
            />
          )
        ) : tab === "boards" ? (
          board ? (
            <section aria-labelledby="board-heading">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setOpenBoard(null)}
                  className="inline-flex min-h-11 items-center gap-1 font-bold text-brand"
                >
                  <BackIcon width={20} height={20} /> All boards
                </button>
                <button
                  type="button"
                  onClick={() => void deleteBoard(board)}
                  className="min-h-11 px-2 text-sm font-bold text-terracotta"
                >
                  Delete board
                </button>
              </div>
              <h2 id="board-heading" className="mt-2 font-display text-2xl font-bold">
                {board.name}
              </h2>
              {saved.some((item) => item.boardId === board.id) ? (
                <ul className="mt-4 space-y-3">
                  {saved
                    .filter((item) => item.boardId === board.id)
                    .map((item, index) => savedCard(item, index))}
                </ul>
              ) : (
                <EmptyState
                  title="This board is empty"
                  text="Open Saved and pick this board on any recipe to file it here."
                />
              )}
            </section>
          ) : (
            <>
              <ul className="grid grid-cols-2 gap-3">
                {boards.map((item, index) => {
                  const { tint, Art } = BOARD_STYLES[index % BOARD_STYLES.length];
                  return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setOpenBoard(item.id)}
                      className={`flex h-[132px] w-full flex-col justify-between rounded-[20px] p-3.5 text-left ${tint}`}
                    >
                      <Art className="h-12 w-[60px]" />
                      <span className="min-w-0">
                        <span className="line-clamp-2 block font-display text-[17px] font-bold leading-tight">
                          {item.name}
                        </span>
                        <span className="text-xs text-ink-soft">
                          {item.recipeCount} recipe{item.recipeCount === 1 ? "" : "s"}
                        </span>
                      </span>
                    </button>
                  </li>
                  );
                })}
                <li>
                  {addingBoard ? (
                    <form
                      onSubmit={(event) => void createBoard(event)}
                      className="flex h-[132px] flex-col justify-between rounded-[20px] border-2 border-dashed border-sage p-3"
                    >
                      <label htmlFor="new-board" className="sr-only">
                        Board name
                      </label>
                      <input
                        id="new-board"
                        value={newBoard}
                        maxLength={60}
                        autoFocus
                        onChange={(event) => setNewBoard(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") setAddingBoard(false);
                        }}
                        placeholder="e.g. Soups"
                        className="min-h-11 w-full rounded-full border border-sage bg-paper px-3 text-base"
                      />
                      <div className="flex gap-1">
                        <button
                          type="submit"
                          disabled={!newBoard.trim() || busy}
                          className="min-h-11 flex-1 rounded-full bg-brand text-sm font-bold text-white disabled:opacity-50"
                        >
                          Create
                        </button>
                        <button
                          type="button"
                          onClick={() => setAddingBoard(false)}
                          className="min-h-11 px-2 text-sm font-bold text-ink-soft"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAddingBoard(true)}
                      className="flex h-[132px] w-full flex-col items-center justify-center gap-2 rounded-[20px] border-2 border-dashed border-sage text-sm font-bold text-brand hover:bg-sage-soft/50"
                    >
                      <PlusIcon width={30} height={30} />
                      New board
                    </button>
                  )}
                </li>
              </ul>

              <section aria-labelledby="recent-heading" className="mt-5">
                <h2 id="recent-heading" className="font-display text-xl font-bold">
                  Recently saved
                </h2>
                {saved.length ? (
                  <ul className="mt-3 space-y-2.5">
                    {saved.slice(0, RECENT_LIMIT).map((item, index) => savedCard(item, index, false))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-ink-soft">
                    Recipes you save appear here. Open Saved to file them into a board.
                  </p>
                )}
              </section>
            </>
          )
        ) : created.length ? (
          <ul className="space-y-3">
            {created.map((recipe, index) => (
              <li key={recipe.id}>
                <RecipeCard
                  variant="compact"
                  index={index}
                  recipe={recipe}
                  footer={
                    <div>
                      {recipe.sourceType === "LINK" ? (
                        <button
                          type="button"
                          onClick={() => void togglePublication(recipe)}
                          aria-pressed={recipe.visibility === "public"}
                          className="min-h-11 w-full rounded-full border-2 border-brand text-sm font-bold text-brand"
                        >
                          {recipe.visibility === "public" ? "Published · Unpublish" : "Publish to Explore"}
                        </button>
                      ) : (
                        <p className="text-xs text-ink-soft">Uploaded videos stay private.</p>
                      )}
                    </div>
                  }
                />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No transcriptions yet"
            text="Recipes you make from a TikTok link or a video show up here."
            action={CREATE_LINK}
          />
        )}
      </div>
    </div>
  );
}
