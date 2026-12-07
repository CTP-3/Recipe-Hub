// The migration to per-recipe lists on PGlite: old recipe shares become items
// on that user's list for that recipe (checked state and amounts kept),
// hand-typed items and shares from deleted recipes are dropped, and the old
// tables are gone. Rebuilds the old tables first, then reruns the migration.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

let prisma: typeof import("@project/db").prisma;
const migration = (name: string) =>
  readFileSync(join(__dirname, "../packages/db/prisma/migrations", name), "utf8");

// Runs a file of statements one at a time.
async function run(sql: string) {
  const statements = sql
    .split(/;\s*$/m)
    .map((statement) => statement.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);
  for (const statement of statements) await prisma.$executeRawUnsafe(statement);
}

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  prisma = (await import("@project/db")).prisma;
}, 30_000);

describe("shopping lists migration", () => {
  it("moves recipe shares into per-recipe lists and drops the rest", async () => {
    await prisma.user.create({ data: { id: "cook" } });
    const source = await prisma.videoSource.create({
      data: { sourceType: "LINK", platform: "tiktok", videoId: "1", sourceHash: "m-1", status: "READY" },
    });
    const stew = await prisma.generatedRecipe.create({
      data: { videoSourceId: source.id, title: "Stew", recipe: { servings: "4", ingredients: [], instructions: [] } },
    });

    // Back to the old schema, with data.
    await prisma.$executeRawUnsafe(`DROP TABLE "shopping_items"`);
    await prisma.$executeRawUnsafe(`DROP TABLE "shopping_lists"`);
    await run(migration("20261206120000_shopping_list.sql"));
    await prisma.$executeRawUnsafe(`
      INSERT INTO "ShoppingItem" ("id","userId","name","normalizedName","unit","unitKey","quantity","checked","updatedAt") VALUES
        ('i1','cook','Garlic','garlic','clove','clove',5,true,now()),
        ('i2','cook','Salt','salt',NULL,'',NULL,false,now()),
        ('i3','cook','Paper towels','paper towel',NULL,'',NULL,false,now())`);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "ShoppingItemSource" ("id","itemId","recipeKey","recipeTitle","quantity") VALUES
        ('s1','i1','${stew.id}','Stew',2),
        ('s2','i1','deleted-recipe','Gone',3),
        ('s3','i2','${stew.id}','Stew',NULL),
        ('s4','i3','manual:abc','Added by you',NULL)`);

    await run(migration("20261208120000_shopping_lists_per_recipe.sql"));

    const lists = await prisma.shoppingList.findMany({ include: { items: { orderBy: { name: "asc" } } } });
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({ userId: "cook", recipeId: stew.id, servings: 4 });
    expect(lists[0].items.map(({ name, quantity, unit, checked }) => ({ name, quantity, unit, checked }))).toEqual([
      { name: "Garlic", quantity: 2, unit: "clove", checked: true },
      { name: "Salt", quantity: null, unit: null, checked: false },
    ]);
    const old = await prisma.$queryRawUnsafe<Array<{ name: string | null }>>(
      `SELECT to_regclass('"ShoppingItem"')::text AS name UNION ALL SELECT to_regclass('"ShoppingItemSource"')::text`,
    );
    expect(old.map((row) => row.name)).toEqual([null, null]);
  });
});
