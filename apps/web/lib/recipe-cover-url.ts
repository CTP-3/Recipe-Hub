// The URL of a generated recipe's cover image, or null when it has none.
// `?v=<updatedAt in ms>` changes whenever the recipe does (a new cover, an
// edit), so a browser never shows a cover from its 1-hour cache after it was
// replaced. A guest's access token is added when given.
// See docs/specs/recipes/discovery.md.

export type CoverSource = {
  id: string;
  coverImageKey: string | null;
  updatedAt: Date | string;
};

export function recipeCoverUrl(recipe: CoverSource, accessToken?: string | null): string | null {
  if (!recipe.coverImageKey) return null;
  const version = new Date(recipe.updatedAt).getTime();
  const params = new URLSearchParams({ v: String(Number.isFinite(version) ? version : 0) });
  if (accessToken) params.set("accessToken", accessToken);
  return `/api/recipes/media/${encodeURIComponent(recipe.id)}?${params}`;
}
