// USDA nutrition lookups: validation, ingredient-name cleaning, the user's
// saved ingredient -> USDA record choices (NutritionMapping, per user), and
// the shared cache of USDA records (NutritionReference). The USDA API itself
// is only called by the Python service. See docs/specs/recipes/nutrition-lookup.md.
import { Prisma, prisma } from "@project/db";
import { z } from "zod";

// Letters (any language), digits, spaces and light punctuation are kept;
// anything else (control characters, markup, quotes, braces) becomes a space.
const DISALLOWED_NAME_CHARS = /[^\p{L}\p{N}\s\-',&()/%.]/gu;
const CONTROL_CHARS = /\p{C}/gu;

// Sanitizes ingredient text before it is used for a lookup: Unicode NFKC,
// control characters and disallowed symbols removed, whitespace collapsed.
// Returns null unless 2-160 characters remain and at least one is a letter.
// The Python service applies the same rules (clean_ingredient_name).
export function cleanIngredientName(raw: string): string | null {
  const text = raw
    .normalize("NFKC")
    .replace(CONTROL_CHARS, "")
    .replace(DISALLOWED_NAME_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length < 2 || text.length > 160 || !/\p{L}/u.test(text)) return null;
  return text;
}

// An ingredient name from a request: cleaned, or rejected.
const ingredientNameSchema = z
  .string()
  .max(400)
  .transform((value, context) => {
    const cleaned = cleanIngredientName(value);
    if (cleaned === null) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid ingredient name." });
      return z.NEVER;
    }
    return cleaned;
  });

export const nutritionSearchSchema = z.object({
  name: ingredientNameSchema,
});

export const nutritionConfirmSchema = z.object({
  name: ingredientNameSchema,
  fdcId: z.number().int().positive(),
});

// A whole recipe's ingredient names (at most 40), for the nutrition summary.
export const nutritionRecipeSchema = z.object({
  names: z.array(z.string().max(400)).min(1).max(40),
});

export const nutritionCandidateSchema = z.object({
  fdcId: z.number().int().positive(),
  description: z.string().min(1),
  dataType: z.string().nullable(),
});

export const nutritionCandidatesResponseSchema = z.object({
  results: z.array(nutritionCandidateSchema),
});

export const nutritionFoodSchema = z.object({
  fdcId: z.number().int().positive(),
  description: z.string().min(1),
  dataType: z.string().nullable(),
  nutrients: z.array(
    z.object({
      nutrientId: z.number().int().nullable(),
      name: z.string().min(1),
      amount: z.number().finite(),
      unit: z.string().nullable(),
    }),
  ),
  portions: z.array(z.unknown()),
  basisQuantity: z.number().positive().nullable(),
  basisUnit: z.string().nullable(),
  servingSize: z.number().positive().nullable(),
  servingSizeUnit: z.string().nullable(),
  sourceRelease: z.string().nullable(),
});

export type NutritionFood = z.infer<typeof nutritionFoodSchema>;

// The key for a user's saved choice: lower-cased, single-spaced.
export function normalizeIngredientName(name: string): string {
  return name
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .trim()
    .replace(/\s+/g, " ");
}

/** Look up the user's saved choice, then records cached by any user. */
export async function findNutritionMatch(userId: string, name: string) {
  const normalizedName = normalizeIngredientName(name);
  const mapping = await prisma.nutritionMapping.findUnique({
    where: {
      userId_normalizedName: { userId, normalizedName },
    },
    include: { nutritionReference: true },
  });

  if (mapping) {
    return { type: "mapped" as const, reference: mapping.nutritionReference };
  }

  const candidates = await prisma.nutritionReference.findMany({
    where: {
      description: {
        contains: normalizedName,
        mode: "insensitive",
      },
    },
    orderBy: { description: "asc" },
    take: 8,
  });

  return { type: "catalog" as const, candidates };
}

// The cached USDA record with this FDC id, or null.
export async function findNutritionReference(fdcId: number) {
  return prisma.nutritionReference.findUnique({ where: { fdcId } });
}

// Saves the user's choice of an already-cached record for this ingredient.
export async function linkExistingNutrition(
  userId: string,
  name: string,
  fdcId: number,
) {
  const normalizedName = normalizeIngredientName(name);

  return prisma.$transaction(async (tx) => {
    const reference = await tx.nutritionReference.findUnique({ where: { fdcId } });
    if (!reference) return null;

    const mapping = await tx.nutritionMapping.upsert({
      where: { userId_normalizedName: { userId, normalizedName } },
      create: {
        userId,
        normalizedName,
        nutritionReferenceId: reference.id,
      },
      update: { nutritionReferenceId: reference.id },
    });

    return { reference, mapping };
  });
}

// Caches a USDA record (without linking it to any user). Used when the
// recipe summary auto-picks USDA's best match: the record is shared, but it
// becomes the user's choice only when they confirm it.
export async function cacheNutritionReference(food: NutritionFood) {
  const data = {
    description: food.description,
    dataType: food.dataType,
    nutrients: food.nutrients as Prisma.InputJsonValue,
    portions: food.portions as Prisma.InputJsonValue,
    basisQuantity: food.basisQuantity,
    basisUnit: food.basisUnit,
    servingSize: food.servingSize,
    servingSizeUnit: food.servingSizeUnit,
    sourceRelease: food.sourceRelease,
  };
  return prisma.nutritionReference.upsert({
    where: { fdcId: food.fdcId },
    create: { fdcId: food.fdcId, source: "USDA", ...data },
    update: { ...data, fetchedAt: new Date() },
  });
}

// Saves a freshly fetched USDA record and the user's choice of it.
export async function saveNutritionSelection(
  userId: string,
  name: string,
  food: NutritionFood,
) {
  const normalizedName = normalizeIngredientName(name);

  return prisma.$transaction(async (tx) => {
    const reference = await tx.nutritionReference.upsert({
      where: { fdcId: food.fdcId },
      create: {
        fdcId: food.fdcId,
        description: food.description,
        dataType: food.dataType,
        nutrients: food.nutrients as Prisma.InputJsonValue,
        portions: food.portions as Prisma.InputJsonValue,
        basisQuantity: food.basisQuantity,
        basisUnit: food.basisUnit,
        servingSize: food.servingSize,
        servingSizeUnit: food.servingSizeUnit,
        source: "USDA",
        sourceRelease: food.sourceRelease,
      },
      update: {
        description: food.description,
        dataType: food.dataType,
        nutrients: food.nutrients as Prisma.InputJsonValue,
        portions: food.portions as Prisma.InputJsonValue,
        basisQuantity: food.basisQuantity,
        basisUnit: food.basisUnit,
        servingSize: food.servingSize,
        servingSizeUnit: food.servingSizeUnit,
        sourceRelease: food.sourceRelease,
        fetchedAt: new Date(),
      },
    });

    const mapping = await tx.nutritionMapping.upsert({
      where: { userId_normalizedName: { userId, normalizedName } },
      create: {
        userId,
        normalizedName,
        nutritionReferenceId: reference.id,
      },
      update: { nutritionReferenceId: reference.id },
    });

    return { reference, mapping };
  });
}
