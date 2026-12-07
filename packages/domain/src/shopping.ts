// Shopping lists: one per user and recipe. Validation and owner-scoped
// queries. Every query takes the current user's id and only touches that
// user's lists and items; someone else's list or item behaves exactly like
// one that does not exist (callers turn null/false into 404).
// See docs/specs/recipes/shopping-list.md.
import { prisma } from "@project/db";
import { z } from "zod";

export const SHOPPING_LIMITS = {
  name: 120,
  unit: 24,
  itemsPerList: 100,
  quantity: 100_000,
  servings: 48,
} as const;

// NFKC, control/format characters removed, whitespace collapsed, trimmed.
export function cleanShoppingText(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Cleaned text of 1..max characters (raw input capped at 4x to bound work).
const text = (max: number) =>
  z.string().max(max * 4).transform(cleanShoppingText).pipe(z.string().min(1).max(max));

// A positive, finite amount, or null for "no amount".
export const shoppingQuantitySchema = z
  .number()
  .finite()
  .positive()
  .max(SHOPPING_LIMITS.quantity)
  .nullable();

// A unit, or null; blank units become null.
const unitSchema = z
  .string()
  .max(SHOPPING_LIMITS.unit * 4)
  .transform(cleanShoppingText)
  .pipe(z.string().max(SHOPPING_LIMITS.unit))
  .nullable()
  .transform((value) => value || null);

// One item: typed into "Add an item" or built from a recipe ingredient.
export const shoppingItemInputSchema = z
  .object({ name: text(SHOPPING_LIMITS.name), quantity: shoppingQuantitySchema, unit: unitSchema })
  .strict();
export type ShoppingItemInput = z.infer<typeof shoppingItemInputSchema>;
export const shoppingItemsSchema = z.array(shoppingItemInputSchema).max(SHOPPING_LIMITS.itemsPerList);

// "Add to list" / "Create list": a recipe and the servings to shop for.
export const shoppingListCreateSchema = z
  .object({
    recipeId: z.string().min(1).max(64),
    servings: z.number().int().min(1).max(SHOPPING_LIMITS.servings),
  })
  .strict();

export const shoppingPatchSchema = z
  .object({ checked: z.boolean().optional(), quantity: shoppingQuantitySchema.optional() })
  .strict()
  .refine((value) => value.checked !== undefined || value.quantity !== undefined);

export const shoppingIdSchema = z.string().min(1).max(64);

const itemSelect = { id: true, name: true, quantity: true, unit: true, checked: true, createdAt: true } as const;

function presentItem(item: {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  checked: boolean;
  createdAt: Date;
}) {
  return { ...item, createdAt: item.createdAt.toISOString() };
}
export type ShoppingItemView = ReturnType<typeof presentItem>;

// The recipe's own servings ("4", 4, "4-6" -> 4), or null when it gives none.
function recipeServings(recipe: unknown): number | null {
  const value = recipe && typeof recipe === "object" ? (recipe as { servings?: unknown }).servings : null;
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
  const match = typeof value === "string" ? value.match(/\d+/) : null;
  const number = match ? Number(match[0]) : 0;
  return number > 0 ? number : null;
}

const listSelect = {
  id: true,
  recipeId: true,
  servings: true,
  createdAt: true,
  recipe: { select: { title: true, recipe: true } },
  _count: { select: { items: true } },
} as const;

function presentList(list: {
  id: string;
  recipeId: string;
  servings: number;
  createdAt: Date;
  recipe: { title: string; recipe: unknown };
  _count: { items: number };
}) {
  return {
    id: list.id,
    recipeId: list.recipeId,
    title: list.recipe.title,
    servings: list.servings,
    // Null when the recipe states no servings: `servings` then counts batches.
    recipeServings: recipeServings(list.recipe.recipe),
    itemCount: list._count.items,
    createdAt: list.createdAt.toISOString(),
  };
}
export type ShoppingListView = ReturnType<typeof presentList>;

// The user's lists, newest first.
export async function listShoppingLists(userId: string): Promise<ShoppingListView[]> {
  const lists = await prisma.shoppingList.findMany({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: listSelect,
  });
  return lists.map(presentList);
}

// One of the user's lists with its items (unchecked first, oldest first), or
// null.
export async function getShoppingList(userId: string, id: string) {
  const list = await prisma.shoppingList.findFirst({ where: { id, userId }, select: listSelect });
  if (!list) return null;
  const items = await prisma.shoppingListItem.findMany({
    where: { listId: id },
    orderBy: [{ checked: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: itemSelect,
  });
  return { list: presentList(list), items: items.map(presentItem) };
}

// Creates the user's list for this recipe, or replaces an existing one's
// servings and items, in one transaction. The caller checks the user may
// read the recipe and builds `items` from it at `servings`.
export async function upsertRecipeShoppingList(
  userId: string,
  recipeId: string,
  servings: number,
  items: ShoppingItemInput[],
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.shoppingList.findUnique({
      where: { userId_recipeId: { userId, recipeId } },
      select: { id: true },
    });
    const list = existing
      ? await tx.shoppingList.update({ where: { id: existing.id }, data: { servings }, select: { id: true } })
      : await tx.shoppingList.create({ data: { userId, recipeId, servings }, select: { id: true } });
    await tx.shoppingListItem.deleteMany({ where: { listId: list.id } });
    const base = Date.now();
    await tx.shoppingListItem.createMany({
      // Spaced by a millisecond so the recipe's order is kept.
      data: items.map((item, index) => ({ listId: list.id, ...item, createdAt: new Date(base + index) })),
    });
    const full = await tx.shoppingList.findUniqueOrThrow({ where: { id: list.id }, select: listSelect });
    return { list: presentList(full), created: !existing };
  });
}

// Adds one typed item to one of the user's lists; null if the list is not
// theirs.
export async function addShoppingListItem(userId: string, listId: string, input: ShoppingItemInput) {
  const list = await prisma.shoppingList.findFirst({ where: { id: listId, userId }, select: { id: true } });
  if (!list) return null;
  const count = await prisma.shoppingListItem.count({ where: { listId } });
  if (count >= SHOPPING_LIMITS.itemsPerList) return "FULL" as const;
  const item = await prisma.shoppingListItem.create({ data: { listId, ...input }, select: itemSelect });
  return presentItem(item);
}

// Checks/unchecks or sets the quantity of one of the user's items; null if
// the item is not theirs or does not exist.
export async function updateShoppingItem(
  userId: string,
  id: string,
  patch: { checked?: boolean; quantity?: number | null },
): Promise<ShoppingItemView | null> {
  const { count } = await prisma.shoppingListItem.updateMany({ where: { id, list: { userId } }, data: patch });
  if (count === 0) return null;
  const item = await prisma.shoppingListItem.findFirst({ where: { id, list: { userId } }, select: itemSelect });
  return item ? presentItem(item) : null;
}

// Deletes one of the user's items; false if it is not theirs or missing.
export async function deleteShoppingItem(userId: string, id: string): Promise<boolean> {
  const { count } = await prisma.shoppingListItem.deleteMany({ where: { id, list: { userId } } });
  return count > 0;
}

// Deletes the checked items of one of the user's lists; null if the list is
// not theirs, else how many were removed.
export async function clearCheckedShoppingItems(userId: string, listId: string): Promise<number | null> {
  const list = await prisma.shoppingList.findFirst({ where: { id: listId, userId }, select: { id: true } });
  if (!list) return null;
  const { count } = await prisma.shoppingListItem.deleteMany({ where: { listId, checked: true } });
  return count;
}

// Deletes one of the user's lists and its items; false if not theirs.
export async function deleteShoppingList(userId: string, id: string): Promise<boolean> {
  const { count } = await prisma.shoppingList.deleteMany({ where: { id, userId } });
  return count > 0;
}
