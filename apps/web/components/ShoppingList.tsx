"use client";

// Shop (/shop): "Shopping list", "7 items from 3 recipes", an "Add an item"
// field, then "To buy · N" and "In the basket · N" (checked rows: filled
// emerald check, struck through, muted background) and a terracotta
// "Clear checked" button. Each row has a round checkbox, the name, a muted
// recipe label ("Stuffed Peppers + 1 more") and the amount on the right (tap
// to edit), or just the name when there is no amount. Delete by swiping left on touch
// screens or with the trash button (shown on mouse/keyboard devices, and to
// keyboard focus everywhere). Adding, checking, editing and deleting update at
// once and roll back if the request fails. See docs/specs/recipes/shopping-list.md.
import { useCallback, useEffect, useRef, useState } from "react";
import { BasketIllustration } from "./illustrations";
import { CheckIcon, PlusIcon, TrashIcon } from "./icons";
import { formatShoppingAmount, parseQuantityInput, toShoppingInput } from "../lib/shopping";

type Item = {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  checked: boolean;
  createdAt: string;
  recipes: string[];
};

// How far (px) a row must be swiped left to delete it.
const SWIPE_DELETE = 96;

function isItem(value: unknown): value is Item {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    (v.quantity === null || typeof v.quantity === "number") &&
    (v.unit === null || typeof v.unit === "string") &&
    typeof v.checked === "boolean" &&
    typeof v.createdAt === "string" &&
    Array.isArray(v.recipes)
  );
}

// PATCH /api/shopping/:id with { checked } or { quantity }.
const patch = (id: string, body: { checked?: boolean; quantity?: number | null }) =>
  fetch(`/api/shopping/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
// DELETE /api/shopping/:id.
const del = (id: string) => fetch(`/api/shopping/${encodeURIComponent(id)}`, { method: "DELETE" });

// Unchecked first, then checked; oldest first within each.
const byListOrder = (a: Item, b: Item) =>
  Number(a.checked) - Number(b.checked) || a.createdAt.localeCompare(b.createdAt);

// "Stuffed Peppers", "Stuffed Peppers + 1 more", or "" for hand-added items.
export function recipeLabel(recipes: string[]): string {
  if (!recipes.length) return "";
  return recipes.length === 1 ? recipes[0] : `${recipes[0]} + ${recipes.length - 1} more`;
}

export default function ShoppingList() {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [status, setStatus] = useState("");
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/shopping", { cache: "no-store" });
      const body: unknown = await response.json().catch(() => null);
      const list = body && typeof body === "object" ? (body as { items?: unknown }).items : null;
      if (!response.ok || !Array.isArray(list) || !list.every(isItem)) throw new Error("bad response");
      setItems([...(list as Item[])].sort(byListOrder));
    } catch {
      setLoadError("Couldn't load your shopping list.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Applies `change` at once; restores the previous list if `request` fails.
  async function optimistic(change: (list: Item[]) => Item[], request: () => Promise<Response>, failure: string) {
    const before = items;
    setItems((list) => change(list).sort(byListOrder));
    setActionError("");
    try {
      const response = await request();
      if (!response.ok) throw new Error(String(response.status));
      return true;
    } catch {
      setItems(before);
      setActionError(failure);
      return false;
    }
  }

  const toggle = (item: Item) =>
    optimistic(
      (list) => list.map((row) => (row.id === item.id ? { ...row, checked: !item.checked } : row)),
      () => patch(item.id, { checked: !item.checked }),
      `Couldn't update ${item.name}. Try again.`,
    );

  const remove = async (item: Item) => {
    if (await optimistic((list) => list.filter((row) => row.id !== item.id), () => del(item.id), `Couldn't delete ${item.name}. Try again.`)) {
      setStatus(`Deleted ${item.name}.`);
    }
  };

  const setQuantity = (item: Item, quantity: number | null) =>
    optimistic(
      (list) => list.map((row) => (row.id === item.id ? { ...row, quantity } : row)),
      () => patch(item.id, { quantity }),
      `Couldn't change the amount of ${item.name}. Try again.`,
    );

  const clearChecked = async () => {
    const count = items.filter((item) => item.checked).length;
    if (
      await optimistic(
        (list) => list.filter((row) => !row.checked),
        () => fetch("/api/shopping/clear-checked", { method: "POST" }),
        "Couldn't clear checked items. Try again.",
      )
    ) {
      setStatus(`Cleared ${count} checked item${count === 1 ? "" : "s"}.`);
    }
  };

  // "2 lemons" -> { quantity: 2, unit: null, name: "lemons" }. The server
  // merges it with a matching row and returns that row.
  async function addItem(event: React.FormEvent) {
    event.preventDefault();
    const input = toShoppingInput(draft, 1);
    if (!input) {
      setActionError("Type an item to add, like “2 lemons”.");
      return;
    }
    setAdding(true);
    setActionError("");
    try {
      const response = await fetch("/api/shopping/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const body = (await response.json().catch(() => null)) as { item?: unknown } | null;
      if (!response.ok || !isItem(body?.item)) throw new Error("failed");
      const item = body.item;
      setItems((list) => [...list.filter((row) => row.id !== item.id), item].sort(byListOrder));
      setDraft("");
      setStatus(`Added ${item.name}.`);
    } catch {
      setActionError(`Couldn't add “${draft.trim()}”. Try again.`);
    } finally {
      setAdding(false);
    }
  }

  const toBuy = items.filter((item) => !item.checked);
  const basket = items.filter((item) => item.checked);
  const recipeCount = new Set(items.flatMap((item) => item.recipes)).size;
  const rowProps = (item: Item) => ({
    item,
    onToggle: () => void toggle(item),
    onDelete: () => void remove(item),
    onQuantity: (quantity: number | null) => void setQuantity(item, quantity),
  });

  return (
    <div className="px-5">
      <h1 className="font-display text-[2.5rem] font-bold leading-tight">Shopping list</h1>
      {!loading && !loadError && (
        <p className="text-base text-ink-soft">
          {items.length} item{items.length === 1 ? "" : "s"}
          {recipeCount ? ` from ${recipeCount} recipe${recipeCount === 1 ? "" : "s"}` : ""}
        </p>
      )}

      <form onSubmit={(event) => void addItem(event)} className="relative mt-4">
        <label htmlFor="shopping-add" className="sr-only">
          Add an item
        </label>
        <PlusIcon
          width={22}
          height={22}
          aria-hidden="true"
          className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-ink"
        />
        <input
          id="shopping-add"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={160}
          placeholder="Add an item"
          enterKeyHint="done"
          autoComplete="off"
          disabled={adding}
          className="h-[52px] w-full rounded-full border-[1.5px] border-field bg-paper pl-14 pr-24 text-base placeholder:text-ink-soft/80"
        />
        {draft.trim() && (
          <button
            type="submit"
            disabled={adding}
            className="absolute right-1.5 top-1/2 min-h-11 -translate-y-1/2 rounded-full bg-brand px-4 text-sm font-bold text-white hover:bg-brand-dark disabled:opacity-60"
          >
            {adding ? "Adding…" : "Add"}
          </button>
        )}
      </form>

      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
      {actionError && (
        <p role="alert" className="mt-3 rounded-2xl bg-terracotta-soft p-3 text-sm">
          {actionError}
        </p>
      )}

      {loading ? (
        <ul aria-hidden="true" className="mt-4 space-y-2.5">
          {[0, 1, 2, 3].map((key) => (
            <li key={key} className="h-[72px] animate-pulse rounded-[18px] bg-paper/70" />
          ))}
        </ul>
      ) : loadError ? (
        <div className="mt-4 rounded-2xl bg-terracotta-soft p-4 text-sm">
          <p role="alert">{loadError}</p>
          <button type="button" onClick={() => void load()} className="mt-1 min-h-11 font-bold text-brand underline">
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-4 flex flex-col items-center rounded-[20px] border-[1.5px] border-line bg-paper px-6 py-10 text-center">
          <BasketIllustration />
          <p className="mt-4 font-display text-lg font-bold">Nothing here yet.</p>
          <p className="mt-1 text-sm text-ink-soft">Add ingredients from any recipe, or type an item above.</p>
        </div>
      ) : (
        <>
          {toBuy.length > 0 && (
            <section aria-labelledby="to-buy" className="mt-4">
              <h2 id="to-buy" className="mb-2 text-base font-bold text-ink-soft">
                To buy · {toBuy.length}
              </h2>
              <ul className="space-y-2.5">
                {toBuy.map((item) => (
                  <Row key={item.id} {...rowProps(item)} />
                ))}
              </ul>
            </section>
          )}
          {basket.length > 0 && (
            <section aria-labelledby="in-basket" className="mt-5">
              <h2 id="in-basket" className="mb-2 text-base font-bold text-ink-soft">
                In the basket · {basket.length}
              </h2>
              <ul className="space-y-2.5">
                {basket.map((item) => (
                  <Row key={item.id} {...rowProps(item)} />
                ))}
              </ul>
              <div className="mt-5 flex justify-center">
                <button
                  type="button"
                  onClick={() => void clearChecked()}
                  className="inline-flex min-h-12 items-center gap-2 rounded-full border-[1.5px] border-terracotta-dark px-7 text-base font-bold text-terracotta-dark hover:bg-terracotta-soft"
                >
                  <TrashIcon width={20} height={20} aria-hidden="true" />
                  Clear checked
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

// One row. Touch: drag left past SWIPE_DELETE to delete (vertical scrolling
// still works). Mouse/keyboard: the trash button.
function Row({
  item,
  onToggle,
  onDelete,
  onQuantity,
}: {
  item: Item;
  onToggle: () => void;
  onDelete: () => void;
  onQuantity: (quantity: number | null) => void;
}) {
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [draftError, setDraftError] = useState("");
  const drag = useRef<{ x: number; y: number; swiping: boolean } | null>(null);
  const swiped = useRef(false);
  const checkboxId = `shopping-${item.id}`;
  const amount = formatShoppingAmount(item.quantity, item.unit);
  const label = recipeLabel(item.recipes);

  function startEdit() {
    setDraft(item.quantity === null ? "" : formatShoppingAmount(item.quantity, null));
    setDraftError("");
    setEditing(true);
  }

  function commit() {
    const value = parseQuantityInput(draft);
    if (value === undefined) {
      setDraftError("Use a number like 2, 1.5 or 1 1/2.");
      return;
    }
    setEditing(false);
    if (value !== item.quantity) onQuantity(value);
  }

  return (
    <li className={`relative overflow-hidden rounded-[18px] ${offset < 0 ? "bg-terracotta" : ""}`}>
      <div aria-hidden="true" className="absolute inset-y-0 right-0 flex items-center pr-5 text-white">
        <TrashIcon width={22} height={22} />
      </div>
      <div
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
        className={`relative flex items-center gap-2 rounded-[18px] border-[1.5px] border-line py-1.5 pl-2 pr-2 touch-pan-y ${
          item.checked ? "bg-divider" : "bg-paper"
        } ${drag.current?.swiping ? "" : "transition-transform"}`}
        onPointerDown={(event) => {
          if (event.pointerType !== "touch") return;
          drag.current = { x: event.clientX, y: event.clientY, swiping: false };
          swiped.current = false;
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (!start.swiping) {
            if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
              drag.current = null; // vertical scroll
              return;
            }
            if (dx < -8) {
              start.swiping = true;
              swiped.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
            }
          }
          if (start.swiping) setOffset(Math.max(Math.min(dx, 0), -160));
        }}
        onPointerUp={() => {
          const deleting = drag.current?.swiping && offset <= -SWIPE_DELETE;
          drag.current = null;
          setOffset(0);
          if (deleting) onDelete();
        }}
        onPointerCancel={() => {
          drag.current = null;
          setOffset(0);
        }}
        onClickCapture={(event) => {
          // A swipe that ends over the checkbox must not also toggle it.
          if (swiped.current) {
            event.preventDefault();
            event.stopPropagation();
            swiped.current = false;
          }
        }}
      >
        <label htmlFor={checkboxId} className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center">
          <input id={checkboxId} type="checkbox" checked={item.checked} onChange={onToggle} className="peer sr-only" />
          <span
            aria-hidden="true"
            className={`flex h-8 w-8 items-center justify-center rounded-full border-[2.5px] peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand ${
              item.checked ? "border-brand bg-brand text-white" : "border-brand"
            }`}
          >
            {item.checked && <CheckIcon width={18} height={18} strokeWidth={3} />}
          </span>
          <span className="sr-only">
            {item.checked ? "In the basket" : "To buy"}: {item.name}
          </span>
        </label>
        <div className="min-w-0 flex-1 py-1">
          <p className={`break-words text-lg font-bold leading-snug ${item.checked ? "text-ink-soft line-through" : ""}`}>
            {item.name}
          </p>
          {label && <p className="break-words text-sm text-ink-soft">{label}</p>}
        </div>
        {editing ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              commit();
            }}
            className="flex shrink-0 flex-col items-end"
          >
            <span className="flex items-center gap-1">
              <input
                autoFocus
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={commit}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setEditing(false);
                }}
                inputMode="decimal"
                aria-label={`Amount of ${item.name}`}
                aria-invalid={draftError ? true : undefined}
                aria-describedby={draftError ? `${checkboxId}-error` : undefined}
                className="h-11 w-20 rounded-xl border-[1.5px] border-field bg-cream px-2 text-right text-base"
              />
              {item.unit && <span className="text-sm text-ink-soft">{item.unit}</span>}
            </span>
            {draftError && (
              <span id={`${checkboxId}-error`} className="max-w-40 text-right text-xs text-terracotta-dark">
                {draftError}
              </span>
            )}
          </form>
        ) : (
          <button
            type="button"
            onClick={startEdit}
            aria-label={amount ? `${amount}, change amount of ${item.name}` : `Add an amount for ${item.name}`}
            // No amount: nothing visible (the row is just the name); the
            // button stays reachable by keyboard and screen readers.
            className={
              amount
                ? `min-h-11 max-w-[40%] shrink-0 break-words rounded-xl px-2.5 text-right text-base font-bold hover:bg-sage-soft ${item.checked ? "text-ink-soft" : ""}`
                : "sr-only focus:not-sr-only focus:min-h-11 focus:rounded-xl focus:px-2.5 focus:text-sm"
            }
          >
            {amount || "Add amount"}
          </button>
        )}
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete ${item.name}`}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-sage-soft hover:text-terracotta-dark pointer-coarse:sr-only pointer-coarse:focus:not-sr-only"
        >
          <TrashIcon width={20} height={20} />
        </button>
      </div>
    </li>
  );
}
