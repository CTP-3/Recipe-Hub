"use client";

// "Add to list" in the recipe page's bottom bar: creates (or opens) this
// recipe's shopping list at the stepper's servings via
// POST /api/shopping/lists { recipeId, servings }. The server builds the
// items from the stored recipe. A small confirmation ("List ready · View
// list") appears above the bar. Signed out, it links to log in.
// See docs/specs/recipes/shopping-list.md.
import Link from "next/link";
import { useState } from "react";
import { CartIcon } from "./icons";

const BUTTON =
  "inline-flex h-[52px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border-[1.5px] border-brand bg-paper px-4 text-base font-bold text-brand hover:bg-sage-soft disabled:opacity-60";

export default function AddToShoppingList({
  recipeId,
  servings,
  signedIn,
}: {
  // The shared recipe's id; the list belongs to it.
  recipeId: string;
  // The stepper's servings (or batches when the recipe states none).
  servings: number;
  signedIn: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; listId: string | null } | null>(null);

  if (!signedIn) {
    return (
      <Link href="/account" className={BUTTON} aria-label="Log in to add to your shopping list">
        <CartIcon width={20} height={20} />
        Add to list
      </Link>
    );
  }

  async function add() {
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/shopping/lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipeId, servings: Math.min(48, Math.max(1, Math.round(servings))) }),
      });
      const body: unknown = await response.json().catch(() => null);
      const list = body && typeof body === "object" ? (body as { list?: { id?: unknown } }).list : null;
      if (!response.ok || typeof list?.id !== "string") throw new Error("failed");
      setMessage({ text: "List ready", listId: list.id });
    } catch {
      setMessage({ text: "Couldn't make the list. Try again.", listId: null });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative">
      <button type="button" onClick={() => void add()} disabled={saving} className={BUTTON}>
        <CartIcon width={20} height={20} />
        {saving ? "Adding…" : "Add to list"}
      </button>
      <div role="status" aria-live="polite" className="absolute bottom-full left-0 mb-3 w-max max-w-[calc(100vw-2.5rem)]">
        {message && (
          <p
            className={`flex items-center gap-2 rounded-full px-4 py-1 text-sm font-bold shadow-card ${
              message.listId ? "bg-ink text-paper" : "bg-terracotta-soft text-terracotta-dark"
            }`}
          >
            {message.text}
            {message.listId && (
              <Link
                href={`/shop?list=${encodeURIComponent(message.listId)}`}
                className="inline-flex min-h-11 items-center text-sage-soft underline underline-offset-2"
              >
                View list
              </Link>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
