// /upload is kept so old links still work: it redirects to Create.
import { redirect } from "next/navigation";

export default function UploadPage() {
  redirect("/create");
}
