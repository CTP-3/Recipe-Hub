// "This doesn't look like a recipe": the result of a job whose video had too
// few ingredients or steps. Shows what was found (ingredients, steps, whether
// there was a transcript) and offers another link or another upload. There is
// deliberately no Save, Add to cookbook or Publish here, and the server
// refuses to save or publish it too (NOT_A_RECIPE).
import Link from "next/link";
import { BackIcon, LinkIcon, UploadIcon } from "../icons";
import { VideoQuestionIllustration } from "../illustrations";

export default function NotARecipe({
  ingredients,
  steps,
  transcript,
}: {
  ingredients: number;
  steps: number;
  transcript: boolean;
}) {
  return (
    <div className="px-5">
      <Link
        href="/create"
        aria-label="Back to Create"
        className="flex h-12 w-12 items-center justify-center rounded-full border-[1.5px] border-line bg-paper hover:bg-sage-soft"
      >
        <BackIcon width={22} height={22} />
      </Link>
      <div className="mt-4 flex flex-col items-center text-center">
        <VideoQuestionIllustration className="h-[clamp(8rem,38vw,10rem)] w-[clamp(8rem,38vw,10rem)]" />
        <h1 className="mt-6 font-display text-[2.25rem] font-bold leading-tight">This doesn&apos;t look like a recipe</h1>
        <p className="mt-3 max-w-md text-base text-ink-soft">
          We heard the video, but couldn&apos;t find ingredients or cooking steps in it, so there&apos;s nothing to
          save.
        </p>
      </div>
      <dl className="mt-6 grid grid-cols-3 rounded-[22px] border-[1.5px] border-line bg-paper px-2 py-4 text-center">
        {(
          [
            [String(ingredients), "ingredients"],
            [String(steps), "steps"],
            [transcript ? "Yes" : "No", "transcript"],
          ] as const
        ).map(([value, label]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-sm text-ink-soft">{label}</dt>
            <dd className="font-display text-[1.75rem] font-bold leading-tight">{value}</dd>
          </div>
        ))}
      </dl>
      <Link
        href="/create"
        className="mt-6 flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-brand px-6 text-base font-bold text-white hover:bg-brand-dark"
      >
        <LinkIcon width={20} height={20} />
        Try another link
      </Link>
      <Link
        href="/create#upload"
        className="mt-3 flex min-h-[52px] items-center justify-center gap-2 rounded-full border-[1.5px] border-brand px-6 text-base font-bold text-brand hover:bg-sage-soft"
      >
        <UploadIcon width={20} height={20} />
        Upload a different video
      </Link>
    </div>
  );
}
