"use client";

// Explore feed (/): search bar with avatar, filter chips, a "Turn any TikTok
// into a recipe" banner linking to Create, and "Recommended": the newest
// published recipes from GET /api/recipes/published, at most
// RECOMMENDED_LIMIT of them. Chips are toggles over real recipe data (see
// lib/explore-filters.ts). See docs/specs/recipes/discovery.md.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import RecipeCard from "../RecipeCard";
import { ChefHatBanner, PotIllustration } from "../illustrations";
import { LinkIcon, SearchIcon, UserIcon } from "../icons";
import { applyExploreFilter, EXPLORE_FILTERS, type ExploreFilter } from "../../lib/explore-filters";

type PublishedRecipe = {
  id: string;
  title: string;
  description: string;
  image: string | null;
  totalMinutes: number | null;
  dietaryTags: string[];
  sourcePlatform: string | null;
  sourceCreatorUsername: string | null;
  sourceCreatorName: string | null;
};

// The most recipes Recommended shows.
const RECOMMENDED_LIMIT = 6;

// String-or-null check used by the response validator.
const optionalString = (value: unknown) => value === null || typeof value === "string";

// Shape check for one recipe from the API; malformed responses are rejected.
function isPublishedRecipe(value: unknown): value is PublishedRecipe {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    typeof r.title === "string" &&
    typeof r.description === "string" &&
    optionalString(r.image) &&
    (r.totalMinutes === null || typeof r.totalMinutes === "number") &&
    Array.isArray(r.dietaryTags) &&
    optionalString(r.sourcePlatform) &&
    optionalString(r.sourceCreatorUsername) &&
    optionalString(r.sourceCreatorName)
  );
}

// `avatar` is the signed-in user (links to Account), or null when signed out.
export default function ExploreFeed({
  avatar,
}: {
  avatar: { name: string | null; image: string | null } | null;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ExploreFilter | null>(null);
  const [recipes, setRecipes] = useState<PublishedRecipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Fetches the newest published recipes.
  async function load() {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ limit: String(RECOMMENDED_LIMIT) });
      const response = await fetch(`/api/recipes/published?${query}`, { cache: "no-store" });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error("Unable to load recipes.");
      if (
        !result ||
        typeof result !== "object" ||
        !("recipes" in result) ||
        !Array.isArray(result.recipes) ||
        !result.recipes.every(isPublishedRecipe)
      ) {
        throw new Error("Explore returned an invalid recipe list.");
      }
      setRecipes((result.recipes as PublishedRecipe[]).slice(0, RECOMMENDED_LIMIT));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load recipes.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  // Loaded recipes matching the chip and the search text (title, description
  // or creator).
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return applyExploreFilter(recipes, filter).filter((recipe) =>
      `${recipe.title} ${recipe.description} ${recipe.sourceCreatorUsername ?? ""} ${recipe.sourceCreatorName ?? ""}`
        .toLowerCase()
        .includes(needle),
    );
  }, [recipes, search, filter]);

  return (
    <div className="space-y-3.5 px-5">
      <h1 className="sr-only">Explore recipes</h1>
      <div className="flex items-center gap-3">
        <label htmlFor="explore-search" className="sr-only">
          Search recipes
        </label>
        <div className="relative flex-1">
          <SearchIcon
            width={20}
            height={20}
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-soft"
          />
          <input
            id="explore-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Get inspired"
            className="h-12 w-full rounded-[24px] border-[1.5px] border-field bg-paper pl-12 pr-4 text-base text-ink placeholder:text-ink-soft"
          />
        </div>
        <Link
          href="/account"
          aria-label={avatar ? `Account for ${avatar.name ?? "you"}` : "Account, sign in"}
          className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-white"
        >
          {avatar?.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatar.image} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
          ) : (
            <UserIcon width={22} height={22} />
          )}
        </Link>
      </div>

      <div role="group" aria-label="Filter recipes" className="no-scrollbar -mr-5 flex gap-2 overflow-x-auto py-1 pr-5">
        {EXPLORE_FILTERS.map(({ label }) => (
          <button
            key={label}
            type="button"
            onClick={() => setFilter(filter === label ? null : label)}
            aria-pressed={filter === label}
            className={`relative h-9 shrink-0 rounded-[18px] px-4 text-[13px] font-bold before:absolute before:-inset-y-1 before:inset-x-0 ${
              filter === label ? "bg-brand text-white" : "bg-chip text-ink hover:bg-sage-soft"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <Link
        href="/create"
        aria-labelledby="create-banner-heading"
        className="flex items-center gap-2 rounded-[22px] bg-brand py-4 pl-5 pr-3 text-cream"
      >
        <span className="min-w-0 flex-1">
          <span id="create-banner-heading" className="block font-display text-[22px] font-bold leading-[1.15]">
            Turn any TikTok into a recipe
          </span>
          <span className="mt-1 block text-[13px] text-sage-soft">Share or paste a link. We do the rest.</span>
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-[20px] bg-cream px-3.5 py-2 text-[13px] font-bold text-brand">
            <LinkIcon width={16} height={16} />
            Paste a link
          </span>
        </span>
        <ChefHatBanner className="h-[84px] w-[92px] shrink-0" />
      </Link>

      <section aria-labelledby="recommended-heading" className="space-y-3.5">
        <h2 id="recommended-heading" className="font-display text-[22px] font-bold text-ink">
          Recommended
        </h2>

        {error && (
          <div className="rounded-[18px] bg-terracotta-soft p-4 text-sm text-ink">
            <p role="alert">{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-2 min-h-11 font-bold text-brand underline underline-offset-2"
            >
              Try again
            </button>
          </div>
        )}

        {visible.length > 0 ? (
          <ul className="space-y-3">
            {visible.map((recipe, index) => (
              <li key={recipe.id}>
                <RecipeCard recipe={recipe} index={index} />
              </li>
            ))}
          </ul>
        ) : loading ? (
          <ul aria-hidden="true" className="space-y-3">
            {[0, 1, 2].map((key) => (
              <li key={key} className="h-[111px] animate-pulse rounded-[20px] bg-sage-soft" />
            ))}
          </ul>
        ) : error ? null : (
          <div className="flex flex-col items-center rounded-[20px] border-[1.5px] border-line bg-paper px-6 py-10 text-center">
            <PotIllustration />
            <p className="mt-4 font-display text-lg font-bold text-ink">
              {recipes.length === 0
                ? "No recipes have been published yet."
                : "No recipes match your search."}
            </p>
            <p className="mt-1 text-sm text-ink-soft">
              {recipes.length === 0
                ? "Turn a cooking video into the first one."
                : "Try another word or filter."}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
