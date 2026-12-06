// One-off maintenance script: rewrites ingredient amounts stored before
// extraction split them ("2 tbsp" with unit null) into a numeric quantity and
// a separate unit (2, "tbsp"), using the same parser as new extractions
// (apps/web/lib/parse-quantity.ts). The original wording stays in `said`
// when the recipe has it; unreadable amounts ("to taste") are left alone.
//
// Touches the recipe JSON in GeneratedRecipe.recipe and SavedRecipe.recipe.
// Dry run by default — prints what would change and writes nothing:
//   pnpm exec tsx scripts/backfill-ingredient-units.ts
// Then, to write (each row in its own update; safe to re-run):
//   pnpm exec tsx scripts/backfill-ingredient-units.ts --apply
// Point DATABASE_URL at the database to change (default: local dev).

import { prisma, Prisma } from "@project/db";
import { splitQuantityUnit } from "../apps/web/lib/parse-quantity";

const APPLY = process.argv.includes("--apply");
const BATCH = 100;

type Ingredient = Record<string, unknown> & { quantity?: unknown; unit?: unknown };

// The recipe with split amounts, and how many ingredients changed.
function rewrite(recipe: unknown): { recipe: unknown; changed: number; samples: string[] } {
  if (!recipe || typeof recipe !== "object" || !Array.isArray((recipe as { ingredients?: unknown }).ingredients)) {
    return { recipe, changed: 0, samples: [] };
  }
  let changed = 0;
  const samples: string[] = [];
  const ingredients = ((recipe as { ingredients: unknown[] }).ingredients).map((item) => {
    if (!item || typeof item !== "object") return item; // plain-text ingredients are parsed on read
    const ingredient = item as Ingredient;
    const quantity = typeof ingredient.quantity === "string" || typeof ingredient.quantity === "number" ? ingredient.quantity : null;
    const unit = typeof ingredient.unit === "string" ? ingredient.unit : null;
    const next = splitQuantityUnit(quantity, unit);
    if (next.quantity === quantity && next.unit === unit) return item;
    changed += 1;
    if (samples.length < 3) samples.push(`${JSON.stringify([quantity, unit])} -> ${JSON.stringify([next.quantity, next.unit])}`);
    return {
      ...ingredient,
      quantity: next.quantity,
      unit: next.unit,
      // Keep the original wording once, if the recipe did not already have it.
      said: typeof ingredient.said === "string" && ingredient.said ? ingredient.said : (typeof quantity === "string" ? quantity : ingredient.said ?? null),
    };
  });
  return { recipe: { ...(recipe as object), ingredients }, changed, samples };
}

async function backfill(table: "generatedRecipe" | "savedRecipe") {
  let cursor: string | undefined;
  let rows = 0;
  let ingredients = 0;
  for (;;) {
    const batch: Array<{ id: string; recipe: unknown }> =
      table === "generatedRecipe"
        ? await prisma.generatedRecipe.findMany({ select: { id: true, recipe: true }, orderBy: { id: "asc" }, take: BATCH, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) })
        : await prisma.savedRecipe.findMany({ select: { id: true, recipe: true }, orderBy: { id: "asc" }, take: BATCH, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    if (batch.length === 0) break;
    for (const row of batch) {
      cursor = row.id;
      const result = rewrite(row.recipe);
      if (result.changed === 0) continue;
      rows += 1;
      ingredients += result.changed;
      console.log(`${table} ${row.id}: ${result.changed} ingredient(s), e.g. ${result.samples.join("; ")}`);
      if (APPLY) {
        const data = { recipe: result.recipe as Prisma.InputJsonValue };
        if (table === "generatedRecipe") await prisma.generatedRecipe.update({ where: { id: row.id }, data });
        else await prisma.savedRecipe.update({ where: { id: row.id }, data });
      }
    }
  }
  console.log(`${table}: ${rows} row(s), ${ingredients} ingredient(s) ${APPLY ? "updated" : "would change"}.`);
}

async function main() {
  console.log(APPLY ? "Applying changes." : "Dry run: nothing will be written. Pass --apply to write.");
  await backfill("generatedRecipe");
  await backfill("savedRecipe");
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await prisma.$disconnect();
  process.exit(1);
});
