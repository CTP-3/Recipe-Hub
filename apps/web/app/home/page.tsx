// /home was an old home address; Explore lives at /.
import { redirect } from "next/navigation";

export default function HomePage() {
  redirect("/");
}
