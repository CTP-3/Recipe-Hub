// /explore was the home feed's old address; Explore now lives at /.
import { redirect } from "next/navigation";

export default function ExploreRedirect() {
  redirect("/");
}
