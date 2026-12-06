// Shopping list: validation, name/unit normalization, merging, and
// owner-scoped queries. Every query takes the current user's id and only
// touches that user's rows; someone else's item behaves exactly like one that
// does not exist (callers turn null/false into 404).
//
// Rows merge when their normalized name AND unit match: quantities add up and
// each contributing recipe is kept as a ShoppingItemSource. Different units
// stay separate rows (no unit conversion). Items without a quantity merge
// into one row without a number. See docs/specs/recipes/shopping-list.md.
import { prisma } from "@project/db";
import { z } from "zod";

export const SHOPPING_LIMITS = {
  name: 120,
  unit: 24,
  recipeKey: 100,
  recipeTitle: 200,
  itemsPerAdd: 100,
  quantity: 100_000,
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

export const shoppingAddSchema = z.object({
  recipe: z.object({
    key: text(SHOPPING_LIMITS.recipeKey),
    title: text(SHOPPING_LIMITS.recipeTitle),
  }),
  items: z
    .array(z.object({ name: text(SHOPPING_LIMITS.name), quantity: shoppingQuantitySchema, unit: unitSchema }))
    .min(1)
    .max(SHOPPING_LIMITS.itemsPerAdd),
});
export type ShoppingAddInput = z.infer<typeof shoppingAddSchema>;

// One item typed into "Add an item" (already split into amount/unit/name).
export const shoppingManualSchema = z
  .object({ name: text(SHOPPING_LIMITS.name), quantity: shoppingQuantitySchema, unit: unitSchema })
  .strict();
export type ShoppingManualInput = z.infer<typeof shoppingManualSchema>;

// Sources added by hand use this recipe-key prefix; they count toward the
// amount but are not shown as a recipe.
export const MANUAL_SOURCE_PREFIX = "manual:";

export const shoppingPatchSchema = z
  .object({ checked: z.boolean().optional(), quantity: shoppingQuantitySchema.optional() })
  .strict()
  .refine((value) => value.checked !== undefined || value.quantity !== undefined);

export const shoppingItemIdSchema = z.string().min(1).max(64);

// Words whose trailing "s" is not a plural.
const KEEP_AS_IS = new Set([
  "asparagus", "bass", "citrus", "couscous", "cress", "grits", "hibiscus", "hummus", "lemongrass",
  "molasses", "octopus", "swiss", "watercress", "series", "species",
]);
const IRREGULAR: Record<string, string> = {
  leaves: "leaf", halves: "half", loaves: "loaf", knives: "knife", pies: "pie", cookies: "cookie",
  chilies: "chili", chillies: "chilli", brownies: "brownie", calories: "calorie", geese: "goose",
  teeth: "tooth", mice: "mouse",
};

// "cloves" -> "clove", "tomatoes" -> "tomato", "berries" -> "berry".
export function singularize(word: string): string {
  if (IRREGULAR[word]) return IRREGULAR[word];
  if (word.length <= 3 || KEEP_AS_IS.has(word)) return word;
  if (/[^aeiou]ies$/.test(word)) return `${word.slice(0, -3)}y`;
  if (/[^aeiou]oes$/.test(word)) return word.slice(0, -2);
  if (/(ches|shes|sses|xes|zes)$/.test(word)) return word.slice(0, -2);
  if (/(ss|us|is)$/.test(word)) return word;
  return word.endsWith("s") ? word.slice(0, -1) : word;
}

// Merge key for a name: lowercase, punctuation removed, every word singular.
// "Garlic Cloves" and "garlic clove" both become "garlic clove".
export function normalizeShoppingName(name: string): string {
  return cleanShoppingText(name)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map(singularize)
    .join(" ");
}

const UNIT_ALIASES: Record<string, string> = {
  tablespoon: "tbsp", tbsp: "tbsp", tbs: "tbsp", tbl: "tbsp", tbls: "tbsp",
  teaspoon: "tsp", tsp: "tsp",
  cup: "cup", c: "cup",
  gram: "g", g: "g", gr: "g", grm: "g",
  kilogram: "kg", kg: "kg", kilo: "kg",
  milligram: "mg", mg: "mg",
  milliliter: "ml", millilitre: "ml", ml: "ml",
  liter: "l", litre: "l", l: "l",
  ounce: "oz", oz: "oz",
  pound: "lb", lb: "lb", lbs: "lb",
  "fluid ounce": "fl oz", "fl oz": "fl oz", fl_oz: "fl oz",
  pint: "pint", pt: "pint", quart: "quart", qt: "quart",
};

// Merge key for a unit: "Tablespoons" -> "tbsp", "cloves" -> "clove";
// null/blank -> null.
export function normalizeShoppingUnit(unit: string | null | undefined): string | null {
  const plain = cleanShoppingText(unit ?? "").toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
  if (!plain) return null;
  if (UNIT_ALIASES[plain]) return UNIT_ALIASES[plain];
  const single = plain.split(" ").map(singularize).join(" ");
  return UNIT_ALIASES[single] ?? single;
}

// Adds quantities; null (no amount) adds nothing. All null stays null.
export function sumQuantities(values: Array<number | null>): number | null {
  const numbers = values.filter((value): value is number => value !== null);
  if (!numbers.length) return null;
  return Math.round(numbers.reduce((total, value) => total + value, 0) * 1e6) / 1e6;
}

export type MergedShoppingRow = {
  name: string;
  normalizedName: string;
  unit: string | null;
  unitKey: string;
  quantity: number | null;
};

// Merges one batch of inputs by normalized name + unit. The first spelling of
// a name is kept for display. An item without a quantity has no unit either,
// so every "salt" without an amount lands on one row.
export function mergeShoppingInputs(
  items: Array<{ name: string; quantity: number | null; unit: string | null }>,
): MergedShoppingRow[] {
  const rows = new Map<string, MergedShoppingRow>();
  for (const item of items) {
    const normalizedName = normalizeShoppingName(item.name);
    if (!normalizedName) continue;
    const unit = item.quantity === null ? null : normalizeShoppingUnit(item.unit);
    const unitKey = unit ?? "";
    const key = `${normalizedName}\u0000${unitKey}`;
    const existing = rows.get(key);
    if (existing) existing.quantity = sumQuantities([existing.quantity, item.quantity]);
    else rows.set(key, { name: cleanShoppingText(item.name), normalizedName, unit, unitKey, quantity: item.quantity });
  }
  return [...rows.values()];
}

const itemSelect = {
  id: true,
  name: true,
  quantity: true,
  unit: true,
  checked: true,
  createdAt: true,
  sources: { select: { recipeKey: true, recipeTitle: true }, orderBy: { createdAt: "asc" } },
} as const;

type ItemRow = {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  checked: boolean;
  createdAt: Date;
  sources: Array<{ recipeKey: string; recipeTitle: string }>;
};

// The item as the client sees it: recipes are the distinct contributing
// recipe titles (items added by hand contribute none).
function present(item: ItemRow) {
  return {
    id: item.id,
    name: item.name,
    quantity: item.quantity,
    unit: item.unit,
    checked: item.checked,
    createdAt: item.createdAt.toISOString(),
    recipes: [
      ...new Set(
        item.sources
          .filter((source) => !source.recipeKey.startsWith(MANUAL_SOURCE_PREFIX))
          .map((source) => source.recipeTitle),
      ),
    ],
  };
}
export type ShoppingItemView = ReturnType<typeof present>;

// The user's list: unchecked first, then checked; oldest first within each.
export async function listShoppingItems(userId: string): Promise<ShoppingItemView[]> {
  const items = await prisma.shoppingItem.findMany({
    where: { userId },
    orderBy: [{ checked: "asc" }, { createdAt: "asc" }],
    select: itemSelect,
  });
  return items.map(present);
}

// Adds a recipe's ingredients. Re-adding the same recipe (same key) replaces
// its earlier contribution instead of adding on top, so there are never
// duplicates. Touched rows are unchecked (there is something to buy again)
// and their quantity is recomputed from their sources, which overwrites a
// manual edit. Rows left with no source are removed. One transaction.
export async function addRecipeToShoppingList(userId: string, input: ShoppingAddInput) {
  const rows = mergeShoppingInputs(input.items);
  const { key, title } = input.recipe;
  return prisma.$transaction(async (tx) => {
    const previous = await tx.shoppingItemSource.findMany({
      where: { recipeKey: key, item: { userId } },
      select: { id: true, itemId: true },
    });
    await tx.shoppingItemSource.deleteMany({ where: { id: { in: previous.map((source) => source.id) } } });
    const touched = new Set(previous.map((source) => source.itemId));

    for (const row of rows) {
      const item = await tx.shoppingItem.upsert({
        where: {
          userId_normalizedName_unitKey: { userId, normalizedName: row.normalizedName, unitKey: row.unitKey },
        },
        create: {
          userId,
          name: row.name,
          normalizedName: row.normalizedName,
          unit: row.unit,
          unitKey: row.unitKey,
          quantity: row.quantity,
        },
        update: { checked: false },
        select: { id: true },
      });
      await tx.shoppingItemSource.create({
        data: { itemId: item.id, recipeKey: key, recipeTitle: title, quantity: row.quantity },
      });
      touched.add(item.id);
    }

    for (const id of touched) {
      const sources = await tx.shoppingItemSource.findMany({ where: { itemId: id }, select: { quantity: true } });
      if (sources.length === 0) {
        await tx.shoppingItem.delete({ where: { id } });
      } else {
        await tx.shoppingItem.update({
          where: { id },
          data: { quantity: sumQuantities(sources.map((source) => source.quantity)) },
        });
      }
    }
    return { count: rows.length, updated: previous.length > 0 };
  });
}

// Adds one item typed by the user. It merges into an existing row with the
// same name and unit (adding its amount and unchecking it) or starts a new
// row. Stored as its own source so later recipe re-adds keep it counted.
export async function addManualShoppingItem(userId: string, input: ShoppingManualInput) {
  const [row] = mergeShoppingInputs([input]);
  if (!row) return null;
  const item = await prisma.$transaction(async (tx) => {
    const { id } = await tx.shoppingItem.upsert({
      where: { userId_normalizedName_unitKey: { userId, normalizedName: row.normalizedName, unitKey: row.unitKey } },
      create: {
        userId,
        name: row.name,
        normalizedName: row.normalizedName,
        unit: row.unit,
        unitKey: row.unitKey,
        quantity: row.quantity,
      },
      update: { checked: false },
      select: { id: true },
    });
    await tx.shoppingItemSource.create({
      data: {
        itemId: id,
        recipeKey: `${MANUAL_SOURCE_PREFIX}${crypto.randomUUID()}`,
        recipeTitle: "Added by you",
        quantity: row.quantity,
      },
    });
    const sources = await tx.shoppingItemSource.findMany({ where: { itemId: id }, select: { quantity: true } });
    return tx.shoppingItem.update({
      where: { id },
      data: { quantity: sumQuantities(sources.map((source) => source.quantity)) },
      select: itemSelect,
    });
  });
  return present(item);
}

// Checks/unchecks or sets the quantity of one of the user's items; null if
// the item is not theirs or does not exist.
export async function updateShoppingItem(
  userId: string,
  id: string,
  patch: { checked?: boolean; quantity?: number | null },
): Promise<ShoppingItemView | null> {
  const { count } = await prisma.shoppingItem.updateMany({ where: { id, userId }, data: patch });
  if (count === 0) return null;
  const item = await prisma.shoppingItem.findFirst({ where: { id, userId }, select: itemSelect });
  return item ? present(item) : null;
}

// Deletes one of the user's items; false if it is not theirs or missing.
export async function deleteShoppingItem(userId: string, id: string): Promise<boolean> {
  const { count } = await prisma.shoppingItem.deleteMany({ where: { id, userId } });
  return count > 0;
}

// Deletes all of the user's checked items; returns how many.
export async function clearCheckedShoppingItems(userId: string): Promise<number> {
  const { count } = await prisma.shoppingItem.deleteMany({ where: { userId, checked: true } });
  return count;
}
