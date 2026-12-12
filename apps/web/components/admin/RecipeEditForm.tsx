"use client";

// Admin edit form for a shared recipe (/recipe/:id/edit): title, description,
// prep/cook minutes, servings; ingredient rows (name, amount, unit, section)
// with add and remove; steps (text, section) with add, remove and move
// up/down; tips with add and remove. Sections suggest the recipe's existing
// names, and a new row takes the section of the last row. Save sends PUT /api/admin/recipes/:id and returns to the recipe;
// Cancel returns without saving. Every control is a labelled button or input
// of at least 44px. See docs/specs/recipes/video-recipes.md.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BackIcon, ChevronDownIcon, ChevronUpIcon, PlusIcon, TrashIcon } from "../icons";
import {
  fieldErrors,
  ingredientRow,
  move,
  newKey,
  capitalize,
  rowLabels,
  sectionNames,
  toEditBody,
  type EditForm,
  type FieldErrors,
  type IngredientRow,
  type StepRow,
  type TextRow,
} from "../../lib/recipe-edit-form";

const INPUT =
  "min-h-11 w-full rounded-[14px] border-[1.5px] border-field bg-paper px-3.5 py-2 text-base text-ink placeholder:text-ink-soft/80";
const LABEL = "mb-1 block text-sm font-bold text-ink";
const ICON_BUTTON =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-line bg-paper text-ink hover:bg-sage-soft disabled:opacity-40";
const ADD_BUTTON =
  "inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-brand px-4 text-sm font-bold text-brand hover:bg-sage-soft";
const SECTION = "space-y-3 rounded-[18px] border-[1.5px] border-line bg-paper p-4";

export default function RecipeEditForm({ recipeId, initial }: { recipeId: string; initial: EditForm }) {
  const router = useRouter();
  const recipeHref = `/recipe/${encodeURIComponent(recipeId)}`;
  const [form, setForm] = useState<EditForm>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  // An element to focus after the next render (a new row, or a moved button).
  const [focusId, setFocusId] = useState<string | null>(null);

  useEffect(() => {
    if (!focusId) return;
    document.getElementById(focusId)?.focus();
    setFocusId(null);
  }, [focusId, form]);

  const set = <K extends keyof EditForm>(key: K, value: EditForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const setIngredient = (key: string, change: Partial<IngredientRow>) =>
    set("ingredients", form.ingredients.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const setText = (list: "steps" | "tips", key: string, text: string) =>
    set(list, (form[list] as TextRow[]).map((row) => (row.key === key ? { ...row, text } : row)) as never);
  const setStepSection = (key: string, section: string) =>
    set("steps", form.steps.map((row) => (row.key === key ? { ...row, section } : row)));
  const ingredientLabels = rowLabels(form.ingredients, "ingredient");
  const stepLabels = rowLabels(form.steps, "step");
  const suggestions = sectionNames(form);

  function addIngredient() {
    const row = ingredientRow({ section: form.ingredients.at(-1)?.section ?? "" });
    set("ingredients", [...form.ingredients, row]);
    setFocusId(`ingredient-${row.key}-name`);
  }
  function addStep() {
    const row: StepRow = { key: newKey(), text: "", section: form.steps.at(-1)?.section ?? "" };
    set("steps", [...form.steps, row]);
    setFocusId(`steps-${row.key}`);
  }
  function addTip() {
    const row: TextRow = { key: newKey(), text: "" };
    set("tips", [...form.tips, row]);
    setFocusId(`tips-${row.key}`);
  }
  function remove(list: "ingredients" | "steps" | "tips", key: string, addButtonId: string) {
    set(list, (form[list] as { key: string }[]).filter((row) => row.key !== key) as never);
    setFocusId(addButtonId);
  }
  function moveStep(index: number, by: -1 | 1) {
    const key = form.steps[index].key;
    const steps = move(form.steps, index, by);
    set("steps", steps);
    const at = steps.findIndex((row) => row.key === key);
    // Keep focus on the same button; at an end, on the other one.
    const direction = (by === -1 && at === 0) || (by === 1 && at === steps.length - 1) ? (by === -1 ? "down" : "up") : by === -1 ? "up" : "down";
    setFocusId(`steps-${key}-${direction}`);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setServerError("");
    const found = fieldErrors(form);
    setErrors(found);
    const first = (["title", "prepMinutes", "servings", "cookMinutes"] as const).find((field) => found[field]);
    if (first) {
      document.getElementById(`edit-${first}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/recipes/${encodeURIComponent(recipeId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toEditBody(form)),
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const message =
          body && typeof body === "object" && "error" in body && body.error && typeof body.error === "object" &&
          "message" in body.error && typeof body.error.message === "string"
            ? body.error.message
            : "Couldn't save the recipe. Try again.";
        setServerError(message);
        setSaving(false);
        return;
      }
      router.push(recipeHref);
      router.refresh();
    } catch {
      setServerError("Couldn't save the recipe. Check your connection and try again.");
      setSaving(false);
    }
  }

  const fieldError = (field: keyof FieldErrors) =>
    errors[field] ? (
      <p id={`edit-${field}-error`} className="mt-1 text-sm font-bold text-terracotta-dark">
        {errors[field]}
      </p>
    ) : null;
  const describedBy = (field: keyof FieldErrors) => (errors[field] ? `edit-${field}-error` : undefined);

  return (
    <form onSubmit={(event) => void save(event)} noValidate className="space-y-4 px-5 pb-28">
      <div className="flex items-center">
        <Link
          href={recipeHref}
          aria-label="Back to the recipe without saving"
          className="flex h-11 w-11 items-center justify-center rounded-full border-[1.5px] border-line bg-paper text-ink hover:bg-sage-soft"
        >
          <BackIcon width={20} height={20} />
        </Link>
      </div>
      <h1 className="font-display text-[2.25rem] font-bold leading-tight">Edit recipe</h1>
      <p className="text-sm text-ink-soft">Fix mistakes in the shared recipe. Everyone sees the change.</p>

      <section aria-labelledby="edit-basics" className={SECTION}>
        <h2 id="edit-basics" className="font-display text-xl font-bold">
          Basics
        </h2>
        <div>
          <label htmlFor="edit-title" className={LABEL}>
            Title
          </label>
          <input
            id="edit-title"
            value={form.title}
            onChange={(event) => set("title", event.target.value)}
            maxLength={500}
            required
            aria-invalid={Boolean(errors.title)}
            aria-describedby={describedBy("title")}
            className={INPUT}
          />
          {fieldError("title")}
        </div>
        <div>
          <label htmlFor="edit-description" className={LABEL}>
            Description <span className="font-normal text-ink-soft">(optional)</span>
          </label>
          <textarea
            id="edit-description"
            value={form.description}
            onChange={(event) => set("description", event.target.value)}
            maxLength={10_000}
            rows={3}
            className={INPUT}
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(
            [
              ["prepMinutes", "Prep time (minutes)"],
              ["cookMinutes", "Cook time (minutes)"],
              ["servings", "Servings"],
            ] as const
          ).map(([field, label]) => (
            <div key={field}>
              <label htmlFor={`edit-${field}`} className={LABEL}>
                {label}
              </label>
              <input
                id={`edit-${field}`}
                inputMode="numeric"
                value={form[field]}
                onChange={(event) => set(field, event.target.value)}
                maxLength={6}
                aria-invalid={Boolean(errors[field])}
                aria-describedby={describedBy(field)}
                className={INPUT}
              />
              {fieldError(field)}
            </div>
          ))}
        </div>
      </section>

      <datalist id="edit-section-names">
        {suggestions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      <section aria-labelledby="edit-ingredients" className={SECTION}>
        <h2 id="edit-ingredients" className="font-display text-xl font-bold">
          Ingredients
        </h2>
        <ol className="space-y-3">
          {form.ingredients.map((row, index) => (
            <li key={row.key} className="rounded-[14px] bg-sage-soft p-3">
              <fieldset>
                <legend className="mb-2 text-sm font-bold">{capitalize(ingredientLabels[index])}</legend>
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <div className="col-span-2 sm:col-span-1">
                    <label htmlFor={`ingredient-${row.key}-name`} className="sr-only">
                      {capitalize(ingredientLabels[index])} name
                    </label>
                    <input
                      id={`ingredient-${row.key}-name`}
                      value={row.name}
                      onChange={(event) => setIngredient(row.key, { name: event.target.value })}
                      placeholder="Name"
                      maxLength={500}
                      className={INPUT}
                    />
                  </div>
                  <div className="col-span-2 flex gap-2 sm:col-span-1">
                    <label htmlFor={`ingredient-${row.key}-quantity`} className="sr-only">
                      {capitalize(ingredientLabels[index])} amount
                    </label>
                    <input
                      id={`ingredient-${row.key}-quantity`}
                      value={row.quantity}
                      onChange={(event) => setIngredient(row.key, { quantity: event.target.value })}
                      placeholder="Amount"
                      maxLength={200}
                      className={`${INPUT} sm:w-28`}
                    />
                    <label htmlFor={`ingredient-${row.key}-unit`} className="sr-only">
                      {capitalize(ingredientLabels[index])} unit
                    </label>
                    <input
                      id={`ingredient-${row.key}-unit`}
                      value={row.unit}
                      onChange={(event) => setIngredient(row.key, { unit: event.target.value })}
                      placeholder="Unit"
                      maxLength={100}
                      className={`${INPUT} sm:w-28`}
                    />
                    <button
                      type="button"
                      onClick={() => remove("ingredients", row.key, "add-ingredient")}
                      aria-label={`Remove ${ingredientLabels[index]}${row.name.trim() ? `, ${row.name.trim()}` : ""}`}
                      className={ICON_BUTTON}
                    >
                      <TrashIcon width={18} height={18} />
                    </button>
                  </div>
                  <div className="col-span-2">
                    <label htmlFor={`ingredient-${row.key}-section`} className="mb-1 block text-xs font-bold text-ink-soft">
                      Section <span className="font-normal">(optional, e.g. Filling)</span>
                    </label>
                    <input
                      id={`ingredient-${row.key}-section`}
                      value={row.section}
                      onChange={(event) => setIngredient(row.key, { section: event.target.value })}
                      list="edit-section-names"
                      maxLength={100}
                      className={INPUT}
                    />
                  </div>
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
        <button id="add-ingredient" type="button" onClick={addIngredient} className={ADD_BUTTON}>
          <PlusIcon width={18} height={18} aria-hidden="true" />
          Add ingredient
        </button>
      </section>

      <section aria-labelledby="edit-steps" className={SECTION}>
        <h2 id="edit-steps" className="font-display text-xl font-bold">
          Steps
        </h2>
        <ol className="space-y-3">
          {form.steps.map((row, index) => (
            <li key={row.key} className="rounded-[14px] bg-sage-soft p-3">
              <label htmlFor={`steps-${row.key}`} className={LABEL}>
                {capitalize(stepLabels[index])}
              </label>
              <textarea
                id={`steps-${row.key}`}
                value={row.text}
                onChange={(event) => setText("steps", row.key, event.target.value)}
                maxLength={10_000}
                rows={3}
                className={INPUT}
              />
              <label htmlFor={`steps-${row.key}-section`} className="mb-1 mt-2 block text-xs font-bold text-ink-soft">
                Section <span className="font-normal">(optional)</span>
              </label>
              <input
                id={`steps-${row.key}-section`}
                value={row.section}
                onChange={(event) => setStepSection(row.key, event.target.value)}
                list="edit-section-names"
                maxLength={100}
                className={INPUT}
              />
              <div className="mt-2 flex gap-2">
                <button
                  id={`steps-${row.key}-up`}
                  type="button"
                  onClick={() => moveStep(index, -1)}
                  disabled={index === 0}
                  aria-label={`Move ${stepLabels[index]} up`}
                  className={ICON_BUTTON}
                >
                  <ChevronUpIcon width={18} height={18} />
                </button>
                <button
                  id={`steps-${row.key}-down`}
                  type="button"
                  onClick={() => moveStep(index, 1)}
                  disabled={index === form.steps.length - 1}
                  aria-label={`Move ${stepLabels[index]} down`}
                  className={ICON_BUTTON}
                >
                  <ChevronDownIcon width={18} height={18} />
                </button>
                <button
                  type="button"
                  onClick={() => remove("steps", row.key, "add-step")}
                  aria-label={`Remove ${stepLabels[index]}`}
                  className={ICON_BUTTON}
                >
                  <TrashIcon width={18} height={18} />
                </button>
              </div>
            </li>
          ))}
        </ol>
        <button id="add-step" type="button" onClick={addStep} className={ADD_BUTTON}>
          <PlusIcon width={18} height={18} aria-hidden="true" />
          Add step
        </button>
      </section>

      <section aria-labelledby="edit-tips" className={SECTION}>
        <h2 id="edit-tips" className="font-display text-xl font-bold">
          Tips
        </h2>
        {form.tips.length === 0 && <p className="text-sm text-ink-soft">No tips.</p>}
        <ol className="space-y-3">
          {form.tips.map((row, index) => (
            <li key={row.key} className="flex items-start gap-2">
              <div className="flex-1">
                <label htmlFor={`tips-${row.key}`} className="sr-only">
                  Tip {index + 1}
                </label>
                <textarea
                  id={`tips-${row.key}`}
                  value={row.text}
                  onChange={(event) => setText("tips", row.key, event.target.value)}
                  maxLength={5_000}
                  rows={2}
                  className={INPUT}
                />
              </div>
              <button
                type="button"
                onClick={() => remove("tips", row.key, "add-tip")}
                aria-label={`Remove tip ${index + 1}`}
                className={ICON_BUTTON}
              >
                <TrashIcon width={18} height={18} />
              </button>
            </li>
          ))}
        </ol>
        <button id="add-tip" type="button" onClick={addTip} className={ADD_BUTTON}>
          <PlusIcon width={18} height={18} aria-hidden="true" />
          Add tip
        </button>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-cream/95 px-5 py-3 backdrop-blur">
        <div className="mx-auto max-w-2xl">
          {serverError && (
            <p role="alert" className="mb-2 rounded-2xl bg-terracotta-soft p-3 text-sm font-bold text-ink">
              {serverError}
            </p>
          )}
          <div className="flex gap-3">
            <Link
              href={recipeHref}
              className="flex min-h-[52px] flex-1 items-center justify-center rounded-full border-[1.5px] border-line bg-paper text-base font-bold text-ink hover:bg-sage-soft"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[52px] flex-1 rounded-full bg-brand text-base font-bold text-white hover:bg-brand-dark disabled:opacity-60"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
