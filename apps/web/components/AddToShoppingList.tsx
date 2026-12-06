"use client";

// "Add to list" in the recipe page's bottom bar: sends every ingredient,
// scaled by the servings stepper's current factor, to POST /api/shopping.
// Adding the same recipe again updates its amounts instead of duplicating
// rows. A small confirmation ("Added 8 items · View list") appears above the
// bar. Signed out, it links to log in. See docs/specs/recipes/shopping-list.md.
import Link from "next/link";
import { useState } from "react";
import { CartIcon } from "./icons";
import { toShoppingInputs } from "../lib/shopping";

type Ingredient =
  | string
  | { name?: string; item?: string; quantity?: string | number | null; unit?: string | null };

const BUTTON =
  "inline-flex h-[52px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border-[1.5px] border-brand bg-paper px-4 text-base font-bold text-brand hover:bg-sage-soft disabled:opacity-60";

export default function AddToShoppingList({
  recipeKey,
  recipeTitle,
  ingredients,
  factor,
  signedIn,
}: {
  // Stable id for the recipe, so adding it again replaces its amounts.
  recipeKey: string;
  recipeTitle: string;
  ingredients: Ingredient[];
  // Current servings / recipe servings (or batches).
  factor: number;
  signedIn: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const items = toShoppingInputs(ingredients, factor);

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
      const response = await fetch("/api/shopping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipe: { key: recipeKey, title: recipeTitle.slice(0, 200) || "Recipe" }, items }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok || !body || typeof body !== "object" || typeof (body as { count?: unknown }).count !== "number") {
        throw new Error("failed");
      }
      const { count, updated } = body as { count: number; updated?: boolean };
      setMessage({ text: `${updated ? "Updated" : "Added"} ${count} item${count === 1 ? "" : "s"}`, ok: true });
    } catch {
      setMessage({ text: "Couldn't add to your list. Try again.", ok: false });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative">
      <button type="button" onClick={() => void add()} disabled={saving || !items.length} className={BUTTON}>
        <CartIcon width={20} height={20} />
        {saving ? "Adding…" : "Add to list"}
      </button>
      <div role="status" aria-live="polite" className="absolute bottom-full left-0 mb-3 w-max max-w-[calc(100vw-2.5rem)]">
        {message && (
          <p
            className={`flex items-center gap-2 rounded-full px-4 py-1 text-sm font-bold shadow-card ${
              message.ok ? "bg-ink text-paper" : "bg-terracotta-soft text-terracotta-dark"
            }`}
          >
            {message.text}
            {message.ok && (
              <Link href="/shop" className="inline-flex min-h-11 items-center text-sage-soft underline underline-offset-2">
                View list
              </Link>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
