-- Reusable USDA FoodData Central records and per-user ingredient selections.
-- This is additive: it does not recreate or modify existing Recipe Hub tables.

CREATE TABLE "NutritionReference" (
    "id" TEXT NOT NULL,
    "fdcId" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "dataType" TEXT,
    "nutrients" JSONB NOT NULL,
    "portions" JSONB,
    "basisQuantity" DOUBLE PRECISION,
    "basisUnit" TEXT,
    "servingSize" DOUBLE PRECISION,
    "servingSizeUnit" TEXT,
    "source" TEXT NOT NULL DEFAULT 'USDA',
    "sourceRelease" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NutritionReference_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NutritionReference_fdcId_key"
    ON "NutritionReference"("fdcId");

CREATE INDEX "NutritionReference_description_idx"
    ON "NutritionReference"("description");

CREATE TABLE "NutritionMapping" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "nutritionReferenceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NutritionMapping_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NutritionMapping_userId_normalizedName_key"
    ON "NutritionMapping"("userId", "normalizedName");

CREATE INDEX "NutritionMapping_nutritionReferenceId_idx"
    ON "NutritionMapping"("nutritionReferenceId");

ALTER TABLE "NutritionMapping"
    ADD CONSTRAINT "NutritionMapping_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NutritionMapping"
    ADD CONSTRAINT "NutritionMapping_nutritionReferenceId_fkey"
    FOREIGN KEY ("nutritionReferenceId") REFERENCES "NutritionReference"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
