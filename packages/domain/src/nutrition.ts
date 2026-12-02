import { Prisma, prisma } from "@project/db";
import { z } from "zod";

export const nutritionSearchSchema = z.object({
  name: z.string().trim().min(2).max(160),
});

export const nutritionConfirmSchema = z.object({
  name: z.string().trim().min(2).max(160),
  fdcId: z.number().int().positive(),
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

export async function findNutritionReference(fdcId: number) {
  return prisma.nutritionReference.findUnique({ where: { fdcId } });
}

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
