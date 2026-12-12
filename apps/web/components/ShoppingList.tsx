"use client";

// Shop (/shop): one shopping list per recipe. Chips across the top switch
// between the user's lists (named after the recipe, newest first; ?list=<id>
// picks one). Then a card "List for <recipe>" with its servings and "Remove
// list" (asks inline, then deletes and selects the next list), an "Add an
// item" field, "To buy · N" and "In the basket · N" (checked rows: filled
// emerald check, struck through), and "Clear checked". A row has a round
// checkbox, the name and, when it has one, the amount (tap to edit) — never a
// placeholder. Delete by swiping left on touch screens or with the trash
// button. "New list" opens a sheet to make a list from a saved recipe.
// Changes show at once and roll back if the request fails.
// See docs/specs/recipes/shopping-list.md.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BasketIllustration } from "./illustrations";
import { CheckIcon, PlusIcon, TrashIcon } from "./icons";
import NewListSheet from "./shop/NewListSheet";
import { isListSummary, servingsLabel, type ListSummary } from "../lib/shopping-lists";
import { formatShoppingAmount, parseQuantityInput, selectionAfterRemoval, toShoppingInput } from "../lib/shopping";

type Item = {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  checked: boolean;
  createdAt: string;
};

// How far (px) a row must be swiped left to delete it.
const SWIPE_DELETE = 96;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object";

function isItem(value: unknown): value is Item {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    (value.quantity === null || typeof value.quantity === "number") &&
    (value.unit === null || typeof value.unit === "string") &&
    typeof value.checked === "boolean" &&
    typeof value.createdAt === "string"
  );
}

// PATCH /api/shopping/items/:id with { checked } or { quantity }.
const patch = (id: string, body: { checked?: boolean; quantity?: number | null }) =>
  fetch(`/api/shopping/items/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
// DELETE /api/shopping/items/:id.
const del = (id: string) => fetch(`/api/shopping/items/${encodeURIComponent(id)}`, { method: "DELETE" });

// Unchecked first, then checked; oldest first within each.
const byListOrder = (a: Item, b: Item) =>
  Number(a.checked) - Number(b.checked) || a.createdAt.localeCompare(b.createdAt);

export default function ShoppingList() {
  const router = useRouter();
  const params = useSearchParams();
  const requested = params.get("list");
  const [lists, setLists] = useState<ListSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [status, setStatus] = useState("");
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const removeButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);

  const loadLists = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/shopping/lists", { cache: "no-store" });
      const body: unknown = await response.json().catch(() => null);
      const found = isRecord(body) ? body.lists : null;
      if (!response.ok || !Array.isArray(found) || !found.every(isListSummary)) throw new Error("bad response");
      setLists(found);
      setSelected((current) => {
        const wanted = requested ?? current;
        return found.some((list) => list.id === wanted) ? wanted : (found[0]?.id ?? null);
      });
    } catch {
      setLoadError("Couldn't load your shopping lists.");
    } finally {
      setLoading(false);
    }
  }, [requested]);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  // Items of the selected list.
  useEffect(() => {
    if (!selected) {
      setItems([]);
      return;
    }
    let stopped = false;
    setItemsLoading(true);
    setActionError("");
    fetch(`/api/shopping/lists/${encodeURIComponent(selected)}`, { cache: "no-store" })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        const found = isRecord(body) ? body.items : null;
        if (!response.ok || !Array.isArray(found) || !found.every(isItem)) throw new Error("bad response");
        if (!stopped) setItems([...found].sort(byListOrder));
      })
      .catch(() => {
        if (!stopped) setActionError("Couldn't load this list. Try again.");
      })
      .finally(() => {
        if (!stopped) setItemsLoading(false);
      });
    return () => {
      stopped = true;
    };
  }, [selected]);

  function select(id: string) {
    setSelected(id);
    router.replace(`/shop?list=${encodeURIComponent(id)}`, { scroll: false });
  }

  // Applies `change` at once; restores the previous items if `request` fails.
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
    if (!selected) return;
    const count = items.filter((item) => item.checked).length;
    if (
      await optimistic(
        (list) => list.filter((row) => !row.checked),
        () => fetch(`/api/shopping/lists/${encodeURIComponent(selected)}/clear-checked`, { method: "POST" }),
        "Couldn't clear checked items. Try again.",
      )
    ) {
      setStatus(`Cleared ${count} checked item${count === 1 ? "" : "s"}.`);
    }
  };

  // Deletes the selected list after the inline confirmation, then selects the
  // next list (or shows the empty state). A 404 means it is already gone.
  async function removeList() {
    const list = lists.find((entry) => entry.id === selected);
    if (!list || removing) return;
    setRemoving(true);
    setActionError("");
    try {
      const response = await fetch(`/api/shopping/lists/${encodeURIComponent(list.id)}`, { method: "DELETE" });
      if (!response.ok && response.status !== 404) throw new Error(String(response.status));
      const next = selectionAfterRemoval(
        lists.map((entry) => entry.id),
        list.id,
      );
      setLists((current) => current.filter((entry) => entry.id !== list.id));
      setConfirmingRemove(false);
      setStatus(`List for ${list.title} removed.`);
      if (next) select(next);
      else {
        setSelected(null);
        router.replace("/shop", { scroll: false });
      }
    } catch {
      setConfirmingRemove(false);
      setActionError(`Couldn't remove the list for ${list.title}. Try again.`);
    } finally {
      setRemoving(false);
    }
  }

  useEffect(() => {
    if (confirmingRemove) confirmButtonRef.current?.focus();
  }, [confirmingRemove]);

  // Any other list selected closes a pending confirmation.
  useEffect(() => {
    setConfirmingRemove(false);
  }, [selected]);

  function cancelRemove() {
    setConfirmingRemove(false);
    requestAnimationFrame(() => removeButtonRef.current?.focus());
  }

  // "2 lemons" -> { quantity: 2, unit: null, name: "lemons" } on this list.
  async function addItem(event: React.FormEvent) {
    event.preventDefault();
    if (!selected) return;
    const input = toShoppingInput(draft, 1);
    if (!input) {
      setActionError("Type an item to add, like “2 lemons”.");
      return;
    }
    setAdding(true);
    setActionError("");
    try {
      const response = await fetch(`/api/shopping/lists/${encodeURIComponent(selected)}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const body = (await response.json().catch(() => null)) as { item?: unknown } | null;
      if (!response.ok || !isItem(body?.item)) throw new Error("failed");
      const item = body.item;
      setItems((list) => [...list, item].sort(byListOrder));
      setDraft("");
      setStatus(`Added ${item.name}.`);
    } catch {
      setActionError(`Couldn't add “${draft.trim()}”. Try again.`);
    } finally {
      setAdding(false);
    }
  }

  function created(list: ListSummary) {
    setLists((current) => [list, ...current.filter((other) => other.id !== list.id)]);
    select(list.id);
    setStatus(`List for ${list.title} is ready.`);
  }

  const current = lists.find((list) => list.id === selected) ?? null;
  const toBuy = items.filter((item) => !item.checked);
  const basket = items.filter((item) => item.checked);
  const rowProps = (item: Item) => ({
    item,
    onToggle: () => void toggle(item),
    onDelete: () => void remove(item),
    onQuantity: (quantity: number | null) => void setQuantity(item, quantity),
  });

  return (
    <div className="px-5 pb-6">
      <h1 className="font-display text-[2.5rem] font-bold leading-tight">Shopping lists</h1>

      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>

      {loading ? (
        <ul aria-hidden="true" className="mt-4 space-y-2.5">
          {[0, 1, 2, 3].map((key) => (
            <li key={key} className="h-[72px] animate-pulse rounded-[18px] bg-paper/70" />
          ))}
        </ul>
      ) : loadError ? (
        <div className="mt-4 rounded-2xl bg-terracotta-soft p-4 text-sm">
          <p role="alert">{loadError}</p>
          <button type="button" onClick={() => void loadLists()} className="mt-1 min-h-11 font-bold text-brand underline">
            Try again
          </button>
        </div>
      ) : lists.length === 0 ? (
        <div className="mt-4 flex flex-col items-center rounded-[20px] border-[1.5px] border-line bg-paper px-6 py-10 text-center">
          <BasketIllustration />
          <p className="mt-4 font-display text-lg font-bold">No shopping lists yet.</p>
          <p className="mt-1 text-sm text-ink-soft">Add one from any recipe, or make one below.</p>
        </div>
      ) : (
        <>
          <nav aria-label="Your shopping lists" className="-mx-5 mt-3 overflow-x-auto px-5">
            <ul className="flex w-max gap-2 pb-1">
              {lists.map((list) => {
                const active = list.id === selected;
                return (
                  <li key={list.id}>
                    <button
                      type="button"
                      onClick={() => select(list.id)}
                      aria-current={active ? "true" : undefined}
                      className={`min-h-11 max-w-[14rem] truncate rounded-full border-[1.5px] px-4 text-sm font-bold ${
                        active ? "border-brand bg-brand text-white" : "border-line bg-paper hover:bg-sage-soft"
                      }`}
                    >
                      {list.title}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {current && (
            <section aria-labelledby="list-heading" className="mt-3 rounded-[20px] bg-sage-soft px-4 py-3.5">
              <h2 id="list-heading" className="font-display text-xl font-bold leading-snug">
                List for {current.title}
              </h2>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-ink-soft">
                {servingsLabel(current)}
                <Link
                  href={`/recipe/${encodeURIComponent(current.recipeId)}`}
                  className="inline-flex min-h-11 items-center font-bold text-brand underline underline-offset-2"
                >
                  View recipe
                </Link>
              </p>
              {confirmingRemove ? (
                <div
                  role="group"
                  aria-labelledby="remove-list-question"
                  onKeyDown={(event) => {
                    if (event.key === "Escape") cancelRemove();
                  }}
                  className="mt-2 rounded-2xl bg-terracotta-soft p-3"
                >
                  <p id="remove-list-question" className="font-bold">
                    Remove this whole list?
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      ref={confirmButtonRef}
                      type="button"
                      onClick={() => void removeList()}
                      disabled={removing}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-terracotta-dark px-5 text-sm font-bold text-white disabled:opacity-60"
                    >
                      <TrashIcon width={18} height={18} aria-hidden="true" />
                      {removing ? "Removing…" : "Remove"}
                    </button>
                    <button
                      type="button"
                      onClick={cancelRemove}
                      disabled={removing}
                      className="min-h-11 rounded-full border-[1.5px] border-line bg-paper px-5 text-sm font-bold text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  ref={removeButtonRef}
                  type="button"
                  onClick={() => setConfirmingRemove(true)}
                  className="mt-1 inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-terracotta-dark px-4 text-sm font-bold text-terracotta-dark hover:bg-terracotta-soft"
                >
                  <TrashIcon width={18} height={18} aria-hidden="true" />
                  Remove list
                </button>
              )}
            </section>
          )}

          <form onSubmit={(event) => void addItem(event)} className="relative mt-4">
            <label htmlFor="shopping-add" className="sr-only">
              Add an item to this list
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
              disabled={adding || !selected}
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

          {actionError && (
            <p role="alert" className="mt-3 rounded-2xl bg-terracotta-soft p-3 text-sm">
              {actionError}
            </p>
          )}

          {itemsLoading ? (
            <ul aria-hidden="true" className="mt-4 space-y-2.5">
              {[0, 1, 2].map((key) => (
                <li key={key} className="h-[64px] animate-pulse rounded-[18px] bg-paper/70" />
              ))}
            </ul>
          ) : items.length === 0 ? (
            <p className="mt-4 text-sm text-ink-soft">This list is empty. Add an item above.</p>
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
        </>
      )}

      {!loading && !loadError && (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-brand px-7 text-base font-bold text-white hover:bg-brand-dark"
          >
            <PlusIcon width={20} height={20} aria-hidden="true" />
            New list
          </button>
        </div>
      )}

      <NewListSheet open={sheetOpen} onClose={() => setSheetOpen(false)} onCreated={created} />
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
