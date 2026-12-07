-- Every recipe that passes validation is now published automatically
-- (docs/specs/recipes/video-recipes.md). One-off: publish the existing
-- private ones that have at least one ingredient and one step, using the
-- same rule as isRealRecipe (packages/domain/src/recipe-validity.ts).
UPDATE "GeneratedRecipe" AS g
SET "visibility" = 'PUBLIC'
FROM "VideoSource" AS s
WHERE s."id" = g."videoSourceId"
  AND s."status" = 'READY'
  AND g."visibility" = 'PRIVATE'
  AND jsonb_typeof(g."recipe" -> 'ingredients') = 'array'
  AND jsonb_typeof(g."recipe" -> 'instructions') = 'array'
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(g."recipe" -> 'ingredients') AS i(value)
    WHERE (jsonb_typeof(i.value) = 'string' AND btrim(i.value #>> '{}') <> '')
       OR (jsonb_typeof(i.value) = 'object'
           AND (btrim(COALESCE(i.value ->> 'name', '')) <> '' OR btrim(COALESCE(i.value ->> 'item', '')) <> ''))
  )
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(g."recipe" -> 'instructions') AS t(value)
    WHERE (jsonb_typeof(t.value) = 'string' AND btrim(t.value #>> '{}') <> '')
       OR (jsonb_typeof(t.value) = 'object' AND btrim(COALESCE(t.value ->> 'instruction', '')) <> '')
  );
