// Shop (/shop): the signed-in user's shopping lists, one per recipe
// (ShoppingList.tsx).
// Signed-out visitors get a log-in prompt. See docs/specs/recipes/shopping-list.md.
import Link from "next/link";
import { Suspense } from "react";
import ShoppingList from "../../components/ShoppingList";
import { BasketIllustration } from "../../components/illustrations";
import { sessionUser } from "../../lib/session";

export const dynamic = "force-dynamic";

export default async function ShopPage() {
  const user = await sessionUser();
  if (!user) {
    return (
      <div className="px-5">
        <h1 className="font-display text-[2.5rem] font-bold leading-tight">Shopping lists</h1>
        <div className="mt-6 flex flex-col items-center rounded-[18px] bg-paper px-6 py-10 text-center shadow-card">
          <BasketIllustration />
          <p className="mt-4 font-display text-lg font-bold">Your lists live in your account</p>
          <p className="mt-1 text-sm text-ink-soft">Log in to add ingredients from any recipe.</p>
          <Link
            href="/account"
            className="mt-5 inline-flex min-h-12 items-center rounded-full bg-brand px-6 font-bold text-white hover:bg-brand-dark"
          >
            Log in
          </Link>
        </div>
      </div>
    );
  }
  // useSearchParams (?list=) needs a Suspense boundary.
  return (
    <Suspense>
      <ShoppingList />
    </Suspense>
  );
}
