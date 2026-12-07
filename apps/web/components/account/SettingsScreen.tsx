"use client";

// Settings: back button and title, then grouped cards.
// - Profile: Name (tap to edit), Email (from Google, read-only).
// - Preferences: Units (US / Metric segmented) and Default servings (the
//   servings a recipe page opens at).
// - Data: "Delete my account and data", with a confirmation step.
// Each change saves at once with PATCH /api/account and rolls back on failure.
// Log-in is Google only, so there is no password row.
import Link from "next/link";
import { useState } from "react";
import { BackIcon, ChevronRightIcon } from "../icons";

type Settings = { name: string; email: string; units: "us" | "metric"; defaultServings: number | null };

const CARD = "divide-y-[1.5px] divide-divider overflow-hidden rounded-[22px] border-[1.5px] border-line bg-paper";
const ROW = "flex min-h-[3.75rem] w-full items-center justify-between gap-3 px-5 py-3 text-left";
const HEADING = "mb-2 mt-5 text-base font-bold text-ink-soft";
const SERVING_CHOICES = Array.from({ length: 12 }, (_, index) => index + 1);

export default function SettingsScreen({ initial }: { initial: Settings }) {
  const [settings, setSettings] = useState(initial);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(initial.name);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Applies a change at once and saves it; puts it back if saving fails.
  async function save(patch: Partial<Settings>, done: string) {
    const before = settings;
    setSettings({ ...settings, ...patch });
    setError("");
    try {
      const response = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!response.ok) throw new Error("failed");
      setStatus(done);
      return true;
    } catch {
      setSettings(before);
      setError("Couldn't save that change. Try again.");
      return false;
    }
  }

  async function saveName(event: React.FormEvent) {
    event.preventDefault();
    const name = nameDraft.trim();
    if (!name) {
      setError("Your name can't be empty.");
      return;
    }
    if (name === settings.name || (await save({ name }, "Name saved."))) setEditingName(false);
  }

  async function deleteEverything() {
    setDeleting(true);
    setError("");
    try {
      const response = await fetch("/api/account", { method: "DELETE" });
      if (!response.ok) throw new Error("failed");
      // The session went with the account; a full load starts fresh.
      window.location.assign("/");
    } catch {
      setError("Couldn't delete your account. Nothing was removed. Try again.");
      setDeleting(false);
    }
  }

  return (
    <div className="px-5">
      <div className="flex items-center gap-4">
        <Link
          href="/account"
          aria-label="Back to Account"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-line bg-paper hover:bg-sage-soft"
        >
          <BackIcon width={22} height={22} />
        </Link>
        <h1 className="font-display text-[2.5rem] font-bold leading-tight">Settings</h1>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
      {error && (
        <p role="alert" className="mt-4 rounded-2xl bg-terracotta-soft p-3 text-sm font-bold">
          {error}
        </p>
      )}

      <h2 className={HEADING}>Profile</h2>
      <div className={CARD}>
        {editingName ? (
          <form onSubmit={(event) => void saveName(event)} className="flex flex-wrap items-center gap-2 px-5 py-3">
            <label htmlFor="settings-name" className="w-full text-base font-bold">
              Name
            </label>
            <input
              id="settings-name"
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              maxLength={80}
              autoFocus
              autoComplete="name"
              className="h-11 min-w-0 flex-1 rounded-full border-[1.5px] border-field bg-cream px-4 text-base"
            />
            <button type="submit" className="min-h-11 rounded-full bg-brand px-4 font-bold text-white">
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setNameDraft(settings.name);
                setEditingName(false);
              }}
              className="min-h-11 rounded-full px-3 font-bold text-ink-soft"
            >
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setEditingName(true)} className={`${ROW} hover:bg-cream`}>
            <span className="text-lg font-bold">Name</span>
            <span className="flex min-w-0 items-center gap-1.5 text-base text-ink-soft">
              <span className="truncate">{settings.name || "Add your name"}</span>
              <ChevronRightIcon width={20} height={20} className="shrink-0" />
              <span className="sr-only">, edit</span>
            </span>
          </button>
        )}
        <div className={ROW}>
          <span className="text-lg font-bold">Email</span>
          <span className="min-w-0 truncate text-base text-ink-soft">{settings.email || "Not shared by Google"}</span>
        </div>
      </div>
      <p className="mt-2 text-sm text-ink-soft">Your email and password are managed by your Google account.</p>

      <h2 className={HEADING}>Preferences</h2>
      <div className={CARD}>
        <div className={ROW}>
          <span id="units-label" className="text-lg font-bold">
            Units
          </span>
          <div role="radiogroup" aria-labelledby="units-label" className="grid grid-cols-2 gap-1 rounded-full bg-track p-1">
            {(
              [
                ["us", "US"],
                ["metric", "Metric"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={settings.units === value}
                onClick={() => settings.units !== value && void save({ units: value }, `Units set to ${label}.`)}
                className={`min-h-11 rounded-full px-4 text-base font-bold ${
                  settings.units === value ? "bg-paper text-ink shadow-card" : "text-ink-soft"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className={ROW}>
          <label htmlFor="default-servings" className="text-lg font-bold">
            Default servings
          </label>
          <select
            id="default-servings"
            value={settings.defaultServings ?? ""}
            onChange={(event) => {
              const value = event.target.value ? Number(event.target.value) : null;
              void save({ defaultServings: value }, value ? `Recipes open at ${value} servings.` : "Recipes open at their own servings.");
            }}
            className="min-h-11 rounded-full border-[1.5px] border-field bg-cream px-3 text-base"
          >
            <option value="">As written</option>
            {SERVING_CHOICES.map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </div>
      </div>

      <h2 className={HEADING}>Data</h2>
      <div className={CARD}>
        {confirmDelete ? (
          <div className="px-5 py-4">
            <p className="text-lg font-bold">Delete your account and data?</p>
            <p className="mt-1 text-base text-ink-soft">
              This removes your saved recipes, the recipes you made, your cookbooks and your shopping list. It
              can&apos;t be undone.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void deleteEverything()}
                disabled={deleting}
                className="min-h-11 rounded-full bg-terracotta-dark px-5 font-bold text-paper disabled:opacity-60"
              >
                {deleting ? "Deleting…" : "Yes, delete everything"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={deleting}
                className="min-h-11 rounded-full border-[1.5px] border-line px-5 font-bold"
              >
                Keep my account
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className={`${ROW} hover:bg-cream`}>
            <span className="text-lg font-bold">Delete my account and data</span>
            <span className="font-bold text-terracotta-dark">Delete</span>
          </button>
        )}
      </div>
    </div>
  );
}
