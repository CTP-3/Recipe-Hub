-- Cookbook boards: named folders a user files saved recipes into.
CREATE TABLE "Board" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Board_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Board_userId_fkey" FOREIGN KEY ("userId")
      REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Board_userId_name_key" ON "Board"("userId", "name");
CREATE INDEX "Board_userId_createdAt_idx" ON "Board"("userId", "createdAt");

ALTER TABLE "SavedRecipe" ADD COLUMN "boardId" TEXT;
ALTER TABLE "SavedRecipe" ADD CONSTRAINT "SavedRecipe_boardId_fkey"
  FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "SavedRecipe_boardId_idx" ON "SavedRecipe"("boardId");
