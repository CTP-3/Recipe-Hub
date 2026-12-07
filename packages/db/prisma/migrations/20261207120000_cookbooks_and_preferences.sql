-- Boards are renamed to cookbooks, and cookbooks get an icon.
-- The original "Cookbook" table from the initial schema was never used by the
-- app; it is dropped so "Board" can take its name. If it holds any rows the
-- migration stops instead of deleting them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Cookbook") THEN
    RAISE EXCEPTION 'Legacy "Cookbook" table has rows; move them before renaming Board to Cookbook.';
  END IF;
END $$;
DROP TABLE "Cookbook";

ALTER TABLE "Board" RENAME TO "Cookbook";
ALTER TABLE "Cookbook" RENAME CONSTRAINT "Board_pkey" TO "Cookbook_pkey";
ALTER TABLE "Cookbook" RENAME CONSTRAINT "Board_userId_fkey" TO "Cookbook_userId_fkey";
ALTER INDEX "Board_userId_name_key" RENAME TO "Cookbook_userId_name_key";
ALTER INDEX "Board_userId_createdAt_idx" RENAME TO "Cookbook_userId_createdAt_idx";

-- Icon key; the allowed list is also checked by the server before writing.
ALTER TABLE "Cookbook" ADD COLUMN "icon" TEXT DEFAULT 'book';
ALTER TABLE "Cookbook" ADD CONSTRAINT "Cookbook_icon_check"
  CHECK ("icon" IS NULL OR "icon" IN ('book', 'utensils', 'soup', 'leaf', 'cake', 'flame', 'quick', 'heart'));

ALTER TABLE "SavedRecipe" RENAME COLUMN "boardId" TO "cookbookId";
ALTER TABLE "SavedRecipe" RENAME CONSTRAINT "SavedRecipe_boardId_fkey" TO "SavedRecipe_cookbookId_fkey";
ALTER INDEX "SavedRecipe_boardId_idx" RENAME TO "SavedRecipe_cookbookId_idx";

-- Settings > Preferences.
ALTER TABLE "User" ADD COLUMN "units" TEXT NOT NULL DEFAULT 'us';
ALTER TABLE "User" ADD CONSTRAINT "User_units_check" CHECK ("units" IN ('us', 'metric'));
ALTER TABLE "User" ADD COLUMN "defaultServings" INTEGER;
ALTER TABLE "User" ADD CONSTRAINT "User_defaultServings_check"
  CHECK ("defaultServings" IS NULL OR ("defaultServings" BETWEEN 1 AND 48));
