"use client";

// "Add to shopping list" on the recipe page: sends every ingredient, scaled
// by the servings stepper's current factor, to POST /api/shopping. Adding the
// same recipe again updates its amounts instead of duplicating rows. Signed
// out, it links to sign-in. See docs/specs/recipes/shopping-list.md.
import Link from "next/link";
import { useState } from "react";
import { BasketIcon } from "./icons";
import { toShoppingInputs } from "../lib/shopping";

type Ingredient =
  | string
  | { name?: string; item?: string; quantity?: string | number | null; unit?: string | null };

const BUTTON =
  "inline-flex min-h-11 items-center gap-2 rounded-full bg-brand px-5 text-sm font-bold text-white hover:bg-brand-dark disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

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

  if (!items.length) return null;
  if (!signedIn) {
    return (
      <Link href="/account" className={BUTTON}>
        <BasketIcon width={18} height={18} />
        Sign in to add to shopping list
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
      setMessage({ text: "Couldn't add to your shopping list. Try again.", ok: false });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <button type="button" onClick={() => void add()} disabled={saving} className={BUTTON}>
        <BasketIcon width={18} height={18} />
        {saving ? "Adding…" : "Add to shopping list"}
      </button>
      <p role="status" aria-live="polite" className="text-sm">
        {message && (
          <span className={message.ok ? "font-bold text-ink" : "text-terracotta-dark"}>
            {message.text}
            {message.ok && (
              <>
                {" · "}
                <Link href="/cookbook/shopping" className="inline-flex min-h-11 items-center text-brand underline underline-offset-2">
                  View list
                </Link>
              </>
            )}
          </span>
        )}
      </p>
    </div>
  );
}
