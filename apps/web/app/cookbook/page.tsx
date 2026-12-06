// Cookbook (/cookbook): the signed-in user's Saved recipes, Boards, and My
// transcriptions (recipes they generated) and Shopping list.
// ?tab=saved|boards|transcriptions|shopping picks the starting tab (Boards by
// default); /cookbook/shopping opens Shopping. Signed-out visitors get a sign-in prompt.
import Link from "next/link";
import Cookbook, { type CookbookTab } from "../../components/cookbook/Cookbook";
import { PotIllustration } from "../../components/illustrations";
import { sessionUser } from "../../lib/session";

export const dynamic = "force-dynamic";

const TABS: CookbookTab[] = ["saved", "boards", "transcriptions", "shopping"];

export default async function CookbookPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const user = await sessionUser();

  if (!user) {
    return (
      <div className="px-5">
        <h1 className="font-display text-[2rem] font-bold">Cookbook</h1>
        <div className="mt-8 flex flex-col items-center rounded-[16px] bg-paper px-6 py-10 text-center shadow-card">
          <PotIllustration />
          <p className="mt-4 font-display text-lg font-bold">Your cookbook lives in your account</p>
          <p className="mt-1 text-sm text-ink-soft">
            Sign in to keep saved recipes, boards, your transcriptions and your shopping list in one place.
          </p>
          <Link
            href="/account"
            className="mt-5 inline-flex min-h-12 items-center rounded-full bg-brand px-6 font-bold text-white hover:bg-brand-dark"
          >
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  return <Cookbook initialTab={TABS.includes(tab as CookbookTab) ? (tab as CookbookTab) : "boards"} />;
}
