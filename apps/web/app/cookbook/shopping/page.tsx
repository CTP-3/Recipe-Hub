// /cookbook/shopping was the shopping list's old address; it lives at /shop.
import { redirect } from "next/navigation";

export default function OldShoppingPage() {
  redirect("/shop");
}
