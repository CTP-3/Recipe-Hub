// Pure helpers for the admin edit form (/recipe/:id/edit): the stored recipe
// as editable rows, the field checks the browser can do, and the body for
// PUT /api/admin/recipes/:id. See docs/specs/recipes/video-recipes.md.
import { formatShoppingAmount, toShoppingInput } from "./shopping";

export type IngredientRow = {
  key: string;
  name: string;
  quantity: string;
  unit: string;
  // The section ("Filling") in a multi-part recipe; "" for none.
  section: string;
  // The extraction's own fields, sent back unless the amount or unit changes.
  estimated: boolean;
  said: string | null;
  notes: string | null;
  originalQuantity: string;
  originalUnit: string;
};
export type TextRow = { key: string; text: string };
export type StepRow = TextRow & { section: string };

export type EditForm = {
  title: string;
  description: string;
  prepMinutes: string;
  cookMinutes: string;
  servings: string;
  ingredients: IngredientRow[];
  steps: StepRow[];
  tips: TextRow[];
};

export type FieldErrors = Partial<Record<"title" | "prepMinutes" | "cookMinutes" | "servings", string>>;

let nextKey = 0;
export const newKey = () => `row-${++nextKey}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");
const nonNegativeInt = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? String(value) : "";

export function ingredientRow(fields: Partial<Omit<IngredientRow, "key" | "originalQuantity" | "originalUnit">> = {}): IngredientRow {
  const quantity = fields.quantity ?? "";
  const unit = fields.unit ?? "";
  return {
    key: newKey(),
    name: fields.name ?? "",
    quantity,
    unit,
    section: fields.section ?? "",
    estimated: fields.estimated ?? false,
    said: fields.said ?? null,
    notes: fields.notes ?? null,
    originalQuantity: quantity,
    originalUnit: unit,
  };
}

// The stored recipe JSON (any shape the app stores) as form fields.
export function toEditForm(stored: unknown, fallbackTitle = ""): EditForm {
  const recipe = isRecord(stored) ? stored : {};
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  const servings =
    typeof recipe.servings === "number"
      ? recipe.servings
      : typeof recipe.servings === "string"
        ? Number.parseInt(recipe.servings, 10)
        : NaN;

  const ingredients = list(recipe.ingredients).flatMap((item): IngredientRow[] => {
    if (typeof item === "string") {
      if (!item.trim()) return [];
      // "2 cups flour" is split the way the recipe page reads it.
      const parsed = toShoppingInput(item, 1);
      if (!parsed) return [ingredientRow({ name: item.trim() })];
      return [
        ingredientRow({
          name: parsed.name,
          quantity: parsed.quantity === null ? "" : formatShoppingAmount(parsed.quantity, null),
          unit: parsed.unit ?? "",
        }),
      ];
    }
    if (!isRecord(item)) return [];
    return [
      ingredientRow({
        name: text(item.name) || text(item.item),
        quantity: text(item.quantity),
        unit: text(item.unit),
        section: text(item.section).trim(),
        estimated: item.estimated === true,
        said: typeof item.said === "string" ? item.said : null,
        notes: typeof item.notes === "string" ? item.notes : null,
      }),
    ];
  });

  const instructions = list(recipe.instructions).length ? list(recipe.instructions) : list(recipe.steps);
  const steps = instructions
    .map((step) =>
      typeof step === "string"
        ? { text: step, section: "" }
        : isRecord(step)
          ? { text: text(step.instruction), section: text(step.section).trim() }
          : { text: "", section: "" },
    )
    .filter((step) => step.text.trim())
    .map((step) => ({ key: newKey(), ...step }));
  const tips = list(recipe.tips)
    .filter((tip): tip is string => typeof tip === "string" && tip.trim().length > 0)
    .map((tip) => ({ key: newKey(), text: tip }));

  return {
    title: text(recipe.title) || fallbackTitle,
    description: text(recipe.description),
    prepMinutes: nonNegativeInt(recipe.prep_minutes),
    cookMinutes: nonNegativeInt(recipe.cook_minutes),
    servings: Number.isInteger(servings) && servings > 0 ? String(servings) : "",
    ingredients,
    steps,
    tips,
  };
}

const wholeNumber = (value: string, min: number) => /^\d+$/.test(value.trim()) && Number(value.trim()) >= min;

// The checks the form makes before sending; the server repeats them all.
export function fieldErrors(form: EditForm): FieldErrors {
  const errors: FieldErrors = {};
  if (!form.title.trim()) errors.title = "The title is required.";
  if (form.prepMinutes.trim() && !wholeNumber(form.prepMinutes, 0)) errors.prepMinutes = "Use a whole number of minutes, or leave it empty.";
  if (form.cookMinutes.trim() && !wholeNumber(form.cookMinutes, 0)) errors.cookMinutes = "Use a whole number of minutes, or leave it empty.";
  if (form.servings.trim() && !wholeNumber(form.servings, 1)) errors.servings = "Use a whole number of 1 or more, or leave it empty.";
  return errors;
}

const numberOrNull = (value: string) => (value.trim() ? Number(value.trim()) : null);
const orNull = (value: string) => (value.trim() ? value.trim() : null);

// The PUT body. A row whose amount or unit was changed loses its estimate
// flag and the extraction's wording, so a corrected amount is not "about".
export function toEditBody(form: EditForm) {
  return {
    title: form.title.trim(),
    description: orNull(form.description),
    prepMinutes: numberOrNull(form.prepMinutes),
    cookMinutes: numberOrNull(form.cookMinutes),
    servings: numberOrNull(form.servings),
    ingredients: form.ingredients.map((row) => {
      const changed = row.quantity.trim() !== row.originalQuantity.trim() || row.unit.trim() !== row.originalUnit.trim();
      const quantity = orNull(row.quantity);
      return {
        name: row.name.trim(),
        quantity,
        unit: orNull(row.unit),
        section: orNull(row.section),
        estimated: changed ? false : row.estimated && quantity !== null,
        said: changed ? null : row.said,
        notes: changed ? null : row.notes,
      };
    }),
    // A step with a section is sent as { text, section }; otherwise as text.
    steps: form.steps.map((step) =>
      step.section.trim() ? { text: step.text.trim(), section: step.section.trim() } : step.text.trim(),
    ),
    tips: form.tips.map((tip) => tip.text.trim()),
  };
}

// The distinct section names in the form, in first-use order (suggestions for
// the section inputs).
export function sectionNames(form: Pick<EditForm, "ingredients" | "steps">): string[] {
  const names = [...form.ingredients, ...form.steps].map((row) => row.section.trim()).filter(Boolean);
  return [...new Set(names)];
}

// How each row is named mid-sentence, numbered from 1 within its section as
// the recipe page and the server's messages number it: "step 3", or
// "Filling, step 2". Use capitalize() where a label starts the text.
export function rowLabels(rows: readonly { section: string }[], noun: "ingredient" | "step"): string[] {
  const counts = new Map<string, number>();
  return rows.map((row) => {
    const section = row.section.trim();
    const number = (counts.get(section) ?? 0) + 1;
    counts.set(section, number);
    return section ? `${section}, ${noun} ${number}` : `${noun} ${number}`;
  });
}

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// Moves item `index` one place up (-1) or down (+1); unchanged at the ends.
export function move<T>(items: T[], index: number, by: -1 | 1): T[] {
  const target = index + by;
  if (target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
