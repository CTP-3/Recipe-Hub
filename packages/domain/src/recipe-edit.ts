// Admin changes to a shared generated recipe: its cover image key and its
// content. Callers must have checked the admin session first; these helpers
// do not know who is asking. See docs/specs/recipes/video-recipes.md.

import { Prisma, prisma } from "@project/db";
import { z } from "zod";
import { NOT_A_RECIPE, RECIPE_MINIMUMS } from "./recipe-validity";

// True when a generated recipe with this id exists (any visibility).
export async function generatedRecipeExists(id: string): Promise<boolean> {
  return (await prisma.generatedRecipe.count({ where: { id } })) === 1;
}

// The recipe's current cover key, or undefined when no such recipe exists
// (any visibility).
export async function getRecipeCoverKey(id: string): Promise<string | null | undefined> {
  const recipe = await prisma.generatedRecipe.findUnique({ where: { id }, select: { coverImageKey: true } });
  return recipe ? recipe.coverImageKey : undefined;
}

// Points the recipe at a new cover blob (moving updatedAt). False when the
// recipe no longer exists.
export async function setRecipeCoverKey(id: string, coverImageKey: string): Promise<boolean> {
  const updated = await prisma.generatedRecipe.updateMany({ where: { id }, data: { coverImageKey, updatedAt: new Date() } });
  return updated.count === 1;
}

// ---------------------------------------------------------------------------
// Editing content (PUT /api/admin/recipes/:id).
// ---------------------------------------------------------------------------

// Trimmed text; "" becomes null for optional fields.
const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .transform((value) => (value === null || value.trim() === "" ? null : value.trim()));
const requiredText = (max: number) => z.string().trim().min(1).max(max);
const wholeMinutes = z.number().int().nonnegative().nullable();
// The part of a multi-part recipe a row belongs to ("Filling"); blank or
// missing means none.
const sectionText = optionalText(100).optional();

// One ingredient row as the edit form sends it. `estimated`, `said` and
// `notes` are the extraction's own fields, passed back unchanged (or cleared
// by the form when the amount is changed). Same limits as the extraction
// output (packages/domain/src/saved-recipes.ts).
const editIngredientSchema = z
  .object({
    name: requiredText(500),
    quantity: optionalText(200),
    unit: optionalText(100),
    estimated: z.boolean().optional(),
    said: z.string().max(10_000).nullable().optional(),
    notes: z.string().max(10_000).nullable().optional(),
    section: sectionText,
  })
  .strict()
  .refine((row) => !row.estimated || row.quantity !== null, { path: ["estimated"] });

// One step: its text, or { text, section } in a multi-part recipe.
const editStepSchema = z.union([
  requiredText(10_000),
  z.object({ text: requiredText(10_000), section: sectionText }).strict(),
]);

// The body of PUT /api/admin/recipes/:id. Unknown fields are refused.
export const recipeEditSchema = z
  .object({
    title: requiredText(500),
    description: optionalText(10_000),
    prepMinutes: wholeMinutes,
    cookMinutes: wholeMinutes,
    servings: z.number().int().positive().nullable(),
    ingredients: z.array(editIngredientSchema).max(500),
    steps: z.array(editStepSchema).max(500),
    tips: z.array(requiredText(5_000)).max(200),
  })
  .strict();

export type RecipeEdit = z.infer<typeof recipeEditSchema>;

// The section name a raw row carries, trimmed; null for none.
function rawSection(row: unknown): string | null {
  if (!row || typeof row !== "object") return null;
  const section = (row as { section?: unknown }).section;
  return typeof section === "string" && section.trim() ? section.trim() : null;
}

// How a row is named in messages, as the recipe page numbers it: "Step 3" in
// a recipe without sections, "Filling, step 2" in a section (numbered from 1
// within it).
function rowLabel(rows: unknown, index: number, noun: "ingredient" | "step"): string {
  const list = Array.isArray(rows) ? rows : [];
  const section = rawSection(list[index]);
  const number = list.slice(0, index).filter((row) => rawSection(row) === section).length + 1;
  return section ? `${section}, ${noun} ${number}` : `${noun[0].toUpperCase()}${noun.slice(1)} ${number}`;
}

// A readable message for the first problem in an invalid edit.
function editMessage(issue: z.ZodIssue, body: unknown): string {
  const [field, index, part] = issue.path;
  const tooLong = issue.code === "too_big";
  const rows = body && typeof body === "object" ? (body as Record<string, unknown>)[String(field)] : undefined;
  const label = typeof index === "number" ? rowLabel(rows, index, field === "steps" ? "step" : "ingredient") : "";
  const n = typeof index === "number" ? index + 1 : 0;
  switch (field) {
    case "title":
      return tooLong ? "The title is too long (500 characters at most)." : "The title is required.";
    case "description":
      return "The description is too long (10 000 characters at most).";
    case "prepMinutes":
      return "Prep time must be a whole number of minutes, or empty.";
    case "cookMinutes":
      return "Cook time must be a whole number of minutes, or empty.";
    case "servings":
      return "Servings must be a whole number of 1 or more, or empty.";
    case "ingredients":
      if (typeof index !== "number") return tooLong ? "A recipe can have at most 500 ingredients." : "The ingredients are not valid.";
      if (part === "name") return tooLong ? `${label}'s name is too long.` : `${label} needs a name.`;
      if (part === "quantity") return `${label}'s amount is too long (200 characters at most).`;
      if (part === "unit") return `${label}'s unit is too long (100 characters at most).`;
      // The name itself is the problem, so the row is named by position.
      if (part === "section") return `Ingredient ${n}'s section name is too long (100 characters at most).`;
      if (part === "estimated") return `${label} is marked as an estimate but has no amount.`;
      return `${label} is not valid.`;
    case "steps":
      if (typeof index !== "number") return tooLong ? "A recipe can have at most 500 steps." : "The steps are not valid.";
      if (part === "section" || stepProblem(issue) === "section") {
        return `Step ${n}'s section name is too long (100 characters at most).`;
      }
      return stepProblem(issue) === "too_long" ? `${label} is too long (10 000 characters at most).` : `${label} is empty.`;
    case "tips":
      if (typeof index !== "number") return tooLong ? "A recipe can have at most 200 tips." : "The tips are not valid.";
      return tooLong ? `Tip ${n} is too long (5 000 characters at most).` : `Tip ${n} is empty.`;
    default:
      return issue.code === "unrecognized_keys" ? "The edit has a field that cannot be changed." : "The edit is not valid.";
  }
}

// What is wrong with a step. A step failing both shapes (text, or
// { text, section }) reports invalid_union; the reason is inside it.
function stepProblem(issue: z.ZodIssue): "section" | "too_long" | "empty" {
  const inner = issue.code === "invalid_union" ? issue.unionErrors.flatMap((error) => error.issues) : [issue];
  const tooBig = inner.filter((item) => item.code === "too_big");
  if (tooBig.some((item) => item.path.includes("section"))) return "section";
  return tooBig.length ? "too_long" : "empty";
}

// Validates an edit body. Errors carry the API's code and a message.
export function parseRecipeEdit(
  body: unknown,
): { ok: true; edit: RecipeEdit } | { ok: false; code: "INVALID_REQUEST" | typeof NOT_A_RECIPE; message: string } {
  const parsed = recipeEditSchema.safeParse(body);
  if (!parsed.success) return { ok: false, code: "INVALID_REQUEST", message: editMessage(parsed.error.issues[0], body) };
  const { ingredients, steps } = parsed.data;
  if (ingredients.length < RECIPE_MINIMUMS.ingredients || steps.length < RECIPE_MINIMUMS.steps) {
    return { ok: false, code: NOT_A_RECIPE, message: "A recipe needs at least one ingredient and one step." };
  }
  return { ok: true, edit: parsed.data };
}

// "2" or "0.5" is stored as a number (as the extraction does); other text
// ("1 1/2", "a pinch") as written.
function storedQuantity(quantity: string | null): string | number | null {
  return quantity !== null && /^\d+(\.\d+)?$/.test(quantity) ? Number(quantity) : quantity;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

// Stored steps, numbered from 1 within each section (rows with no section are
// numbered among themselves), each tagged with its section when it has one.
function storedInstructions(steps: { text: string; section: string | null }[]) {
  const counts = new Map<string | null, number>();
  return steps.map(({ text, section }) => {
    const step = (counts.get(section) ?? 0) + 1;
    counts.set(section, step);
    return section ? { step, instruction: text, section } : { step, instruction: text };
  });
}

// The stored recipe JSON with the edited fields replaced and everything else
// (equipment, temperature, dietary tags, ...) kept.
export function applyRecipeEdit(stored: unknown, edit: RecipeEdit): Record<string, unknown> {
  const base = isRecord(stored) ? stored : {};
  const steps = edit.steps.map((step) => (typeof step === "string" ? { text: step, section: null } : { text: step.text, section: step.section ?? null }));
  return {
    ...base,
    title: edit.title,
    description: edit.description,
    servings: edit.servings,
    prep_minutes: edit.prepMinutes,
    prep_time: edit.prepMinutes === null ? null : `${edit.prepMinutes} min`,
    cook_minutes: edit.cookMinutes,
    cook_time: edit.cookMinutes === null ? null : `${edit.cookMinutes} min`,
    ingredients: edit.ingredients.map((row) => ({
      name: row.name,
      quantity: storedQuantity(row.quantity),
      unit: row.unit,
      estimated: row.estimated ?? false,
      said: row.said ?? null,
      notes: row.notes ?? null,
      ...(row.section ? { section: row.section } : {}),
    })),
    instructions: storedInstructions(steps),
    steps: steps.map((step) => step.text),
    tips: edit.tips,
  };
}

// Writes a validated edit: the recipe (title column and JSON, moving
// updatedAt) and the title copied onto its bookmarks, in one transaction.
// False when no such recipe exists. Admin check is the caller's job.
export async function updateGeneratedRecipeContent(id: string, edit: RecipeEdit): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.generatedRecipe.findUnique({ where: { id }, select: { recipe: true } });
    if (!current) return false;
    await tx.generatedRecipe.update({
      where: { id },
      data: {
        title: edit.title,
        recipe: applyRecipeEdit(current.recipe, edit) as Prisma.InputJsonObject,
        updatedAt: new Date(),
      },
    });
    await tx.savedRecipe.updateMany({ where: { generatedRecipeId: id }, data: { title: edit.title } });
    return true;
  });
}

// The recipe an admin edits, whatever its visibility; null when unknown.
export async function getRecipeForAdminEdit(id: string) {
  return prisma.generatedRecipe.findUnique({ where: { id }, select: { id: true, title: true, recipe: true } });
}
