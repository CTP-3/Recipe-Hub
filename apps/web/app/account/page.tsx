// Account (/account). Signed in: the profile row (avatar, name, email), one
// Settings row (/account/settings) and Log out. Signed out: the log-in screen
// ("Welcome back" and Continue with Google; signing in for the first time
// creates the account). When Google sign-in is not configured (no AUTH_*
// settings) the page says so instead of failing. See docs/specs/account/settings.md.
import Link from "next/link";
import { signIn, signOut } from "@project/auth";
import { ChevronRightIcon, LogInIcon, LogOutIcon, SlidersIcon, UserIcon } from "../../components/icons";
import { authConfigured, sessionUser } from "../../lib/session";

export const dynamic = "force-dynamic";

const TITLE = "font-display text-[2.5rem] font-bold leading-tight";

export default async function AccountPage() {
  const configured = authConfigured();
  const user = await sessionUser();

  if (user) {
    return (
      <div className="px-5">
        <h1 className={TITLE}>Account</h1>
        <section aria-label="Profile" className="mt-4 flex items-center gap-4">
          <span className="flex h-[clamp(4.5rem,22vw,5.5rem)] w-[clamp(4.5rem,22vw,5.5rem)] shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-cream">
            {user.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.image} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <UserIcon width={40} height={40} strokeWidth={1.8} />
            )}
          </span>
          <div className="min-w-0">
            <p className="break-words font-display text-[1.75rem] font-bold leading-tight">{user.name ?? "Your account"}</p>
            {user.email && <p className="truncate text-base text-ink-soft">{user.email}</p>}
          </div>
        </section>

        <Link
          href="/account/settings"
          className="mt-5 flex min-h-[4.5rem] items-center gap-4 rounded-[22px] border-[1.5px] border-line bg-paper px-4 text-lg font-bold hover:bg-cream"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-tint-sand">
            <SlidersIcon width={22} height={22} />
          </span>
          <span className="flex-1">Settings</span>
          <ChevronRightIcon width={22} height={22} className="text-ink-soft" />
        </Link>

        <form
          className="mt-4"
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/" });
          }}
        >
          <button
            type="submit"
            className="inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-full border-[1.5px] border-terracotta-dark text-lg font-bold text-terracotta-dark hover:bg-terracotta-soft"
          >
            <LogOutIcon width={22} height={22} />
            Log out
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="px-5">
      <h1 className={TITLE}>Account</h1>
      <div className="mt-4 flex flex-col items-center text-center">
        <span className="flex h-[clamp(6rem,26vw,7.5rem)] w-[clamp(6rem,26vw,7.5rem)] items-center justify-center rounded-full bg-sage-soft text-brand">
          <UserIcon width={44} height={44} />
        </span>
        <h2 className="mt-4 font-display text-[2rem] font-bold leading-tight">Welcome back</h2>
        <p className="mt-2 max-w-md text-base text-ink-soft">
          Log in to keep your recipes, cookbooks and shopping list.
        </p>
      </div>
      {configured ? (
        <form
          className="mt-6"
          action={async () => {
            "use server";
            await signIn("google", { redirectTo: "/account" });
          }}
        >
          <button
            type="submit"
            className="inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-brand text-lg font-bold text-white hover:bg-brand-dark"
          >
            <LogInIcon width={22} height={22} />
            Continue with Google
          </button>
          <p className="mt-3 text-center text-sm text-ink-soft">New here? Continuing with Google creates your account.</p>
        </form>
      ) : (
        <section className="mt-6 rounded-[18px] bg-paper p-5 shadow-card">
          <p className="font-display text-lg font-bold">Log-in is not set up here</p>
          <p className="mt-1 text-sm text-ink-soft">
            This copy of Recipe Hub has no Google sign-in settings. You can still make recipes; saving them needs an
            account.
          </p>
        </section>
      )}
    </div>
  );
}
