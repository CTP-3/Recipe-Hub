-- Shopping list: per-user ingredient rows, merged by normalized name + unit,
-- and the recipes that contributed to each row.
CREATE TABLE "ShoppingItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "unit" TEXT,
    "unitKey" TEXT NOT NULL DEFAULT '',
    "quantity" DOUBLE PRECISION,
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ShoppingItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ShoppingItem_userId_fkey" FOREIGN KEY ("userId")
      REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ShoppingItem_userId_normalizedName_unitKey_key"
  ON "ShoppingItem"("userId", "normalizedName", "unitKey");
CREATE INDEX "ShoppingItem_userId_checked_idx" ON "ShoppingItem"("userId", "checked");

CREATE TABLE "ShoppingItemSource" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "recipeKey" TEXT NOT NULL,
    "recipeTitle" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ShoppingItemSource_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ShoppingItemSource_itemId_fkey" FOREIGN KEY ("itemId")
      REFERENCES "ShoppingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ShoppingItemSource_itemId_recipeKey_key"
  ON "ShoppingItemSource"("itemId", "recipeKey");
CREATE INDEX "ShoppingItemSource_recipeKey_idx" ON "ShoppingItemSource"("recipeKey");
