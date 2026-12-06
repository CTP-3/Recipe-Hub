"use client";

// Recipe detail layout shared by /recipe/:id, /my-recipes/saved/:id and the
// Create result: 44px round back (and optional share) buttons; the title with
// time and servings beside a 164px round cover (or dish art); the original-
// video credit; "Ingredients" with a servings stepper that scales amounts and
// a 2-column grid of pastel ingredient cards; a collapsed "Steps" row that
// expands to the numbered steps; a collapsed "Nutrition" row (USDA estimate,
// see RecipeNutrition.tsx); then tips, extra actions and the footer. For
// signed-in users each ingredient card opens its nutrition sheet.
// The main action (Save to cookbook) sits in a bar fixed to the bottom.
import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import AddToShoppingList from "./AddToShoppingList";
import RecipeCoverImage from "./RecipeCoverImage";
import { IngredientNutritionSheet, NutritionPanel, useRecipeNutrition } from "./RecipeNutrition";
import { BackIcon, ChevronRightIcon, ClockIcon, MinusIcon, PlusIcon, ShareIcon, UserIcon } from "./icons";
import { DISH_ART, ingredientIcon } from "./illustrations";
import { baseServings, scaleQuantity } from "../lib/scale-quantity";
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
    };
export type DetailInstruction = string | { step?: number; instruction: string };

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

// Ingredient card backgrounds, cycled in order: blush, mint, sand, sky.
const TINTS = ["bg-tint-rose", "bg-tint-mint", "bg-tint-sand", "bg-tint-sky"];
// The most servings the stepper allows.
const MAX_SERVINGS = 48;

// True for a real value; hides blanks and the model's "unknown" placeholders.
function known(value: string | number | null | undefined): boolean {
  if (typeof value === "number") return Number.isFinite(value) && value > 0;
  const text = value?.trim().toLowerCase();
  return Boolean(text && text !== "unknown" && text !== "not specified");
}

// "45 min" from prep + cook minutes, else the prep/cook text, else null.
export function recipeTimeLabel(recipe: DetailRecipe): string | null {
  const minutes = (recipe.prep_minutes ?? 0) + (recipe.cook_minutes ?? 0);
  if (minutes > 0) return `${minutes} min`;
  const parts = [recipe.prep_time, recipe.cook_time].filter((part) => known(part));
  return parts.length ? parts.join(" + ") : null;
}

// Display name and amount for one ingredient, scaled by `factor`.
function describeIngredient(item: DetailIngredient, factor: number) {
  // Plain-text ingredients ("2 eggs") scale their leading number in place.
  if (typeof item === "string") {
    return { name: String(scaleQuantity(item, factor)), amount: null, estimated: false };
  }
  const quantity =
    item.quantity === null || item.quantity === undefined || item.quantity === ""
      ? null
      : scaleQuantity(typeof item.quantity === "string" ? item.quantity.trim() : item.quantity, factor);
  const amount = quantity === null ? "" : [quantity, item.unit].filter(Boolean).join(" ");
  return {
    name: item.name ?? item.item ?? "Ingredient",
    amount,
    estimated: item.estimated === true && Boolean(amount),
  };
}

// Unscaled name/quantity/unit for the nutrition maths. Plain-text ingredients
// have no separate amount, so they are looked up but not counted.
function nutritionInput(item: DetailIngredient): IngredientInput {
  if (typeof item === "string") return { name: item, quantity: null, unit: null };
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
  // Set when the bottom navigation is visible (the Create result), so the
  // bar sits on top of it instead of covering it.
  barAboveNav?: boolean;
  // Other controls (publish, regenerate), shown after the steps.
  actions?: React.ReactNode;
  // Original-video credit.
  attribution?: React.ReactNode;
  // Notes after everything else (disclaimers).
  footer?: React.ReactNode;
  // Nutrition needs a signed-in user; guests see a sign-in row instead.
  signedIn?: boolean;
  // Stable id for "Add to shopping list" (re-adding updates instead of
  // duplicating); the button is hidden without one.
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

// Title at 40px as designed; if a single word is wider than the title column
// it steps down (to 24px at least) so words never break mid-way.
function FitTitle({ title }: { title: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [size, setSize] = useState(40);
  useLayoutEffect(() => {
    setSize(40);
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
  shoppingKey,
}: Props) {
  const base = baseServings(recipe.servings);
  // With known servings the stepper counts servings; otherwise it counts batches.
  const [count, setCount] = useState(base ?? 1);
  const factor = base ? count / base : count;
  const time = recipeTimeLabel(recipe);
  const title = recipe.title || "Untitled recipe";
  const stepCount = recipe.instructions.length;
  const servingsLabel = base ? `${count} serving${count === 1 ? "" : "s"}` : `${count}× batch`;
  const Art = artFor(title);
  const nutritionInputs = useMemo(() => recipe.ingredients.map(nutritionInput), [recipe.ingredients]);
  const nutrition = useRecipeNutrition(nutritionInputs);
  // Index of the ingredient whose nutrition sheet is open.
  const [sheetIndex, setSheetIndex] = useState<number | null>(null);
  function openSheet(index: number) {
    if (nutrition.status === "idle" || nutrition.status === "error") void nutrition.load();
    setSheetIndex(index);
  }
  const stepButton =
    "relative flex h-[34px] w-[34px] items-center justify-center rounded-full disabled:opacity-40 before:absolute before:-inset-[5px]";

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
          <ul className="mt-3 space-y-1.5 text-sm text-ink-soft">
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
        <div className="flex h-[164px] w-[164px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-sage-soft">
          <RecipeCoverImage
            src={coverSrc}
            alt={`Finished dish: ${title}`}
            className="h-full w-full object-cover"
            fallback={<Art className="h-[114px] w-[142px]" />}
          />
        </div>
      </header>

      {attribution}

      <section aria-labelledby="ingredients-heading">
        <div className="flex items-center justify-between gap-3">
          <h2 id="ingredients-heading" className="font-display text-[22px] font-bold">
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
              <MinusIcon width={18} height={18} />
            </button>
            <output aria-live="polite" className="min-w-[62px] whitespace-nowrap px-1 text-center text-sm font-bold">
              {servingsLabel}
            </output>
            <button
              type="button"
              onClick={() => setCount((value) => Math.min(MAX_SERVINGS, value + 1))}
              disabled={count >= MAX_SERVINGS}
              aria-label={base ? "More servings" : "Bigger batch"}
              className={`${stepButton} bg-brand text-white`}
            >
              <PlusIcon width={18} height={18} />
            </button>
          </div>
        </div>
        {shoppingKey && (
          <div className="mt-3">
            <AddToShoppingList
              recipeKey={shoppingKey}
              recipeTitle={title}
              ingredients={recipe.ingredients}
              factor={factor}
              signedIn={signedIn}
            />
          </div>
        )}
        {recipe.ingredients.length ? (
          <ul className="mt-3 grid grid-cols-2 gap-2.5">
            {recipe.ingredients.map((item, index) => {
              const { name, amount, estimated } = describeIngredient(item, factor);
              const Icon = ingredientIcon(name, index);
              const tint = TINTS[index % TINTS.length];
              const content = (
                <>
                  <Icon className="h-11 w-11" />
                  <span className="mt-2 block font-display text-base font-bold leading-snug">{name}</span>
                  {amount !== null && (
                    <span className="mt-1.5 inline-flex items-center gap-1 rounded-xl bg-paper px-2.5 py-1 text-xs font-bold">
                      {estimated && <span className="text-ink-soft">est.</span>}
                      {amount || "amount not given"}
                    </span>
                  )}
                </>
              );
              return (
                <li key={index} className="flex">
                  {signedIn ? (
                    <button
                      type="button"
                      onClick={() => openSheet(index)}
                      aria-haspopup="dialog"
                      className={`w-full rounded-[18px] p-3 text-left hover:brightness-[0.97] ${tint}`}
                    >
                      {content}
                      <span className="sr-only">, show nutrition</span>
                    </button>
                  ) : (
                    <div className={`w-full rounded-[18px] p-3 ${tint}`}>{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-ink-soft">No ingredients identified.</p>
        )}
      </section>

      <details className="group rounded-[18px] border-[1.5px] border-line bg-paper">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
          <h2 className="font-display text-lg font-bold">Steps</h2>
          <span className="flex items-center gap-1.5 text-sm text-ink-soft">
            {stepCount} step{stepCount === 1 ? "" : "s"}
            <ChevronRightIcon width={20} height={20} className="transition group-open:rotate-90" />
          </span>
        </summary>
        <div className="px-4 pb-4">
          {known(recipe.temperature) && (
            <p className="mb-3 text-sm font-bold">Oven: {recipe.temperature}</p>
          )}
          {stepCount ? (
            <ol className="space-y-3">
              {recipe.instructions.map((step, index) => (
                <li key={index} className="flex gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sage-soft font-display font-bold text-brand"
                  >
                    {index + 1}
                  </span>
                  <p className="pt-1 leading-relaxed">
                    <span className="sr-only">Step {index + 1}: </span>
                    {typeof step === "string" ? step : step.instruction}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink-soft">No steps identified.</p>
          )}
        </div>
      </details>

      <NutritionPanel
        signedIn={signedIn}
        status={nutrition.status}
        items={nutrition.items}
        ingredients={nutritionInputs}
        baseServings={base}
        count={count}
        onLoad={() => void nutrition.load()}
      />

      {signedIn && (
        <IngredientNutritionSheet
          open={sheetIndex !== null}
          onClose={() => setSheetIndex(null)}
          ingredient={sheetIndex !== null ? nutritionInputs[sheetIndex] ?? null : null}
          amountLabel={sheetIndex !== null ? describeIngredient(recipe.ingredients[sheetIndex], factor).amount || null : null}
          factor={factor}
          item={sheetIndex !== null ? nutrition.items[sheetIndex] ?? null : null}
          status={nutrition.status}
          onChoose={(food) => sheetIndex !== null && nutrition.choose(sheetIndex, food)}
        />
      )}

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

      {actions && <div className="space-y-3">{actions}</div>}
      {footer}

      {primaryAction && (
        <div
          className={`fixed inset-x-0 z-50 mx-auto max-w-[45rem] border-t-[1.5px] border-line bg-paper px-5 pt-3 ${
            barAboveNav
              ? "bottom-[calc(87px+env(safe-area-inset-bottom))] pb-3"
              : "bottom-0 pb-[calc(28px+env(safe-area-inset-bottom))]"
          }`}
        >
          {primaryAction}
        </div>
      )}
    </article>
  );
}
