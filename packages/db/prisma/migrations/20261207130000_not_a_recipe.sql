-- A job whose video turned out not to be a recipe ends FAILED with
-- outcome 'not_a_recipe' and a small summary (ingredient and step counts,
-- whether there was a transcript) instead of a stored recipe.
ALTER TABLE "VideoSource" ADD COLUMN "outcome" TEXT;
ALTER TABLE "VideoSource" ADD CONSTRAINT "VideoSource_outcome_check"
  CHECK ("outcome" IS NULL OR "outcome" IN ('not_a_recipe'));
ALTER TABLE "VideoSource" ADD COLUMN "outcomeDetails" JSONB;
