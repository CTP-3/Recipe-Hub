// The signed-in user's own account: profile name and preferences (Settings),
// and deleting the account with everything in it. Every function takes the
// current user's id and touches only that user's rows.
import { prisma } from "@project/db";
import { z } from "zod";

export const UNITS = ["us", "metric"] as const;

export const accountSettingsSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    units: z.enum(UNITS).optional(),
    defaultServings: z.number().int().min(1).max(48).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
export type AccountSettingsPatch = z.infer<typeof accountSettingsSchema>;

const settingsSelect = { name: true, email: true, image: true, units: true, defaultServings: true } as const;

// Name, email, avatar and preferences; null if the user no longer exists.
export async function getAccountSettings(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: settingsSelect });
  if (!user) return null;
  return { ...user, units: user.units === "metric" ? ("metric" as const) : ("us" as const) };
}

// Changes the name or a preference.
export async function updateAccountSettings(userId: string, patch: AccountSettingsPatch) {
  const { count } = await prisma.user.updateMany({ where: { id: userId }, data: patch });
  return count > 0 ? getAccountSettings(userId) : null;
}

// Deletes the user and all their data in one transaction: recipes they made
// (with the jobs behind them), bookmarks, cookbooks, shopping lists, sessions
// and sign-in links (the last five cascade from the user). Returns the blob
// keys (cover images, uploads) for the caller to delete from storage.
export async function deleteAccount(userId: string) {
  return prisma.$transaction(async (tx) => {
    const recipes = await tx.generatedRecipe.findMany({
      where: { ownerId: userId },
      select: { coverImageKey: true, videoSourceId: true },
    });
    // Jobs they started, unless the recipe from it belongs to someone else
    // (a shared video row); those just forget who asked.
    const sources = await tx.videoSource.findMany({
      where: {
        OR: [
          { id: { in: recipes.map((recipe) => recipe.videoSourceId) } },
          {
            requestedById: userId,
            OR: [{ generatedRecipe: { is: null } }, { generatedRecipe: { is: { ownerId: null } } }],
          },
        ],
      },
      select: { id: true, uploadBlobKey: true },
    });
    await tx.videoSource.updateMany({ where: { requestedById: userId }, data: { requestedById: null } });
    // Deleting the job deletes its recipe (ON DELETE CASCADE).
    await tx.videoSource.deleteMany({ where: { id: { in: sources.map((source) => source.id) } } });
    const { count } = await tx.user.deleteMany({ where: { id: userId } });
    const blobs = [
      ...recipes.map((recipe) => recipe.coverImageKey),
      ...sources.map((source) => source.uploadBlobKey),
    ].filter((key): key is string => Boolean(key));
    return count > 0 ? { blobs } : null;
  });
}
