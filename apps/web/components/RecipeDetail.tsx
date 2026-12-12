"use client";

// Recipe detail layout shared by /recipe/:id, /my-recipes/saved/:id and the
// Create result: round back (and optional share) buttons; the title with time
// and servings beside a round cover (or dish art); the original-video credit;
// "Ingredients" with a servings stepper and one card of plain rows (name on
// the left in Fraunces, the scaled amount on the right, or just the name;
// exact repeats once); "Steps" listed in full in a card like the
// ingredients. A multi-part recipe shows a small heading per section above
// its ingredients and above its steps, numbered from 1 in each section; tips; the collapsed "View macro estimations" section, only
// when an estimate exists (RecipeNutrition.tsx); then extra actions and the
// footer. A bar fixed to the bottom holds "Add to list"
// and the main action (Save to cookbook).
import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import AddToShoppingList from "./AddToShoppingList";
import RecipeCoverImage from "./RecipeCoverImage";
import { NutritionCard, nutritionEstimate, useRecipeNutrition } from "./RecipeNutrition";
import { BackIcon, ClockIcon, MinusIcon, PlusIcon, ShareIcon, UserIcon } from "./icons";
import { DISH_ART } from "./illustrations";
import { baseServings, scaleQuantity } from "../lib/scale-quantity";
import { displayUnit, formatShoppingAmount, toShoppingInput } from "../lib/shopping";
import { dedupeIngredients } from "../lib/dedupe-ingredients";
import { groupBySection } from "../lib/recipe-sections";
import type { IngredientInput } from "../lib/nutrition-math";

export type DetailIngredient =
  | string
  | {
      name?: string;
      item?: string;
      quantity?: string | number | null;
      unit?: string | null;
      estimated?: boolean;
      said?: string | null;
      notes?: string | null;
      section?: string | null;
    };
export type DetailInstruction = string | { step?: number; instruction: string; section?: string | null };

export type DetailRecipe = {
  title: string;
  description?: string | null;
  servings?: string | number | null;
  prep_minutes?: number | null;
  cook_minutes?: number | null;
  prep_time?: string | null;
  cook_time?: string | null;
  temperature?: string | null;
  ingredients: DetailIngredient[];
  instructions: DetailInstruction[];
  tips?: string[];
};

// The most servings the stepper allows.
const MAX_SERVINGS = 48;

// Placeholder words that mean "no value" — never shown to people.
const PLACEHOLDERS = new Set(["unknown", "not specified", "unspecified", "null", "undefined", "none", "n/a", "na", "-", "—"]);

// True for a real value; hides blanks and placeholder words.
export function known(value: string | number | null | undefined): boolean {
  if (typeof value === "number") return Number.isFinite(value) && value > 0;
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  return Boolean(text && !PLACEHOLDERS.has(text));
}

// "45 min" from prep + cook minutes, else the prep/cook text, else null.
export function recipeTimeLabel(recipe: DetailRecipe): string | null {
  const minutes = (recipe.prep_minutes ?? 0) + (recipe.cook_minutes ?? 0);
  if (minutes > 0) return `${minutes} min`;
  const parts = [recipe.prep_time, recipe.cook_time].filter((part) => known(part));
  return parts.length ? parts.join(" + ") : null;
}

// "350ml" with unit "ml" already includes its unit.
const endsWithUnit = (quantity: string, unit: string) =>
  quantity.toLowerCase().replace(/[\s.]/g, "").endsWith(unit.toLowerCase().replace(/[\s.]/g, ""));

// Display name and amount for one ingredient, scaled by `factor`. The amount
// is null when the recipe does not give one; the row then shows only the name.
export function describeIngredient(item: DetailIngredient, factor: number) {
  // Plain-text ingredients ("2 cups flour") are split into amount and name.
  if (typeof item === "string") {
    const parsed = toShoppingInput(item, factor);
    if (!parsed) return { name: item.trim() || "Ingredient", amount: null, estimated: false };
    return {
      name: parsed.name,
      amount: parsed.quantity === null ? null : formatShoppingAmount(parsed.quantity, parsed.unit),
      estimated: false,
    };
  }
  const name = [item.name, item.item].find((value) => known(value ?? null))?.trim() ?? "Ingredient";
  if (!known(item.quantity ?? null)) return { name, amount: null, estimated: false };
  const scaled = String(
    scaleQuantity(typeof item.quantity === "string" ? item.quantity.trim() : (item.quantity as number), factor),
  );
  const unit = known(item.unit ?? null) ? (displayUnit(item.unit) ?? "") : "";
  const amount = unit && !endsWithUnit(scaled, unit) ? `${scaled} ${unit}` : scaled;
  return { name, amount, estimated: item.estimated === true };
}

// One card of ingredient or step rows.
const LIST_CARD = "mt-3 divide-y-[1.5px] divide-divider rounded-[22px] border-[1.5px] border-line bg-paper";

// The small heading above one section's ingredients or steps.
function SectionHeading({ children }: { children: React.ReactNode }) {
  return <h3 className="mt-4 font-display text-xl font-bold text-brand">{children}</h3>;
}

// Unscaled name/quantity/unit for the nutrition maths.
function nutritionInput(item: DetailIngredient): IngredientInput {
  if (typeof item === "string") {
    const parsed = toShoppingInput(item, 1);
    return { name: parsed?.name ?? item, quantity: parsed?.quantity ?? null, unit: parsed?.unit ?? null };
  }
  return { name: item.name ?? item.item ?? "", quantity: item.quantity ?? null, unit: item.unit ?? null };
}

type Props = {
  recipe: DetailRecipe;
  coverSrc: string | null;
  // Where the back link goes; or pass onBack for a button instead.
  backHref?: string;
  onBack?: () => void;
  // Accessible name of the back button, e.g. "Back to Explore".
  backLabel: string;
  // Path to share (adds a Share button), e.g. /recipe/:id.
  sharePath?: string;
  // The main action, shown in the fixed bottom bar (Save to cookbook).
  primaryAction?: React.ReactNode;
  // Set when the bottom navigation is visible, so the bar sits on top of it
  // instead of covering it.
  barAboveNav?: boolean;
  // Other controls (the admin Unpublish), shown after the steps.
  actions?: React.ReactNode;
  // Original-video credit.
  attribution?: React.ReactNode;
  // Notes after everything else (disclaimers).
  footer?: React.ReactNode;
  // Nutrition and the shopping list need a signed-in user.
  signedIn?: boolean;
  // The user's "Default servings" setting: the stepper starts here when the
  // recipe states its servings.
  defaultServings?: number | null;
  // The shared recipe's id for "Add to list" (its shopping list); the button
  // is hidden without one.
  shoppingKey?: string;
};

const ROUND_BUTTON =
  "flex h-11 w-11 items-center justify-center rounded-full border-[1.5px] border-line bg-paper text-ink hover:bg-sage-soft";

// Same title -> same fallback art, so a recipe without a photo looks stable.
function artFor(title: string) {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return DISH_ART[hash % DISH_ART.length].Art;
}

// Title at 44px as designed; if a single word is wider than the title column
// it steps down (to 24px at least) so words never break mid-way.
function FitTitle({ title }: { title: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [size, setSize] = useState(44);
  useLayoutEffect(() => {
    setSize(44);
  }, [title]);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element && size > 24 && element.scrollWidth > element.clientWidth) setSize(size - 2);
  }, [size, title]);
  return (
    <h1
      ref={ref}
      style={{ fontSize: size }}
      className="overflow-hidden font-display font-bold leading-[1.05] text-ink [overflow-wrap:normal]"
    >
      {title}
    </h1>
  );
}

// Share button: the system share sheet when available, else copies the link.
function ShareButton({ path, title }: { path: string; title: string }) {
  const [note, setNote] = useState("");
  async function share() {
    const url = new URL(path, window.location.origin).toString();
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setNote("Link copied.");
    } catch (caught) {
      // Closing the share sheet is not an error worth showing.
      if (caught instanceof Error && caught.name === "AbortError") return;
      setNote("Sharing isn't available here.");
    }
  }
  return (
    <div className="relative">
      <button type="button" onClick={() => void share()} aria-label="Share recipe" className={ROUND_BUTTON}>
        <ShareIcon width={20} height={20} />
      </button>
      <p role="status" className="absolute right-0 top-12 whitespace-nowrap text-xs font-bold text-ink-soft">
        {note}
      </p>
    </div>
  );
}

// Holds the chosen servings; everything else is derived from props.
export default function RecipeDetail({
  recipe,
  coverSrc,
  backHref,
  onBack,
  backLabel,
  sharePath,
  primaryAction,
  barAboveNav = false,
  actions,
  attribution,
  footer,
  signedIn = false,
  defaultServings = null,
  shoppingKey,
}: Props) {
  const base = baseServings(recipe.servings);
  // With known servings the stepper counts servings; otherwise it counts batches.
  const [count, setCount] = useState(base && defaultServings ? defaultServings : base ?? 1);
  const factor = base ? count / base : count;
  const time = recipeTimeLabel(recipe);
  const title = recipe.title || "Untitled recipe";
  const stepCount = recipe.instructions.length;
  const servingsLabel = base ? `${count} serving${count === 1 ? "" : "s"}` : `${count}× batch`;
  const Art = artFor(title);
  // Exact repeats show (and count) once; see lib/dedupe-ingredients.ts.
  const ingredients = useMemo(() => dedupeIngredients(recipe.ingredients), [recipe.ingredients]);
  const ingredientGroups = useMemo(() => groupBySection(ingredients), [ingredients]);
  const stepGroups = useMemo(() => groupBySection(recipe.instructions), [recipe.instructions]);
  const nutritionInputs = useMemo(() => ingredients.map(nutritionInput), [ingredients]);
  const foods = useRecipeNutrition(nutritionInputs, signedIn);
  const estimate = nutritionEstimate(nutritionInputs, foods, base, count);
  const stepButton =
    "relative flex h-10 w-10 items-center justify-center rounded-full disabled:opacity-40 before:absolute before:-inset-[3px]";
  const hasBar = Boolean(primaryAction || shoppingKey);

  return (
    <article className="space-y-4 px-5">
      <div className="flex items-center justify-between">
        {onBack || !backHref ? (
          <button type="button" onClick={onBack} aria-label={backLabel} className={ROUND_BUTTON}>
            <BackIcon width={20} height={20} />
          </button>
        ) : (
          <Link href={backHref} aria-label={backLabel} className={ROUND_BUTTON}>
            <BackIcon width={20} height={20} />
          </Link>
        )}
        {sharePath && <ShareButton path={sharePath} title={title} />}
      </div>

      <header className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <FitTitle title={title} />
          <ul className="mt-3 space-y-1.5 text-base text-ink-soft">
            {time && (
              <li className="flex items-center gap-2">
                <ClockIcon width={16} height={16} />
                {time}
              </li>
            )}
            {base && (
              <li className="flex items-center gap-2">
                <UserIcon width={16} height={16} />
                {base} serving{base === 1 ? "" : "s"}
              </li>
            )}
          </ul>
        </div>
        <div className="flex aspect-square w-[clamp(7.5rem,38vw,11rem)] shrink-0 items-center justify-center overflow-hidden rounded-full bg-sage-soft">
          <RecipeCoverImage
            src={coverSrc}
            alt={`Finished dish: ${title}`}
            className="h-full w-full object-cover"
            fallback={<Art className="h-[70%] w-[86%]" />}
          />
        </div>
      </header>

      {attribution}

      <section aria-labelledby="ingredients-heading">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 id="ingredients-heading" className="font-display text-[1.75rem] font-bold">
            Ingredients
          </h2>
          <div className="flex items-center gap-1" role="group" aria-label="Servings">
            <button
              type="button"
              onClick={() => setCount((value) => Math.max(1, value - 1))}
              disabled={count <= 1}
              aria-label={base ? "Fewer servings" : "Smaller batch"}
              className={`${stepButton} border-[1.5px] border-brand text-brand`}
            >
              <MinusIcon width={20} height={20} />
            </button>
            <output aria-live="polite" className="min-w-[5.5rem] whitespace-nowrap px-1 text-center text-base font-bold">
              {servingsLabel}
            </output>
            <button
              type="button"
              onClick={() => setCount((value) => Math.min(MAX_SERVINGS, value + 1))}
              disabled={count >= MAX_SERVINGS}
              aria-label={base ? "More servings" : "Bigger batch"}
              className={`${stepButton} bg-brand text-white`}
            >
              <PlusIcon width={20} height={20} />
            </button>
          </div>
        </div>
        {ingredients.length ? (
          ingredientGroups.map((group, groupIndex) => (
            <div key={group.section ?? `none-${groupIndex}`}>
              {group.section && <SectionHeading>{group.section}</SectionHeading>}
              <ul className={LIST_CARD}>
                {group.rows.map((item, index) => {
                  const { name, amount, estimated } = describeIngredient(item, factor);
                  return (
                    <li key={index} className="flex items-baseline justify-between gap-4 px-5 py-3.5">
                      <span className="min-w-0 break-words font-display text-lg font-bold leading-snug">{name}</span>
                      {amount && (
                        <span className="max-w-[45%] shrink-0 break-words text-right text-base font-bold">
                          {estimated && (
                            <span className="font-normal text-ink-soft" title="Estimated amount">
                              about{" "}
                            </span>
                          )}
                          {amount}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        ) : (
          <p className="mt-3 text-sm text-ink-soft">No ingredients identified.</p>
        )}
      </section>

      <section aria-labelledby="steps-heading">
        <h2 id="steps-heading" className="font-display text-[1.75rem] font-bold">
          Steps
        </h2>
        {known(recipe.temperature) && <p className="mt-2 text-sm font-bold">Oven: {recipe.temperature}</p>}
        {stepCount ? (
          stepGroups.map((group, groupIndex) => (
            <div key={group.section ?? `none-${groupIndex}`}>
              {group.section && <SectionHeading>{group.section}</SectionHeading>}
              <ol className={LIST_CARD}>
                {group.rows.map((step, index) => (
                  <li key={index} className="flex gap-3 px-5 py-3.5">
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sage-soft font-display font-bold text-brand"
                    >
                      {index + 1}
                    </span>
                    <p className="min-w-0 break-words pt-1 leading-relaxed">
                      <span className="sr-only">
                        {group.section ? `${group.section}, step` : "Step"} {index + 1}:{" "}
                      </span>
                      {typeof step === "string" ? step : step.instruction}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          ))
        ) : (
          <p className="mt-3 text-sm text-ink-soft">No steps identified.</p>
        )}
      </section>

      {recipe.tips?.length ? (
        <section aria-labelledby="tips-heading" className="rounded-[18px] bg-sage-soft p-4">
          <h2 id="tips-heading" className="font-display text-lg font-bold">
            Tips
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {recipe.tips.map((tip, index) => (
              <li key={index}>{tip}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <NutritionCard estimate={estimate} />

      {actions && <div className="space-y-3">{actions}</div>}
      {footer}

      {hasBar && (
        <div
          className={`fixed inset-x-0 z-50 mx-auto flex max-w-[45rem] gap-3 border-t-[1.5px] border-line bg-paper px-5 pt-3 ${
            barAboveNav
              ? "bottom-[calc(5.25rem+env(safe-area-inset-bottom))] pb-3"
              : "bottom-0 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
          }`}
        >
          {shoppingKey && (
            <div className="shrink-0">
              <AddToShoppingList recipeId={shoppingKey} servings={count} signedIn={signedIn} />
            </div>
          )}
          {primaryAction && <div className="min-w-0 flex-1">{primaryAction}</div>}
        </div>
      )}
    </article>
  );
}
