// Account (/account): Google sign-in and sign-out through the existing
// Auth.js setup. Signed in, it shows the profile (avatar, name, email,
// "Signed in"), a list linking to the user's transcriptions and saved
// recipes plus a Settings row, and Log out. When Google sign-in is
// not configured (no AUTH_* settings) the page says so instead of failing.
import Link from "next/link";
import { signIn, signOut } from "@project/auth";
import {
  BookmarkIcon,
  ChevronRightIcon,
  ListIcon,
  LogOutIcon,
  PlusIcon,
  SlidersIcon,
  UserIcon,
} from "../../components/icons";
import { authConfigured, sessionUser } from "../../lib/session";

export const dynamic = "force-dynamic";

// Account list rows: link, label, icon and icon tile colour.
const MENU = [
  { href: "/cookbook?tab=transcriptions", label: "My transcriptions", Icon: ListIcon, tint: "bg-tint-sky" },
  { href: "/cookbook?tab=saved", label: "Saved recipes", Icon: BookmarkIcon, tint: "bg-tint-mint" },
] as const;

const ROW = "flex items-center gap-3.5 px-4 py-3.5 text-[15px] font-bold";
const ROW_TILE = "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl";

export default async function AccountPage() {
  const configured = authConfigured();
  const user = await sessionUser();

  return (
    <div className="px-5">
      <h1 className="font-display text-[34px] font-bold leading-tight">Account</h1>

      {user ? (
        <>
          <section className="mt-4 flex items-center gap-4">
            <span className="relative h-[84px] w-[84px] shrink-0">
              <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-brand text-cream">
                {user.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.image} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <UserIcon width={44} height={44} strokeWidth={1.8} />
                )}
              </span>
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-terracotta text-white ring-[3px] ring-cream"
              >
                <PlusIcon width={16} height={16} strokeWidth={2.6} />
              </span>
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-2xl font-bold leading-tight">{user.name ?? "Signed in"}</p>
              {user.email && <p className="truncate text-sm text-ink-soft">{user.email}</p>}
              <p className="mt-1.5 inline-flex rounded-xl bg-sage-soft px-2.5 py-0.5 text-xs font-bold">Signed in</p>
            </div>
          </section>

          <nav aria-label="Account" className="mt-5">
            <ul className="divide-y-[1.5px] divide-divider overflow-hidden rounded-[22px] border-[1.5px] border-line bg-paper">
              {MENU.map(({ href, label, Icon, tint }) => (
                <li key={href}>
                  <Link href={href} className={`${ROW} hover:bg-cream`}>
                    <span className={`${ROW_TILE} ${tint}`}>
                      <Icon width={20} height={20} />
                    </span>
                    <span className="flex-1">{label}</span>
                    <ChevronRightIcon width={20} height={20} className="text-ink-soft" />
                  </Link>
                </li>
              ))}
              <li>
                {/* No settings exist yet; the row is shown but does nothing. */}
                <button type="button" aria-disabled="true" aria-describedby="settings-soon" className={`${ROW} w-full cursor-default text-left`}>
                  <span className={`${ROW_TILE} bg-tint-sand`}>
                    <SlidersIcon width={20} height={20} />
                  </span>
                  <span className="flex-1">Settings</span>
                  <span id="settings-soon" className="sr-only">Coming soon</span>
                  <ChevronRightIcon width={20} height={20} className="text-ink-soft" />
                </button>
              </li>
            </ul>
          </nav>

          <form
            className="mt-5"
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/" });
            }}
          >
            <button
              type="submit"
              className="inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-[26px] border-[1.5px] border-terracotta-dark text-[15px] font-bold text-terracotta-dark hover:bg-terracotta-soft"
            >
              <LogOutIcon width={20} height={20} />
              Log out
            </button>
          </form>
        </>
      ) : configured ? (
        <section className="mt-6 rounded-[16px] bg-paper p-6 text-center shadow-card">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-sage-soft text-brand">
            <UserIcon width={32} height={32} />
          </span>
          <p className="mt-4 font-display text-xl font-bold">Keep your recipes with you</p>
          <p className="mt-1 text-sm text-ink-soft">
            Sign in to save recipes, organise boards and publish what you make.
          </p>
          <form
            className="mt-5"
            action={async () => {
              "use server";
              await signIn("google", { redirectTo: "/account" });
            }}
          >
            <button
              type="submit"
              className="min-h-12 w-full rounded-full bg-brand font-bold text-white hover:bg-brand-dark"
            >
              Sign in with Google
            </button>
          </form>
        </section>
      ) : (
        <section className="mt-6 rounded-[16px] bg-paper p-6 shadow-card">
          <p className="font-display text-lg font-bold">Sign-in is not set up here</p>
          <p className="mt-1 text-sm text-ink-soft">
            This copy of Recipe Hub has no Google sign-in settings. You can still make
            recipes; saving them needs an account.
          </p>
        </section>
      )}
    </div>
  );
}
