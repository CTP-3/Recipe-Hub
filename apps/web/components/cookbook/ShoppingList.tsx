"use client";

// The Shopping segment of the Cookbook (/cookbook/shopping): the signed-in
// user's list from /api/shopping, grouped under aisle headings (lib/aisles.ts)
// with checked rows in their own group at the bottom. Each row has a
// checkbox, the name, the recipes it came from, and its amount (tap to edit).
// Delete by swiping left on touch screens or with the trash button (shown on
// mouse/keyboard devices, and to keyboard focus everywhere). Checking,
// editing and deleting update at once and roll back if the request fails.
// See docs/specs/recipes/shopping-list.md.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BasketIllustration } from "../illustrations";
import { CopyIcon, TrashIcon } from "../icons";
import { AISLES, aisleFor } from "../../lib/aisles";
import { formatShoppingAmount, parseQuantityInput, shoppingListText } from "../../lib/shopping";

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

export default function ShoppingList() {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [status, setStatus] = useState("");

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

  async function copy() {
    try {
      await navigator.clipboard.writeText(shoppingListText(items));
      setStatus("List copied.");
    } catch {
      setActionError("Couldn't copy here. Select and copy the list instead.");
    }
  }

  const checkedCount = items.filter((item) => item.checked).length;
  const unchecked = items.filter((item) => !item.checked);
  const groups: Array<{ aisle: string; rows: Item[] }> = AISLES.map((aisle) => ({
    aisle,
    rows: unchecked.filter((item) => aisleFor(item.name) === aisle),
  })).filter((group) => group.rows.length > 0);
  if (checkedCount) groups.push({ aisle: "Checked", rows: items.filter((item) => item.checked) });

  return (
    <section aria-labelledby="shopping-heading">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div>
          <h2 id="shopping-heading" className="font-display text-2xl font-bold">
            Shopping list
          </h2>
          {!loading && !loadError && (
            <p className="text-sm text-ink-soft">
              {items.length} item{items.length === 1 ? "" : "s"}
              {checkedCount ? ` · ${checkedCount} checked` : ""}
            </p>
          )}
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border-[1.5px] border-line bg-paper px-4 text-sm font-bold text-ink hover:bg-sage-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <CopyIcon width={16} height={16} />
            Copy list
          </button>
        )}
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
      {actionError && (
        <p role="alert" className="mt-3 rounded-2xl bg-terracotta-soft p-3 text-sm">
          {actionError}
        </p>
      )}

      {loading ? (
        <ul aria-hidden="true" className="mt-4 space-y-2">
          {[0, 1, 2, 3].map((key) => (
            <li key={key} className="h-16 animate-pulse rounded-2xl bg-sage-soft" />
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
          <p className="mt-1 text-sm text-ink-soft">Add ingredients from any recipe.</p>
          <Link
            href="/"
            className="mt-5 inline-flex min-h-12 items-center rounded-full bg-brand px-6 font-bold text-white hover:bg-brand-dark"
          >
            Explore recipes
          </Link>
        </div>
      ) : (
        <>
          {groups.map(({ aisle, rows }) => (
            <section key={aisle} aria-label={aisle} className="mt-5">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">{aisle}</h3>
              <ul className="space-y-2">
                {rows.map((item) => (
                  <Row
                    key={item.id}
                    item={item}
                    onToggle={() => void toggle(item)}
                    onDelete={() => void remove(item)}
                    onQuantity={(quantity) => void setQuantity(item, quantity)}
                  />
                ))}
              </ul>
            </section>
          ))}
          <button
            type="button"
            onClick={() => void clearChecked()}
            disabled={checkedCount === 0}
            className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-full border-[1.5px] border-brand px-5 font-bold text-brand hover:bg-sage-soft disabled:border-line disabled:text-ink-soft disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Clear checked{checkedCount ? ` (${checkedCount})` : ""}
          </button>
        </>
      )}
    </section>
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
    <li className={`relative overflow-hidden rounded-2xl ${offset < 0 ? "bg-terracotta" : ""}`}>
      <div aria-hidden="true" className="absolute inset-y-0 right-0 flex items-center pr-5 text-white">
        <TrashIcon width={22} height={22} />
      </div>
      <div
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
        className={`relative flex items-center gap-2 rounded-2xl border-[1.5px] border-line bg-paper py-1 pl-1 pr-2 touch-pan-y ${
          drag.current?.swiping ? "" : "transition-transform"
        }`}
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
        <label htmlFor={checkboxId} className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
          <input
            id={checkboxId}
            type="checkbox"
            checked={item.checked}
            onChange={onToggle}
            className="h-5 w-5 cursor-pointer accent-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          />
          <span className="sr-only">
            {item.checked ? "Bought" : "Not bought yet"}: {item.name}
          </span>
        </label>
        <div className="min-w-0 flex-1 py-1.5">
          <p className={`break-words font-bold leading-snug ${item.checked ? "text-ink-soft line-through" : ""}`}>
            {item.name}
          </p>
          {item.recipes.length > 0 && (
            <p className="break-words text-xs text-ink-soft">{item.recipes.join(" · ")}</p>
          )}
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
            aria-label={`${amount || "No amount"} — change amount of ${item.name}`}
            className={`min-h-11 max-w-[40%] shrink-0 rounded-xl px-2.5 text-right text-sm font-bold break-words hover:bg-sage-soft focus-visible:outline-2 focus-visible:outline-brand ${
              item.checked ? "text-ink-soft line-through" : ""
            } ${amount ? "" : "font-normal text-ink-soft"}`}
          >
            {amount || "Add amount"}
          </button>
        )}
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete ${item.name}`}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-sage-soft hover:text-terracotta-dark focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:sr-only pointer-coarse:focus:not-sr-only"
        >
          <TrashIcon width={20} height={20} />
        </button>
      </div>
    </li>
  );
}
