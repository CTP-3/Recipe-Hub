// /cookbook/cookbooks: the Cookbook opened on its Cookbooks segment.
import { renderCookbook } from "../page";

export const dynamic = "force-dynamic";

export default function CookbooksPage() {
  return renderCookbook("cookbooks");
}
