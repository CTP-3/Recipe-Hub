// Cookbooks: owner-scoped folders for saved recipes, each with an icon key.
// Every function takes the current user's id and only ever touches that
// user's rows; a cookbook or bookmark belonging to someone else behaves
// exactly like one that does not exist (callers turn null/false into 404).
// See docs/specs/recipes/cookbooks.md.
import { prisma } from "@project/db";
import { z } from "zod";

// The icon keys a cookbook may use; "book" is the default. The database has
// the same list as a CHECK constraint.
export const COOKBOOK_ICONS = [
  "book", "utensils", "soup", "leaf", "cake", "flame", "quick", "heart",
  "pancakes", "apple", "carrot", "bread", "fish", "egg", "pizza", "coffee",
] as const;
export type CookbookIcon = (typeof COOKBOOK_ICONS)[number];

// A cookbook name: trimmed, 1-60 characters.
export const cookbookNameSchema = z.string().trim().min(1).max(60);
export const cookbookIconSchema = z.enum(COOKBOOK_ICONS);

export const cookbookCreateSchema = z
  .object({ name: cookbookNameSchema, icon: cookbookIconSchema.optional() })
  .strict();
export const cookbookUpdateSchema = z
  .object({ name: cookbookNameSchema.optional(), icon: cookbookIconSchema.optional() })
  .strict()
  .refine((value) => value.name !== undefined || value.icon !== undefined);

// Prisma's unique-constraint error code (a cookbook with this name exists).
function isUniqueConstraintError(error: unknown): boolean {
  return error !== null && typeof error === "object" && "code" in error && error.code === "P2002";
}

// A stored icon, or "book" when it is null or no longer allowed.
export function cookbookIcon(icon: string | null | undefined): CookbookIcon {
  return (COOKBOOK_ICONS as readonly string[]).includes(icon ?? "") ? (icon as CookbookIcon) : "book";
}

const summarySelect = {
  id: true,
  name: true,
  icon: true,
  createdAt: true,
  _count: { select: { savedRecipes: true } },
} as const;

function present({ _count, icon, ...cookbook }: { id: string; name: string; icon: string | null; createdAt: Date; _count: { savedRecipes: number } }) {
  return { ...cookbook, icon: cookbookIcon(icon), recipeCount: _count.savedRecipes };
}

// The user's cookbooks, oldest first, each with how many saved recipes it holds.
export async function listCookbooksForUser(userId: string) {
  const cookbooks = await prisma.cookbook.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: summarySelect,
  });
  return cookbooks.map(present);
}

// One of the user's cookbooks with its recipes in page order (oldest saved
// first), or null if it is not theirs.
export async function getCookbookForUser(userId: string, cookbookId: string) {
  const cookbook = await prisma.cookbook.findFirst({
    where: { id: cookbookId, userId },
    select: {
      ...summarySelect,
      savedRecipes: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          title: true,
          recipe: true,
          generatedRecipe: { select: { id: true, recipe: true, coverImageKey: true, updatedAt: true } },
        },
      },
    },
  });
  if (!cookbook) return null;
  const { savedRecipes, ...rest } = cookbook;
  return { ...present(rest), savedRecipes };
}

// Creates a cookbook. Returns "duplicate" when the user already has one with
// this name, so the route can answer 409 instead of creating a second.
export async function createCookbookForUser(userId: string, input: { name: string; icon?: CookbookIcon }) {
  try {
    const created = await prisma.cookbook.create({
      data: { userId, name: input.name, icon: input.icon ?? "book" },
      select: summarySelect,
    });
    return present(created);
  } catch (error) {
    if (isUniqueConstraintError(error)) return "duplicate" as const;
    throw error;
  }
}

// Renames a cookbook or changes its icon. null if it is not theirs;
// "duplicate" if the new name is taken.
export async function updateCookbookForUser(
  userId: string,
  cookbookId: string,
  patch: { name?: string; icon?: CookbookIcon },
) {
  try {
    const { count } = await prisma.cookbook.updateMany({ where: { id: cookbookId, userId }, data: patch });
    if (count === 0) return null;
  } catch (error) {
    if (isUniqueConstraintError(error)) return "duplicate" as const;
    throw error;
  }
  const updated = await prisma.cookbook.findFirst({ where: { id: cookbookId, userId }, select: summarySelect });
  return updated ? present(updated) : null;
}

// Deletes one of the user's cookbooks. Its recipes stay saved (the foreign
// key is ON DELETE SET NULL). False if it is not theirs.
export async function deleteCookbookForUser(userId: string, cookbookId: string) {
  const result = await prisma.cookbook.deleteMany({ where: { id: cookbookId, userId } });
  return result.count > 0;
}

// Puts one of the user's saved recipes into one of their cookbooks, or takes
// it out of any cookbook when cookbookId is null. null when either the
// bookmark or the cookbook is missing or belongs to someone else.
export async function moveSavedRecipeToCookbook(userId: string, savedRecipeId: string, cookbookId: string | null) {
  return prisma.$transaction(async (transaction) => {
    if (cookbookId !== null) {
      const cookbook = await transaction.cookbook.findFirst({ where: { id: cookbookId, userId }, select: { id: true } });
      if (!cookbook) return null;
    }
    const moved = await transaction.savedRecipe.updateMany({
      where: { id: savedRecipeId, userId },
      data: { cookbookId },
    });
    if (moved.count === 0) return null;
    return { id: savedRecipeId, cookbookId };
  });
}
