"use client";

// Recipe rows used on Explore and in the Cookbook. Two looks, each a fixed
// size so every row in a list matches:
// - "feature" (Explore): the recipe name (two lines max) and time on the
//   left, a 104x84 tile on the right with the cover photo, or dish art when
//   there is none. The whole card links to the recipe.
// - "compact" (Cookbook): a 56px tile on the left, the name, "45 min · from
//   TikTok", and an optional `action` button on the right. The name link
//   stretches over the row; `action` and `footer` sit above it.
import Link from "next/link";
import RecipeCoverImage from "./RecipeCoverImage";
import { DISH_ART } from "./illustrations";
import { ClockIcon } from "./icons";

const PLATFORM_NAMES: Record<string, string> = { tiktok: "TikTok" };

type RecipeCardProps = {
  recipe: {
    id: string;
    title: string;
    image: string | null;
    href?: string;
    totalMinutes?: number | null;
    sourcePlatform?: string | null;
  };
  variant?: "feature" | "compact";
  // Position in the list; picks the tile colour and fallback art.
  index?: number;
  // Compact rows only: a button at the right (e.g. remove bookmark) and
  // controls under the row.
  action?: React.ReactNode;
  footer?: React.ReactNode;
};

// Links to recipe.href, or /recipe/:id by default.
export default function RecipeCard({ recipe, variant = "feature", index = 0, action, footer }: RecipeCardProps) {
  const href = recipe.href ?? `/recipe/${recipe.id}`;
  const { Art, tint } = DISH_ART[index % DISH_ART.length];
  const minutes =
    typeof recipe.totalMinutes === "number" && recipe.totalMinutes > 0 ? recipe.totalMinutes : null;
  const tile = (size: string, artClass: string) => (
    <div className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-[14px] ${tint}`}>
      <RecipeCoverImage
        src={recipe.image}
        alt=""
        className="h-full w-full object-cover"
        fallback={<Art className={artClass} />}
      />
    </div>
  );

  if (variant === "compact") {
    const platform = recipe.sourcePlatform ? PLATFORM_NAMES[recipe.sourcePlatform] ?? null : null;
    const meta = [minutes ? `${minutes} min` : null, platform ? `from ${platform}` : null].filter(Boolean);
    return (
      <article className="relative rounded-[18px] border-[1.5px] border-line bg-paper py-2.5 pl-2.5 pr-3.5">
        <div className="flex items-center gap-3.5">
          {tile("h-14 w-14", "h-10 w-12")}
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-display text-base font-bold text-ink">
              <Link href={href} title={recipe.title} className="after:absolute after:inset-0 after:rounded-[18px]">
                {recipe.title}
              </Link>
            </h3>
            {meta.length > 0 && <p className="truncate text-xs text-ink-soft">{meta.join(" · ")}</p>}
          </div>
          {action && <div className="relative z-10 shrink-0">{action}</div>}
        </div>
        {footer && <div className="relative z-10 mt-2.5">{footer}</div>}
      </article>
    );
  }

  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-[20px] border-[1.5px] border-line bg-paper p-3 hover:border-sage"
    >
      <div className="min-w-0 flex-1 pl-2">
        <h3 title={recipe.title} className="line-clamp-2 font-display text-[19px] font-bold leading-tight text-ink">
          {recipe.title}
        </h3>
        {minutes && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-ink-soft">
            <ClockIcon width={16} height={16} />
            {minutes} min
          </p>
        )}
      </div>
      {tile("h-[84px] w-[104px]", "h-[66px] w-[82px]")}
    </Link>
  );
}
