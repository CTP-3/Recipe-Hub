"use client";

// "We already have this recipe": shown instead of processing when the video
// was already made into a recipe. Open recipe is focused on arrival. When the
// recipe was taken off Explore (and this user never saved it) it says so.
// See docs/specs/recipes/share-link-create.md.
import Link from "next/link";
import { useEffect, useRef } from "react";
import { BackIcon, BookOpenIcon } from "../icons";
import { PotIllustration } from "../illustrations";
import { clearActiveJob } from "../../lib/create-jobs";

type Props = {
  recipe: { id: string; title: string; coverSrc: string | null; creator: string | null } | null;
  // Set only for an admin, on a recipe that is unavailable to everyone else.
  adminRecipeId?: string | null;
};

const PRIMARY =
  "inline-flex h-[54px] w-full items-center justify-center gap-2 rounded-full bg-brand px-6 text-base font-bold text-white hover:bg-brand-dark";
const SECONDARY =
  "inline-flex h-[52px] w-full items-center justify-center rounded-full border-[1.5px] border-brand bg-paper px-6 text-base font-bold text-brand hover:bg-sage-soft";

export default function AlreadyMade({ recipe, adminRecipeId = null }: Props) {
  const open = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    clearActiveJob();
    open.current?.focus();
  }, []);

  return (
    <div className="px-5 pb-10">
      <Link
        href="/create"
        aria-label="Back to Create"
        className="flex h-12 w-12 items-center justify-center rounded-full border-[1.5px] border-line bg-paper hover:bg-sage-soft"
      >
        <BackIcon width={22} height={22} />
      </Link>
      <div className="mt-4 flex flex-col items-center text-center">
        <PotIllustration className="h-[clamp(8rem,38vw,10rem)] w-[clamp(8rem,38vw,10rem)]" />
        <h1 className="mt-6 font-display text-[2.25rem] font-bold leading-tight">
          {recipe ? "We already have this recipe" : "This recipe isn't available"}
        </h1>
        <p className="mt-3 max-w-md text-base text-ink-soft">
          {recipe
            ? "Someone made it from this video before, so it's ready now — no waiting."
            : "It was made from this video before, but it's no longer on Recipe Hub."}
        </p>
      </div>

      {recipe && (
        <div className="mt-6 flex items-center gap-4 rounded-[22px] border-[1.5px] border-line bg-paper p-3">
          {recipe.coverSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={recipe.coverSrc} alt="" className="h-20 w-20 shrink-0 rounded-[16px] object-cover" />
          ) : (
            <span aria-hidden="true" className="flex h-20 w-20 shrink-0 items-center justify-center rounded-[16px] bg-sage-soft">
              <BookOpenIcon width={28} height={28} />
            </span>
          )}
          <div className="min-w-0">
            <p className="break-words font-display text-lg font-bold leading-snug">{recipe.title}</p>
            <p className="mt-1 text-sm text-ink-soft">
              {recipe.creator ? `From ${recipe.creator}` : "Original creator unavailable"}
            </p>
          </div>
        </div>
      )}

      <div className="mt-6 space-y-3">
        {recipe && (
          <Link ref={open} href={`/recipe/${encodeURIComponent(recipe.id)}`} className={PRIMARY}>
            Open recipe
          </Link>
        )}
        {!recipe && adminRecipeId && (
          <Link ref={open} href={`/recipe/${encodeURIComponent(adminRecipeId)}`} className={SECONDARY}>
            Open recipe (admin)
          </Link>
        )}
        <Link href="/create" className={recipe ? SECONDARY : PRIMARY}>
          Make another
        </Link>
      </div>
    </div>
  );
}
