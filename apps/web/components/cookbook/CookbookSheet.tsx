"use client";

// "New cookbook" sheet (and "Edit cookbook" when `editing` is set): a Name
// field, "Choose an icon · default is the book" with a 4x4 grid of icon-only tiles
// (real buttons with aria-pressed; the chosen one has an emerald border,
// sage-light fill and a check badge), and the primary button. Creates with
// POST /api/cookbooks or saves with PATCH /api/cookbooks/:id.
import { useEffect, useState } from "react";
import Sheet from "../Sheet";
import { CheckIcon } from "../icons";
import { COOKBOOK_ICON_OPTIONS, type CookbookIconKey } from "./cookbook-icons";

export type CookbookSummary = { id: string; name: string; icon: CookbookIconKey; recipeCount: number };

export default function CookbookSheet({
  open,
  onClose,
  onSaved,
  editing = null,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (cookbook: CookbookSummary) => void;
  editing?: CookbookSummary | null;
}) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<CookbookIconKey>("book");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Each opening starts from the cookbook being edited, or blank.
  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setIcon(editing?.icon ?? "book");
    setError("");
  }, [open, editing]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give your cookbook a name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch(editing ? `/api/cookbooks/${encodeURIComponent(editing.id)}` : "/api/cookbooks", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, icon }),
      });
      const body = (await response.json().catch(() => null)) as {
        cookbook?: CookbookSummary;
        error?: { message?: string };
      } | null;
      if (!response.ok || !body?.cookbook) {
        setError(body?.error?.message ?? "Couldn't save this cookbook. Try again.");
        return;
      }
      onSaved(body.cookbook);
      onClose();
    } catch {
      setError("Couldn't save this cookbook. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={editing ? "Edit cookbook" : "New cookbook"}>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <label htmlFor="cookbook-name" className="block text-base font-bold">
          Name
        </label>
        <input
          id="cookbook-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={60}
          autoComplete="off"
          placeholder="Weekend baking"
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? "cookbook-error" : undefined}
          className="mt-2 h-[52px] w-full rounded-full border-[1.5px] border-field bg-paper px-5 text-base placeholder:text-ink-soft/70"
        />

        <fieldset className="mt-5">
          <legend className="text-base font-bold">
            Choose an icon <span className="font-normal text-ink-soft">· default is the book</span>
          </legend>
          <div className="mt-3 grid grid-cols-4 gap-2.5">
            {COOKBOOK_ICON_OPTIONS.map(({ key, label, Icon }) => {
              const selected = icon === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  aria-label={label}
                  title={label}
                  onClick={() => setIcon(key)}
                  className={`relative flex aspect-square min-h-11 items-center justify-center rounded-[18px] border-[1.5px] ${
                    selected ? "border-brand bg-sage-soft" : "border-line bg-paper hover:bg-sage-soft/50"
                  }`}
                >
                  <Icon width={26} height={26} aria-hidden="true" />
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-brand text-white"
                    >
                      <CheckIcon width={14} height={14} strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </fieldset>

        {error && (
          <p id="cookbook-error" role="alert" className="mt-3 text-sm font-bold text-terracotta-dark">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="mt-5 flex h-[52px] w-full items-center justify-center rounded-full bg-brand text-base font-bold text-white hover:bg-brand-dark disabled:opacity-60"
        >
          {saving ? "Saving…" : editing ? "Save changes" : "Create cookbook"}
        </button>
      </form>
    </Sheet>
  );
}
