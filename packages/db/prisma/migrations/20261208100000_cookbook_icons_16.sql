-- Cookbook icons grow from 8 to 16 keys (docs/specs/recipes/cookbooks.md).
ALTER TABLE "Cookbook" DROP CONSTRAINT "Cookbook_icon_check";
ALTER TABLE "Cookbook" ADD CONSTRAINT "Cookbook_icon_check"
  CHECK ("icon" IS NULL OR "icon" IN (
    'book', 'utensils', 'soup', 'leaf', 'cake', 'flame', 'quick', 'heart',
    'pancakes', 'apple', 'carrot', 'bread', 'fish', 'egg', 'pizza', 'coffee'
  ));
