// /login: the log-in screen lives on Account.
import { redirect } from "next/navigation";

export default function LoginPage() {
  redirect("/account");
}
