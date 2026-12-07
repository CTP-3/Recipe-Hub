-- Shopping lists become one per recipe (docs/specs/recipes/shopping-list.md).
-- Each old recipe share (ShoppingItemSource keyed by a recipe that still
-- exists) becomes an item on that user's list for that recipe, keeping its
-- checked state. Hand-typed items and shares from recipes that no longer
-- exist have no recipe to belong to and are dropped with the old tables.
CREATE TABLE "shopping_lists" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "recipe_id" TEXT NOT NULL,
    "servings" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shopping_lists_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shopping_lists_servings_check" CHECK ("servings" BETWEEN 1 AND 48),
    CONSTRAINT "shopping_lists_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "shopping_lists_recipe_id_fkey" FOREIGN KEY ("recipe_id")
      REFERENCES "GeneratedRecipe"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "shopping_lists_user_id_recipe_id_key" ON "shopping_lists"("user_id", "recipe_id");
CREATE INDEX "shopping_lists_user_id_created_at_idx" ON "shopping_lists"("user_id", "created_at");

CREATE TABLE "shopping_items" (
    "id" TEXT NOT NULL,
    "list_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION,
    "unit" TEXT,
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shopping_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shopping_items_list_id_fkey" FOREIGN KEY ("list_id")
      REFERENCES "shopping_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "shopping_items_list_id_checked_idx" ON "shopping_items"("list_id", "checked");

-- One list per (user, recipe) that had a share. Servings: the recipe's own
-- whole-number servings when it states 1-48, else 1.
INSERT INTO "shopping_lists" ("id", "user_id", "recipe_id", "servings", "created_at")
SELECT
    'm' || replace(gen_random_uuid()::text, '-', ''),
    shares."userId",
    shares."recipeKey",
    CASE
      WHEN (g."recipe" ->> 'servings') ~ '^\s*[0-9]{1,2}\s*$'
       AND btrim(g."recipe" ->> 'servings')::int BETWEEN 1 AND 48
      THEN btrim(g."recipe" ->> 'servings')::int
      ELSE 1
    END,
    shares."firstAdded"
FROM (
    SELECT i."userId", s."recipeKey", min(s."createdAt") AS "firstAdded"
    FROM "ShoppingItemSource" s
    JOIN "ShoppingItem" i ON i."id" = s."itemId"
    GROUP BY i."userId", s."recipeKey"
) AS shares
JOIN "GeneratedRecipe" g ON g."id" = shares."recipeKey";

INSERT INTO "shopping_items" ("id", "list_id", "name", "quantity", "unit", "checked", "created_at")
SELECT
    'm' || replace(gen_random_uuid()::text, '-', ''),
    l."id",
    i."name",
    s."quantity",
    CASE WHEN s."quantity" IS NULL THEN NULL ELSE i."unit" END,
    i."checked",
    s."createdAt"
FROM "ShoppingItemSource" s
JOIN "ShoppingItem" i ON i."id" = s."itemId"
JOIN "shopping_lists" l ON l."user_id" = i."userId" AND l."recipe_id" = s."recipeKey";

DROP TABLE "ShoppingItemSource";
DROP TABLE "ShoppingItem";
