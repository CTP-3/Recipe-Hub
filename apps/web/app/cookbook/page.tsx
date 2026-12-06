// Cookbook (/cookbook): the signed-in user's saved Recipes, with a second
// segment for Cookbooks (/cookbook/cookbooks). Old ?tab= links still work:
// ?tab=boards opens Cookbooks, ?tab=shopping goes to /shop, and every other
// old tab opens Recipes. Signed-out visitors get a sign-in prompt.
import Link from "next/link";
import { redirect } from "next/navigation";
import Cookbook, { type CookbookTab } from "../../components/cookbook/Cookbook";
import { PotIllustration } from "../../components/illustrations";
import { sessionUser } from "../../lib/session";

export const dynamic = "force-dynamic";

// Renders the Cookbook on `tab`, or the sign-in prompt.
export async function renderCookbook(tab: CookbookTab) {
  const user = await sessionUser();
  if (!user) {
    return (
      <div className="px-5">
        <h1 className="font-display text-[2.5rem] font-bold leading-tight">Cookbook</h1>
        <div className="mt-6 flex flex-col items-center rounded-[18px] bg-paper px-6 py-10 text-center shadow-card">
          <PotIllustration />
          <p className="mt-4 font-display text-lg font-bold">Your cookbook lives in your account</p>
          <p className="mt-1 text-sm text-ink-soft">Log in to keep your saved recipes and cookbooks in one place.</p>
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
  return <Cookbook initialTab={tab} />;
}

export default async function CookbookPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  if (tab === "boards" || tab === "cookbooks") redirect("/cookbook/cookbooks");
  if (tab === "shopping") redirect("/shop");
  return renderCookbook("recipes");
}
