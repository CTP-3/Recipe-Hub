// /cookbook/shopping: the Cookbook opened on its Shopping segment, so the
// shopping list has a linkable URL. Signed-out visitors get the Cookbook's
// sign-in prompt.
import CookbookPage from "../page";

export const dynamic = "force-dynamic";

export default function ShoppingListPage() {
  return CookbookPage({ searchParams: Promise.resolve({ tab: "shopping" }) });
}
